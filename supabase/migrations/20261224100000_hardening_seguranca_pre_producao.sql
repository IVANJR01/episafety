-- Hardening Final de Segurança Pré-Produção (EpiSafety)
-- Itens cobertos:
-- 1. public.profiles: restringe SELECT à própria conta, Super Admin ou árvore da empresa (usuário ativo)
-- 2. public.aso_verificacao: remove SELECT público irrestrito e cria RPC verificar_aso_por_hash(text) com CPF mascarado
-- 3. public.vw_extintores_situacao: garante security_invoker = true
-- 4. storage.buckets: torna privados os buckets sensíveis (inspecoes, conformidades, videos-treinamento, fotos-reconhecimento)
-- 5. storage.objects: remove policies permissivas globais e aplica isolamento por empresa_id / super_admin

BEGIN;

-- ============================================================================
-- 1. PUBLIC.PROFILES — Remover leitura global cross-tenant
-- ============================================================================
DROP POLICY IF EXISTS "Users can view all profiles" ON public.profiles;
DROP POLICY IF EXISTS "Tenant view profiles" ON public.profiles;

CREATE POLICY "Tenant view profiles"
ON public.profiles
FOR SELECT
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_super_admin(auth.uid())
  OR (
    public.is_usuario_ativo(auth.uid())
    AND empresa_id IS NOT NULL
    AND public.is_in_user_company_tree(auth.uid(), empresa_id)
  )
);

-- ============================================================================
-- 2. PUBLIC.ASO_VERIFICACAO — Remover SELECT público e expor RPC segura por hash
-- ============================================================================
DROP POLICY IF EXISTS "aso_verif_public_select" ON public.aso_verificacao;
DROP POLICY IF EXISTS "Tenant select aso_verificacao" ON public.aso_verificacao;

CREATE POLICY "Tenant select aso_verificacao"
ON public.aso_verificacao
FOR SELECT
TO authenticated
USING (
  public.is_super_admin(auth.uid())
  OR (
    public.is_usuario_ativo(auth.uid())
    AND public.is_in_user_company_tree(auth.uid(), empresa_id)
  )
);

CREATE OR REPLACE FUNCTION public.verificar_aso_por_hash(p_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_hash text := btrim(coalesce(p_hash, ''));
  v_aso_id uuid;
  v_res jsonb;
BEGIN
  IF length(v_hash) < 8 THEN
    RETURN NULL;
  END IF;

  SELECT av.aso_id
    INTO v_aso_id
    FROM public.aso_verificacao av
   WHERE av.hash = v_hash
   LIMIT 1;

  IF v_aso_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'numero_aso', a.numero_aso,
    'tipo_exame', a.tipo_exame,
    'data_emissao', a.data_emissao,
    'data_vencimento', a.data_vencimento,
    'status', a.status,
    'status_aptidao', a.status_aptidao,
    'funcionarios', jsonb_build_object(
      'nome', f.nome,
      'cpf_mascarado', CASE
        WHEN length(regexp_replace(coalesce(f.cpf, ''), '\D', '', 'g')) = 11 THEN
          '***.' || substr(regexp_replace(f.cpf, '\D', '', 'g'), 4, 3) || '.' || substr(regexp_replace(f.cpf, '\D', '', 'g'), 7, 3) || '-**'
        ELSE '***'
      END
    ),
    'empresa_config', jsonb_build_object(
      'nome', ec.nome,
      'cnpj', ec.cnpj
    )
  )
  INTO v_res
  FROM public.asos a
  LEFT JOIN public.funcionarios f ON f.id = a.funcionario_id
  LEFT JOIN public.empresa_config ec ON ec.id = a.empresa_id
  WHERE a.id = v_aso_id
  LIMIT 1;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.verificar_aso_por_hash(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verificar_aso_por_hash(text) TO anon, authenticated;

-- ============================================================================
-- 3. VIEW vw_extintores_situacao — Garantir security_invoker = true
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.vw_extintores_situacao') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.vw_extintores_situacao SET (security_invoker = true)';
  END IF;
END $$;

-- ============================================================================
-- 4. STORAGE.BUCKETS — Tornar privados os buckets sensíveis
-- ============================================================================
UPDATE storage.buckets
   SET public = false
 WHERE id IN ('inspecoes', 'conformidades', 'videos-treinamento', 'fotos-reconhecimento')
   AND public IS DISTINCT FROM false;

-- ============================================================================
-- 5. STORAGE.OBJECTS — Isolamento multiempresa nos buckets restantes
-- ============================================================================
-- Remover políticas permissivas antigas sem isolamento por empresa
DROP POLICY IF EXISTS "Allow authenticated delete" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated updates" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated uploads" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete empresa assets" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update empresa assets" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload empresa assets" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete own documents" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload documents" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can view documents" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload backups" ON storage.objects;

-- Remover políticas novas para garantir idempotência
DROP POLICY IF EXISTS "doc_treinamento_select_tenant" ON storage.objects;
DROP POLICY IF EXISTS "doc_treinamento_insert_tenant" ON storage.objects;
DROP POLICY IF EXISTS "doc_treinamento_update_tenant" ON storage.objects;
DROP POLICY IF EXISTS "doc_treinamento_delete_tenant" ON storage.objects;

DROP POLICY IF EXISTS "empresa_assets_select_tenant" ON storage.objects;
DROP POLICY IF EXISTS "empresa_assets_insert_tenant" ON storage.objects;
DROP POLICY IF EXISTS "empresa_assets_update_tenant" ON storage.objects;
DROP POLICY IF EXISTS "empresa_assets_delete_tenant" ON storage.objects;

DROP POLICY IF EXISTS "logos_select_tenant" ON storage.objects;
DROP POLICY IF EXISTS "logos_insert_tenant" ON storage.objects;
DROP POLICY IF EXISTS "logos_update_tenant" ON storage.objects;
DROP POLICY IF EXISTS "logos_delete_tenant" ON storage.objects;

DROP POLICY IF EXISTS "backups_super_admin_all" ON storage.objects;

-- documentos-treinamento: padrão <empresa_id>/...
CREATE POLICY "doc_treinamento_select_tenant"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'documentos-treinamento'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

CREATE POLICY "doc_treinamento_insert_tenant"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'documentos-treinamento'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

CREATE POLICY "doc_treinamento_update_tenant"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'documentos-treinamento'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
)
WITH CHECK (
  bucket_id = 'documentos-treinamento'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

CREATE POLICY "doc_treinamento_delete_tenant"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'documentos-treinamento'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

-- empresa-assets: exige prefixo <empresa_id>/... ou super_admin
CREATE POLICY "empresa_assets_select_tenant"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'empresa-assets'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

CREATE POLICY "empresa_assets_insert_tenant"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'empresa-assets'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

CREATE POLICY "empresa_assets_update_tenant"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'empresa-assets'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
)
WITH CHECK (
  bucket_id = 'empresa-assets'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

CREATE POLICY "empresa_assets_delete_tenant"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'empresa-assets'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

-- logos: exige prefixo <empresa_id>/... ou super_admin
CREATE POLICY "logos_select_tenant"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'logos'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

CREATE POLICY "logos_insert_tenant"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'logos'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

CREATE POLICY "logos_update_tenant"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'logos'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
)
WITH CHECK (
  bucket_id = 'logos'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

CREATE POLICY "logos_delete_tenant"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'logos'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      public.is_usuario_ativo(auth.uid())
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  )
);

-- backups: exclusivo para Super Admin
CREATE POLICY "backups_super_admin_all"
ON storage.objects FOR ALL TO authenticated
USING (
  bucket_id = 'backups'
  AND public.is_super_admin(auth.uid())
)
WITH CHECK (
  bucket_id = 'backups'
  AND public.is_super_admin(auth.uid())
);

COMMIT;
