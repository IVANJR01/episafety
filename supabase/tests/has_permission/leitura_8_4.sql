-- PENDÊNCIA 4 — LEITURA 8.4 (PROPOSTA; só roda com autorização expressa, uma vez).
-- SOMENTE LEITURA, SÓ CATÁLOGO. Não lê nenhuma tabela de dados, não chama
-- has_permission nem outra função de negócio (has_table_privilege e
-- pg_get_expr são funções de catálogo do Postgres).
-- Serve para confirmar, antes de qualquer aplicação da revisão 2 da 8.2:
--   E. o texto (md5) e os papéis das duas políticas, que a correção confere;
--   F. as outras políticas das duas tabelas (as de escrita também estão sem "TO");
--   G. quem pode executar as funções auxiliares das políticas
--      (decide se anon hoje recebe "vazio" ou "erro");
--   H. se anon e authenticated têm SELECT nas tabelas de ASO;
--   I. funções de banco que citam aso_exames ou aso_riscos (e se são INVOKER);
--   J. visões e visões materializadas que citam as duas tabelas ou has_permission;
--   K. a versão do Postgres (o texto das políticas é gerado por ela).
SELECT 'E_politica_alvo' AS bloco,
       c.relname || ' / ' || p.polname AS objeto,
       'papeis=' || array_to_string(ARRAY(SELECT CASE WHEN r = 0 THEN 'public' ELSE r::regrole::text END
                                          FROM unnest(p.polroles) r ORDER BY 1), ',') ||
       '; cmd=' || p.polcmd::text || '; permissiva=' || p.polpermissive ||
       '; qual_md5=' || md5(replace(pg_get_expr(p.polqual, p.polrelid), 'public.', '')) ||
       '; with_check=' || coalesce(md5(pg_get_expr(p.polwithcheck, p.polrelid)), '-') ||
       '; rls=' || c.relrowsecurity || '; force_rls=' || c.relforcerowsecurity AS detalhe
  FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
 WHERE c.relnamespace = 'public'::regnamespace
   AND (c.relname, p.polname) IN (('aso_exames','aso_exames_select_v4'), ('aso_riscos','aso_riscos_select_v4'))
UNION ALL
SELECT 'F_politica_mesma_tabela',
       pol.tablename || ' / ' || pol.policyname,
       'cmd=' || pol.cmd || '; papeis=' || array_to_string(pol.roles, ',') || '; permissiva=' || pol.permissive
  FROM pg_policies pol
 WHERE pol.schemaname = 'public' AND pol.tablename IN ('aso_exames', 'aso_riscos')
UNION ALL
SELECT 'G_funcao_auxiliar',
       p.oid::regprocedure::text,
       'security_definer=' || p.prosecdef || '; acl=' || coalesce(p.proacl::text, '(padrão: PUBLIC)')
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('is_active_empresa', 'is_principal', 'has_aso_full_access', 'is_super_admin',
                     'get_active_empresa_id', 'is_empresa_authorized', 'get_user_empresas')
UNION ALL
SELECT 'H_privilegio_tabela',
       'public.' || t,
       'anon_select=' || has_table_privilege('anon', ('public.' || t)::regclass, 'SELECT') ||
       '; authenticated_select=' || has_table_privilege('authenticated', ('public.' || t)::regclass, 'SELECT')
  FROM unnest(ARRAY['aso_exames', 'aso_riscos', 'asos']) t
 WHERE to_regclass('public.' || t) IS NOT NULL
UNION ALL
SELECT 'I_funcao_cita_tabela',
       p.oid::regprocedure::text,
       'security_definer=' || p.prosecdef || '; acl=' || coalesce(p.proacl::text, '(padrão: PUBLIC)')
  FROM pg_proc p
 WHERE p.prosrc ~* '\maso_(exames|riscos)\M'
UNION ALL
SELECT 'J_visao', v.schemaname || '.' || v.viewname, 'dono=' || v.viewowner
  FROM pg_views v
 WHERE v.definition ~* '\maso_(exames|riscos)\M' OR v.definition ILIKE '%has_permission%'
UNION ALL
SELECT 'J_visao_materializada', m.schemaname || '.' || m.matviewname, 'dono=' || m.matviewowner
  FROM pg_matviews m
 WHERE m.definition ~* '\maso_(exames|riscos)\M' OR m.definition ILIKE '%has_permission%'
UNION ALL
SELECT 'K_versao', 'server_version', current_setting('server_version')
ORDER BY 1, 2;
