-- =============================================================================
-- BLOCO 3 (A1 — Extintores) — AUDITORIA SOMENTE DE LEITURA
-- =============================================================================
-- Não grava nada. A última coluna (prova_leitura) usa
-- pg_current_xact_id_if_assigned(): fica NULL quando a transação não fez
-- nenhuma escrita. Não devolve nomes de empresas nem de pessoas.
-- =============================================================================
WITH t4 AS (
  SELECT unnest(ARRAY['extintores','extintor_inspecoes','extintor_manutencoes',
                      'extintores_cadastros_apoio']) AS tabela
)
SELECT jsonb_build_object(
  -- 1. Tabelas: RLS e quantidade de linhas
  'tabelas', (SELECT jsonb_object_agg(c.relname, jsonb_build_object(
                 'rls', c.relrowsecurity, 'rls_forcado', c.relforcerowsecurity))
                FROM pg_class c JOIN t4 ON t4.tabela = c.relname
               WHERE c.relnamespace = 'public'::regnamespace),
  'linhas', jsonb_build_object(
     'extintores',           (SELECT count(*) FROM public.extintores),
     'inspecoes',            (SELECT count(*) FROM public.extintor_inspecoes),
     'manutencoes',          (SELECT count(*) FROM public.extintor_manutencoes),
     'cadastros_apoio',      (SELECT count(*) FROM public.extintores_cadastros_apoio),
     'empresas_distintas',   (SELECT count(DISTINCT empresa_id) FROM public.extintores),
     'empresa_id_nulo',      (SELECT count(*) FROM public.extintores WHERE empresa_id IS NULL)
                           + (SELECT count(*) FROM public.extintor_inspecoes WHERE empresa_id IS NULL)
                           + (SELECT count(*) FROM public.extintor_manutencoes WHERE empresa_id IS NULL)
                           + (SELECT count(*) FROM public.extintores_cadastros_apoio WHERE empresa_id IS NULL),
     'inspecao_com_extintor_de_outra_empresa',
        (SELECT count(*) FROM public.extintor_inspecoes i JOIN public.extintores e ON e.id = i.extintor_id
          WHERE e.empresa_id <> i.empresa_id),
     'manutencao_com_extintor_de_outra_empresa',
        (SELECT count(*) FROM public.extintor_manutencoes m JOIN public.extintores e ON e.id = m.extintor_id
          WHERE e.empresa_id <> m.empresa_id)),
  -- 2. Políticas das 4 tabelas
  'politicas', (SELECT jsonb_agg(jsonb_build_object('tabela', tablename, 'politica', policyname,
                  'cmd', cmd, 'papeis', roles, 'using', qual, 'check', with_check)
                  ORDER BY tablename, policyname)
                  FROM pg_policies WHERE schemaname = 'public' AND tablename IN (SELECT tabela FROM t4)),
  -- 3. Permissões (GRANT) nas 4 tabelas e na view
  'grants', (SELECT jsonb_object_agg(k, v) FROM (
               SELECT table_name || ':' || grantee AS k,
                      string_agg(privilege_type, ',' ORDER BY privilege_type) AS v
                 FROM information_schema.role_table_grants
                WHERE table_schema = 'public'
                  AND table_name IN (SELECT tabela FROM t4 UNION ALL SELECT 'vw_extintores_situacao')
                  AND grantee IN ('anon','authenticated','service_role')
                GROUP BY 1) g),
  -- 4. View: dono e opções (sem security_invoker ela ignora o RLS)
  'view', (SELECT jsonb_build_object('dono', pg_get_userbyid(relowner), 'opcoes', reloptions)
             FROM pg_class WHERE oid = 'public.vw_extintores_situacao'::regclass),
  -- 5. Gatilhos e funções ligadas
  'gatilhos', (SELECT jsonb_agg(jsonb_build_object('tabela', c.relname, 'gatilho', tg.tgname,
                 'funcao', p.proname, 'security_definer', p.prosecdef) ORDER BY c.relname, tg.tgname)
                 FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                 JOIN pg_proc p ON p.oid = tg.tgfoid
                WHERE NOT tg.tgisinternal AND c.relname IN (SELECT tabela FROM t4)),
  'funcoes_ext', (SELECT jsonb_agg(jsonb_build_object('funcao', p.oid::regprocedure::text,
                    'security_definer', p.prosecdef,
                    'anon_executa', has_function_privilege('anon', p.oid, 'EXECUTE'),
                    'authenticated_executa', has_function_privilege('authenticated', p.oid, 'EXECUTE'))
                    ORDER BY p.proname)
                    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                     AND (p.proname LIKE 'ext%' OR p.proname LIKE 'extintor%')),
  -- 6. Outras dependências
  'fks_que_apontam_para_extintores', (SELECT jsonb_agg(conrelid::regclass::text ORDER BY 1)
                    FROM pg_constraint WHERE contype = 'f'
                     AND confrelid IN ('public.extintores'::regclass)),
  'views_que_usam', (SELECT jsonb_agg(DISTINCT v.relname) FROM pg_depend d
                       JOIN pg_rewrite r ON r.oid = d.objid JOIN pg_class v ON v.oid = r.ev_class
                      WHERE d.refobjid IN (SELECT ('public.'||tabela)::regclass FROM t4)
                        AND v.relname NOT IN (SELECT tabela FROM t4)),
  'publicacao_realtime', (SELECT count(*) FROM pg_publication_tables
                           WHERE tablename IN (SELECT tabela FROM t4)),
  'buckets_extint', (SELECT count(*) FROM storage.buckets WHERE id ILIKE '%extint%'),
  -- 7. Usuários: quem ganharia ou perderia acesso
  'usuarios_ativos_com_login', (SELECT count(*) FROM public.usuarios_liberados ul
                                  JOIN auth.users u ON lower(u.email) = lower(ul.email)
                                 WHERE ul.ativo),
  'empresa_ativa_nao_autorizada', (SELECT count(*) FROM public.user_active_empresa a
                                    WHERE NOT public.is_empresa_authorized(a.user_id, a.empresa_id)),
  'usuarios_por_empresa_dos_extintores', (SELECT jsonb_agg(jsonb_build_object(
                    'empresa', left(x.empresa_id::text, 8) || '…',
                    'usuarios_autorizados', (SELECT count(*) FROM auth.users u
                                              WHERE public.is_empresa_authorized(u.id, x.empresa_id))))
                    FROM (SELECT DISTINCT empresa_id FROM public.extintores) x),
  -- 8. Assinaturas (para comparar antes/depois)
  'hash_outras_politicas', (SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                    array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                    E'\n' ORDER BY schemaname, tablename, policyname))
                    FROM pg_policies WHERE schemaname IN ('public','storage')
                     AND NOT (schemaname = 'public' AND tablename IN (SELECT tabela FROM t4))),
  'total_politicas', (SELECT count(*) FROM pg_policies WHERE schemaname IN ('public','storage')),
  'hash_grants', (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type,
                    E'\n' ORDER BY table_schema, table_name, grantee, privilege_type))
                    FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')),
  'hash_acl_funcoes', (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,''),
                    E'\n' ORDER BY p.oid::regprocedure::text))
                    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'prova_leitura', pg_current_xact_id_if_assigned()
) AS auditoria;
