-- PENDÊNCIA 4 — QUEM USA has_permission. SOMENTE LEITURA, SÓ CATÁLOGO.
-- Não lê nenhuma tabela de dados. Devolve nomes de objetos, papéis e propriedades.
SELECT 'A_assinatura' AS bloco,
       p.oid::regprocedure::text AS objeto,
       'security_definer=' || p.prosecdef || '; volatilidade=' || p.provolatile::text ||
       '; config=' || coalesce(array_to_string(p.proconfig, ','), '-') ||
       '; dono=' || pg_get_userbyid(p.proowner) ||
       '; acl=' || coalesce(p.proacl::text, '(padrão: PUBLIC)') ||
       '; md5=' || md5(p.prosrc) AS detalhe
  FROM pg_proc p
 WHERE p.proname = 'has_permission'
UNION ALL
SELECT 'B_politica',
       pol.schemaname || '.' || pol.tablename || ' / ' || pol.policyname,
       'cmd=' || pol.cmd || '; papeis=' || array_to_string(pol.roles, ',') ||
       '; permissiva=' || pol.permissive
  FROM pg_policies pol
 WHERE coalesce(pol.qual, '') ILIKE '%has_permission%'
    OR coalesce(pol.with_check, '') ILIKE '%has_permission%'
UNION ALL
SELECT 'C_funcao_que_chama',
       p.oid::regprocedure::text,
       'security_definer=' || p.prosecdef ||
       '; acl=' || coalesce(p.proacl::text, '(padrão: PUBLIC)')
  FROM pg_proc p
 WHERE p.prosrc ILIKE '%has_permission%'
   AND p.proname <> 'has_permission'
UNION ALL
SELECT 'D_visao',
       v.schemaname || '.' || v.viewname,
       'dono=' || v.viewowner
  FROM pg_views v
 WHERE v.definition ILIKE '%has_permission%'
ORDER BY 1, 2;
