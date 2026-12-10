-- =============================================================================
-- DESFAZ o BLOCO 4A — devolve as 57 políticas ao texto de 09/12/2026.
-- ⚠️  Reabre a falha A3 neste grupo (principal volta a ver todas as empresas).
--     Só usar em emergência e com autorização.
-- =============================================================================

BEGIN;

-- Trava: só desfaz se o grupo estiver exatamente como o Bloco deixou.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM (VALUES
    ('pgr_acao_eficacia', 'pgr_acao_eficacia_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acao_evidencias', 'pgr_evid_delete_tenant', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acao_evidencias', 'pgr_evid_insert_tenant', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acao_evidencias', 'pgr_evid_select_tenant', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acao_evidencias', 'pgr_evid_update_tenant', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acao_historico', 'pgr_acao_hist_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acao_historico', 'pgr_acao_hist_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acao_marcos', 'pgr_acao_marcos_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acao_riscos', 'pgr_acao_riscos_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acoes', 'pgr_acao_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acoes', 'pgr_acao_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acoes', 'pgr_acao_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acoes', 'pgr_acao_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_aprovacoes', 'pgr_aprovacoes_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_assinaturas', 'pgr_ass_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_assinaturas', 'pgr_ass_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_avaliacao_medicoes', 'pgr_med_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_avaliacao_medicoes', 'pgr_med_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_avaliacao_medicoes', 'pgr_med_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_avaliacao_medicoes', 'pgr_med_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_cenario_riscos', 'pgr_cenario_riscos_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_cenarios_emergencia', 'pgr_cenarios_emergencia_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_documentos', 'pgr_doc_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)))', NULL),
    ('pgr_documentos', 'pgr_doc_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_documentos', 'pgr_doc_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_documentos', 'pgr_doc_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_gatilhos_revisao', 'pgr_gatilhos_revisao_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_inventario_itens', 'pgr_inv_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_inventario_itens', 'pgr_inv_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_inventario_itens', 'pgr_inv_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_inventario_itens', 'pgr_inv_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_levantamento_preliminar', 'pgr_lev_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_levantamento_preliminar', 'pgr_lev_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_levantamento_preliminar', 'pgr_lev_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_levantamento_preliminar', 'pgr_lev_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_pdf_versoes', 'pgr_pdfv_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_pdf_versoes', 'pgr_pdfv_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_perigos_catalogo', 'pgr_perigos_delete', 'DELETE', '{authenticated}', '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))', NULL),
    ('pgr_perigos_catalogo', 'pgr_perigos_insert', 'INSERT', '{authenticated}', NULL, '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))'),
    ('pgr_perigos_catalogo', 'pgr_perigos_select', 'SELECT', '{authenticated}', '((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_perigos_catalogo', 'pgr_perigos_update', 'UPDATE', '{authenticated}', '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))', NULL),
    ('pgr_responsaveis', 'pgr_resp_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_responsaveis', 'pgr_resp_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_responsaveis', 'pgr_resp_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_responsaveis', 'pgr_resp_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_revisoes', 'pgr_rev_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_revisoes', 'pgr_rev_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_risco_controles', 'pgr_ctrl_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_risco_controles', 'pgr_ctrl_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_risco_controles', 'pgr_ctrl_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_risco_controles', 'pgr_ctrl_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_textos', 'pgr_textos delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_textos', 'pgr_textos insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_textos', 'pgr_textos select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_textos', 'pgr_textos update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('sst_matriz_metodos', 'sst_matriz_metodo_select', 'SELECT', '{authenticated}', '((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('sst_matriz_metodos', 'sst_matriz_metodo_write', 'ALL', '{authenticated}', '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))', '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))')
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 57 THEN
    RAISE EXCEPTION 'Rollback 4A: % de 57 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
END $$;

ALTER POLICY "pgr_acao_eficacia_all" ON public.pgr_acao_eficacia
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_evid_delete_tenant" ON public.pgr_acao_evidencias
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_evid_insert_tenant" ON public.pgr_acao_evidencias
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_evid_select_tenant" ON public.pgr_acao_evidencias
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_evid_update_tenant" ON public.pgr_acao_evidencias
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_hist_insert" ON public.pgr_acao_historico
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_hist_select" ON public.pgr_acao_historico
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_marcos_all" ON public.pgr_acao_marcos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_riscos_all" ON public.pgr_acao_riscos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_delete" ON public.pgr_acoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_insert" ON public.pgr_acoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_select" ON public.pgr_acoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_update" ON public.pgr_acoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_aprovacoes_all" ON public.pgr_aprovacoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ass_insert" ON public.pgr_assinaturas
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ass_select" ON public.pgr_assinaturas
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_med_delete" ON public.pgr_avaliacao_medicoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_med_insert" ON public.pgr_avaliacao_medicoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_med_select" ON public.pgr_avaliacao_medicoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_med_update" ON public.pgr_avaliacao_medicoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_cenario_riscos_all" ON public.pgr_cenario_riscos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_cenarios_emergencia_all" ON public.pgr_cenarios_emergencia
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_doc_delete" ON public.pgr_documentos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid())));
ALTER POLICY "pgr_doc_insert" ON public.pgr_documentos
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_doc_select" ON public.pgr_documentos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_doc_update" ON public.pgr_documentos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_gatilhos_revisao_all" ON public.pgr_gatilhos_revisao
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_inv_delete" ON public.pgr_inventario_itens
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_inv_insert" ON public.pgr_inventario_itens
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_inv_select" ON public.pgr_inventario_itens
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_inv_update" ON public.pgr_inventario_itens
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_lev_delete" ON public.pgr_levantamento_preliminar
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_lev_insert" ON public.pgr_levantamento_preliminar
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_lev_select" ON public.pgr_levantamento_preliminar
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_lev_update" ON public.pgr_levantamento_preliminar
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_pdfv_insert" ON public.pgr_pdf_versoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_pdfv_select" ON public.pgr_pdf_versoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_perigos_delete" ON public.pgr_perigos_catalogo
  USING (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "pgr_perigos_insert" ON public.pgr_perigos_catalogo
  WITH CHECK (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "pgr_perigos_select" ON public.pgr_perigos_catalogo
  USING (((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_perigos_update" ON public.pgr_perigos_catalogo
  USING (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "pgr_resp_delete" ON public.pgr_responsaveis
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_resp_insert" ON public.pgr_responsaveis
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_resp_select" ON public.pgr_responsaveis
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_resp_update" ON public.pgr_responsaveis
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_rev_insert" ON public.pgr_revisoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_rev_select" ON public.pgr_revisoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ctrl_delete" ON public.pgr_risco_controles
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ctrl_insert" ON public.pgr_risco_controles
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ctrl_select" ON public.pgr_risco_controles
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ctrl_update" ON public.pgr_risco_controles
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_textos delete" ON public.pgr_textos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_textos insert" ON public.pgr_textos
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_textos select" ON public.pgr_textos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_textos update" ON public.pgr_textos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "sst_matriz_metodo_select" ON public.sst_matriz_metodos
  USING (((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "sst_matriz_metodo_write" ON public.sst_matriz_metodos
  USING (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))))
  WITH CHECK (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))));

DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM (VALUES
    ('pgr_acao_eficacia', 'pgr_acao_eficacia_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acao_evidencias', 'pgr_evid_delete_tenant', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acao_evidencias', 'pgr_evid_insert_tenant', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acao_evidencias', 'pgr_evid_select_tenant', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acao_evidencias', 'pgr_evid_update_tenant', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acao_historico', 'pgr_acao_hist_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acao_historico', 'pgr_acao_hist_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acao_marcos', 'pgr_acao_marcos_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acao_riscos', 'pgr_acao_riscos_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acoes', 'pgr_acao_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acoes', 'pgr_acao_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_acoes', 'pgr_acao_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_acoes', 'pgr_acao_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_aprovacoes', 'pgr_aprovacoes_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_assinaturas', 'pgr_ass_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_assinaturas', 'pgr_ass_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_avaliacao_medicoes', 'pgr_med_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_avaliacao_medicoes', 'pgr_med_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_avaliacao_medicoes', 'pgr_med_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_avaliacao_medicoes', 'pgr_med_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_cenario_riscos', 'pgr_cenario_riscos_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_cenarios_emergencia', 'pgr_cenarios_emergencia_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_documentos', 'pgr_doc_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))', NULL),
    ('pgr_documentos', 'pgr_doc_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_documentos', 'pgr_doc_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_documentos', 'pgr_doc_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_gatilhos_revisao', 'pgr_gatilhos_revisao_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_inventario_itens', 'pgr_inv_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_inventario_itens', 'pgr_inv_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_inventario_itens', 'pgr_inv_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_inventario_itens', 'pgr_inv_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_levantamento_preliminar', 'pgr_lev_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_levantamento_preliminar', 'pgr_lev_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_levantamento_preliminar', 'pgr_lev_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_levantamento_preliminar', 'pgr_lev_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_pdf_versoes', 'pgr_pdfv_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_pdf_versoes', 'pgr_pdfv_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_perigos_catalogo', 'pgr_perigos_delete', 'DELETE', '{authenticated}', '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))', NULL),
    ('pgr_perigos_catalogo', 'pgr_perigos_insert', 'INSERT', '{authenticated}', NULL, '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))'),
    ('pgr_perigos_catalogo', 'pgr_perigos_select', 'SELECT', '{authenticated}', '((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_perigos_catalogo', 'pgr_perigos_update', 'UPDATE', '{authenticated}', '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))', NULL),
    ('pgr_responsaveis', 'pgr_resp_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_responsaveis', 'pgr_resp_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_responsaveis', 'pgr_resp_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_responsaveis', 'pgr_resp_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_revisoes', 'pgr_rev_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_revisoes', 'pgr_rev_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_risco_controles', 'pgr_ctrl_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_risco_controles', 'pgr_ctrl_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_risco_controles', 'pgr_ctrl_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_risco_controles', 'pgr_ctrl_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_textos', 'pgr_textos delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_textos', 'pgr_textos insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pgr_textos', 'pgr_textos select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pgr_textos', 'pgr_textos update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('sst_matriz_metodos', 'sst_matriz_metodo_select', 'SELECT', '{authenticated}', '((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('sst_matriz_metodos', 'sst_matriz_metodo_write', 'ALL', '{authenticated}', '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))', '((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))')
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 57 THEN
    RAISE EXCEPTION 'Rollback 4A (conferência): % de 57 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('pgr_acao_eficacia', 'pgr_acao_evidencias', 'pgr_acao_historico', 'pgr_acao_marcos', 'pgr_acao_riscos', 'pgr_acoes', 'pgr_aprovacoes', 'pgr_assinaturas', 'pgr_avaliacao_medicoes', 'pgr_cenario_riscos', 'pgr_cenarios_emergencia', 'pgr_documentos', 'pgr_gatilhos_revisao', 'pgr_inventario_itens', 'pgr_levantamento_preliminar', 'pgr_pdf_versoes', 'pgr_perigos_catalogo', 'pgr_responsaveis', 'pgr_revisoes', 'pgr_risco_controles', 'pgr_textos', 'sst_matriz_metodos')) IS DISTINCT FROM 'd00e2fedb3805e5eaadf434019a17a8d' THEN
    RAISE EXCEPTION 'Rollback não reproduziu a assinatura original do grupo. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
