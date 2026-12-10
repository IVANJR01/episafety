-- Políticas RLS de produção (lidas em 10/12/2026, só leitura) das 5 tabelas
-- que a movimentação de EPI toca. Texto gerado a partir de pg_policies.
CREATE POLICY "Contract user read contrato_epis" ON public.contrato_epis AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))) AND (ul.contrato_id = contrato_epis.contrato_id) AND (ul.ativo = true)))));
CREATE POLICY "Principal full access contrato_epis" ON public.contrato_epis AS PERMISSIVE FOR ALL TO authenticated USING ((is_principal(( SELECT auth.uid() AS uid)) AND is_in_user_company_tree(( SELECT auth.uid() AS uid), empresa_id))) WITH CHECK ((is_principal(( SELECT auth.uid() AS uid)) AND is_in_user_company_tree(( SELECT auth.uid() AS uid), empresa_id)));
CREATE POLICY "Super admin full access contrato_epis" ON public.contrato_epis AS PERMISSIVE FOR ALL TO authenticated USING (is_super_admin(( SELECT auth.uid() AS uid))) WITH CHECK (is_super_admin(( SELECT auth.uid() AS uid)));
CREATE POLICY "Tenant delete contrato_epis" ON public.contrato_epis AS PERMISSIVE FOR DELETE TO authenticated USING ((empresa_id = get_user_empresa_id(( SELECT auth.uid() AS uid))));
CREATE POLICY "Tenant delete contrato_epis by unidade" ON public.contrato_epis AS PERMISSIVE FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM contratos c
  WHERE ((c.id = contrato_epis.contrato_id) AND (c.unidade_id = get_user_empresa_id(auth.uid()))))));
CREATE POLICY "Tenant insert contrato_epis" ON public.contrato_epis AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((empresa_id = get_user_empresa_id(( SELECT auth.uid() AS uid))));
CREATE POLICY "Tenant insert contrato_epis by unidade" ON public.contrato_epis AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM contratos c
  WHERE ((c.id = contrato_epis.contrato_id) AND (c.unidade_id = get_user_empresa_id(auth.uid()))))));
CREATE POLICY "Tenant read contrato_epis" ON public.contrato_epis AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id = get_user_empresa_id(( SELECT auth.uid() AS uid))));
CREATE POLICY "Tenant read contrato_epis by unidade" ON public.contrato_epis AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM contratos c
  WHERE ((c.id = contrato_epis.contrato_id) AND (c.unidade_id = get_user_empresa_id(auth.uid()))))));
CREATE POLICY "Tenant read contrato_epis from filiais" ON public.contrato_epis AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id IN ( SELECT empresa_config.id
   FROM empresa_config
  WHERE (empresa_config.empresa_pai_id = get_user_empresa_id(auth.uid())))));
CREATE POLICY "Tenant update contrato_epis" ON public.contrato_epis AS PERMISSIVE FOR UPDATE TO authenticated USING ((empresa_id = get_user_empresa_id(( SELECT auth.uid() AS uid)))) WITH CHECK ((empresa_id = get_user_empresa_id(( SELECT auth.uid() AS uid))));
CREATE POLICY "Tenant update contrato_epis by unidade" ON public.contrato_epis AS PERMISSIVE FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM contratos c
  WHERE ((c.id = contrato_epis.contrato_id) AND (c.unidade_id = get_user_empresa_id(auth.uid()))))));
CREATE POLICY "Contract user read contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))) AND (ul.contrato_id = contrato_epis_movimentacoes.contrato_id) AND (ul.ativo = true)))));
CREATE POLICY "Principal full access contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR ALL TO authenticated USING ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))) WITH CHECK ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Super admin full access contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR ALL TO authenticated USING (is_super_admin(auth.uid())) WITH CHECK (is_super_admin(auth.uid()));
CREATE POLICY "Tenant delete contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM contratos c
  WHERE ((c.id = contrato_epis_movimentacoes.contrato_id) AND (c.unidade_id = get_user_empresa_id(auth.uid()))))));
CREATE POLICY "Tenant delete contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR DELETE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant insert contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM contratos c
  WHERE ((c.id = contrato_epis_movimentacoes.contrato_id) AND (c.unidade_id = get_user_empresa_id(auth.uid()))))));
CREATE POLICY "Tenant insert contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant read contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM contratos c
  WHERE ((c.id = contrato_epis_movimentacoes.contrato_id) AND (c.unidade_id = get_user_empresa_id(auth.uid()))))));
CREATE POLICY "Tenant read contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant read contrato_mov from filiais" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id IN ( SELECT empresa_config.id
   FROM empresa_config
  WHERE (empresa_config.empresa_pai_id = get_user_empresa_id(auth.uid())))));
CREATE POLICY "Tenant update contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM contratos c
  WHERE ((c.id = contrato_epis_movimentacoes.contrato_id) AND (c.unidade_id = get_user_empresa_id(auth.uid()))))));
CREATE POLICY "Tenant update contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes AS PERMISSIVE FOR UPDATE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Contract user read contratos" ON public.contratos AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM usuarios_liberados ul
  WHERE ((lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))) AND (ul.contrato_id = contratos.id) AND (ul.ativo = true)))));
CREATE POLICY "Principal full access contratos company tree" ON public.contratos AS PERMISSIVE FOR ALL TO authenticated USING ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id))) WITH CHECK ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Super admin full access contratos" ON public.contratos AS PERMISSIVE FOR ALL TO authenticated USING (is_super_admin(auth.uid())) WITH CHECK (is_super_admin(auth.uid()));
CREATE POLICY "Tenant delete contratos" ON public.contratos AS PERMISSIVE FOR DELETE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant insert contratos" ON public.contratos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant insert contratos by unidade" ON public.contratos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((unidade_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant read contratos" ON public.contratos AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant read contratos by unidade" ON public.contratos AS PERMISSIVE FOR SELECT TO authenticated USING ((unidade_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant update contratos" ON public.contratos AS PERMISSIVE FOR UPDATE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant update contratos by unidade" ON public.contratos AS PERMISSIVE FOR UPDATE TO authenticated USING ((unidade_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Principal delete entregas company tree" ON public.entregas AS PERMISSIVE FOR DELETE TO authenticated USING ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Principal insert entregas company tree" ON public.entregas AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Principal read entregas by employee company" ON public.entregas AS PERMISSIVE FOR SELECT TO authenticated USING ((is_principal(auth.uid()) AND (EXISTS ( SELECT 1
   FROM funcionarios f
  WHERE ((f.id = entregas.funcionario_id) AND is_in_user_company_tree(auth.uid(), f.empresa_id))))));
CREATE POLICY "Principal read entregas company tree" ON public.entregas AS PERMISSIVE FOR SELECT TO authenticated USING ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Principal update entregas company tree" ON public.entregas AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Super admin full access entregas" ON public.entregas AS PERMISSIVE FOR ALL TO authenticated USING (is_super_admin(auth.uid()));
CREATE POLICY "Tenant delete entregas" ON public.entregas AS PERMISSIVE FOR DELETE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant delete entregas from parent company" ON public.entregas AS PERMISSIVE FOR DELETE TO authenticated USING ((empresa_id IN ( SELECT empresa_config.empresa_pai_id
   FROM empresa_config
  WHERE (empresa_config.id = get_user_empresa_id(auth.uid())))));
CREATE POLICY "Tenant insert entregas" ON public.entregas AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant insert entregas by contract" ON public.entregas AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM (funcionarios f
     JOIN usuarios_liberados ul ON ((ul.contrato_id = f.contrato_id)))
  WHERE ((f.id = entregas.funcionario_id) AND (lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))) AND (ul.ativo = true)))));
CREATE POLICY "Tenant insert entregas from parent company" ON public.entregas AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((empresa_id IN ( SELECT empresa_config.empresa_pai_id
   FROM empresa_config
  WHERE (empresa_config.id = get_user_empresa_id(auth.uid())))));
CREATE POLICY "Tenant read entregas" ON public.entregas AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant read entregas by contract" ON public.entregas AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM (funcionarios f
     JOIN usuarios_liberados ul ON ((ul.contrato_id = f.contrato_id)))
  WHERE ((f.id = entregas.funcionario_id) AND (lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))) AND (ul.ativo = true)))));
CREATE POLICY "Tenant read entregas by employee" ON public.entregas AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM funcionarios f
  WHERE ((f.id = entregas.funcionario_id) AND (f.empresa_id = get_user_empresa_id(auth.uid()))))));
CREATE POLICY "Tenant read entregas from filiais" ON public.entregas AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id IN ( SELECT empresa_config.id
   FROM empresa_config
  WHERE (empresa_config.empresa_pai_id = get_user_empresa_id(auth.uid())))));
CREATE POLICY "Tenant read entregas from parent company" ON public.entregas AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id IN ( SELECT empresa_config.empresa_pai_id
   FROM empresa_config
  WHERE (empresa_config.id = get_user_empresa_id(auth.uid())))));
CREATE POLICY "Tenant update entregas" ON public.entregas AS PERMISSIVE FOR UPDATE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant update entregas by contract" ON public.entregas AS PERMISSIVE FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM (funcionarios f
     JOIN usuarios_liberados ul ON ((ul.contrato_id = f.contrato_id)))
  WHERE ((f.id = entregas.funcionario_id) AND (lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))) AND (ul.ativo = true)))));
CREATE POLICY "Tenant update entregas from parent company" ON public.entregas AS PERMISSIVE FOR UPDATE TO authenticated USING ((empresa_id IN ( SELECT empresa_config.empresa_pai_id
   FROM empresa_config
  WHERE (empresa_config.id = get_user_empresa_id(auth.uid())))));
CREATE POLICY "Principal delete epis company tree" ON public.epis AS PERMISSIVE FOR DELETE TO authenticated USING ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Principal insert epis company tree" ON public.epis AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Principal read epis company tree" ON public.epis AS PERMISSIVE FOR SELECT TO authenticated USING ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Principal update epis company tree" ON public.epis AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY "Super admin full access epis" ON public.epis AS PERMISSIVE FOR ALL TO authenticated USING (is_super_admin(auth.uid()));
CREATE POLICY "Tenant delete epis" ON public.epis AS PERMISSIVE FOR DELETE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant insert epis" ON public.epis AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant read epis" ON public.epis AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant read epis by unidade" ON public.epis AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id IN ( SELECT empresa_config.id
   FROM empresa_config
  WHERE (empresa_config.empresa_pai_id = get_user_empresa_id(auth.uid()))
UNION ALL
 SELECT get_user_empresa_id(auth.uid()) AS get_user_empresa_id)));
CREATE POLICY "Tenant read epis from parent company" ON public.epis AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id IN ( SELECT empresa_config.empresa_pai_id
   FROM empresa_config
  WHERE (empresa_config.id = get_user_empresa_id(auth.uid())))));
CREATE POLICY "Tenant update epis" ON public.epis AS PERMISSIVE FOR UPDATE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
