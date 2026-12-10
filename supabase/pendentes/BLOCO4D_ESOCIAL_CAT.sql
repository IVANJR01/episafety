-- =============================================================================
-- BLOCO 4D — Usuário principal limitado à própria árvore de empresas (A3)
--   Grupo: eSocial (S-2210, S-2240) e CAT, incluindo os 4 catálogos globais da CAT
-- =============================================================================
--
-- ⚠️  AGUARDANDO APROVAÇÃO. NÃO APLICAR antes do OK do responsável.
--
-- Gerado por supabase/tests/bloco4/gerar_bloco4.py a partir de
-- supabase/tests/bloco4/politicas_afetadas.txt (lido em produção em 09/12/2026).
--
-- Altera 33 políticas em 20 tabelas. Nada é criado nem apagado.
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
-- Desfazer: supabase/pendentes/BLOCO4D_ROLLBACK.sql
-- =============================================================================

BEGIN;

-- 1. Trava: o grupo inteiro (estas e as demais políticas das mesmas tabelas)
--    precisa estar exatamente como na auditoria; senão para sem alterar nada.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('cat_agentes_causadores', 'cat_anexos', 'cat_comunicacoes', 'cat_historico', 'cat_naturezas_lesao', 'cat_numeracao', 'cat_partes_atingidas', 'cat_situacoes_geradoras', 'cat_testemunhas', 'esocial_config', 'esocial_eventos_historico', 'esocial_eventos_s2210', 'esocial_eventos_s2240', 'esocial_retorno_ocorrencias', 'esocial_s2240_agentes', 'esocial_s2240_epi', 'esocial_s2240_historico', 'esocial_s2240_mapeamentos', 'esocial_s2240_ocorrencias', 'esocial_s2240_transmissoes');
  IF _n <> 39 THEN
    RAISE EXCEPTION 'Tabelas do grupo 4D têm % políticas (esperado 39). Nada foi alterado.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('cat_agentes_causadores', 'cat_anexos', 'cat_comunicacoes', 'cat_historico', 'cat_naturezas_lesao', 'cat_numeracao', 'cat_partes_atingidas', 'cat_situacoes_geradoras', 'cat_testemunhas', 'esocial_config', 'esocial_eventos_historico', 'esocial_eventos_s2210', 'esocial_eventos_s2240', 'esocial_retorno_ocorrencias', 'esocial_s2240_agentes', 'esocial_s2240_epi', 'esocial_s2240_historico', 'esocial_s2240_mapeamentos', 'esocial_s2240_ocorrencias', 'esocial_s2240_transmissoes')) IS DISTINCT FROM 'bea8a452a8074450bd136bfe9b4eb372' THEN
    RAISE EXCEPTION 'Políticas do grupo 4D mudaram desde a auditoria. Nada foi alterado.';
  END IF;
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
    RAISE EXCEPTION 'Trava 4D: % de 33 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
  PERFORM set_config('b4d.fora', (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('cat_agentes_causadores', 'cat_anexos', 'cat_comunicacoes', 'cat_historico', 'cat_naturezas_lesao', 'cat_numeracao', 'cat_partes_atingidas', 'cat_situacoes_geradoras', 'cat_testemunhas', 'esocial_config', 'esocial_eventos_historico', 'esocial_eventos_s2210', 'esocial_eventos_s2240', 'esocial_retorno_ocorrencias', 'esocial_s2240_agentes', 'esocial_s2240_epi', 'esocial_s2240_historico', 'esocial_s2240_mapeamentos', 'esocial_s2240_ocorrencias', 'esocial_s2240_transmissoes'))), true);
  PERFORM set_config('b4d.grants', (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')), true);
  PERFORM set_config('b4d.funcoes', (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace), true);
  PERFORM set_config('b4d.opcoes', (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')), true);
END $$;

-- 2. A mudança (texto novo de cada política).
ALTER POLICY "cat_age_admin_write" ON public.cat_agentes_causadores
  USING (is_super_admin(auth.uid()))
  WITH CHECK (is_super_admin(auth.uid()));
ALTER POLICY "cat_anx_scope_all" ON public.cat_anexos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_delete_principal" ON public.cat_comunicacoes
  USING ((is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "cat_insert_scope" ON public.cat_comunicacoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_select_scope" ON public.cat_comunicacoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (funcionario_id IN ( SELECT get_my_funcionario_ids() AS get_my_funcionario_ids))));
ALTER POLICY "cat_update_scope" ON public.cat_comunicacoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_hist_insert_scope" ON public.cat_historico
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_hist_select_scope" ON public.cat_historico
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_nat_admin_write" ON public.cat_naturezas_lesao
  USING (is_super_admin(auth.uid()))
  WITH CHECK (is_super_admin(auth.uid()));
ALTER POLICY "cat_num_select_scope" ON public.cat_numeracao
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "cat_par_admin_write" ON public.cat_partes_atingidas
  USING (is_super_admin(auth.uid()))
  WITH CHECK (is_super_admin(auth.uid()));
ALTER POLICY "cat_sit_admin_write" ON public.cat_situacoes_geradoras
  USING (is_super_admin(auth.uid()))
  WITH CHECK (is_super_admin(auth.uid()));
ALTER POLICY "cat_test_scope_all" ON public.cat_testemunhas
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_config select scoped" ON public.esocial_config
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_config write super/principal only" ON public.esocial_config
  USING ((is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))))
  WITH CHECK ((is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "esocial_hist insert scoped" ON public.esocial_eventos_historico
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_hist select scoped" ON public.esocial_eventos_historico
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_evt delete super/principal only" ON public.esocial_eventos_s2210
  USING ((is_super_admin(auth.uid()) OR (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))));
ALTER POLICY "esocial_evt insert scoped" ON public.esocial_eventos_s2210
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_evt select scoped" ON public.esocial_eventos_s2210
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_evt update scoped" ON public.esocial_eventos_s2210
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_evt_mut" ON public.esocial_eventos_s2240
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_evt_select" ON public.esocial_eventos_s2240
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_occ insert scoped" ON public.esocial_retorno_ocorrencias
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "esocial_occ select scoped" ON public.esocial_retorno_ocorrencias
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_ag_all" ON public.esocial_s2240_agentes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_epi_all" ON public.esocial_s2240_epi
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_hist_insert" ON public.esocial_s2240_historico
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_hist_select" ON public.esocial_s2240_historico
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_map_all" ON public.esocial_s2240_mapeamentos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_ocor_insert" ON public.esocial_s2240_ocorrencias
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_ocor_select" ON public.esocial_s2240_ocorrencias
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "s2240_tx_all" ON public.esocial_s2240_transmissoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));

-- 3. Confere tudo antes de gravar. Qualquer diferença desfaz a etapa inteira.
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
    RAISE EXCEPTION 'Conferência 4D: % de 33 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public' AND tablename IN ('cat_agentes_causadores', 'cat_anexos', 'cat_comunicacoes', 'cat_historico', 'cat_naturezas_lesao', 'cat_numeracao', 'cat_partes_atingidas', 'cat_situacoes_geradoras', 'cat_testemunhas', 'esocial_config', 'esocial_eventos_historico', 'esocial_eventos_s2210', 'esocial_eventos_s2240', 'esocial_retorno_ocorrencias', 'esocial_s2240_agentes', 'esocial_s2240_epi', 'esocial_s2240_historico', 'esocial_s2240_mapeamentos', 'esocial_s2240_ocorrencias', 'esocial_s2240_transmissoes')
     AND regexp_replace(coalesce(qual,'')||' '||coalesce(with_check,''),
                        'is_principal\(auth\.uid\(\)\) AND is_in_user_company_tree\(auth\.uid\(\), empresa_id\)', '', 'g')
         ~ 'is_principal';
  IF _n > 0 THEN
    RAISE EXCEPTION 'Ainda há % política(s) do grupo 4D com principal sem limite de empresa. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('cat_agentes_causadores', 'cat_anexos', 'cat_comunicacoes', 'cat_historico', 'cat_naturezas_lesao', 'cat_numeracao', 'cat_partes_atingidas', 'cat_situacoes_geradoras', 'cat_testemunhas', 'esocial_config', 'esocial_eventos_historico', 'esocial_eventos_s2210', 'esocial_eventos_s2240', 'esocial_retorno_ocorrencias', 'esocial_s2240_agentes', 'esocial_s2240_epi', 'esocial_s2240_historico', 'esocial_s2240_mapeamentos', 'esocial_s2240_ocorrencias', 'esocial_s2240_transmissoes');
  IF _n <> 39 THEN RAISE EXCEPTION 'Número de políticas do grupo mudou. Tudo desfeito.'; END IF;
  IF current_setting('b4d.fora', true) IS DISTINCT FROM (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('cat_agentes_causadores', 'cat_anexos', 'cat_comunicacoes', 'cat_historico', 'cat_naturezas_lesao', 'cat_numeracao', 'cat_partes_atingidas', 'cat_situacoes_geradoras', 'cat_testemunhas', 'esocial_config', 'esocial_eventos_historico', 'esocial_eventos_s2210', 'esocial_eventos_s2240', 'esocial_retorno_ocorrencias', 'esocial_s2240_agentes', 'esocial_s2240_epi', 'esocial_s2240_historico', 'esocial_s2240_mapeamentos', 'esocial_s2240_ocorrencias', 'esocial_s2240_transmissoes'))) THEN
    RAISE EXCEPTION 'Política fora do grupo 4D mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4d.grants', true) IS DISTINCT FROM (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')) THEN
    RAISE EXCEPTION 'GRANT mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4d.funcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) THEN
    RAISE EXCEPTION 'Função ou permissão de função mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4d.opcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')) THEN
    RAISE EXCEPTION 'Opção/RLS de tabela mudou. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
