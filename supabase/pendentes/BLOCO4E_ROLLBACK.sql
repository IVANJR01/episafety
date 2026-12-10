-- =============================================================================
-- DESFAZ o BLOCO 4E — devolve as 9 políticas ao texto de 09/12/2026.
-- ⚠️  Reabre a falha A3 neste grupo (principal volta a ver todas as empresas).
--     Só usar em emergência e com autorização.
-- =============================================================================

BEGIN;

-- Trava: só desfaz se o grupo estiver exatamente como o Bloco deixou.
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
    RAISE EXCEPTION 'Rollback 4E: % de 9 políticas no estado esperado. Nada foi alterado.', _n;
  END IF;
END $$;

ALTER POLICY "Users can insert conference items" ON public.conferencia_itens
  WITH CHECK ((EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true)))))))));
ALTER POLICY "Users can update conference items" ON public.conferencia_itens
  USING ((EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true)))))))));
ALTER POLICY "Users can view conference items" ON public.conferencia_itens
  USING ((EXISTS ( SELECT 1
   FROM conferencias_estoque c
  WHERE ((c.id = conferencia_itens.conferencia_id) AND (is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), c.empresa_id) OR (EXISTS ( SELECT 1
           FROM usuarios_liberados ul
          WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = c.contrato_id) AND (ul.ativo = true)))))))));
ALTER POLICY "Users can insert conferences" ON public.conferencias_estoque
  WITH CHECK ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true))))));
ALTER POLICY "Users can update conferences" ON public.conferencias_estoque
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true))))));
ALTER POLICY "Users can view conferences in their company tree" ON public.conferencias_estoque
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((ul.email = (auth.jwt() ->> 'email'::text)) AND (ul.contrato_id = conferencias_estoque.contrato_id) AND (ul.ativo = true))))));
ALTER POLICY "Principal delete global cursos_documentos" ON public.cursos_documentos
  USING (((empresa_id IS NULL) AND is_principal(auth.uid())));
ALTER POLICY "Principal update global cursos_documentos" ON public.cursos_documentos
  USING (((empresa_id IS NULL) AND is_principal(auth.uid())));
ALTER POLICY "Users can view inventory history" ON public.historico_inventario
  USING ((is_super_admin(auth.uid()) OR is_principal(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id) OR (EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))) AND (ul.contrato_id = historico_inventario.contrato_id) AND (ul.ativo = true))))));

DO $$
DECLARE _n int;
BEGIN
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
    RAISE EXCEPTION 'Rollback 4E (conferência): % de 9 políticas no estado esperado. Tudo desfeito.', _n;
  END IF;
  IF (SELECT md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||
                            coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY tablename, policyname))
        FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('conferencia_itens', 'conferencias_estoque', 'cursos_documentos', 'historico_inventario')) IS DISTINCT FROM '6dfaaa695f565fdf3508727c4d8185bf' THEN
    RAISE EXCEPTION 'Rollback não reproduziu a assinatura original do grupo. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
