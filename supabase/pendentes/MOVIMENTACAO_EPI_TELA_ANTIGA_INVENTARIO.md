# Movimentação de EPI — inventário dos caminhos antigos e proposta de transição (pendência 3)

**Situação:** só documento, para avaliação. Nada foi aposentado, desativado
ou alterado: nenhum código da tela, nenhuma função, nenhuma permissão.

Base:
- código do ramo `claude/projeto-missing-items-5s6yn1` (revisão 8, `787f4d0`);
- código publicado hoje, que é o ramo `main` (`d4111ba`);
- texto das funções e gatilhos de produção lido em 10/12/2026 (cópia em
  `supabase/tests/homologacao/movimentacao_epi_ambiente.sql`).

Termos usados:
- **"Tela antiga"** é o formulário de entrega que grava direto na tabela
  `entregas`, mais os caminhos que gravam sem passar pelas funções novas.
- **"Fluxo novo"** é o passo a passo (`MovimentacaoEpiWizard`), que grava por
  `registrar_movimentacao_epi`.

---

## 1. Inventário — onde se grava movimentação ou estoque

### 1.1 Gatilhos do banco: rodam em qualquer gravação, de qualquer caminho

| Gatilho em `entregas` | Função | O que faz |
|---|---|---|
| `on_entrega_created` (AFTER INSERT) | `adjust_epi_stock` | Desconta o estoque da empresa (`epis`) com `UPDATE … estoque - q`, que é atômico |
| `on_entrega_deleted` (BEFORE DELETE) | `restore_epi_stock` | Devolve ao estoque da empresa |
| `trg_auto_substituicao` (AFTER INSERT) | `auto_substituicao_epi` | Substituição sem origem: encerra no máximo 1 entrega (revisão 4) |
| `trg_sync_contrato_stock` (AFTER INSERT) | `sync_contrato_stock_on_entrega` | Estoque do contrato (`FOR UPDATE`) e histórico. Escolhe a linha por CA (`resolve_contrato_target_for_entrega`) |
| `trg_reverse_contrato_stock` (BEFORE DELETE) | `reverse_contrato_stock_on_entrega_delete` | Desfaz o estoque do contrato pela linha do EPI exato e apaga o histórico correspondente (revisão 8) |
| `audit_entregas` | `audit_trigger` | Auditoria de INSERT, UPDATE e DELETE |

Consequência: **todo** INSERT ou DELETE em `entregas`, venha de onde vier,
mexe em estoque e histórico pelos gatilhos. Os gatilhos travam a linha de
estoque, então caminhos diferentes gravando ao mesmo tempo **não perdem
atualização**. Isso foi testado nos casos K8, K9, K17 e K18 da homologação.

### 1.2 Caminhos da tela que gravam em `entregas`

| # | Caminho | Arquivo e trecho (ramo) | Como grava | Mexe em estoque? | Em `main` hoje | Risco |
|---|---|---|---|---|---|---|
| C1 | Formulário antigo, **online**: entrega, substituição, perda, dano | `src/pages/Entregas.tsx`, `handleSave` (~l. 828; INSERT ~l. 945) | `INSERT` direto em `entregas`, uma linha por item, sem transação entre itens | Sim (gatilhos) | É o caminho **principal** de hoje | Sem chave: gravação em dobro possível; sem a assinatura antes de gravar |
| C2 | Formulário antigo, **offline** | mesmo `handleSave` (~l. 846): `addToSyncQueue({table:"entregas", type:"insert"})`; reenvio em `src/hooks/useOfflineSync.ts` (~l. 182) | `INSERT` direto no reenvio | Sim (gatilhos), **na hora do reenvio** | Igual | Fila fica no aparelho (`localStorage`); o reenvio pode acontecer **depois** da publicação; substituição offline não encerra a anterior |
| C3 | Substituição com descarte (formulário antigo) | `Entregas.tsx` ~l. 1066 | `rpc substituir_entrega_epi`, depois do INSERT de C1 | Descarte com qtd 0 | Igual | Duas etapas (INSERT e função) sem transação única |
| C4 | Devolução (formulário antigo) | `Entregas.tsx` ~l. 1150 | `rpc devolver_entrega_epi` (só online) | Sim | Igual | Baixo: já transacional |
| C5 | Desfazer devolução (estorno) | `Entregas.tsx` ~l. 1226 | `rpc estornar_devolucao_epi` | Sim (DELETE e gatilho) | **`main` manda `_status_restaurado`, `_observacao_origem` e `_novo_estoque`** | Com a migration, o banco ignora esses três (revisão 5), então é compatível. Sem a migration, a função de produção usa esses valores (defeito já registrado na contraprova da revisão 5) |
| C6 | Excluir entrega | `Entregas.tsx` ~l. 2114, `remove` de `useSupabaseCrud` (`src/hooks/useSupabaseData.ts` ~l. 372); offline vai para a fila como `delete` | `DELETE` direto | Sim (gatilhos) | Igual | Só aparece para entrega sem assinatura e que não é devolução (`podeExcluir`). Nos 2 grupos de CA duplicado, a exclusão repõe numa linha diferente da que a entrega baixou (pendência 1-B) |
| C7 | Baixa por desligamento | `src/components/BaixaDesligamento.tsx` ~l. 145 | Ramo: `rpc baixar_epis_desligamento` (sem gravação item por item) | Sim | **`main` grava item por item direto**: `update status` e `insert` de devolução (`BaixaDesligamento.tsx` l. 132–152 em `main`) | Em `main`: não é tudo ou nada; a devolução fica sem vínculo e devolve a **quantidade inteira** da entrega. Com a migration passam a existir devoluções parciais, e a baixa de `main` devolveria ao estoque também o que já voltou (estoque a mais) |
| C8 | Assinatura posterior | `Entregas.tsx` ~l. 392 e ~l. 1328; offline vai para a fila como `update` | `UPDATE` de colunas de assinatura | Não | Igual | Não é movimentação |
| C9 | Fluxo novo (passo a passo) | `src/components/entregas/MovimentacaoEpiWizard.tsx` ~l. 213 | `rpc registrar_movimentacao_epi` (só online) | Sim | **Não existe em `main`** | Precisa da migration. Sem ela, mostra "Esta função ainda não foi instalada no banco de dados." |
| C10 | Função `migrate-to-drive` (servidor) | `supabase/functions/migrate-to-drive/index.ts` ~l. 347 | `UPDATE foto_reconhecimento` | Não | Igual | Não é movimentação |

### 1.3 Caminhos que mexem no **mesmo estoque** sem passar por `entregas`

| # | Caminho | Arquivo | Como grava | Risco |
|---|---|---|---|---|
| S1 | Entrada/saída manual no estoque do contrato | `src/components/ContratoStockPanel.tsx` ~l. 488–510 | A tela **lê o saldo que tem na memória**, calcula o novo valor e grava `UPDATE contrato_epis SET estoque = <valor>`, depois `INSERT` no histórico, **em duas chamadas** | **Atualização perdida:** uma entrega gravada entre a leitura e a gravação some do saldo. Se o 2º passo falhar, o saldo muda sem registro no histórico |
| S2 | Ajuste de estoque da empresa | `src/pages/EPIs.tsx` ~l. 244–254 (`update` de `useSupabaseCrud`) | Mesmo padrão: grava o valor absoluto calculado na tela | Atualização perdida no estoque da empresa |
| S3 | Conferência de estoque | `src/components/ConferenciaEstoque.tsx` ~l. 416, `rpc finalizar_conferencia_estoque` | `estoque = contagem física` e histórico, numa função | Por definição sobrescreve o saldo. Uma movimentação durante a contagem some do saldo |
| S4 | Transferências | `ControleEstoqueContrato.tsx` ~l. 590/599; `ContratoStockPanel.tsx` ~l. 587 | `rpc transfer_epi_stock`, `rpc transfer_epi_to_contract` (`estoque = estoque + q`) | Baixo: soma atômica |
| S5 | Cadastro de linha de estoque do contrato | `ContratoStockPanel.tsx` ~l. 547 | `INSERT contrato_epis` | O índice único (contrato, EPI) impede duplicar o mesmo EPI, mas **não** impede EPIs diferentes com o mesmo CA (origem dos 2 grupos da pendência 1-B) |

## 2. Respostas às perguntas da auditoria

### 2.1 Quais telas ainda usam as funções antigas?
- **Entregas** (`src/pages/Entregas.tsx`), pelo formulário antigo: C1–C6 e C8.
  - No ramo, o formulário antigo abre quando o aparelho está **offline**
    (`abrirNovaMovimentacao`, ~l. 220).
  - Também abre para **devolução**, inclusive a partir do passo a passo
    (`onDevolucao`, ~l. 2133).
  - Em `main`, ele é o único formulário.
- **Baixa por desligamento** (`src/components/BaixaDesligamento.tsx`): em
  `main` grava item por item (C7).
- **Estoque do contrato** (`ContratoStockPanel.tsx`), **EPIs** (`EPIs.tsx`) e
  **Conferência** (`ConferenciaEstoque.tsx`): S1–S3.

### 2.2 Quais funções antigas gravam direto ou alteram estoque e histórico?
- **Gravam em `entregas`** pela tela, sem função de negócio: C1, C2, C6 e
  C7 (em `main`). O estoque muda pelos gatilhos da seção 1.1.
- **Funções de banco que mudam estoque e histórico:**
  - `devolver_entrega_epi`, `substituir_entrega_epi`,
    `estornar_devolucao_epi` e `baixar_epis_desligamento`: substituídas
    pela migration, com a mesma assinatura;
  - `finalizar_conferencia_estoque`, `transfer_epi_stock` e
    `transfer_epi_to_contract`: fora da migration.
- **Gravam estoque com valor calculado na tela:** S1 e S2.

### 2.3 O que desativar, substituir ou adaptar
| Caminho | Proposta |
|---|---|
| C1 (online) | **Substituir** pelo fluxo novo, o que no ramo já acontece com internet. Retirar o formulário antigo para entrega, substituição, perda e dano quando há internet |
| C2 (offline) | **Adaptar:** cada item da fila ganha uma `chave_movimentacao` no aparelho, e o reenvio chama `registrar_movimentacao_epi` em vez do INSERT direto. A chave já impede gravar duas vezes. Itens antigos da fila, sem chave, precisam de regra própria (seção 3, passo 6) |
| C3 | **Substituir:** a substituição com descarte passa pelo fluxo novo (uma transação). Fica só no caminho offline adaptado |
| C4, C5 | **Manter** (já são funções transacionais) |
| C6 | **Adaptar:** a exclusão vira uma função de banco que confere situação, permissão e vínculos antes de apagar, em vez de `DELETE` direto pela tela. Até lá, os gatilhos garantem estoque e histórico, com a ressalva dos grupos de CA duplicado |
| C7 | Já adaptado no ramo. Publicar junto com a migration |
| S1, S2 | **Substituir** por funções atômicas (`estoque = estoque ± q` com `FOR UPDATE`, mais o histórico na mesma transação). Etapa própria, fora desta migration |
| S3 | **Adaptar:** a conferência trava as linhas do estoque e recusa se houver movimentação depois do início da contagem (ou registra a diferença). Etapa própria |
| S5 | Avisar no cadastro quando o CA já existe noutra linha do mesmo contrato, como prevenção da pendência 1-B. Etapa própria |

### 2.4 Como impedir que tela antiga e tela nova operem juntas sobre o mesmo estoque
- **Entre os caminhos que passam por `entregas` (C1–C9), o banco já
  protege:**
  - os gatilhos e as funções novas travam a linha de estoque na ordem
    documentada (`MOVIMENTACAO_EPI_ORDEM_DAS_TRAVAS.md`);
  - os testes concorrentes K8–K20 cobrem tela antiga contra fluxo novo, nas
    duas ordens.
- **O risco que sobra fica fora de `entregas`:**
  - S1 e S2, que gravam valor absoluto calculado na tela;
  - S3, a conferência.
  - Enquanto esses caminhos existirem, nenhuma combinação de telas é
    totalmente segura. A correção é o item 2.3 (S1–S3).
- **Contenção técnica definitiva (depois da aposentadoria, com autorização):**
  - retirar de `authenticated` a permissão de `INSERT` e `DELETE` direto em
    `entregas` e de `UPDATE` direto em `contrato_epis.estoque`;
  - com isso, só as funções gravam.
  - É uma troca de permissão: as políticas são apresentadas antes, e ela só
    entra quando nenhuma tela depender do acesso direto.

### 2.5 Ordem exata de publicação e validação
Seção 3.

### 2.6 Transição sem deixar usuários com tela incompatível com o banco
| Combinação | O que acontece | Seguro? |
|---|---|---|
| Tela de `main` + banco **sem** migration | Situação de hoje | (atual) |
| Tela de `main` + banco **com** migration | As funções mantêm a assinatura; o estorno ignora os 3 parâmetros antigos; o INSERT direto continua funcionando pelos gatilhos. **Exceção: a baixa por desligamento de `main` (C7)** devolve a quantidade inteira, sem descontar devoluções parciais, que só passam a existir com a migration | Compatível, **exceto C7**: por isso a tela do ramo deve ser publicada logo depois da validação (passo 5), e na janela D1 não se faz baixa por desligamento |
| Tela do **ramo** + banco **sem** migration | O passo a passo e a baixa por desligamento mostram "função ainda não instalada" / "Atualização do banco pendente. Nada foi gravado." Nada grava pela metade | Seguro, mas inutilizável. **Por isso o código nunca vai antes da migration** |
| Tela do ramo + banco com migration | Situação-alvo | Sim |

Abas abertas com a versão antiga:
- O service worker recarrega a página quando assume uma versão nova
  (`src/main.tsx`, evento `controllerchange`).
- Uma aba aberta continua com o código antigo até a próxima verificação de
  atualização. Como a tela de `main` é compatível com o banco novo, isso não
  quebra nada.
- O que exige cuidado é a **fila offline** (C2), que fica no aparelho e é
  reenviada pela versão que estiver aberta na hora (seção 3, passo 6).

### 2.7 Como comprovar que nenhum caminho antigo continua gravando
1. **No código, com teste automático:** um teste de arquitetura (vitest) que
   falha se `src/` voltar a ter `.from("entregas").insert`, `.delete()` em
   `entregas` ou `.update({ estoque` em `contrato_epis`/`epis` fora das
   funções. Assim, um caminho antigo não volta sem que alguém perceba.
2. **No banco, com consulta somente de leitura, autorizada:** depois do
   corte, contar as linhas de `entregas` criadas após a data/hora do corte
   com `entrega_origem_id IS NULL AND chave_movimentacao IS NULL`.
   - Toda gravação do fluxo novo tem chave.
   - Toda devolução, descarte ou baixa das funções novas tem origem.
   - Então o esperado é **0**. Qualquer número acima de 0 é caminho antigo
     ativo (por exemplo, uma fila offline reenviada).
   - O mesmo vale para o histórico do contrato: os registros de ajuste
     manual (S1) têm motivo diferente de "… via módulo de entregas".
3. **Pela permissão (prova definitiva):** com o `INSERT`/`DELETE` direto
   retirado (2.4), a própria permissão impede qualquer caminho antigo, e a
   tentativa aparece como erro nos registros do banco.

## 3. Proposta de transição (ordem)

Cada passo precisa de autorização própria. Nada aqui está autorizado.

| Passo | O quê | Bloqueio/validação |
|---|---|---|
| 0 | Resolver os bloqueios L1–L3 do plano de correção para frente (CA duplicado, decisão D1, cópia de segurança) | Sem isso não há migration |
| 1 | **Código, antes da migration** (vários commits, cada um auditado): fila offline com chave e reenvio por `registrar_movimentacao_epi` (C2); exclusão por função (C6); teste de arquitetura (2.7.1). Nada disso é publicado ainda | Homologação e testes da tela |
| 2 | Início da janela D1 (movimentação suspensa ou controlada) e aviso para os usuários **esvaziarem a fila offline** (sincronizar) antes do início | Contador de pendências na tela (`OfflineBanner`) zerado nos aparelhos em uso |
| 3 | Migration `MOVIMENTACAO_EPI.sql` | Travas de entrada e conferência final da própria migration |
| 4 | Validação somente de leitura (plano, seção 6) | Interromper pelos critérios do plano, seção 8 |
| 5 | Publicar o código da tela (ramo), na Vercel | Aparelhos recarregam pelo service worker |
| 6 | Fila offline residual: itens antigos (sem chave), gravados por versões anteriores em aparelhos que não sincronizaram, são reenviados como INSERT direto, o que continua compatível (gatilhos). A consulta 2.7.2 os mostra. Decidir antes se a versão nova os reenvia como estão ou pede confirmação ao usuário | Consulta 2.7.2 |
| 7 | Fim da janela; primeiro uso real acompanhado | Plano, seção 6 |
| 8 | Depois de um período sem caminho antigo (2.7.2 dando 0): retirar o formulário antigo para movimentação online e propor a retirada de `INSERT`/`DELETE` direto em `entregas` (2.4) | Permissão apresentada e aprovada antes |
| 9 | Etapas próprias para S1–S3 e S5 (funções atômicas, conferência com trava, aviso de CA repetido) | Cada uma com migration, rollback, homologação e contraprova |

## 4. Riscos principais

| Risco | Onde | Mitigação proposta |
|---|---|---|
| Atualização perdida no ajuste manual de estoque | S1, S2 | Funções atômicas (passo 9); até lá, não fazer ajuste manual durante movimentação |
| Saldo divergente nos 2 grupos de CA duplicado | sync × reverse, C6, C5 | Bloqueio L1, antes da migration |
| Fila offline reenviada depois do corte | C2 | Passos 1, 2 e 6, mais consulta 2.7.2 |
| Formulário antigo usado com internet | C1 (`main`) | Passo 5 (no ramo, com internet já abre o fluxo novo) |
| Baixa por desligamento sem vínculo | C7 (`main`) | Passo 5 |
| Conferência durante movimentação | S3 | Passo 9; até lá, conferência só com a movimentação parada |
