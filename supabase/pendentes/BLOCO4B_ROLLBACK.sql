-- =============================================================================
-- DESFAZ o BLOCO 4B — devolve as 28 políticas ao texto de 09/12/2026.
-- ⚠️  Reabre a falha A3 neste grupo (principal volta a ver todas as empresas).
--     Só usar em emergência e com autorização.
-- =============================================================================

BEGIN;

-- Trava: só desfaz se o grupo estiver exatamente como o Bloco deixou.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM (VALUES
    ('ghe_exames', 'ghe_exames_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_exames', 'ghe_exames_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_exames', 'ghe_exames_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_exames', 'ghe_exames_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_funcoes', 'ghe_funcoes_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_funcoes', 'ghe_funcoes_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_funcoes', 'ghe_funcoes_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_funcoes', 'ghe_funcoes_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_ges', 'Users can manage their company ghes', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_ges', 'ghe_ges_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_ges', 'ghe_ges_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_ges', 'ghe_ges_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_ges', 'ghe_ges_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_riscos', 'ghe_riscos_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_riscos', 'ghe_riscos_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_riscos', 'ghe_riscos_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_riscos', 'ghe_riscos_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_setores', 'ghe_setores_delete', 'DELETE', '{public}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_setores', 'ghe_setores_insert', 'INSERT', '{public}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_setores', 'ghe_setores_select', 'SELECT', '{public}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_setores', 'ghe_setores_update', 'UPDATE', '{public}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pcmso', 'pcmso_company_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pcmso', 'pcmso_company_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pcmso', 'pcmso_company_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pcmso', 'pcmso_company_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pcmso_cronograma_acoes', 'pcmso_cronograma_acoes_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pcmso_documentos', 'pcmso_documentos_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pcmso_revisoes', 'pcmso_revisoes_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))')
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 28 THEN
    RAISE EXCEPTION 'Rollback 4B: % de 28 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
END $$;

ALTER POLICY "ghe_exames_delete" ON public.ghe_exames
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_exames_insert" ON public.ghe_exames
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_exames_select" ON public.ghe_exames
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_exames_update" ON public.ghe_exames
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_funcoes_delete" ON public.ghe_funcoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_funcoes_insert" ON public.ghe_funcoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_funcoes_select" ON public.ghe_funcoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_funcoes_update" ON public.ghe_funcoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "Users can manage their company ghes" ON public.ghe_ges
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_ges_delete" ON public.ghe_ges
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_ges_insert" ON public.ghe_ges
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_ges_select" ON public.ghe_ges
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_ges_update" ON public.ghe_ges
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_riscos_delete" ON public.ghe_riscos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_riscos_insert" ON public.ghe_riscos
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_riscos_select" ON public.ghe_riscos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_riscos_update" ON public.ghe_riscos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_setores_delete" ON public.ghe_setores
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_setores_insert" ON public.ghe_setores
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_setores_select" ON public.ghe_setores
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_setores_update" ON public.ghe_setores
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_company_delete" ON public.pcmso
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_company_insert" ON public.pcmso
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_company_select" ON public.pcmso
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_company_update" ON public.pcmso
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_cronograma_acoes_all" ON public.pcmso_cronograma_acoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_documentos_all" ON public.pcmso_documentos
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_revisoes_all" ON public.pcmso_revisoes
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));

DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM (VALUES
    ('ghe_exames', 'ghe_exames_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_exames', 'ghe_exames_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_exames', 'ghe_exames_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_exames', 'ghe_exames_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_funcoes', 'ghe_funcoes_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_funcoes', 'ghe_funcoes_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_funcoes', 'ghe_funcoes_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_funcoes', 'ghe_funcoes_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_ges', 'Users can manage their company ghes', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_ges', 'ghe_ges_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_ges', 'ghe_ges_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_ges', 'ghe_ges_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_ges', 'ghe_ges_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_riscos', 'ghe_riscos_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_riscos', 'ghe_riscos_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_riscos', 'ghe_riscos_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_riscos', 'ghe_riscos_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_setores', 'ghe_setores_delete', 'DELETE', '{public}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_setores', 'ghe_setores_insert', 'INSERT', '{public}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('ghe_setores', 'ghe_setores_select', 'SELECT', '{public}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('ghe_setores', 'ghe_setores_update', 'UPDATE', '{public}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pcmso', 'pcmso_company_delete', 'DELETE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pcmso', 'pcmso_company_insert', 'INSERT', '{authenticated}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pcmso', 'pcmso_company_select', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pcmso', 'pcmso_company_update', 'UPDATE', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', NULL),
    ('pcmso_cronograma_acoes', 'pcmso_cronograma_acoes_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pcmso_documentos', 'pcmso_documentos_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))'),
    ('pcmso_revisoes', 'pcmso_revisoes_all', 'ALL', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))')
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 28 THEN
    RAISE EXCEPTION 'Rollback 4B (conferência): % de 28 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ghe_exames', 'ghe_funcoes', 'ghe_ges', 'ghe_riscos', 'ghe_setores', 'pcmso', 'pcmso_cronograma_acoes', 'pcmso_documentos', 'pcmso_revisoes')) IS DISTINCT FROM '89526d4e4aae5e9eb6c127484b4103f3' THEN
    RAISE EXCEPTION 'Rollback não reproduziu a assinatura original do grupo. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
