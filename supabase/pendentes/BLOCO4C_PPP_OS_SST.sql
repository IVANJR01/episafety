-- =============================================================================
-- BLOCO 4C — Usuário principal limitado à própria árvore de empresas (A3)
--   Grupo: PPP e Ordens de Serviço de SST
-- =============================================================================
--
-- ⚠️  AGUARDANDO APROVAÇÃO. NÃO APLICAR antes do OK do responsável.
--
-- Gerado por supabase/tests/bloco4/gerar_bloco4.py a partir de
-- supabase/tests/bloco4/politicas_afetadas.txt (lido em produção em 09/12/2026).
--
-- Altera 20 políticas em 12 tabelas. Nada é criado nem apagado.
-- Troca, em cada política, o "OR is_principal(auth.uid())" solto, que libera
-- TODAS as empresas para qualquer usuário principal, por:
--   * P1/P3/P4/especiais: o termo sai. O mesmo usuário continua passando pelo
--     termo que já existe, is_in_user_company_tree(auth.uid(), empresa_id),
--     que cobre a empresa dele e as filiais.
--   * P2 (apagar/escrever só para principal): vira
--     (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)).
--   * Catálogos globais sem empresa_id (CAT) e cursos globais: só super admin
--     escreve. A leitura continua como está.
-- Super admin e service_role não mudam.
-- Desfazer: supabase/pendentes/BLOCO4C_ROLLBACK.sql
-- =============================================================================

BEGIN;

-- 1. Trava: o grupo inteiro (estas e as demais políticas das mesmas tabelas)
--    precisa estar exatamente como na auditoria; senão para sem alterar nada.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ordens_servico_sst', 'ordens_servico_sst_assinaturas', 'ordens_servico_sst_pdf_versoes', 'ppp_assinaturas', 'ppp_documentos', 'ppp_exames_referenciados', 'ppp_exposicoes', 'ppp_pdf_versoes', 'ppp_periodos', 'ppp_responsaveis_ambientais', 'ppp_responsaveis_medicos', 'ppp_revisoes');
  IF _n <> 20 THEN
    RAISE EXCEPTION 'Tabelas do grupo 4C têm % políticas (esperado 20). Nada foi alterado.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ordens_servico_sst', 'ordens_servico_sst_assinaturas', 'ordens_servico_sst_pdf_versoes', 'ppp_assinaturas', 'ppp_documentos', 'ppp_exames_referenciados', 'ppp_exposicoes', 'ppp_pdf_versoes', 'ppp_periodos', 'ppp_responsaveis_ambientais', 'ppp_responsaveis_medicos', 'ppp_revisoes')) IS DISTINCT FROM '49221cb36787201c5ae2979920ccfe69' THEN
    RAISE EXCEPTION 'Políticas do grupo 4C mudaram desde a auditoria. Nada foi alterado.';
  END IF;
  SELECT count(*) INTO _n FROM (VALUES
    ('ordens_servico_sst', 'os_sst_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))', NULL),
    ('ordens_servico_sst', 'os_sst_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ordens_servico_sst', 'os_sst_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ordens_servico_sst', 'os_sst_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ordens_servico_sst_assinaturas', 'os_sst_ass_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ordens_servico_sst_pdf_versoes', 'os_sst_pdf_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ordens_servico_sst_pdf_versoes', 'os_sst_pdf_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ppp_assinaturas', 'ppp_assin_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_assinaturas', 'ppp_assin_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ppp_documentos', 'ppp_doc_mut', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_documentos', 'ppp_doc_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ppp_exames_referenciados', 'ppp_exa_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_exposicoes', 'ppp_exp_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_pdf_versoes', 'ppp_pdfv_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_pdf_versoes', 'ppp_pdfv_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ppp_periodos', 'ppp_per_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_responsaveis_ambientais', 'ppp_rta_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_responsaveis_medicos', 'ppp_rtm_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_revisoes', 'ppp_rev_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_revisoes', 'ppp_rev_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL)
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 20 THEN
    RAISE EXCEPTION 'Trava 4C: % de 20 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
  PERFORM set_config('b4c.fora', (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('ordens_servico_sst', 'ordens_servico_sst_assinaturas', 'ordens_servico_sst_pdf_versoes', 'ppp_assinaturas', 'ppp_documentos', 'ppp_exames_referenciados', 'ppp_exposicoes', 'ppp_pdf_versoes', 'ppp_periodos', 'ppp_responsaveis_ambientais', 'ppp_responsaveis_medicos', 'ppp_revisoes'))), true);
  PERFORM set_config('b4c.grants', (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')), true);
  PERFORM set_config('b4c.funcoes', (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace), true);
  PERFORM set_config('b4c.opcoes', (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')), true);
END $$;

-- 2. A mudança (texto novo de cada política).
ALTER POLICY "os_sst_delete" ON public.ordens_servico_sst
  USING ((is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "os_sst_insert" ON public.ordens_servico_sst
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_select" ON public.ordens_servico_sst
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_update" ON public.ordens_servico_sst
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_ass_all" ON public.ordens_servico_sst_assinaturas
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_pdf_insert" ON public.ordens_servico_sst_pdf_versoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_pdf_select" ON public.ordens_servico_sst_pdf_versoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_assin_insert" ON public.ppp_assinaturas
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_assin_select" ON public.ppp_assinaturas
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_doc_mut" ON public.ppp_documentos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_doc_select" ON public.ppp_documentos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_exa_all" ON public.ppp_exames_referenciados
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_exp_all" ON public.ppp_exposicoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_pdfv_insert" ON public.ppp_pdf_versoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_pdfv_select" ON public.ppp_pdf_versoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_per_all" ON public.ppp_periodos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_rta_all" ON public.ppp_responsaveis_ambientais
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_rtm_all" ON public.ppp_responsaveis_medicos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_rev_insert" ON public.ppp_revisoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_rev_select" ON public.ppp_revisoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));

-- 3. Confere tudo antes de gravar. Qualquer diferença desfaz a etapa inteira.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM (VALUES
    ('ordens_servico_sst', 'os_sst_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)))', NULL),
    ('ordens_servico_sst', 'os_sst_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ordens_servico_sst', 'os_sst_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ordens_servico_sst', 'os_sst_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ordens_servico_sst_assinaturas', 'os_sst_ass_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ordens_servico_sst_pdf_versoes', 'os_sst_pdf_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ordens_servico_sst_pdf_versoes', 'os_sst_pdf_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ppp_assinaturas', 'ppp_assin_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_assinaturas', 'ppp_assin_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ppp_documentos', 'ppp_doc_mut', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_documentos', 'ppp_doc_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ppp_exames_referenciados', 'ppp_exa_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_exposicoes', 'ppp_exp_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_pdf_versoes', 'ppp_pdfv_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_pdf_versoes', 'ppp_pdfv_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ppp_periodos', 'ppp_per_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_responsaveis_ambientais', 'ppp_rta_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_responsaveis_medicos', 'ppp_rtm_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_revisoes', 'ppp_rev_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ppp_revisoes', 'ppp_rev_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL)
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 20 THEN
    RAISE EXCEPTION 'Conferência 4C: % de 20 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public' AND tablename IN ('ordens_servico_sst', 'ordens_servico_sst_assinaturas', 'ordens_servico_sst_pdf_versoes', 'ppp_assinaturas', 'ppp_documentos', 'ppp_exames_referenciados', 'ppp_exposicoes', 'ppp_pdf_versoes', 'ppp_periodos', 'ppp_responsaveis_ambientais', 'ppp_responsaveis_medicos', 'ppp_revisoes')
     AND regexp_replace(coalesce(qual,'')||' '||coalesce(with_check,''),
                        'is_principal\(auth\.uid\(\)\) AND is_in_user_company_tree\(auth\.uid\(\), empresa_id\)', '', 'g')
         ~ 'is_principal';
  IF _n > 0 THEN
    RAISE EXCEPTION 'Ainda há % política(s) do grupo 4C com principal sem limite de empresa. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ordens_servico_sst', 'ordens_servico_sst_assinaturas', 'ordens_servico_sst_pdf_versoes', 'ppp_assinaturas', 'ppp_documentos', 'ppp_exames_referenciados', 'ppp_exposicoes', 'ppp_pdf_versoes', 'ppp_periodos', 'ppp_responsaveis_ambientais', 'ppp_responsaveis_medicos', 'ppp_revisoes');
  IF _n <> 20 THEN RAISE EXCEPTION 'Número de políticas do grupo mudou. Tudo desfeito.'; END IF;
  IF current_setting('b4c.fora', true) IS DISTINCT FROM (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('ordens_servico_sst', 'ordens_servico_sst_assinaturas', 'ordens_servico_sst_pdf_versoes', 'ppp_assinaturas', 'ppp_documentos', 'ppp_exames_referenciados', 'ppp_exposicoes', 'ppp_pdf_versoes', 'ppp_periodos', 'ppp_responsaveis_ambientais', 'ppp_responsaveis_medicos', 'ppp_revisoes'))) THEN
    RAISE EXCEPTION 'Política fora do grupo 4C mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4c.grants', true) IS DISTINCT FROM (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')) THEN
    RAISE EXCEPTION 'GRANT mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4c.funcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) THEN
    RAISE EXCEPTION 'Função ou permissão de função mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4c.opcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')) THEN
    RAISE EXCEPTION 'Opção/RLS de tabela mudou. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
