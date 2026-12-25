-- ============================================================================
-- ONDA 3 — SEGURANÇA BACKEND, PERMISSÕES E RLS (EPISAFETY)
-- ============================================================================
-- Idempotente (pode ser executada mais de uma vez sem falhas).
-- Objetivos:
--   1. Corrigir is_super_admin(), is_principal(), has_permission() e search_path
--      das funções SECURITY DEFINER (ativo = true e bloqueios modulo:sem:acao).
--   2. Remover policy anônima e policies legadas permissivas em usuarios_liberados.
--   3. Adicionar contrato_id (aditivo) em entregas, preservando registros
--      legados (contrato_id IS NULL) e isolando estritamente contratos na
--      mesma unidade para usuários restritos a contrato.
--   4. Aplicar WITH CHECK explícito em todas as policies UPDATE.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ETAPA 1 — FUNÇÕES DE AUTORIZAÇÃO E ESCOPO
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_user_empresa_id(_user_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT empresa_id FROM public.profiles WHERE user_id = _user_id LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_in_user_company_tree(_user_id uuid, _empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.empresa_config
    WHERE id = _empresa_id
      AND (
        id = public.get_user_empresa_id(_user_id)
        OR empresa_pai_id = public.get_user_empresa_id(_user_id)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_empresa(_user_id uuid, _empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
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
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = _user_id
      AND ur.role::text = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_principal(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.usuarios_liberados ul
    JOIN auth.users au ON au.id = _user_id
    WHERE lower(btrim(ul.email)) = lower(btrim(au.email))
      AND ul.is_principal = true
      AND COALESCE(ul.ativo, true) = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_usuario_ativo(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT
    public.is_super_admin(_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.usuarios_liberados ul
      JOIN auth.users au ON au.id = _user_id
      WHERE lower(btrim(ul.email)) = lower(btrim(au.email))
        AND COALESCE(ul.ativo, true) = true
    );
$$;

CREATE OR REPLACE FUNCTION public.user_contrato_id(_user_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT CASE
    WHEN public.is_super_admin(_user_id) OR public.is_principal(_user_id) THEN NULL
    ELSE (
      SELECT ul.contrato_id
      FROM public.usuarios_liberados ul
      JOIN auth.users au ON au.id = _user_id
      WHERE lower(btrim(ul.email)) = lower(btrim(au.email))
        AND COALESCE(ul.ativo, true) = true
      LIMIT 1
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_empresa_do_usuario(_user_id uuid, _empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT
    _empresa_id IS NOT NULL
    AND (
      public.is_super_admin(_user_id)
      OR public.is_in_user_company_tree(_user_id, _empresa_id)
      OR EXISTS (
        SELECT 1
        FROM public.usuario_empresas ue
        JOIN auth.users au ON au.id = _user_id
        WHERE lower(btrim(ue.email)) = lower(btrim(au.email))
          AND (
            ue.empresa_id = _empresa_id
            OR EXISTS (
              SELECT 1
              FROM public.empresa_config ec
              WHERE ec.id = _empresa_id
                AND ec.empresa_pai_id = ue.empresa_id
            )
          )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _permission text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _perms text[];
  _mod text;
  _acao text;
  _base text;
BEGIN
  IF public.is_super_admin(_user_id) OR public.is_principal(_user_id) THEN
    RETURN true;
  END IF;

  SELECT ul.modulos_permitidos
    INTO _perms
    FROM public.usuarios_liberados ul
    JOIN auth.users au ON au.id = _user_id
   WHERE lower(btrim(ul.email)) = lower(btrim(au.email))
     AND COALESCE(ul.ativo, true) = true
   LIMIT 1;

  IF _perms IS NULL OR cardinality(_perms) = 0 THEN
    RETURN false;
  END IF;

  _mod := split_part(_permission, ':', 1);
  _acao := substr(_permission, length(_mod) + 2);

  -- Bloqueio explícito (modulo:sem:acao) tem precedência absoluta
  IF _acao <> '' AND (_mod || ':sem:' || _acao) = ANY(_perms) THEN
    RETURN false;
  END IF;

  -- Ações finas do módulo entregas dependem da respectiva ação base
  IF _mod = 'entregas' AND _acao IN ('fichas_aba', 'historico_aba') THEN
    _base := 'view';
  ELSIF _mod = 'entregas' AND _acao = 'registrar_devolucao' THEN
    _base := 'create';
  ELSIF _mod = 'entregas' AND _acao IN ('gerar_ficha', 'desfazer_devolucao', 'assinar_historico', 'link_assinatura') THEN
    _base := 'edit';
  ELSE
    _base := NULL;
  END IF;

  IF _base IS NOT NULL THEN
    RETURN public.has_permission(_user_id, _mod || ':' || _base);
  END IF;

  -- Chave exata ou chave legada sem ação
  IF _permission = ANY(_perms) OR _mod = ANY(_perms) THEN
    RETURN true;
  END IF;

  -- Compatibilidade legada: edit concede create
  IF _acao = 'create' AND (_mod || ':edit') = ANY(_perms) THEN
    RETURN true;
  END IF;

  -- Qualquer permissão granular do módulo (exceto bloqueios :sem:) concede view
  IF _acao = 'view' AND EXISTS (
    SELECT 1
    FROM unnest(_perms) AS p
    WHERE p LIKE (_mod || ':%')
      AND p NOT LIKE (_mod || ':sem:%')
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- ----------------------------------------------------------------------------
-- ETAPA 2 — FECHAR POLICIES PERMISSIVAS E ANÔNIMA EM usuarios_liberados
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS "Anon can check email" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Tenant read usuarios_liberados" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Tenant insert usuarios_liberados" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Tenant update usuarios_liberados" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Tenant delete usuarios_liberados" ON public.usuarios_liberados;

DROP POLICY IF EXISTS "Principal insert usuarios_liberados company tree" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Principal update usuarios_liberados company tree" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Principal read usuarios_liberados company tree" ON public.usuarios_liberados;
DROP POLICY IF EXISTS "Principal delete usuarios_liberados company tree" ON public.usuarios_liberados;

CREATE POLICY "Principal read usuarios_liberados company tree"
ON public.usuarios_liberados FOR SELECT TO authenticated
USING (
  public.is_principal(auth.uid())
  AND public.is_in_user_company_tree(auth.uid(), empresa_id)
);

CREATE POLICY "Principal insert usuarios_liberados company tree"
ON public.usuarios_liberados FOR INSERT TO authenticated
WITH CHECK (
  public.is_principal(auth.uid())
  AND public.is_in_user_company_tree(auth.uid(), empresa_id)
);

CREATE POLICY "Principal update usuarios_liberados company tree"
ON public.usuarios_liberados FOR UPDATE TO authenticated
USING (
  public.is_principal(auth.uid())
  AND public.is_in_user_company_tree(auth.uid(), empresa_id)
)
WITH CHECK (
  public.is_principal(auth.uid())
  AND public.is_in_user_company_tree(auth.uid(), empresa_id)
);

CREATE POLICY "Principal delete usuarios_liberados company tree"
ON public.usuarios_liberados FOR DELETE TO authenticated
USING (
  public.is_principal(auth.uid())
  AND public.is_in_user_company_tree(auth.uid(), empresa_id)
);

-- ----------------------------------------------------------------------------
-- ETAPA 3 — COLUNA ADITIVA contrato_id E RLS EM entregas
-- ----------------------------------------------------------------------------
-- Registros legados permanecem com contrato_id = NULL (sem suposição).
-- Usuários sem contrato fixo (user_contrato_id IS NULL) continuam vendo
-- entregas da empresa, inclusive legadas. Usuários com contrato fixo ficam
-- isolados estritamente ao seu contrato_id, mesmo quando dois contratos
-- compartilham a mesma unidade.

ALTER TABLE public.entregas
  ADD COLUMN IF NOT EXISTS contrato_id uuid REFERENCES public.contratos(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS entregas_contrato_id_idx
  ON public.entregas (contrato_id)
  WHERE contrato_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.entregas_default_contrato_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _contrato_usuario uuid;
BEGIN
  IF NEW.contrato_id IS NULL AND auth.uid() IS NOT NULL THEN
    _contrato_usuario := public.user_contrato_id(auth.uid());
    IF _contrato_usuario IS NOT NULL THEN
      NEW.contrato_id := _contrato_usuario;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_entregas_default_contrato ON public.entregas;
CREATE TRIGGER trg_entregas_default_contrato
  BEFORE INSERT ON public.entregas
  FOR EACH ROW
  EXECUTE FUNCTION public.entregas_default_contrato_id();

DROP POLICY IF EXISTS "Tenant read entregas" ON public.entregas;
DROP POLICY IF EXISTS "Tenant insert entregas" ON public.entregas;
DROP POLICY IF EXISTS "Tenant update entregas" ON public.entregas;
DROP POLICY IF EXISTS "Tenant delete entregas" ON public.entregas;
DROP POLICY IF EXISTS "Tenant read entregas from filiais" ON public.entregas;
DROP POLICY IF EXISTS "Tenant read entregas from parent company" ON public.entregas;
DROP POLICY IF EXISTS "Tenant insert entregas from parent company" ON public.entregas;
DROP POLICY IF EXISTS "Tenant update entregas from parent company" ON public.entregas;
DROP POLICY IF EXISTS "Tenant delete entregas from parent company" ON public.entregas;
DROP POLICY IF EXISTS "Tenant read entregas by contract" ON public.entregas;
DROP POLICY IF EXISTS "Tenant insert entregas by contract" ON public.entregas;
DROP POLICY IF EXISTS "Tenant update entregas by contract" ON public.entregas;
DROP POLICY IF EXISTS "Tenant read entregas by employee" ON public.entregas;
DROP POLICY IF EXISTS "Principal read entregas by employee company" ON public.entregas;
DROP POLICY IF EXISTS "Principal read entregas company tree" ON public.entregas;
DROP POLICY IF EXISTS "Principal insert entregas company tree" ON public.entregas;
DROP POLICY IF EXISTS "Principal update entregas company tree" ON public.entregas;
DROP POLICY IF EXISTS "Principal delete entregas company tree" ON public.entregas;

DROP POLICY IF EXISTS "Onda3 read entregas" ON public.entregas;
DROP POLICY IF EXISTS "Onda3 insert entregas" ON public.entregas;
DROP POLICY IF EXISTS "Onda3 update entregas" ON public.entregas;
DROP POLICY IF EXISTS "Onda3 delete entregas" ON public.entregas;

CREATE POLICY "Onda3 read entregas"
ON public.entregas FOR SELECT TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
  AND public.has_permission(auth.uid(), 'entregas:view')
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR entregas.contrato_id = public.user_contrato_id(auth.uid())
  )
);

CREATE POLICY "Onda3 insert entregas"
ON public.entregas FOR INSERT TO authenticated
WITH CHECK (
  public.is_usuario_ativo(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
  AND public.has_permission(auth.uid(), 'entregas:create')
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR (
      entregas.contrato_id = public.user_contrato_id(auth.uid())
      AND EXISTS (
        SELECT 1 FROM public.contratos c
        WHERE c.id = entregas.contrato_id
          AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
      )
    )
  )
);

CREATE POLICY "Onda3 update entregas"
ON public.entregas FOR UPDATE TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
  AND public.has_permission(auth.uid(), 'entregas:edit')
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR entregas.contrato_id = public.user_contrato_id(auth.uid())
  )
)
WITH CHECK (
  public.is_usuario_ativo(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
  AND public.has_permission(auth.uid(), 'entregas:edit')
  AND (
    entregas.contrato_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.contratos c
      WHERE c.id = entregas.contrato_id
        AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
    )
  )
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR entregas.contrato_id = public.user_contrato_id(auth.uid())
  )
);

CREATE POLICY "Onda3 delete entregas"
ON public.entregas FOR DELETE TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
  AND public.has_permission(auth.uid(), 'entregas:delete')
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR entregas.contrato_id = public.user_contrato_id(auth.uid())
  )
);

-- ----------------------------------------------------------------------------
-- ETAPA 4 — RLS E ISOLAMENTO POR CONTRATO EM contratos / contrato_epis / movimentações
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS "Principal full access contratos company tree" ON public.contratos;
DROP POLICY IF EXISTS "Tenant read contratos" ON public.contratos;
DROP POLICY IF EXISTS "Tenant insert contratos" ON public.contratos;
DROP POLICY IF EXISTS "Tenant update contratos" ON public.contratos;
DROP POLICY IF EXISTS "Tenant delete contratos" ON public.contratos;
DROP POLICY IF EXISTS "Tenant read contratos by unidade" ON public.contratos;
DROP POLICY IF EXISTS "Tenant update contratos by unidade" ON public.contratos;
DROP POLICY IF EXISTS "Tenant insert contratos by unidade" ON public.contratos;
DROP POLICY IF EXISTS "Contract user read contratos" ON public.contratos;

DROP POLICY IF EXISTS "Onda3 read contratos" ON public.contratos;
DROP POLICY IF EXISTS "Onda3 insert contratos" ON public.contratos;
DROP POLICY IF EXISTS "Onda3 update contratos" ON public.contratos;

CREATE POLICY "Principal full access contratos company tree"
ON public.contratos FOR ALL TO authenticated
USING (
  public.is_principal(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), unidade_id)
)
WITH CHECK (
  public.is_principal(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), unidade_id)
);

CREATE POLICY "Onda3 read contratos"
ON public.contratos FOR SELECT TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), unidade_id)
  AND (
    public.has_permission(auth.uid(), 'estoque_contrato:view')
    OR public.has_permission(auth.uid(), 'entregas:view')
    OR public.user_contrato_id(auth.uid()) = contratos.id
  )
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contratos.id = public.user_contrato_id(auth.uid())
  )
);

CREATE POLICY "Onda3 insert contratos"
ON public.contratos FOR INSERT TO authenticated
WITH CHECK (
  public.is_usuario_ativo(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), unidade_id)
  AND public.has_permission(auth.uid(), 'estoque_contrato:create')
  AND public.user_contrato_id(auth.uid()) IS NULL
);

CREATE POLICY "Onda3 update contratos"
ON public.contratos FOR UPDATE TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), unidade_id)
  AND public.has_permission(auth.uid(), 'estoque_contrato:edit')
  AND public.user_contrato_id(auth.uid()) IS NULL
)
WITH CHECK (
  public.is_usuario_ativo(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), unidade_id)
  AND public.has_permission(auth.uid(), 'estoque_contrato:edit')
  AND public.user_contrato_id(auth.uid()) IS NULL
);

DROP POLICY IF EXISTS "Principal full access contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Contract user read contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Tenant read contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Tenant insert contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Tenant update contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Tenant delete contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Tenant read contrato_epis by unidade" ON public.contrato_epis;
DROP POLICY IF EXISTS "Tenant insert contrato_epis by unidade" ON public.contrato_epis;
DROP POLICY IF EXISTS "Tenant update contrato_epis by unidade" ON public.contrato_epis;
DROP POLICY IF EXISTS "Tenant delete contrato_epis by unidade" ON public.contrato_epis;
DROP POLICY IF EXISTS "Tenant read contrato_epis from filiais" ON public.contrato_epis;

DROP POLICY IF EXISTS "Onda3 read contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Onda3 insert contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Onda3 update contrato_epis" ON public.contrato_epis;
DROP POLICY IF EXISTS "Onda3 delete contrato_epis" ON public.contrato_epis;

CREATE POLICY "Principal full access contrato_epis"
ON public.contrato_epis FOR ALL TO authenticated
USING (
  public.is_principal(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
)
WITH CHECK (
  public.is_principal(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
);

CREATE POLICY "Onda3 read contrato_epis"
ON public.contrato_epis FOR SELECT TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND (
    public.has_permission(auth.uid(), 'estoque_contrato:view')
    OR public.has_permission(auth.uid(), 'entregas:view')
  )
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis.contrato_id = public.user_contrato_id(auth.uid())
  )
);

CREATE POLICY "Onda3 insert contrato_epis"
ON public.contrato_epis FOR INSERT TO authenticated
WITH CHECK (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND public.has_permission(auth.uid(), 'estoque_contrato:create')
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis.contrato_id = public.user_contrato_id(auth.uid())
  )
);

CREATE POLICY "Onda3 update contrato_epis"
ON public.contrato_epis FOR UPDATE TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND (
    public.has_permission(auth.uid(), 'estoque_contrato:edit')
    OR public.has_permission(auth.uid(), 'entregas:create')
  )
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis.contrato_id = public.user_contrato_id(auth.uid())
  )
)
WITH CHECK (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND (
    public.has_permission(auth.uid(), 'estoque_contrato:edit')
    OR public.has_permission(auth.uid(), 'entregas:create')
  )
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis.contrato_id = public.user_contrato_id(auth.uid())
  )
);

CREATE POLICY "Onda3 delete contrato_epis"
ON public.contrato_epis FOR DELETE TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND public.has_permission(auth.uid(), 'estoque_contrato:delete')
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis.contrato_id = public.user_contrato_id(auth.uid())
  )
);

DROP POLICY IF EXISTS "Principal full access contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Contract user read contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Tenant read contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Tenant insert contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Tenant update contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Tenant delete contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Tenant read contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Tenant insert contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Tenant update contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Tenant delete contrato_epis_mov by unidade" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Tenant read contrato_mov from filiais" ON public.contrato_epis_movimentacoes;

DROP POLICY IF EXISTS "Onda3 read contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Onda3 insert contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Onda3 update contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;
DROP POLICY IF EXISTS "Onda3 delete contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes;

CREATE POLICY "Principal full access contrato_epis_movimentacoes"
ON public.contrato_epis_movimentacoes FOR ALL TO authenticated
USING (
  public.is_principal(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
)
WITH CHECK (
  public.is_principal(auth.uid())
  AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
);

CREATE POLICY "Onda3 read contrato_epis_movimentacoes"
ON public.contrato_epis_movimentacoes FOR SELECT TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis_movimentacoes.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND (
    public.has_permission(auth.uid(), 'estoque_contrato:view')
    OR public.has_permission(auth.uid(), 'entregas:view')
  )
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis_movimentacoes.contrato_id = public.user_contrato_id(auth.uid())
  )
);

CREATE POLICY "Onda3 insert contrato_epis_movimentacoes"
ON public.contrato_epis_movimentacoes FOR INSERT TO authenticated
WITH CHECK (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis_movimentacoes.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND (
    public.has_permission(auth.uid(), 'estoque_contrato:create')
    OR public.has_permission(auth.uid(), 'entregas:create')
  )
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis_movimentacoes.contrato_id = public.user_contrato_id(auth.uid())
  )
);

CREATE POLICY "Onda3 update contrato_epis_movimentacoes"
ON public.contrato_epis_movimentacoes FOR UPDATE TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis_movimentacoes.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND public.has_permission(auth.uid(), 'estoque_contrato:edit')
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis_movimentacoes.contrato_id = public.user_contrato_id(auth.uid())
  )
)
WITH CHECK (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis_movimentacoes.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND public.has_permission(auth.uid(), 'estoque_contrato:edit')
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis_movimentacoes.contrato_id = public.user_contrato_id(auth.uid())
  )
);

CREATE POLICY "Onda3 delete contrato_epis_movimentacoes"
ON public.contrato_epis_movimentacoes FOR DELETE TO authenticated
USING (
  public.is_usuario_ativo(auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.contratos c
    WHERE c.id = contrato_epis_movimentacoes.contrato_id
      AND public.is_empresa_do_usuario(auth.uid(), c.unidade_id)
  )
  AND public.has_permission(auth.uid(), 'estoque_contrato:delete')
  AND (
    public.user_contrato_id(auth.uid()) IS NULL
    OR contrato_epis_movimentacoes.contrato_id = public.user_contrato_id(auth.uid())
  )
);

-- ----------------------------------------------------------------------------
-- ETAPA 5 — RLS DE entregas_importadas (RESPEITANDO fichas_aba / historico_aba)
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS "ler historico importado" ON public.entregas_importadas;
CREATE POLICY "ler historico importado"
ON public.entregas_importadas FOR SELECT TO authenticated
USING (
  public.is_super_admin(auth.uid())
  OR (
    public.is_usuario_ativo(auth.uid())
    AND public.is_empresa_do_usuario(auth.uid(), empresa_id)
    AND (
      public.is_principal(auth.uid())
      OR public.has_permission(auth.uid(), 'entregas:historico_aba')
      OR public.has_permission(auth.uid(), 'entregas:fichas_aba')
    )
  )
);
