# Bloco 2 (C2) — resultado da aplicação em produção

Aplicado em 09/12/2026 às 23:21 UTC, com aprovação expressa do responsável.
Migration registrada no banco: `20261209232135 bloco2_sst_express_politicas`.
Arquivo: `supabase/migrations/20261209232135_bloco2_sst_express_politicas.sql`
(mesmo texto revisado e homologado, com as travas; enviado entre BEGIN e
COMMIT). Desfazer: `supabase/rollback/20261209232135_bloco2_sst_express_politicas.sql`
— **não executado**.

Todas as travas iniciais passaram; nenhuma foi contornada. Não houve teste
de escrita em produção. O campo `ges` não foi mexido.

## As 6 políticas

| Tabela | Política | Comando | Antes | Depois |
|---|---|---|---|---|
| sst_inventario_riscos | Usuários podem editar inventário | ALL | public, `true` | authenticated, `is_active_empresa(auth.uid(), empresa_id)` |
| sst_inventario_riscos | Usuários podem ver inventário | SELECT | public, `true` | authenticated, `is_active_empresa(auth.uid(), empresa_id)` |
| sst_plano_acao | Usuários podem editar plano | ALL | public, `true` | authenticated, `is_active_empresa(auth.uid(), empresa_id)` |
| sst_plano_acao | Usuários podem ver plano | SELECT | public, `true` | authenticated, `is_active_empresa(auth.uid(), empresa_id)` |
| sst_documento_historico | Usuários podem editar historico | ALL | public, `true` | authenticated, `is_active_empresa(auth.uid(), empresa_id)` |
| sst_documento_historico | Usuários podem ver historico | SELECT | public, `true` | authenticated, `is_active_empresa(auth.uid(), empresa_id)` |

WITH CHECK: nenhum antes e depois (nas políticas ALL o Postgres aplica o
USING também às linhas gravadas — comprovado na homologação).

## Assinaturas (mesma fórmula antes e depois)

| Item | Antes | Depois |
|---|---|---|
| Demais políticas (public + storage, fora das 3 tabelas) | `700b27f34c83fe3da104e2ee8f32b5db` | `700b27f34c83fe3da104e2ee8f32b5db` |
| Total de políticas | 699 | 699 |
| Permissões de tabela (GRANT, public + storage) | `034a40cdf2119285735a9b2eae116119` | `034a40cdf2119285735a9b2eae116119` |
| Permissões de funções (public) | `8aab8a638140cfb68ef3d5e8f258677b` | `8aab8a638140cfb68ef3d5e8f258677b` |
| Linhas nas 3 tabelas | 0 / 0 / 0 | 0 / 0 / 0 |

GRANTs das 3 tabelas (inalterados): anon, authenticated, postgres e
service_role com DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE,
UPDATE — o que barra o visitante agora é a RLS (nenhuma política para ele).

## Verificações depois (somente leitura; `pg_current_xact_id_if_assigned` = NULL)

| Verificação | Resultado |
|---|---|
| Políticas das 3 tabelas que valem para visitante (public/anon) | **0** |
| RLS ligado nas 3 tabelas | sim |
| anon / authenticated ignoram RLS? | não / não |
| `is_active_empresa(sem login, empresa de teste)` | false |
| `is_active_empresa(logado sem empresa, empresa de teste)` | false |
| `is_active_empresa(usuário de teste ativo, empresa de teste)` | **true** |
| Mesmo usuário em qualquer das outras 13 empresas | **0 de 13** |
| service_role ignora RLS (`rolbypassrls`) | **true** — continua com acesso total |
| Catálogo R2 (política `true` em tabela de empresa) | 14 → 8 (+1 permitido: aso_verificacao); saíram as 3 tabelas |
| Catálogo R3 (visitante em dado de empresa) | 9 → 3 (só extintores, Bloco 3) |

Como as 3 tabelas estão vazias, contar linhas por perfil em produção não
provaria nada; a prova é o catálogo acima mais a homologação local
(`2026-12-09_bloco2_homologacao_log.txt`), onde a mesma migration foi
testada com linhas fictícias.
