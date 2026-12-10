-- =============================================================================
-- DESFAZ o BLOCO 4C — devolve as 20 políticas ao texto de 09/12/2026.
-- ⚠️  Reabre a falha A3 neste grupo (principal volta a ver todas as empresas).
--     Só usar em emergência e com autorização.
-- =============================================================================

BEGIN;

-- Trava: só desfaz se o grupo estiver exatamente como o Bloco deixou.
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
    RAISE EXCEPTION 'Rollback 4C: % de 20 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
END $$;

ALTER POLICY "os_sst_delete" ON public.ordens_servico_sst
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid())));
ALTER POLICY "os_sst_insert" ON public.ordens_servico_sst
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_select" ON public.ordens_servico_sst
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_update" ON public.ordens_servico_sst
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_ass_all" ON public.ordens_servico_sst_assinaturas
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_pdf_insert" ON public.ordens_servico_sst_pdf_versoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "os_sst_pdf_select" ON public.ordens_servico_sst_pdf_versoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_assin_insert" ON public.ppp_assinaturas
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_assin_select" ON public.ppp_assinaturas
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_doc_mut" ON public.ppp_documentos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_doc_select" ON public.ppp_documentos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_exa_all" ON public.ppp_exames_referenciados
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_exp_all" ON public.ppp_exposicoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_pdfv_insert" ON public.ppp_pdf_versoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_pdfv_select" ON public.ppp_pdf_versoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_per_all" ON public.ppp_periodos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_rta_all" ON public.ppp_responsaveis_ambientais
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_rtm_all" ON public.ppp_responsaveis_medicos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_rev_insert" ON public.ppp_revisoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ppp_rev_select" ON public.ppp_revisoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));

DO $$
DECLARE _n int;
BEGIN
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
    RAISE EXCEPTION 'Rollback 4C (conferência): % de 20 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ordens_servico_sst', 'ordens_servico_sst_assinaturas', 'ordens_servico_sst_pdf_versoes', 'ppp_assinaturas', 'ppp_documentos', 'ppp_exames_referenciados', 'ppp_exposicoes', 'ppp_pdf_versoes', 'ppp_periodos', 'ppp_responsaveis_ambientais', 'ppp_responsaveis_medicos', 'ppp_revisoes')) IS DISTINCT FROM '49221cb36787201c5ae2979920ccfe69' THEN
    RAISE EXCEPTION 'Rollback não reproduziu a assinatura original do grupo. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
