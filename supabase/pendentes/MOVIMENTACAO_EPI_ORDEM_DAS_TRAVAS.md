# Movimentação de EPI — ordem das travas (revisão 8)

Um impasse (deadlock) acontece quando duas gravações seguram linhas diferentes e
cada uma espera a linha que a outra segura. Ele não acontece se **todos os
caminhos travam as linhas na mesma ordem**. A regra desta etapa é:

1. **Estoque da EMPRESA** (`epis`) — sempre primeiro, quando é usado.
2. **Entrega(s)** (`entregas`) — a entrega anterior; com várias, em ordem de id.
3. **Linha da devolução** (só no estorno) — depois da entrega a que pertence.
4. **Estoque do CONTRATO** (`contrato_epis`) — sempre por último.

Nenhum caminho trava o estoque da empresa depois de uma entrega, nem uma
entrega depois do estoque do contrato.

## Ordem de cada caminho

| Caminho | 1. Estoque empresa | 2. Entrega(s) | 3. Devolução | 4. Estoque contrato |
|---|---|---|---|---|
| Tela antiga — INSERT direto de entrega/substituição (gatilhos, em ordem alfabética: `on_entrega_created` → `trg_auto_substituicao` → `trg_sync_contrato_stock`) | `adjust_epi_stock` (UPDATE; só estoque da empresa) | `auto_substituicao_epi` (FOR UPDATE; só substituição sem entrega anterior informada) | — | `sync_contrato_stock_on_entrega` (FOR UPDATE; só EPI de contrato) |
| `registrar_movimentacao_epi` (entrega, substituição, perda, dano) | passo 4b `travar_estoque_da_movimentacao` (FOR UPDATE; entrega/substituição de estoque da empresa) | passo 5 (FOR UPDATE da entrega anterior) | — | passo 6 `travar_estoque_da_movimentacao` (FOR UPDATE; EPI de contrato), depois o gatilho do INSERT reusa a trava |
| `devolver_entrega_epi` | — | FOR UPDATE da entrega | — | gatilho do INSERT da devolução |
| `substituir_entrega_epi` (tela antiga) | — | FOR UPDATE da entrega | — | gatilho do INSERT do descarte (quantidade 0) |
| `baixar_epis_desligamento` | — | **1ª volta: FOR UPDATE de TODAS, em ordem de id** (revisão 5) | — | 2ª volta: gatilho do INSERT de cada devolução |
| `estornar_devolucao_epi` | — (a devolução nunca somou no estoque da empresa) | FOR UPDATE da entrega de origem | FOR UPDATE da devolução, depois DELETE | gatilho do DELETE (`reverse_contrato_stock_on_entrega_delete`: **FOR UPDATE antes de ler o saldo**, recusa se houver mais de uma linha do mesmo EPI no contrato — revisão 6) |

Chave de idempotência: `registrar_movimentacao_epi` pega antes de tudo um
`pg_advisory_xact_lock` da chave. Só ela usa essa trava, então ela não entra
em ciclo com as outras.

## O que mudou na revisão 5

Na revisão 4, `baixar_epis_desligamento` travava a 1ª entrega, gravava a
devolução (travando o estoque do contrato) e só então travava a 2ª entrega.
Se outra sessão segurava a 2ª entrega e em seguida precisava do estoque do
contrato (uma devolução, por exemplo), as duas ficavam esperando uma pela
outra. A contraprova está em
`supabase/tests/resultados/2026-12-10_revisao5_contraprova_revisao4.txt`
(o cenário K14 deu `deadlock detected` na revisão 4). Agora a baixa trava todas
as entregas antes da primeira gravação.

## O que mudou na revisão 6

Na revisão 5, o gatilho que desfaz o estoque do contrato quando uma linha de
`entregas` é apagada (usado pelo estorno) lia o saldo **sem travar** e depois
gravava o saldo calculado. Se outra gravação no mesmo estoque (uma entrega
nova, outra devolução) acontecesse entre a leitura e a gravação, a mudança
dela se perdia. Agora o gatilho:

1. trava a linha (`FOR UPDATE`) antes de ler; quem chegar depois espera;
2. confere que existe **uma única** linha de estoque daquele EPI no contrato;
   se houver duas ou mais, recusa com "Há N estoques do mesmo EPI neste
   contrato; não dá para saber qual corrigir. Nada foi gravado.";
3. apaga do histórico do contrato só o registro gerado por aquela linha
   (mesmo sentido, quantidade, autor e momento), e não "o mais recente de
   mesma quantidade", que podia ser de outra movimentação.

A trava continua sendo a última da ordem (estoque do contrato), então a
ordem geral não muda. Contraprova:
`supabase/tests/resultados/2026-12-11_revisao6_contraprova_revisao5.txt`.

## O que mudou na revisão 7

Nenhuma trava nova: a ordem é a mesma. Mudou só a escolha do registro do
histórico do contrato que o estorno apaga (feita depois da trava do estoque
do contrato, que já serializa quem mexe naquele estoque):

- nenhum registro correspondente → nada é apagado do histórico;
- mais de um → desempata pelo motivo gravado; se a dúvida continuar, recusa
  ("não dá para saber qual é desta movimentação. Nada foi gravado.");
- revisão 8: o motivo gravado passa a ser conferido SEMPRE, também quando há
  um candidato só (um candidato único não prova que o registro é da linha);
- um → apaga, salvo se o registro também for de outra linha ainda gravada
  (o gatilho de inclusão junta linhas iguais gravadas juntas).

Também entrou o K20b (ordem inversa do K20). Contraprova:
`supabase/tests/resultados/2026-12-11_revisao7_contraprova_revisao6.txt`.

## Onde cada combinação é testada (log de homologação, seção 4)

| Combinação | Caso |
|---|---|
| Duas ocorrências na mesma entrega | K1 |
| Duas entregas, último item do estoque da empresa | K2 |
| Mesma chave duas vezes | K3, K4 |
| Devolução × perda (nas duas ordens) | K5, K6 |
| Duas devoluções | K7 |
| Tela antiga × fluxo novo, estoque da empresa (antiga primeiro) | K8 |
| Tela antiga × fluxo novo, estoque do contrato (antiga primeiro) | K9 |
| Substituição antiga × nova, MESMA entrega, nas duas ordens | K10, K11 |
| Duas baixas por desligamento | K12 |
| Devolução parcial × perda | K13 |
| Desligamento (2 entregas) × devolução parcial, estoque do contrato | K14 (revisão 4: impasse) |
| Estorno × devolução da mesma entrega | K15 |
| Estorno × perda da mesma entrega | K16 |
| Substituição antiga × nova, entregas DIFERENTES, mesmo estoque do contrato, nas duas ordens | K17 |
| Substituição antiga × entrega nova, entregas DIFERENTES, mesmo estoque da empresa, nas duas ordens | K18 |
| Estorno × entrega nova, MESMO estoque do contrato, nas duas ordens | K19 (revisão 5: atualização perdida quando o estorno chega depois) |
| Estorno × devolução de OUTRA entrega, mesmo estoque do contrato (devolução primeiro) | K20 (revisão 5: atualização perdida) |
| Estorno × devolução de OUTRA entrega, mesmo estoque do contrato (estorno primeiro) | K20b (revisão 7) |
| Estoque duplicado do mesmo EPI no contrato (não concorrente) | ES21–ES23 em `testes.sql` |
| Histórico do contrato: registro ambíguo, sem registro ou dividido entre duas linhas (não concorrente) | ES24–ES31 em `testes.sql` |
| Histórico do contrato: candidato único com motivo diferente (revisão 8) | ES32–ES37 em `testes.sql` |
