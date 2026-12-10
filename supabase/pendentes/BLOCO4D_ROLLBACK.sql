-- =============================================================================
-- DESFAZ o BLOCO 4D — devolve as 33 políticas ao texto de 09/12/2026.
-- ⚠️  Reabre a falha A3 neste grupo (principal volta a ver todas as empresas).
--     Só usar em emergência e com autorização.
-- =============================================================================

BEGIN;

-- Trava: só desfaz se o grupo estiver exatamente como o Bloco deixou.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM (VALUES
    ('cat_agentes_causadores', 'cat_age_admin_write', 'ALL', '{authenticated}', 'is_super_admin(auth.uid())', 'is_super_admin(auth.uid())'),
    ('cat_anexos', 'cat_anx_scope_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('cat_comunicacoes', 'cat_delete_principal', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)))', NULL),
    ('cat_comunicacoes', 'cat_insert_scope', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('cat_comunicacoes', 'cat_select_scope', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (funcionario_id IN ( SELECT get_my_funcionario_ids() AS get_my_funcionario_ids)))', NULL),
    ('cat_comunicacoes', 'cat_update_scope', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('cat_historico', 'cat_hist_insert_scope', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('cat_historico', 'cat_hist_select_scope', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('cat_naturezas_lesao', 'cat_nat_admin_write', 'ALL', '{authenticated}', 'is_super_admin(auth.uid())', 'is_super_admin(auth.uid())'),
    ('cat_numeracao', 'cat_num_select_scope', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('cat_partes_atingidas', 'cat_par_admin_write', 'ALL', '{authenticated}', 'is_super_admin(auth.uid())', 'is_super_admin(auth.uid())'),
    ('cat_situacoes_geradoras', 'cat_sit_admin_write', 'ALL', '{authenticated}', 'is_super_admin(auth.uid())', 'is_super_admin(auth.uid())'),
    ('cat_testemunhas', 'cat_test_scope_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_config', 'esocial_config select scoped', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_config', 'esocial_config write super/principal only', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)))', '(is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)))'),
    ('esocial_eventos_historico', 'esocial_hist insert scoped', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_eventos_historico', 'esocial_hist select scoped', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_eventos_s2210', 'esocial_evt delete super/principal only', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)))', NULL),
    ('esocial_eventos_s2210', 'esocial_evt insert scoped', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_eventos_s2210', 'esocial_evt select scoped', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_eventos_s2210', 'esocial_evt update scoped', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_eventos_s2240', 's2240_evt_mut', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_eventos_s2240', 's2240_evt_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_retorno_ocorrencias', 'esocial_occ insert scoped', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_retorno_ocorrencias', 'esocial_occ select scoped', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_s2240_agentes', 's2240_ag_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_epi', 's2240_epi_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_historico', 's2240_hist_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_historico', 's2240_hist_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_s2240_mapeamentos', 's2240_map_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_ocorrencias', 's2240_ocor_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_ocorrencias', 's2240_ocor_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_s2240_transmissoes', 's2240_tx_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))')
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 33 THEN
    RAISE EXCEPTION 'Rollback 4D: % de 33 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
END $$;

ALTER POLICY "cat_age_admin_write" ON public.cat_agentes_causadores
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid())))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid())));
ALTER POLICY "cat_anx_scope_all" ON public.cat_anexos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_delete_principal" ON public.cat_comunicacoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid())));
ALTER POLICY "cat_insert_scope" ON public.cat_comunicacoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_select_scope" ON public.cat_comunicacoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (funcionario_id IN ( SELECT get_my_funcionario_ids() AS get_my_funcionario_ids))));
ALTER POLICY "cat_update_scope" ON public.cat_comunicacoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_hist_insert_scope" ON public.cat_historico
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_hist_select_scope" ON public.cat_historico
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_nat_admin_write" ON public.cat_naturezas_lesao
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid())))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid())));
ALTER POLICY "cat_num_select_scope" ON public.cat_numeracao
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_par_admin_write" ON public.cat_partes_atingidas
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid())))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid())));
ALTER POLICY "cat_sit_admin_write" ON public.cat_situacoes_geradoras
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid())))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid())));
ALTER POLICY "cat_test_scope_all" ON public.cat_testemunhas
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_config select scoped" ON public.esocial_config
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_config write super/principal only" ON public.esocial_config
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid())))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid())));
ALTER POLICY "esocial_hist insert scoped" ON public.esocial_eventos_historico
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_hist select scoped" ON public.esocial_eventos_historico
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_evt delete super/principal only" ON public.esocial_eventos_s2210
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid())));
ALTER POLICY "esocial_evt insert scoped" ON public.esocial_eventos_s2210
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_evt select scoped" ON public.esocial_eventos_s2210
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_evt update scoped" ON public.esocial_eventos_s2210
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_evt_mut" ON public.esocial_eventos_s2240
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_evt_select" ON public.esocial_eventos_s2240
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_occ insert scoped" ON public.esocial_retorno_ocorrencias
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_occ select scoped" ON public.esocial_retorno_ocorrencias
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_ag_all" ON public.esocial_s2240_agentes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_epi_all" ON public.esocial_s2240_epi
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_hist_insert" ON public.esocial_s2240_historico
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_hist_select" ON public.esocial_s2240_historico
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_map_all" ON public.esocial_s2240_mapeamentos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_ocor_insert" ON public.esocial_s2240_ocorrencias
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_ocor_select" ON public.esocial_s2240_ocorrencias
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_tx_all" ON public.esocial_s2240_transmissoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));

DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM (VALUES
    ('cat_agentes_causadores', 'cat_age_admin_write', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))'),
    ('cat_anexos', 'cat_anx_scope_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('cat_comunicacoes', 'cat_delete_principal', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))', NULL),
    ('cat_comunicacoes', 'cat_insert_scope', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('cat_comunicacoes', 'cat_select_scope', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (funcionario_id IN ( SELECT get_my_funcionario_ids() AS get_my_funcionario_ids)))', NULL),
    ('cat_comunicacoes', 'cat_update_scope', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('cat_historico', 'cat_hist_insert_scope', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('cat_historico', 'cat_hist_select_scope', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('cat_naturezas_lesao', 'cat_nat_admin_write', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))'),
    ('cat_numeracao', 'cat_num_select_scope', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('cat_partes_atingidas', 'cat_par_admin_write', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))'),
    ('cat_situacoes_geradoras', 'cat_sit_admin_write', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))'),
    ('cat_testemunhas', 'cat_test_scope_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_config', 'esocial_config select scoped', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_config', 'esocial_config write super/principal only', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))'),
    ('esocial_eventos_historico', 'esocial_hist insert scoped', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_eventos_historico', 'esocial_hist select scoped', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_eventos_s2210', 'esocial_evt delete super/principal only', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()))', NULL),
    ('esocial_eventos_s2210', 'esocial_evt insert scoped', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_eventos_s2210', 'esocial_evt select scoped', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_eventos_s2210', 'esocial_evt update scoped', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_eventos_s2240', 's2240_evt_mut', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_eventos_s2240', 's2240_evt_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_retorno_ocorrencias', 'esocial_occ insert scoped', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_retorno_ocorrencias', 'esocial_occ select scoped', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_s2240_agentes', 's2240_ag_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_epi', 's2240_epi_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_historico', 's2240_hist_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_historico', 's2240_hist_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_s2240_mapeamentos', 's2240_map_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_ocorrencias', 's2240_ocor_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('esocial_s2240_ocorrencias', 's2240_ocor_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('esocial_s2240_transmissoes', 's2240_tx_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))')
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 33 THEN
    RAISE EXCEPTION 'Rollback 4D (conferência): % de 33 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('cat_agentes_causadores', 'cat_anexos', 'cat_comunicacoes', 'cat_historico', 'cat_naturezas_lesao', 'cat_numeracao', 'cat_partes_atingidas', 'cat_situacoes_geradoras', 'cat_testemunhas', 'esocial_config', 'esocial_eventos_historico', 'esocial_eventos_s2210', 'esocial_eventos_s2240', 'esocial_retorno_ocorrencias', 'esocial_s2240_agentes', 'esocial_s2240_epi', 'esocial_s2240_historico', 'esocial_s2240_mapeamentos', 'esocial_s2240_ocorrencias', 'esocial_s2240_transmissoes')) IS DISTINCT FROM 'bea8a452a8074450bd136bfe9b4eb372' THEN
    RAISE EXCEPTION 'Rollback não reproduziu a assinatura original do grupo. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
