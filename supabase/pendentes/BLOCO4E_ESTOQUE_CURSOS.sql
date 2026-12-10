-- =============================================================================
-- BLOCO 4E — Usuário principal limitado à própria árvore de empresas (A3)
--   Grupo: Conferência de estoque, histórico de inventário e documentos de cursos globais
-- =============================================================================
--
-- ⚠️  AGUARDANDO APROVAÇÃO. NÃO APLICAR antes do OK do responsável.
--
-- Gerado por supabase/tests/bloco4/gerar_bloco4.py a partir de
-- supabase/tests/bloco4/politicas_afetadas.txt (lido em produção em 09/12/2026).
--
-- Altera 9 políticas em 4 tabelas. Nada é criado nem apagado.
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
-- Desfazer: supabase/pendentes/BLOCO4E_ROLLBACK.sql
-- =============================================================================

BEGIN;

-- 1. Trava: o grupo inteiro (estas e as demais políticas das mesmas tabelas)
--    precisa estar exatamente como na auditoria; senão para sem alterar nada.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('conferencia_itens', 'conferencias_estoque', 'cursos_documentos', 'historico_inventario');
  IF _n <> 19 THEN
    RAISE EXCEPTION 'Tabelas do grupo 4E têm % políticas (esperado 19). Nada foi alterado.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('conferencia_itens', 'conferencias_estoque', 'cursos_documentos', 'historico_inventario')) IS DISTINCT FROM '6dfaaa695f565fdf3508727c4d8185bf' THEN
    RAISE EXCEPTION 'Políticas do grupo 4E mudaram desde a auditoria. Nada foi alterado.';
  END IF;
  SELECT count(*) INTO _n FROM (VALUES
    ('conferencia_itens', 'Users can insert conference items', 'INSERT', '{public}', NULL, '(EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true))))))))'),
    ('conferencia_itens', 'Users can update conference items', 'UPDATE', '{public}', '(EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true))))))))', NULL),
    ('conferencia_itens', 'Users can view conference items', 'SELECT', '{public}', '(EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true))))))))', NULL),
    ('conferencias_estoque', 'Users can insert conferences', 'INSERT', '{public}', NULL, '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true)))))'),
    ('conferencias_estoque', 'Users can update conferences', 'UPDATE', '{public}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true)))))', NULL),
    ('conferencias_estoque', 'Users can view conferences in their company tree', 'SELECT', '{public}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true)))))', NULL),
    ('cursos_documentos', 'Principal delete global cursos_documentos', 'DELETE', '{authenticated}', '((empresa_id IS NULL) AND is_principal(auth.uid()))', NULL),
    ('cursos_documentos', 'Principal update global cursos_documentos', 'UPDATE', '{authenticated}', '((empresa_id IS NULL) AND is_principal(auth.uid()))', NULL),
    ('historico_inventario', 'Users can view inventory history', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((lower(ul.email) = lower(COALESCE((auth.jwt() ->> ''email''::text), ''''::text))) AND (ul.contrato_id = historico_inventario.contrato_id) AND (ul.ativo = true)))))', NULL)
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 9 THEN
    RAISE EXCEPTION 'Trava 4E: % de 9 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
  PERFORM set_config('b4e.fora', (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('conferencia_itens', 'conferencias_estoque', 'cursos_documentos', 'historico_inventario'))), true);
  PERFORM set_config('b4e.grants', (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')), true);
  PERFORM set_config('b4e.funcoes', (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace), true);
  PERFORM set_config('b4e.opcoes', (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')), true);
END $$;

-- 2. A mudança (texto novo de cada política).
ALTER POLICY "Users can insert conference items" ON public.conferencia_itens
  WITH CHECK ((EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true)))))))));
ALTER POLICY "Users can update conference items" ON public.conferencia_itens
  USING ((EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true)))))))));
ALTER POLICY "Users can view conference items" ON public.conferencia_itens
  USING ((EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true)))))))));
ALTER POLICY "Users can insert conferences" ON public.conferencias_estoque
  WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true))))));
ALTER POLICY "Users can update conferences" ON public.conferencias_estoque
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true))))));
ALTER POLICY "Users can view conferences in their company tree" ON public.conferencias_estoque
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true))))));
ALTER POLICY "Principal delete global cursos_documentos" ON public.cursos_documentos
  USING (((empresa_id IS NULL) AND is_super_admin(auth.uid())));
ALTER POLICY "Principal update global cursos_documentos" ON public.cursos_documentos
  USING (((empresa_id IS NULL) AND is_super_admin(auth.uid())));
ALTER POLICY "Users can view inventory history" ON public.historico_inventario
  USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))) AND (ul.contrato_id = historico_inventario.contrato_id) AND (ul.ativo = true))))));

-- 3. Confere tudo antes de gravar. Qualquer diferença desfaz a etapa inteira.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM (VALUES
    ('conferencia_itens', 'Users can insert conference items', 'INSERT', '{public}', NULL, '(EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true))))))))'),
    ('conferencia_itens', 'Users can update conference items', 'UPDATE', '{public}', '(EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true))))))))', NULL),
    ('conferencia_itens', 'Users can view conference items', 'SELECT', '{public}', '(EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true))))))))', NULL),
    ('conferencias_estoque', 'Users can insert conferences', 'INSERT', '{public}', NULL, '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true)))))'),
    ('conferencias_estoque', 'Users can update conferences', 'UPDATE', '{public}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true)))))', NULL),
    ('conferencias_estoque', 'Users can view conferences in their company tree', 'SELECT', '{public}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> ''email''::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true)))))', NULL),
    ('cursos_documentos', 'Principal delete global cursos_documentos', 'DELETE', '{authenticated}', '((empresa_id IS NULL) AND is_super_admin(auth.uid()))', NULL),
    ('cursos_documentos', 'Principal update global cursos_documentos', 'UPDATE', '{authenticated}', '((empresa_id IS NULL) AND is_super_admin(auth.uid()))', NULL),
    ('historico_inventario', 'Users can view inventory history', 'SELECT', '{authenticated}', '(is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((lower(ul.email) = lower(COALESCE((auth.jwt() ->> ''email''::text), ''''::text))) AND (ul.contrato_id = historico_inventario.contrato_id) AND (ul.ativo = true)))))', NULL)
  ) AS e(t, pn, cmd, papeis, q, w)
  JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = e.t AND p.policyname = e.pn
   WHERE p.cmd = e.cmd AND p.roles::text = e.papeis
     AND p.qual IS NOT DISTINCT FROM e.q AND p.with_check IS NOT DISTINCT FROM e.w;
  IF _n <> 9 THEN
    RAISE EXCEPTION 'Conferência 4E: % de 9 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public' AND tablename IN ('conferencia_itens', 'conferencias_estoque', 'cursos_documentos', 'historico_inventario')
     AND regexp_replace(coalesce(qual,'')||' '||coalesce(with_check,''),
                        'is_principal\(auth\.uid\(\)\) AND is_in_user_company_tree\(auth\.uid\(\), empresa_id\)', '', 'g')
         ~ 'is_principal';
  IF _n > 0 THEN
    RAISE EXCEPTION 'Ainda há % política(s) do grupo 4E com principal sem limite de empresa. Tudo desfeito.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('conferencia_itens', 'conferencias_estoque', 'cursos_documentos', 'historico_inventario');
  IF _n <> 19 THEN RAISE EXCEPTION 'Número de políticas do grupo mudou. Tudo desfeito.'; END IF;
  IF current_setting('b4e.fora', true) IS DISTINCT FROM (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage') AND NOT (schemaname = 'public' AND tablename IN ('conferencia_itens', 'conferencias_estoque', 'cursos_documentos', 'historico_inventario'))) THEN
    RAISE EXCEPTION 'Política fora do grupo 4E mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4e.grants', true) IS DISTINCT FROM (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')) THEN
    RAISE EXCEPTION 'GRANT mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4e.funcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) THEN
    RAISE EXCEPTION 'Função ou permissão de função mudou. Tudo desfeito.';
  END IF;
  IF current_setting('b4e.opcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')) THEN
    RAISE EXCEPTION 'Opção/RLS de tabela mudou. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
