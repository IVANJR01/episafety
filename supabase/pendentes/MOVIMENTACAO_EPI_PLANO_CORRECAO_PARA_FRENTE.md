# Movimentação de EPI — plano de correção para frente (pendência 2)

**Situação:** documento para avaliação. Nada aqui foi executado. Não autoriza
migration, merge, deploy nem qualquer alteração no banco de produção.

Base: revisão 8 (`787f4d0`), `MOVIMENTACAO_EPI.sql` e
`MOVIMENTACAO_EPI_ROLLBACK.sql`.

---

## 1. Por que este plano existe

O rollback (`MOVIMENTACAO_EPI_ROLLBACK.sql`) só desfaz a etapa enquanto
**nenhuma linha** de `entregas` tiver `entrega_origem_id` ou
`chave_movimentacao` preenchidos. Depois disso ele **para sem mudar nada**,
de propósito: apagar as colunas apagaria o vínculo entre cada ocorrência e a
entrega de origem, e a chave que impede gravação em dobro.

Portanto, depois do primeiro uso, qualquer problema é resolvido **para a
frente**: uma nova migration corrige o que estiver errado, sem apagar
colunas, sem apagar histórico e sem voltar o banco ao estado anterior.

## 2. Quando o rollback fica bloqueado

| # | Situação | Quando acontece | Efeito no rollback |
|---|---|---|---|
| R1 | Uma devolução pela tela antiga (`devolver_entrega_epi`) | Logo no primeiro uso depois da migration: a função nova grava `entrega_origem_id` | Bloqueado (dados) |
| R2 | Uma substituição pela tela antiga (`substituir_entrega_epi`) | Idem | Bloqueado (dados) |
| R3 | Uma baixa por desligamento (`baixar_epis_desligamento`) | Idem | Bloqueado (dados) |
| R4 | Uma movimentação pelo fluxo novo (`registrar_movimentacao_epi`) | Só depois que o código novo da tela for publicado | Bloqueado (dados) |
| R5 | Qualquer função da etapa trocada depois da migration (correção urgente, por exemplo) | Quando alguém aplicar outro texto | Bloqueado (conferência de md5) |
| R6 | Função nova apagada ou com outra assinatura | Idem | Bloqueado (função ausente) |

**Consequência prática:** como R1–R3 usam a **tela antiga**, que continua no
ar, a janela em que o rollback ainda funciona é **curta**. Ela vai do fim da
migration até a primeira devolução, substituição ou baixa feita por qualquer
usuário. A validação depois da migration (seção 6) precisa caber nessa janela
ou ser feita já assumindo que o rollback não estará mais disponível.

Opção para avaliar: aplicar a migration num horário de pouco uso, com aviso
aos usuários, e fazer a validação somente de leitura logo em seguida.

## 3. Tipos de problema e resposta

| Tipo | Exemplo | Primeira resposta (contenção) | Correção definitiva |
|---|---|---|---|
| P1 — Regra errada numa função | Recusa indevida; mensagem errada; regra de prova da substituição rígida demais | Se for na tela nova: voltar o código da tela para a versão anterior (Vercel). As funções antigas da tela antiga continuam com a mesma assinatura. | Migration de correção que troca só o texto da função (seção 4) |
| P2 — Gravação errada de estoque ou histórico | Saldo do contrato diferente do esperado; entrada no histórico sem vínculo | Suspender o uso do caminho afetado (contenção de tela ou de permissão, seção 7) | Diagnóstico somente de leitura → relatório linha a linha → migration de ajuste com valores "antes/depois" conferidos (seção 5) |
| P3 — Travamento ou lentidão | Impasse (deadlock), espera longa por trava | Voltar a tela nova; avisar os usuários | Correção da ordem das travas, com o caso reproduzido em teste concorrente antes |
| P4 — Permissão errada | Usuário vendo ou gravando em outra empresa | Contenção imediata por permissão (seção 7), com autorização | Migration de correção de permissão, com políticas propostas e aprovadas antes |
| P5 — Defeito anterior à etapa que aparece com ela | Grupos de EPIs com o mesmo CA no contrato (pendência 1-B: 2 grupos, 5 linhas) | Nenhuma contenção automática; acompanhar | Decisão de cadastro (unificar EPI ou corrigir CA) ou regra nova, tratada à parte |

## 4. Correção por nova migration (troca de texto de função)

Toda migration de correção segue o mesmo molde da etapa:

1. **Uma transação só** (`BEGIN … COMMIT`). Qualquer erro desfaz tudo.
2. **Limite de espera:** `SET LOCAL lock_timeout = '5s'` e
   `SET LOCAL statement_timeout = '60s'`. Se não conseguir a trava em 5
   segundos, a migration falha sem gravar e é tentada de novo depois, com
   autorização. Não fica bloqueando os usuários.
3. **Trava de entrada:** confere o md5 do texto **atual** de cada função que
   vai trocar. Se não for o esperado (alguém mudou), para com "Nada foi
   alterado".
4. **Idempotência:** se o md5 já for o do texto **novo**, para com "Correção
   já aplicada. Nada foi alterado." Aplicar duas vezes nunca grava duas vezes.
5. **Troca só o necessário:** `CREATE OR REPLACE FUNCTION` com a mesma
   assinatura. Nunca `DROP COLUMN`, nunca `DELETE` em `entregas`, nunca mexe
   em RLS ou GRANT sem as políticas terem sido apresentadas e aprovadas antes.
6. **Conferência final antes do COMMIT:** md5 dos textos novos, `SECURITY
   DEFINER`, `search_path`, permissões de EXECUTE (anon sem acesso), e
   "retrato" dos dados (o mesmo cálculo que o rollback usa: entregas,
   estoques, políticas, grants), que tem de ser **igual** ao de antes.
7. **Desfazer a correção:** cada migration de correção vem com a sua própria
   reversão, que volta o texto anterior (md5 conhecido). Isso é possível
   porque troca de texto de função não depende de dados.

## 5. Correção de dados (só quando o problema gravou algo errado)

Princípio: **nunca corrigir por aproximação e nunca apagar histórico**.

1. **Diagnóstico somente de leitura**, com consulta apresentada e autorizada
   antes. Ela compara o saldo de cada estoque com o que as movimentações
   explicam e devolve só ids técnicos e números.
2. **Relatório linha a linha** para aprovação: id, valor atual, valor
   esperado, motivo e origem do erro.
3. **Migration de ajuste**, em uma transação:
   - cada `UPDATE` identifica a linha pelo id **e** pelo valor atual esperado
     (`WHERE id = … AND estoque = …`). Se o valor mudou desde o relatório, a
     contagem de linhas não bate e tudo é desfeito;
   - confere que cada comando alterou exatamente 1 linha;
   - registra cada ajuste no histórico do contrato como **movimentação nova**
     (entrada ou saída de ajuste, com motivo "Ajuste de correção — <referência
     do relatório>"), sem apagar nem reescrever os registros antigos;
   - entradas que ficaram sem vínculo comprovado (regra da revisão 8) **não**
     são apagadas. Ficam para a marcação "não conciliada" (pendência 7).
4. **Cópia antes:** exportar as linhas que serão alteradas (só ids e valores
   numéricos), guardada fora do repositório.

## 6. Pré-condições e validações

### Antes de aplicar qualquer migration (a etapa ou uma correção)
- [ ] Autorização expressa e por escrito para aquela migration, com o SHA-256 do arquivo.
- [ ] Homologação local com 0 falhas, log com o mesmo SHA-256 da migration e do rollback.
- [ ] Contraprova mostrando que o defeito corrigido existia na versão anterior (para correções).
- [ ] Leitura de produção, somente leitura e autorizada, confirmando que as funções estão com os md5 esperados (a trava de entrada também confere, mas ver antes evita surpresa).
- [ ] Backup: confirmar se o projeto tem recuperação ponto-a-ponto (PITR). Se não tiver, cópia das tabelas `entregas`, `epis`, `contrato_epis` e `contrato_epis_movimentacoes` feita pelo responsável, guardada fora do repositório (tem dados pessoais).
- [ ] Horário de pouco uso combinado; responsável disponível para decidir.
- [ ] Ordem: **migration → validação → código da tela**. O código novo nunca vai antes da migration.

### Logo depois (somente leitura, sem registros fictícios em empresa real)
- [ ] md5 de todas as funções da etapa iguais aos esperados.
- [ ] `anon` sem EXECUTE nas funções novas e no estorno; `authenticated` com EXECUTE.
- [ ] Colunas novas presentes e nulas nas linhas antigas.
- [ ] Contagem de linhas de `entregas`, `epis` e `contrato_epis` igual à de antes.
- [ ] Primeiro uso real acompanhado pelo responsável, que confere na tela o saldo antes e depois.

## 7. Plano de contingência

**Passo 0 — avaliar:** o problema é de tela, de função, de dados ou de permissão (tabela da seção 3)?

**Contenção, da mais leve para a mais forte. Cada uma precisa de autorização:**

1. **Voltar o código da tela** para a versão anterior na Vercel. Não mexe no
   banco. As funções antigas continuam com a mesma assinatura, e a tela
   antiga volta a funcionar como antes, mas já gravando o vínculo.
2. **Retirar EXECUTE de `registrar_movimentacao_epi`** de `authenticated`. É
   uma troca de permissão: precisa da política apresentada antes, não altera
   dados e pode ser desfeita.
3. **Suspender o uso do módulo** por aviso aos usuários, enquanto a
   correção é preparada.

**Correção:** seção 4 (função) ou seção 5 (dados), com homologação e
contraprova antes.

**Proibido em contingência:** rodar o rollback com bloqueio forçado; apagar
colunas; apagar linhas de `entregas` ou do histórico para "limpar"; editar
estoque direto no painel do Supabase.

## 8. Critérios para interromper a operação

Interromper (não aplicar, ou parar e não continuar) quando:

- a trava de entrada recusar (md5 diferente do esperado) — **não** contornar;
- a migration esperar trava por mais de 5 segundos;
- qualquer conferência final falhar (a transação já desfaz tudo);
- a validação logo depois mostrar contagem, md5 ou permissão diferente do esperado;
- aparecer impasse (deadlock) nos registros do banco depois da publicação;
- algum saldo de estoque ficar negativo ou diferente do que o usuário vê na tela;
- qualquer usuário relatar ver ou gravar dado de outra empresa — contenção imediata (passo 2 ou 3 da seção 7);
- o SHA-256 do arquivo a aplicar for diferente do aprovado.

Em todos os casos: registrar o que aconteceu em `supabase/tests/resultados/`
e aguardar decisão antes de nova tentativa.

## 9. Testes e evidências exigidos antes de qualquer liberação

| Evidência | Onde |
|---|---|
| Homologação local completa, 0 falhas, com SHA-256 da migration e do rollback | `supabase/tests/resultados/*_homologacao_log*.txt` |
| Contraprova contra a versão anterior (para correções) | `supabase/tests/resultados/*_contraprova_*.txt` |
| Teste de reaplicação (a 2ª aplicação é recusada) e de falha forçada no fim (nada sobra) | Seções 6 e 7 do log de homologação |
| Rollback em banco limpo volta ao estado anterior; rollback com movimentações é barrado sem mudar nada | Seções 5 e 6 do log |
| Testes concorrentes nas duas ordens para cada caminho que mexe no mesmo estoque | Seção 4 do log; `MOVIMENTACAO_EPI_ORDEM_DAS_TRAVAS.md` |
| Testes de isolamento entre empresas | `supabase/tests/movimentacao_epi/testes.sql` |
| Testes da tela (vitest), checagem de tipos e build | Relatório da revisão |
| Leituras de produção autorizadas que embasam a decisão | `supabase/tests/resultados/2026-12-1*_*producao*.txt` |
| Para uma correção de dados: relatório linha a linha aprovado e a cópia "antes" | Fora do repositório (dados) + resumo sem dados pessoais no repositório |

## 10. Pontos que dependem de decisão do responsável

1. Aceitar que a janela do rollback termina no primeiro uso da tela antiga
   (seção 2), ou pedir que a tela antiga seja suspensa durante a validação.
2. Confirmar se o projeto tem PITR; senão, quem faz a cópia das tabelas e onde guarda.
3. Aprovar de antemão as contenções da seção 7 (principalmente a 2, que é troca de permissão).
4. Definir o tratamento dos 2 grupos com o mesmo CA (pendência 1-B) antes ou depois da migration.
