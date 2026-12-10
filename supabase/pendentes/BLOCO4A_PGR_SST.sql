-- =============================================================================
-- BLOCO 4A — Usuário principal limitado à própria árvore de empresas (A3)
--   Grupo: PGR (inventário, ações, documentos, revisões, assinaturas) e matriz de risco
-- =============================================================================
--
-- ⚠️  AGUARDANDO APROVAÇÃO. NÃO APLICAR antes do OK do responsável.
--
-- Gerado por supabase/tests/bloco4/gerar_bloco4.py a partir de
-- supabase/tests/bloco4/politicas_afetadas.txt (lido em produção em 09/12/2026).
--
-- Altera 57 políticas em 22 tabelas. Nada é criado nem apagado.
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
-- Desfazer: supabase/pendentes/BLOCO4A_ROLLBACK.sql
-- =============================================================================

BEGIN;

-- 1. Trava: o grupo inteiro (estas e as demais políticas das mesmas tabelas)
--    precisa estar exatamente como na auditoria; senão para sem alterar nada.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('pgr_acao_eficacia', 'pgr_acao_evidencias', 'pgr_acao_historico', 'pgr_acao_marcos', 'pgr_acao_riscos', 'pgr_acoes', 'pgr_aprovacoes', 'pgr_assinaturas', 'pgr_avaliacao_medicoes', 'pgr_cenario_riscos', 'pgr_cenarios_emergencia', 'pgr_documentos', 'pgr_gatilhos_revisao', 'pgr_inventario_itens', 'pgr_levantamento_preliminar', 'pgr_pdf_versoes', 'pgr_perigos_catalogo', 'pgr_responsaveis', 'pgr_revisoes', 'pgr_risco_controles', 'pgr_textos', 'sst_matriz_metodos');
  IF _n <> 57 THEN
    RAISE EXCEPTION 'Tabelas do grupo 4A têm % políticas (esperado 57). Nada foi alterado.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('pgr_acao_eficacia', 'pgr_acao_evidencias', 'pgr_acao_historico', 'pgr_acao_marcos', 'pgr_acao_riscos', 'pgr_acoes', 'pgr_aprovacoes', 'pgr_assinaturas', 'pgr_avaliacao_medicoes', 'pgr_cenario_riscos', 'pgr_cenarios_emergencia', 'pgr_documentos', 'pgr_gatilhos_revisao', 'pgr_inventario_itens', 'pgr_levantamento_preliminar', 'pgr_pdf_versoes', 'pgr_perigos_catalogo', 'pgr_responsaveis', 'pgr_revisoes', 'pgr_risco_controles', 'pgr_textos', 'sst_matriz_metodos')) IS DISTINCT FROM 'd00e2fedb3805e5eaadf434019a17a8d' THEN
    RAISE EXCEPTION 'Políticas do grupo 4A mudaram desde a auditoria. Nada foi alterado.';
  END IF;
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
    RAISE EXCEPTION 'Trava 4A: % de 57 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
  PERFORM set_config('b4a.fora', (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('pgr_acao_eficacia', 'pgr_acao_evidencias', 'pgr_acao_historico', 'pgr_acao_marcos', 'pgr_acao_riscos', 'pgr_acoes', 'pgr_aprovacoes', 'pgr_assinaturas', 'pgr_avaliacao_medicoes', 'pgr_cenario_riscos', 'pgr_cenarios_emergencia', 'pgr_documentos', 'pgr_gatilhos_revisao', 'pgr_inventario_itens', 'pgr_levantamento_preliminar', 'pgr_pdf_versoes', 'pgr_perigos_catalogo', 'pgr_responsaveis', 'pgr_revisoes', 'pgr_risco_controles', 'pgr_textos', 'sst_matriz_metodos'))), true);
  PERFORM set_config('b4a.grants', (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')), true);
  PERFORM set_config('b4a.funcoes', (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace), true);
  PERFORM set_config('b4a.opcoes', (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')), true);
END $$;

-- 2. A mudança (texto novo de cada política).
ALTER POLICY "pgr_acao_eficacia_all" ON public.pgr_acao_eficacia
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_evid_delete_tenant" ON public.pgr_acao_evidencias
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_evid_insert_tenant" ON public.pgr_acao_evidencias
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_evid_select_tenant" ON public.pgr_acao_evidencias
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_evid_update_tenant" ON public.pgr_acao_evidencias
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_hist_insert" ON public.pgr_acao_historico
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_hist_select" ON public.pgr_acao_historico
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_marcos_all" ON public.pgr_acao_marcos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_riscos_all" ON public.pgr_acao_riscos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_delete" ON public.pgr_acoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_insert" ON public.pgr_acoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_select" ON public.pgr_acoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_acao_update" ON public.pgr_acoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_aprovacoes_all" ON public.pgr_aprovacoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ass_insert" ON public.pgr_assinaturas
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ass_select" ON public.pgr_assinaturas
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_med_delete" ON public.pgr_avaliacao_medicoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_med_insert" ON public.pgr_avaliacao_medicoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_med_select" ON public.pgr_avaliacao_medicoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_med_update" ON public.pgr_avaliacao_medicoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_cenario_riscos_all" ON public.pgr_cenario_riscos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_cenarios_emergencia_all" ON public.pgr_cenarios_emergencia
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_doc_delete" ON public.pgr_documentos
  USING ((is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "pgr_doc_insert" ON public.pgr_documentos
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_doc_select" ON public.pgr_documentos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_doc_update" ON public.pgr_documentos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_gatilhos_revisao_all" ON public.pgr_gatilhos_revisao
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_inv_delete" ON public.pgr_inventario_itens
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_inv_insert" ON public.pgr_inventario_itens
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_inv_select" ON public.pgr_inventario_itens
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_inv_update" ON public.pgr_inventario_itens
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_lev_delete" ON public.pgr_levantamento_preliminar
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_lev_insert" ON public.pgr_levantamento_preliminar
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_lev_select" ON public.pgr_levantamento_preliminar
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_lev_update" ON public.pgr_levantamento_preliminar
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_pdfv_insert" ON public.pgr_pdf_versoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_pdfv_select" ON public.pgr_pdf_versoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_perigos_delete" ON public.pgr_perigos_catalogo
  USING (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "pgr_perigos_insert" ON public.pgr_perigos_catalogo
  WITH CHECK (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "pgr_perigos_select" ON public.pgr_perigos_catalogo
  USING (((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_perigos_update" ON public.pgr_perigos_catalogo
  USING (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "pgr_resp_delete" ON public.pgr_responsaveis
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_resp_insert" ON public.pgr_responsaveis
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_resp_select" ON public.pgr_responsaveis
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_resp_update" ON public.pgr_responsaveis
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_rev_insert" ON public.pgr_revisoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_rev_select" ON public.pgr_revisoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ctrl_delete" ON public.pgr_risco_controles
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ctrl_insert" ON public.pgr_risco_controles
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ctrl_select" ON public.pgr_risco_controles
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_ctrl_update" ON public.pgr_risco_controles
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_textos delete" ON public.pgr_textos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_textos insert" ON public.pgr_textos
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_textos select" ON public.pgr_textos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pgr_textos update" ON public.pgr_textos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "sst_matriz_metodo_select" ON public.sst_matriz_metodos
  USING (((empresa_id IS NULL) OR is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "sst_matriz_metodo_write" ON public.sst_matriz_metodos
  USING (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))))
  WITH CHECK (((empresa_id IS NOT NULL) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))));

-- 3. Confere tudo antes de gravar. Qualquer diferença desfaz a etapa inteira.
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
    RAISE EXCEPTION 'Conferência 4A: % de 57 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public' AND tablename IN ('pgr_acao_eficacia', 'pgr_acao_evidencias', 'pgr_acao_historico', 'pgr_acao_marcos', 'pgr_acao_riscos', 'pgr_acoes', 'pgr_aprovacoes', 'pgr_assinaturas', 'pgr_avaliacao_medicoes', 'pgr_cenario_riscos', 'pgr_cenarios_emergencia', 'pgr_documentos', 'pgr_gatilhos_revisao', 'pgr_inventario_itens', 'pgr_levantamento_preliminar', 'pgr_pdf_versoes', 'pgr_perigos_catalogo', 'pgr_responsaveis', 'pgr_revisoes', 'pgr_risco_controles', 'pgr_textos', 'sst_matriz_metodos')
     AND regexp_replace(coalesce(qual,'')||' '||coalesce(with_check,''),
                        'is_principal\(auth\.uid\(\)\) AND is_in_user_company_tree\(auth\.uid\(\), empresa_id\)', '', 'g')
         ~ 'is_principal';
  IF _n > 0 THEN
    RAISE EXCEPTION 'Ainda há % política(s) do grupo 4A com principal sem limite de empresa. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('pgr_acao_eficacia', 'pgr_acao_evidencias', 'pgr_acao_historico', 'pgr_acao_marcos', 'pgr_acao_riscos', 'pgr_acoes', 'pgr_aprovacoes', 'pgr_assinaturas', 'pgr_avaliacao_medicoes', 'pgr_cenario_riscos', 'pgr_cenarios_emergencia', 'pgr_documentos', 'pgr_gatilhos_revisao', 'pgr_inventario_itens', 'pgr_levantamento_preliminar', 'pgr_pdf_versoes', 'pgr_perigos_catalogo', 'pgr_responsaveis', 'pgr_revisoes', 'pgr_risco_controles', 'pgr_textos', 'sst_matriz_metodos');
  IF _n <> 57 THEN RAISE EXCEPTION 'Número de políticas do grupo mudou. Tudo desfeito.'; END IF;
  IF current_setting('b4a.fora', true) IS DISTINCT FROM (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('pgr_acao_eficacia', 'pgr_acao_evidencias', 'pgr_acao_historico', 'pgr_acao_marcos', 'pgr_acao_riscos', 'pgr_acoes', 'pgr_aprovacoes', 'pgr_assinaturas', 'pgr_avaliacao_medicoes', 'pgr_cenario_riscos', 'pgr_cenarios_emergencia', 'pgr_documentos', 'pgr_gatilhos_revisao', 'pgr_inventario_itens', 'pgr_levantamento_preliminar', 'pgr_pdf_versoes', 'pgr_perigos_catalogo', 'pgr_responsaveis', 'pgr_revisoes', 'pgr_risco_controles', 'pgr_textos', 'sst_matriz_metodos'))) THEN
    RAISE EXCEPTION 'Política fora do grupo 4A mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4a.grants', true) IS DISTINCT FROM (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')) THEN
    RAISE EXCEPTION 'GRANT mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4a.funcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) THEN
    RAISE EXCEPTION 'Função ou permissão de função mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4a.opcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')) THEN
    RAISE EXCEPTION 'Opção/RLS de tabela mudou. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
