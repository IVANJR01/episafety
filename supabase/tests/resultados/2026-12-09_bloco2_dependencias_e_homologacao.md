# Bloco 2 (C2) — dependências em produção e homologação local

## Consulta de dependências em PRODUÇÃO (somente leitura)

Executada em 09/12/2026 com `supabase/tests/bloco2_dependencias.sql`.
Prova de leitura: `pg_current_xact_id_if_assigned()` = NULL na mesma consulta
(o Postgres só atribui número de transação quando há escrita).

| Item | sst_inventario_riscos | sst_plano_acao | sst_documento_historico |
|---|---|---|---|
| Linhas | 0 | 0 | 0 |
| Linhas sem empresa | 0 | 0 | 0 |
| RLS ligado / forçado | sim / não | sim / não | sim / não |
| Políticas | 2, PUBLIC, `true` | 2, PUBLIC, `true` | 2, PUBLIC, `true` |
| GRANT anon e authenticated | tudo | tudo | tudo |
| Gatilhos | nenhum | nenhum | nenhum |
| Funções que citam | nenhuma | nenhuma | nenhuma |
| Views | nenhuma | nenhuma | nenhuma |
| Chaves estrangeiras | só `empresa_id → empresa_config` | idem | idem |
| Tarefas agendadas (5 no total) | nenhuma cita | nenhuma | nenhuma |
| Tempo real (realtime) | não publicada | não | não |
| Coluna `ges` | **não existe** (existe `ghe`) | **não existe** (existe `ghe`) | — |

Colunas obrigatórias sem padrão: `empresa_id` nas três; `documento_tipo`
(text) e `dados_json` (jsonb) no histórico.

## Homologação local

Não há ambiente de homologação no Supabase (nenhum branch), e as 3 tabelas
não estão nas migrations — um branch novo nem as teria. O teste rodou num
Postgres 16 descartável dentro do ambiente de desenvolvimento, com a mesma
estrutura de produção (`supabase/tests/homologacao/bloco2_ambiente.sql`) e
só dados fictícios. O banco foi apagado no fim.

| Cenário | anon | sem empresa | ativo | inativo | outra empresa | service_role |
|---|---|---|---|---|---|---|
| Antes | lê outra empresa, inclui | lê outra, inclui | lê outra, inclui | lê outra, inclui | lê 1, altera 1, apaga 1, inclui | lê tudo |
| Depois do Bloco 2 | lê 0, inclusão negada | lê 0, inclusão negada | só a própria empresa, inclui | só a própria (M1) | lê 0, altera 0, apaga 0, inclusão negada | lê tudo |
| Depois do rollback | igual ao "antes" | | | | | |

- Segunda aplicação do Bloco 2: barrada pela trava, nada alterado.
- Falha proposital no meio do teste (divisão por zero): nenhuma linha ficou.
- Contagem das 3 tabelas antes e depois de cada execução: 0 / 0 / 0.
