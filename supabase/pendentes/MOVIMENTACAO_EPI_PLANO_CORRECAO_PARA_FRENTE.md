# Movimentação de EPI — plano de correção para frente (pendência 2)

**Situação:** proposta técnica aprovada com ajustes em 11/12/2026; esta
versão traz os ajustes A–D e a validação de concorrência da seção 5. Nada
aqui foi executado. Não autoriza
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

**Decisão a formalizar antes da implantação (D1).** Não contar com a janela
curta de rollback durante o uso normal. A validação acontece com a
**operação suspensa ou controlada**, e a tela só é liberada depois das
verificações. O responsável escolhe, por escrito, uma das duas opções:

| Opção | Como | O que se ganha | O que se perde |
|---|---|---|---|
| D1-a — Suspender a movimentação durante a validação (recomendada) | Janela combinada e avisada; ninguém registra entrega, devolução, substituição, desligamento, estorno, exclusão, ajuste de estoque do contrato nem conferência até o fim da validação. Os meios técnicos possíveis (aviso, modo manutenção na tela, permissão) estão no inventário da pendência 3 e cada um precisa de autorização própria. | O rollback continua possível até o fim da validação | Uma janela sem movimentação |
| D1-b — Aceitar a perda do rollback | Migration aplicada com uso normal | Nenhuma janela | O rollback deixa de existir na primeira gravação; daí em diante só correção para frente |

Em qualquer das duas, **o código novo da tela só é publicado depois** de a
validação da seção 6 terminar sem falha.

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
3. **Validação de concorrência (o relatório ainda vale?).** O relatório
   aprovado guarda um "retrato" (md5) de tudo o que ele usou: saldos das
   linhas de estoque envolvidas, vínculos (`entrega_origem_id`) e situação
   das entregas, e os ids dos registros de histórico daquele estoque. A
   migration de ajuste, logo no início:
   - trava as linhas envolvidas (`FOR UPDATE`, na ordem das travas:
     estoque da empresa → entregas → estoque do contrato);
   - recalcula o mesmo retrato;
   - se for diferente do aprovado, **para sem gravar** ("O relatório
     não vale mais. Nada foi gravado.") e exige novo diagnóstico e novo
     relatório.
   Isso complementa a condição `WHERE id = … AND estoque = …`, que só
   enxerga o saldo, e não vínculos ou histórico.
4. **Migration de ajuste**, em uma transação:
   - cada `UPDATE` identifica a linha pelo id **e** pelo valor atual esperado
     (`WHERE id = … AND estoque = …`). Se o valor mudou desde o relatório, a
     contagem de linhas não bate e tudo é desfeito;
   - confere que cada comando alterou exatamente 1 linha;
   - registra cada ajuste no histórico do contrato como **movimentação nova**
     (entrada ou saída de ajuste, com motivo "Ajuste de correção — <referência
     do relatório>"), sem apagar nem reescrever os registros antigos;
   - entradas que ficaram sem vínculo comprovado (regra da revisão 8) **não**
     são apagadas. Ficam para a marcação "não conciliada" (pendência 7).
5. **Cópia antes:** exportar as linhas que serão alteradas (só ids e valores
   numéricos), guardada fora do repositório.

## 6. Pré-condições e validações

### Antes de aplicar qualquer migration (a etapa ou uma correção)
- [ ] Autorização expressa e por escrito para aquela migration, com o SHA-256 do arquivo.
- [ ] Homologação local com 0 falhas, log com o mesmo SHA-256 da migration e do rollback.
- [ ] Contraprova mostrando que o defeito corrigido existia na versão anterior (para correções).
- [ ] Leitura de produção, somente leitura e autorizada, confirmando que as funções estão com os md5 esperados (a trava de entrada também confere, mas ver antes evita surpresa).
- [ ] Cópia de segurança com critérios verificáveis (tabela abaixo).
- [ ] Horário de pouco uso combinado; responsável disponível para decidir.
- [ ] Ordem: **migration → validação → código da tela**. O código novo nunca vai antes da migration.

#### Cópia de segurança — critérios verificáveis

| Critério | O que registrar | Quem |
|---|---|---|
| PITR existe no plano do projeto | Sim/não, com a tela ou documento do Supabase que comprova | Responsável indicado por escrito (B1) |
| Retenção | Quantos dias, e o **momento mais antigo recuperável** no dia da implantação | B1 |
| Como pedir a recuperação | Passo a passo (painel ou suporte), quem pode pedir, tempo estimado, e que a recuperação volta o **banco inteiro** para um instante (desfaz tudo o que veio depois, de todos os módulos) | B1 |
| Sem PITR adequado: cópia completa | `pg_dump` do banco inteiro (não só de algumas tabelas), feito por quem o responsável indicar (B2) | B2 |
| Onde fica a cópia | Local protegido, com **criptografia** e **lista de quem tem acesso**; nunca no repositório nem no chat (tem dados pessoais) | B2 |
| Restauração comprovada | Restaurar a cópia num banco descartável e conferir contagem de linhas e o "retrato" das tabelas da etapa; registrar o resultado (sem dados pessoais) | B2 |

Uma cópia de algumas tabelas **não** é garantia de recuperação integral: ela
serve, no máximo, para conferir valores numa correção de dados (seção 5).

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
2. **Retirar EXECUTE de `registrar_movimentacao_epi`** de `authenticated`.
   **Só depois de analisar todos os caminhos que gravam movimentação**
   (inventário da pendência 3): essa retirada para só o fluxo novo. A tela
   antiga (gravação direta em `entregas`, fila offline), as funções
   `devolver_entrega_epi`, `substituir_entrega_epi`, `estornar_devolucao_epi`
   e `baixar_epis_desligamento`, a exclusão de entregas, o ajuste manual de
   estoque do contrato e a conferência de estoque continuam funcionando. A
   escolha da contenção depende de qual caminho causou o problema. **Nenhuma
   troca de permissão fica autorizada de antemão**: cada uma é apresentada e
   aprovada na hora.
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
- o SHA-256 do arquivo a aplicar for diferente do aprovado;
- algum bloqueio de liberação da seção 10 continuar aberto.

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

## 10. Bloqueios de liberação e decisões do responsável

### Bloqueios (a migration não é aplicada enquanto estiverem abertos)

| # | Bloqueio | Situação |
|---|---|---|
| L1 | **Estoques com CA duplicado no contrato** (pendência 1-B: 2 grupos, 5 linhas). Em cada grupo, a baixa e a devolução usam uma linha e a exclusão/estorno usa outra, então o saldo pode divergir. Tratamento: diagnóstico, proposta de correção do cadastro e aprovação específica. **Nada é corrigido automaticamente** e não se escolhe qual EPI manter sem avaliar o cadastro. | Aberto |
| L2 | Decisão D1 (suspender a movimentação na validação ou aceitar a perda do rollback), por escrito | Aberto |
| L3 | Critérios de cópia de segurança (seção 6) cumpridos e registrados, com restauração comprovada | Aberto |
| L4 | Inventário dos caminhos antigos e proposta de transição (pendência 3) aprovados | Em elaboração |

### Decisões do responsável

1. D1 (seção 2).
2. Indicar B1 (PITR) e, se for preciso, B2 (cópia completa e teste de restauração).
3. Contenções da seção 7: cada uma aprovada na hora, depois da análise dos caminhos.
4. Tratamento dos 2 grupos com CA duplicado (L1), antes da migration.
