-- Arquitetura Google Drive como Storage Principal — Tabela de Metadados e Auditoria
-- Depende de is_super_admin(uuid), is_usuario_ativo(uuid), is_in_user_company_tree(uuid, uuid)
-- e public.audit_trigger() já existentes.

BEGIN;

CREATE TABLE IF NOT EXISTS public.arquivos_drive_metadados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa_config(id) ON DELETE CASCADE,
  modulo text NOT NULL CHECK (
    modulo IN (
      'DOCUMENTOS',
      'ENTREGAS_EPI',
      'INSPECOES',
      'ASO',
      'TREINAMENTOS',
      'RELATORIOS_PDF',
      'FOTOS',
      'BACKUPS',
      'DOCUMENTOS_GERAIS'
    )
  ),
  nome_original text NOT NULL,
  nome_armazenado text NOT NULL,
  mime_type text NOT NULL,
  tamanho_bytes bigint NOT NULL CHECK (tamanho_bytes >= 0 AND tamanho_bytes <= 104857600),
  drive_file_id text NOT NULL,
  drive_folder_id text,
  caminho_logico text NOT NULL,
  hash_sha256 text NOT NULL,
  usuario_upload uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'excluido', 'migrando', 'quarentena')),
  origem_bucket text,
  origem_path text,
  referencia_tabela text,
  referencia_id text,
  migrado_validado boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_arquivos_drive_empresa_modulo_status
  ON public.arquivos_drive_metadados (empresa_id, modulo, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_arquivos_drive_file_id
  ON public.arquivos_drive_metadados (drive_file_id);

CREATE INDEX IF NOT EXISTS idx_arquivos_drive_hash
  ON public.arquivos_drive_metadados (empresa_id, hash_sha256);

CREATE UNIQUE INDEX IF NOT EXISTS idx_arquivos_drive_origem_unica
  ON public.arquivos_drive_metadados (origem_bucket, origem_path)
  WHERE origem_bucket IS NOT NULL AND origem_path IS NOT NULL;

CREATE OR REPLACE FUNCTION public.atualizar_timestamp_arquivos_drive()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.atualizar_timestamp_arquivos_drive() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_arquivos_drive_updated_at ON public.arquivos_drive_metadados;
CREATE TRIGGER trg_arquivos_drive_updated_at
  BEFORE UPDATE ON public.arquivos_drive_metadados
  FOR EACH ROW
  EXECUTE FUNCTION public.atualizar_timestamp_arquivos_drive();

DROP TRIGGER IF EXISTS audit_arquivos_drive_metadados ON public.arquivos_drive_metadados;
CREATE TRIGGER audit_arquivos_drive_metadados
  AFTER INSERT OR UPDATE OR DELETE ON public.arquivos_drive_metadados
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_trigger();

ALTER TABLE public.arquivos_drive_metadados ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant select arquivos_drive_metadados" ON public.arquivos_drive_metadados;
CREATE POLICY "Tenant select arquivos_drive_metadados"
ON public.arquivos_drive_metadados
FOR SELECT
TO authenticated
USING (
  public.is_super_admin(auth.uid())
  OR (
    public.is_usuario_ativo(auth.uid())
    AND public.is_in_user_company_tree(auth.uid(), empresa_id)
    AND status <> 'quarentena'
  )
);

-- Mutações em arquivos_drive_metadados passam pelas Edge Functions autorizadas
-- (service_role), impedindo adulteração de hash_sha256 ou drive_file_id via PostgREST.
DROP POLICY IF EXISTS "Tenant insert arquivos_drive_metadados" ON public.arquivos_drive_metadados;
CREATE POLICY "Tenant insert arquivos_drive_metadados"
ON public.arquivos_drive_metadados
FOR INSERT
TO authenticated
WITH CHECK (public.is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "Tenant update arquivos_drive_metadados" ON public.arquivos_drive_metadados;
CREATE POLICY "Tenant update arquivos_drive_metadados"
ON public.arquivos_drive_metadados
FOR UPDATE
TO authenticated
USING (public.is_super_admin(auth.uid()))
WITH CHECK (public.is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "SuperAdmin delete arquivos_drive_metadados" ON public.arquivos_drive_metadados;
CREATE POLICY "SuperAdmin delete arquivos_drive_metadados"
ON public.arquivos_drive_metadados
FOR DELETE
TO authenticated
USING (public.is_super_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.resumo_armazenamento_drive(p_empresa_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_res jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF NOT (
    public.is_super_admin(v_uid)
    OR (public.is_usuario_ativo(v_uid) AND public.is_in_user_company_tree(v_uid, p_empresa_id))
  ) THEN
    RAISE EXCEPTION 'Sem permissão para esta empresa';
  END IF;

  SELECT jsonb_build_object(
    'empresa_id', p_empresa_id,
    'total_arquivos_ativos', COALESCE(COUNT(*) FILTER (WHERE status = 'ativo'), 0),
    'total_bytes_ativos', COALESCE(SUM(tamanho_bytes) FILTER (WHERE status = 'ativo'), 0),
    'total_excluidos', COALESCE(COUNT(*) FILTER (WHERE status = 'excluido'), 0),
    'total_migrados', COALESCE(COUNT(*) FILTER (WHERE migrado_validado = true), 0),
    'por_modulo', COALESCE(
      (
        SELECT jsonb_object_agg(m.modulo, jsonb_build_object('arquivos', m.qtd, 'bytes', m.bytes))
        FROM (
          SELECT modulo, COUNT(*) AS qtd, COALESCE(SUM(tamanho_bytes), 0) AS bytes
          FROM public.arquivos_drive_metadados
          WHERE empresa_id = p_empresa_id AND status = 'ativo'
          GROUP BY modulo
        ) m
      ),
      '{}'::jsonb
    )
  )
  INTO v_res
  FROM public.arquivos_drive_metadados
  WHERE empresa_id = p_empresa_id;

  RETURN v_res;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.resumo_armazenamento_drive(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resumo_armazenamento_drive(uuid) TO authenticated, service_role;

COMMIT;
