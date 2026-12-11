-- =============================================================================
-- CENÁRIO MISTO DE PRODUÇÃO (leitura 8.4, 11/12/2026) — só no Postgres local
-- descartável. Roda depois de ambiente_aso.sql, que parte do pior caso (anon
-- com EXECUTE em todas as auxiliares).
--
-- Deixa as permissões das 7 funções auxiliares com o MESMO texto lido em
-- produção (bloco G), inclusive a ordem dos itens:
--   * is_principal e is_super_admin: sem PUBLIC e sem anon;
--   * has_aso_full_access: sem PUBLIC, com anon;
--   * as outras quatro: PUBLIC e anon.
-- A ordem dos itens do ACL depende do histórico de GRANT/REVOKE. Para
-- reproduzir o texto exato, o ACL é gravado direto no catálogo. Isso só é
-- feito aqui, num banco de teste que é apagado no fim. NUNCA em produção.
-- Os privilégios de tabela (bloco H) e as políticas (blocos E e F) já são
-- os de produção no ambiente_aso.sql.
-- =============================================================================
UPDATE pg_catalog.pg_proc SET proacl = v.acl::aclitem[]
  FROM (VALUES
    ('public.get_active_empresa_id(uuid)',      '{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
    ('public.get_user_empresas(uuid)',          '{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
    ('public.has_aso_full_access(uuid)',        '{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
    ('public.is_active_empresa(uuid,uuid)',     '{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
    ('public.is_empresa_authorized(uuid,uuid)', '{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
    ('public.is_principal(uuid)',               '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
    ('public.is_super_admin(uuid)',             '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}')
  ) AS v(f, acl)
 WHERE pg_proc.oid = v.f::regprocedure;
