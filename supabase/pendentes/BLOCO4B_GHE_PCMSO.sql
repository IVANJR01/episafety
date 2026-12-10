-- =============================================================================
-- BLOCO 4B — Usuário principal limitado à própria árvore de empresas (A3)
--   Grupo: GHE (grupos, setores, funções, riscos, exames) e PCMSO
-- =============================================================================
--
-- ⚠️  AGUARDANDO APROVAÇÃO. NÃO APLICAR antes do OK do responsável.
--
-- Gerado por supabase/tests/bloco4/gerar_bloco4.py a partir de
-- supabase/tests/bloco4/politicas_afetadas.txt (lido em produção em 09/12/2026).
--
-- Altera 28 políticas em 9 tabelas. Nada é criado nem apagado.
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
-- Desfazer: supabase/pendentes/BLOCO4B_ROLLBACK.sql
-- =============================================================================

BEGIN;

-- 1. Trava: o grupo inteiro (estas e as demais políticas das mesmas tabelas)
--    precisa estar exatamente como na auditoria; senão para sem alterar nada.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ghe_exames', 'ghe_funcoes', 'ghe_ges', 'ghe_riscos', 'ghe_setores', 'pcmso', 'pcmso_cronograma_acoes', 'pcmso_documentos', 'pcmso_revisoes');
  IF _n <> 28 THEN
    RAISE EXCEPTION 'Tabelas do grupo 4B têm % políticas (esperado 28). Nada foi alterado.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ghe_exames', 'ghe_funcoes', 'ghe_ges', 'ghe_riscos', 'ghe_setores', 'pcmso', 'pcmso_cronograma_acoes', 'pcmso_documentos', 'pcmso_revisoes')) IS DISTINCT FROM '89526d4e4aae5e9eb6c127484b4103f3' THEN
    RAISE EXCEPTION 'Políticas do grupo 4B mudaram desde a auditoria. Nada foi alterado.';
  END IF;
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
    RAISE EXCEPTION 'Trava 4B: % de 28 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
  PERFORM set_config('b4b.fora', (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('ghe_exames', 'ghe_funcoes', 'ghe_ges', 'ghe_riscos', 'ghe_setores', 'pcmso', 'pcmso_cronograma_acoes', 'pcmso_documentos', 'pcmso_revisoes'))), true);
  PERFORM set_config('b4b.grants', (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')), true);
  PERFORM set_config('b4b.funcoes', (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace), true);
  PERFORM set_config('b4b.opcoes', (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')), true);
END $$;

-- 2. A mudança (texto novo de cada política).
ALTER POLICY "ghe_exames_delete" ON public.ghe_exames
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_exames_insert" ON public.ghe_exames
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_exames_select" ON public.ghe_exames
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_exames_update" ON public.ghe_exames
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_funcoes_delete" ON public.ghe_funcoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_funcoes_insert" ON public.ghe_funcoes
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_funcoes_select" ON public.ghe_funcoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_funcoes_update" ON public.ghe_funcoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "Users can manage their company ghes" ON public.ghe_ges
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_ges_delete" ON public.ghe_ges
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_ges_insert" ON public.ghe_ges
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_ges_select" ON public.ghe_ges
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_ges_update" ON public.ghe_ges
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_riscos_delete" ON public.ghe_riscos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_riscos_insert" ON public.ghe_riscos
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_riscos_select" ON public.ghe_riscos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_riscos_update" ON public.ghe_riscos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_setores_delete" ON public.ghe_setores
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_setores_insert" ON public.ghe_setores
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_setores_select" ON public.ghe_setores
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "ghe_setores_update" ON public.ghe_setores
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_company_delete" ON public.pcmso
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_company_insert" ON public.pcmso
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_company_select" ON public.pcmso
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_company_update" ON public.pcmso
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_cronograma_acoes_all" ON public.pcmso_cronograma_acoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_documentos_all" ON public.pcmso_documentos
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
ALTER POLICY "pcmso_revisoes_all" ON public.pcmso_revisoes
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)))
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));

-- 3. Confere tudo antes de gravar. Qualquer diferença desfaz a etapa inteira.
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
    RAISE EXCEPTION 'Conferência 4B: % de 28 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public' AND tablename IN ('ghe_exames', 'ghe_funcoes', 'ghe_ges', 'ghe_riscos', 'ghe_setores', 'pcmso', 'pcmso_cronograma_acoes', 'pcmso_documentos', 'pcmso_revisoes')
     AND regexp_replace(coalesce(qual,'')||' '||coalesce(with_check,''),
                        'is_principal\(auth\.uid\(\)\) AND is_in_user_company_tree\(auth\.uid\(\), empresa_id\)', '', 'g')
         ~ 'is_principal';
  IF _n > 0 THEN
    RAISE EXCEPTION 'Ainda há % política(s) do grupo 4B com principal sem limite de empresa. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ghe_exames', 'ghe_funcoes', 'ghe_ges', 'ghe_riscos', 'ghe_setores', 'pcmso', 'pcmso_cronograma_acoes', 'pcmso_documentos', 'pcmso_revisoes');
  IF _n <> 28 THEN RAISE EXCEPTION 'Número de políticas do grupo mudou. Tudo desfeito.'; END IF;
  IF current_setting('b4b.fora', true) IS DISTINCT FROM (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('ghe_exames', 'ghe_funcoes', 'ghe_ges', 'ghe_riscos', 'ghe_setores', 'pcmso', 'pcmso_cronograma_acoes', 'pcmso_documentos', 'pcmso_revisoes'))) THEN
    RAISE EXCEPTION 'Política fora do grupo 4B mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4b.grants', true) IS DISTINCT FROM (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')) THEN
    RAISE EXCEPTION 'GRANT mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4b.funcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) THEN
    RAISE EXCEPTION 'Função ou permissão de função mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4b.opcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')) THEN
    RAISE EXCEPTION 'Opção/RLS de tabela mudou. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
