-- ============================================================================
-- ONDA 3 — ROLLBACK EXECUTÁVEL COMPLETO (SÓ EXECUTAR EM EMERGÊNCIA OU TESTE)
-- ============================================================================
-- AVISO CRÍTICO DE SEGURANÇA:
--   A execução deste rollback restaura as policies anteriores (Tenant ...,
--   by contract, by employee e from parent company), o que PODE REINTRODUZIR
--   bypasses de RLS por avaliação em OR que existiam antes da Onda 3.
--   Use apenas em contingência operacional documentada.
--
-- Restaura policies e funções na ordem exata de dependência (sem DROP CASCADE).
-- Inclui a restauração exata das 4 policies Tenant de usuarios_liberados
-- (sem recriar "Anon can check email", já removida em produção em 21/11/2026).
--
-- ESTADO MANTIDO INTENCIONALMENTE NO ROLLBACK:
--   - A coluna aditiva public.entregas.contrato_id e o índice entregas_contrato_id_idx
--     são preservados para não causar perda de dados gravados após a Onda 3.
-- ============================================================================

BEGIN;

-- 1. Remover TODAS as policies da Onda 3 (inclusive as recriadas que dependem
--    de is_empresa_do_usuario / is_usuario_ativo / user_contrato_id) ANTES dos DROP FUNCTION
DROP POLICY IF EXISTS "Onda3 read entregas" ON public.entregas;
DROP POLICY IF EXISTS "Onda3 insert entregas" ON public.entregas;
DROP POLICY IF EXISTS "Onda3 update entregas" ON public.entregas;
DROP POLICY IF EXISTS "Onda3 delete entregas" ON public.entregas;

DROP POLICY IF EXISTS "Principal full access contratos company tree" ON public.contratos;
DROP POLICY IF EXISTS "Onda3 read contratos" ON public.contratos;
DROP POLICY IF EXISTS "Onda3 insert contratos" ON public.contratos;
DROP POLICY IF EXISTS "Onda3 update contratos" ON public.contratos;

DROP POLICY IF EXISTS "Principal full access contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Onda3 read contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Onda3 insert contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Onda3 update contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Onda3 delete contrato_epis" ON public.contrato_epis;

DROP POLICY IF EXISTS "Principal full access contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Onda3 read contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Onda3 insert contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Onda3 update contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Onda3 delete contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;

DROP POLICY IF EXISTS "ler historico importado" ON public.entregas_importadas;

-- 2. Remover trigger e funções exclusivas da Onda 3 (mantendo entregas.contrato_id para não perder dados gravados)
DROP TRIGGER IF EXISTS trg_entregas_default_contrato ON public.entregas;
DROP FUNCTION IF EXISTS public.entregas_default_contrato_id();
DROP FUNCTION IF EXISTS public.is_empresa_do_usuario(uuid, uuid);
DROP FUNCTION IF EXISTS public.user_contrato_id(uuid);
DROP FUNCTION IF EXISTS public.is_usuario_ativo(uuid);

-- 3. Restaurar funções anteriores (incluindo search_path = public das funções auxiliares)
CREATE OR REPLACE FUNCTION public.get_user_empresa_id(_user_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT empresa_id FROM public.profiles WHERE user_id = _user_id LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_in_user_company_tree(_user_id uuid, _empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM empresa_config
    WHERE id = _empresa_id
      AND (
        id = get_user_empresa_id(_user_id)
        OR empresa_pai_id = get_user_empresa_id(_user_id)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_empresa(_user_id uuid, _empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    _empresa_id IS NOT NULL
    AND _empresa_id = public.get_active_empresa_id(_user_id)
    AND public.is_empresa_authorized(_user_id, _empresa_id);
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_principal(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM usuarios_liberados
    WHERE email = (SELECT email FROM auth.users WHERE id = _user_id)
    AND is_principal = true
  );
$$;

CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin(_user_id)
    OR public.is_principal(_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.usuarios_liberados u
      WHERE u.email = (SELECT email FROM auth.users WHERE id = _user_id)
        AND COALESCE(u.ativo, true) = true
        AND (
          _permission = ANY(u.modulos_permitidos)
          OR split_part(_permission, ':', 1) = ANY(u.modulos_permitidos)
        )
    );
$$;

-- 4. Restaurar policies anteriores de usuarios_liberados (20260309165911)
DROP POLICY IF EXISTS "Tenant read usuarios_liberados" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Tenant insert usuarios_liberados" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Tenant update usuarios_liberados" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Tenant delete usuarios_liberados" ON public.usuarios_liberados;

CREATE POLICY "Tenant read usuarios_liberados" ON public.usuarios_liberados FOR SELECT TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant insert usuarios_liberados" ON public.usuarios_liberados FOR INSERT TO authenticated WITH CHECK (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant update usuarios_liberados" ON public.usuarios_liberados FOR UPDATE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant delete usuarios_liberados" ON public.usuarios_liberados FOR DELETE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));

-- 5. Restaurar policies anteriores de entregas
CREATE POLICY "Tenant read entregas" ON public.entregas FOR SELECT TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant insert entregas" ON public.entregas FOR INSERT TO authenticated WITH CHECK (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant update entregas" ON public.entregas FOR UPDATE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant delete entregas" ON public.entregas FOR DELETE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant read entregas from filiais" ON public.entregas FOR SELECT TO authenticated USING (
  empresa_id IN (SELECT id FROM public.empresa_config WHERE empresa_pai_id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant read entregas from parent company" ON public.entregas FOR SELECT TO authenticated USING (
  empresa_id IN (SELECT empresa_pai_id FROM public.empresa_config WHERE id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant insert entregas from parent company" ON public.entregas FOR INSERT TO authenticated WITH CHECK (
  empresa_id IN (SELECT empresa_pai_id FROM public.empresa_config WHERE id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant update entregas from parent company" ON public.entregas FOR UPDATE TO authenticated USING (
  empresa_id IN (SELECT empresa_pai_id FROM public.empresa_config WHERE id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant delete entregas from parent company" ON public.entregas FOR DELETE TO authenticated USING (
  empresa_id IN (SELECT empresa_pai_id FROM public.empresa_config WHERE id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant read entregas by contract" ON public.entregas FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.funcionarios f
    JOIN public.usuarios_liberados ul ON ul.contrato_id = f.contrato_id
    WHERE f.id = entregas.funcionario_id
      AND lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))
      AND ul.ativo = true
  )
);
CREATE POLICY "Tenant insert entregas by contract" ON public.entregas FOR INSERT TO authenticated WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.funcionarios f
    JOIN public.usuarios_liberados ul ON ul.contrato_id = f.contrato_id
    WHERE f.id = entregas.funcionario_id
      AND lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))
      AND ul.ativo = true
  )
);
CREATE POLICY "Tenant update entregas by contract" ON public.entregas FOR UPDATE TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.funcionarios f
    JOIN public.usuarios_liberados ul ON ul.contrato_id = f.contrato_id
    WHERE f.id = entregas.funcionario_id
      AND lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))
      AND ul.ativo = true
  )
);
CREATE POLICY "Tenant read entregas by employee" ON public.entregas FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.funcionarios f
    WHERE f.id = entregas.funcionario_id
      AND f.empresa_id = public.get_user_empresa_id(auth.uid())
  )
);
CREATE POLICY "Principal read entregas by employee company" ON public.entregas FOR SELECT TO authenticated USING (
  public.is_principal(auth.uid()) AND EXISTS (
    SELECT 1 FROM public.funcionarios f
    WHERE f.id = entregas.funcionario_id
      AND public.is_in_user_company_tree(auth.uid(), f.empresa_id)
  )
);
CREATE POLICY "Principal read entregas company tree" ON public.entregas FOR SELECT TO authenticated USING (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Principal insert entregas company tree" ON public.entregas FOR INSERT TO authenticated WITH CHECK (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Principal update entregas company tree" ON public.entregas FOR UPDATE TO authenticated USING (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Principal delete entregas company tree" ON public.entregas FOR DELETE TO authenticated USING (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id));

-- 6. Restaurar policies anteriores de contratos, contrato_epis e contrato_epis_movimentacoes
CREATE POLICY "Principal full access contratos company tree" ON public.contratos FOR ALL TO authenticated
  USING (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id))
  WITH CHECK (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Tenant read contratos" ON public.contratos FOR SELECT TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant insert contratos" ON public.contratos FOR INSERT TO authenticated WITH CHECK (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant update contratos" ON public.contratos FOR UPDATE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant delete contratos" ON public.contratos FOR DELETE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant read contratos by unidade" ON public.contratos FOR SELECT TO authenticated USING (unidade_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant update contratos by unidade" ON public.contratos FOR UPDATE TO authenticated USING (unidade_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant insert contratos by unidade" ON public.contratos FOR INSERT TO authenticated WITH CHECK (unidade_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Contract user read contratos" ON public.contratos FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.usuarios_liberados ul
    WHERE lower(ul.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
      AND ul.contrato_id = contratos.id
      AND ul.ativo = true
  )
);

CREATE POLICY "Principal full access contrato_epis" ON public.contrato_epis FOR ALL TO authenticated
  USING (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id))
  WITH CHECK (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Contract user read contrato_epis" ON public.contrato_epis FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.usuarios_liberados ul
    WHERE lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))
      AND ul.contrato_id = contrato_epis.contrato_id
      AND ul.ativo = true
  )
);
CREATE POLICY "Tenant read contrato_epis" ON public.contrato_epis FOR SELECT TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant insert contrato_epis" ON public.contrato_epis FOR INSERT TO authenticated WITH CHECK (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant update contrato_epis" ON public.contrato_epis FOR UPDATE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant delete contrato_epis" ON public.contrato_epis FOR DELETE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant read contrato_epis by unidade" ON public.contrato_epis FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.contratos c WHERE c.id = contrato_epis.contrato_id AND c.unidade_id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant insert contrato_epis by unidade" ON public.contrato_epis FOR INSERT TO authenticated WITH CHECK (
  EXISTS (SELECT 1 FROM public.contratos c WHERE c.id = contrato_epis.contrato_id AND c.unidade_id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant update contrato_epis by unidade" ON public.contrato_epis FOR UPDATE TO authenticated USING (
  EXISTS (SELECT 1 FROM public.contratos c WHERE c.id = contrato_epis.contrato_id AND c.unidade_id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant delete contrato_epis by unidade" ON public.contrato_epis FOR DELETE TO authenticated USING (
  EXISTS (SELECT 1 FROM public.contratos c WHERE c.id = contrato_epis.contrato_id AND c.unidade_id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant read contrato_epis from filiais" ON public.contrato_epis FOR SELECT TO authenticated USING (
  empresa_id IN (SELECT id FROM public.empresa_config WHERE empresa_pai_id = public.get_user_empresa_id(auth.uid()))
);

CREATE POLICY "Principal full access contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes FOR ALL TO authenticated
  USING (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id))
  WITH CHECK (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Tenant read contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes FOR SELECT TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant insert contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes FOR INSERT TO authenticated WITH CHECK (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant update contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes FOR UPDATE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant delete contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes FOR DELETE TO authenticated USING (empresa_id = public.get_user_empresa_id(auth.uid()));
CREATE POLICY "Contract user read contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.usuarios_liberados ul
    WHERE lower(ul.email) = lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text))
      AND ul.contrato_id = contrato_epis_movimentacoes.contrato_id
      AND ul.ativo = true
  )
);
CREATE POLICY "Tenant read contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.contratos c WHERE c.id = contrato_epis_movimentacoes.contrato_id AND c.unidade_id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant insert contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes FOR INSERT TO authenticated WITH CHECK (
  EXISTS (SELECT 1 FROM public.contratos c WHERE c.id = contrato_epis_movimentacoes.contrato_id AND c.unidade_id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant update contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes FOR UPDATE TO authenticated USING (
  EXISTS (SELECT 1 FROM public.contratos c WHERE c.id = contrato_epis_movimentacoes.contrato_id AND c.unidade_id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant delete contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes FOR DELETE TO authenticated USING (
  EXISTS (SELECT 1 FROM public.contratos c WHERE c.id = contrato_epis_movimentacoes.contrato_id AND c.unidade_id = public.get_user_empresa_id(auth.uid()))
);
CREATE POLICY "Tenant read contrato_mov from filiais" ON public.contrato_epis_movimentacoes FOR SELECT TO authenticated USING (
  empresa_id IN (SELECT id FROM public.empresa_config WHERE empresa_pai_id = public.get_user_empresa_id(auth.uid()))
);

-- 7. Restaurar policy anterior de entregas_importadas
CREATE POLICY "ler historico importado" ON public.entregas_importadas FOR SELECT TO authenticated USING (
  public.is_super_admin(auth.uid())
  OR (public.is_principal(auth.uid()) AND public.is_in_user_company_tree(auth.uid(), empresa_id))
  OR empresa_id = public.get_user_empresa_id(auth.uid())
  OR empresa_id IN (SELECT id FROM public.empresa_config WHERE empresa_pai_id = public.get_user_empresa_id(auth.uid()))
  OR empresa_id IN (SELECT empresa_pai_id FROM public.empresa_config WHERE id = public.get_user_empresa_id(auth.uid()))
);

COMMIT;
