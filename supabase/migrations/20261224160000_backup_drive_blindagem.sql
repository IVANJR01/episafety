-- Blindagem completa da arquitetura de backup Google Drive-first:
--   1) Metadados de integridade (sha256, tamanho_bytes, validação e recuperação real)
--      em public.backup_drive_enviados + suporte a troca explícita de conta OAuth;
--   2) Controle de concorrência atômico via public.backup_locks com TTL;
--   3) Encerramento seguro de execuções zumbis (protegido contra travas ativas) e trilha no audit_log;
--   4) Auditoria automática (audit_trigger / trigger dedicado) nas tabelas de backup;
--   5) Diagnóstico fail-closed em public.drive_status() (LEFT JOIN) e backup_diagnostico_limpeza_storage().
--
-- ATENÇÃO: Esta migration apenas prepara a estrutura local. NÃO aplica nem exclui
-- nenhum arquivo no Supabase Storage nem altera segredos do Vault.

BEGIN;

-- ── 1. Integridade, rastreabilidade e controle de troca de conta ────────────
ALTER TABLE public.backup_drive_enviados
  ADD COLUMN IF NOT EXISTS sha256 text,
  ADD COLUMN IF NOT EXISTS tamanho_bytes bigint,
  ADD COLUMN IF NOT EXISTS validado_em timestamptz,
  ADD COLUMN IF NOT EXISTS recuperacao_verificada_em timestamptz,
  ADD COLUMN IF NOT EXISTS drive_pai_id text;

CREATE INDEX IF NOT EXISTS idx_backup_drive_enviados_validado
  ON public.backup_drive_enviados (validado_em DESC)
  WHERE validado_em IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_backup_drive_enviados_recup_pendente
  ON public.backup_drive_enviados (caminho)
  WHERE validado_em IS NOT NULL AND recuperacao_verificada_em IS NULL;

-- Índice keyset determinístico para exportação paginada do audit_log sem OFFSET nem sort completo.
CREATE INDEX IF NOT EXISTS idx_audit_log_occurred_at_id
  ON public.audit_log (occurred_at ASC, id ASC);

ALTER TABLE public.backup_drive_config
  ADD COLUMN IF NOT EXISTS ultima_recuperacao_ok_em timestamptz;

ALTER TABLE public.backup_drive_estados
  ADD COLUMN IF NOT EXISTS trocar_conta boolean NOT NULL DEFAULT false;

-- ── 2. Controle de concorrência entre cron jobs e execuções manuais ─────────
CREATE TABLE IF NOT EXISTS public.backup_locks (
  chave text PRIMARY KEY,
  execucao_id uuid NOT NULL,
  adquirido_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL
);

ALTER TABLE public.backup_locks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.backup_locks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.backup_locks TO authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public.backup_locks TO service_role;

DROP POLICY IF EXISTS "super admin le backup_locks" ON public.backup_locks;
CREATE POLICY "super admin le backup_locks" ON public.backup_locks
  FOR SELECT
  TO authenticated
  USING (public.is_super_admin(auth.uid()));

-- Adquire trava exclusiva com expiração automática para evitar deadlock se uma Edge Function cair.
CREATE OR REPLACE FUNCTION public.backup_adquirir_trava(
  p_chave text,
  p_execucao_id uuid,
  p_ttl_segundos integer DEFAULT 300
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_ttl integer := GREATEST(30, LEAST(COALESCE(p_ttl_segundos, 300), 1800));
  v_chave text;
BEGIN
  IF COALESCE(pg_catalog.btrim(p_chave), '') = '' OR p_execucao_id IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.backup_locks (chave, execucao_id, adquirido_em, expira_em)
  VALUES (
    p_chave,
    p_execucao_id,
    now(),
    now() + pg_catalog.make_interval(secs => v_ttl)
  )
  ON CONFLICT (chave) DO UPDATE
    SET execucao_id = EXCLUDED.execucao_id,
        adquirido_em = now(),
        expira_em = EXCLUDED.expira_em
    WHERE public.backup_locks.expira_em <= now()
       OR public.backup_locks.execucao_id = EXCLUDED.execucao_id
  RETURNING public.backup_locks.chave INTO v_chave;

  RETURN v_chave IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.backup_liberar_trava(
  p_chave text,
  p_execucao_id uuid
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $$
  DELETE FROM public.backup_locks
  WHERE chave = p_chave
    AND execucao_id = p_execucao_id;
$$;

-- Encerra execuções antigas que ficaram presas em 'rodando' (somente sem trava ativa) e grava detalhes.
CREATE OR REPLACE FUNCTION public.backup_encerrar_zumbis(
  p_minutos integer DEFAULT 15
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_total integer := 0;
  v_mins integer := GREATEST(1, COALESCE(p_minutos, 15));
BEGIN
  UPDATE public.backup_execucoes e
  SET status = 'erro',
      terminado_em = now(),
      erro = COALESCE(
        NULLIF(pg_catalog.btrim(e.erro), ''),
        'Execução interrompida antes de finalizar (timeout ou limite de recursos da função).'
      ),
      detalhes = COALESCE(e.detalhes, '{}'::jsonb) || jsonb_build_object(
        'encerrado_como_zumbi_em', now(),
        'motivo_zumbi', 'timeout_ou_interrupcao_abrupta',
        'limite_minutos', v_mins
      )
  WHERE e.status = 'rodando'
    AND e.iniciado_em < now() - pg_catalog.make_interval(mins => v_mins)
    AND NOT EXISTS (
      SELECT 1 FROM public.backup_locks l
      WHERE l.execucao_id = e.id
        AND l.expira_em > now()
    );

  GET DIAGNOSTICS v_total = ROW_COUNT;
  RETURN v_total;
END;
$$;

-- Registra rejeição por concorrência no audit_log sem poluir backup_execucoes com falso erro.
CREATE OR REPLACE FUNCTION public.backup_registrar_concorrencia(
  p_modo text,
  p_motivo text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $$
  INSERT INTO public.audit_log (action, entity_type, entity_id, new_data)
  VALUES (
    'CONCORRENCIA_BLOQUEADA',
    'backup_execucoes',
    COALESCE(NULLIF(pg_catalog.btrim(p_modo), ''), 'desconhecido'),
    jsonb_build_object('modo', p_modo, 'motivo', p_motivo, 'ocorrido_em', now())
  );
$$;

REVOKE ALL ON FUNCTION public.backup_adquirir_trava(text, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.backup_liberar_trava(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.backup_encerrar_zumbis(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.backup_registrar_concorrencia(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backup_adquirir_trava(text, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.backup_liberar_trava(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.backup_encerrar_zumbis(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.backup_registrar_concorrencia(text, text) TO service_role;

-- ── 3. Auditoria das tabelas de backup (sem ruído nem crescimento em cascata) ─
-- Em backup_execucoes, ignora atualizações puramente cosméticas (ping de checagem OAuth M3)
-- preservando criação, conclusão, erro e encerramento de zumbis.
CREATE OR REPLACE FUNCTION public.audit_backup_execucoes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_id text := COALESCE(NEW.id::text, OLD.id::text);
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IS NOT DISTINCT FROM NEW.status
      AND OLD.erro IS NOT DISTINCT FROM NEW.erro
      AND OLD.pasta IS NOT DISTINCT FROM NEW.pasta
      AND OLD.tabelas IS NOT DISTINCT FROM NEW.tabelas
      AND OLD.linhas IS NOT DISTINCT FROM NEW.linhas
      AND OLD.arquivos_copiados IS NOT DISTINCT FROM NEW.arquivos_copiados
      AND OLD.arquivos_pendentes IS NOT DISTINCT FROM NEW.arquivos_pendentes
      AND OLD.bytes_copiados IS NOT DISTINCT FROM NEW.bytes_copiados
      AND COALESCE(OLD.detalhes ->> 'encerrado_como_zumbi_em', '')
          IS NOT DISTINCT FROM COALESCE(NEW.detalhes ->> 'encerrado_como_zumbi_em', '')
    THEN
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO public.audit_log (
    user_id,
    user_email,
    action,
    entity_type,
    entity_id,
    old_data,
    new_data
  )
  VALUES (
    auth.uid(),
    NULLIF(v_email, ''),
    TG_OP,
    TG_TABLE_NAME,
    v_id,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_backup_execucoes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS audit_backup_execucoes ON public.backup_execucoes;
CREATE TRIGGER audit_backup_execucoes
  AFTER INSERT OR UPDATE OR DELETE ON public.backup_execucoes
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_backup_execucoes();

DROP TRIGGER IF EXISTS audit_backup_drive_config ON public.backup_drive_config;
CREATE TRIGGER audit_backup_drive_config
  AFTER INSERT OR UPDATE OR DELETE ON public.backup_drive_config
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_trigger();

-- Audita todas as exclusões, ações autenticadas por usuário, manifestos diários e alterações
-- de integridade (drive_id/hash/tamanho), suprimindo upserts/carimbos rotineiros em lote pelo worker.
CREATE OR REPLACE FUNCTION public.audit_backup_drive_enviados()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_caminho text := COALESCE(NEW.caminho, OLD.caminho);
  v_eh_manifesto_dia boolean := (
    v_caminho ~ '^dia:[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    OR v_caminho ~ '/manifesto\.json$'
  );
  v_integridade_alterada boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NULL AND NOT v_eh_manifesto_dia THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.drive_id IS NOT DISTINCT FROM NEW.drive_id
      AND OLD.drive_pai_id IS NOT DISTINCT FROM NEW.drive_pai_id
      AND OLD.sha256 IS NOT DISTINCT FROM NEW.sha256
      AND OLD.tamanho_bytes IS NOT DISTINCT FROM NEW.tamanho_bytes
      AND OLD.validado_em IS NOT DISTINCT FROM NEW.validado_em
      AND OLD.recuperacao_verificada_em IS NOT DISTINCT FROM NEW.recuperacao_verificada_em
    THEN
      RETURN NEW;
    END IF;

    v_integridade_alterada := (
      OLD.drive_id IS DISTINCT FROM NEW.drive_id
      OR OLD.drive_pai_id IS DISTINCT FROM NEW.drive_pai_id
      OR OLD.sha256 IS DISTINCT FROM NEW.sha256
      OR OLD.tamanho_bytes IS DISTINCT FROM NEW.tamanho_bytes
      OR (OLD.validado_em IS NOT NULL AND NEW.validado_em IS DISTINCT FROM OLD.validado_em)
      OR (OLD.recuperacao_verificada_em IS NOT NULL AND NEW.recuperacao_verificada_em IS DISTINCT FROM OLD.recuperacao_verificada_em)
    );

    IF v_uid IS NULL AND NOT v_integridade_alterada AND NOT v_eh_manifesto_dia THEN
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO public.audit_log (
    user_id,
    user_email,
    action,
    entity_type,
    entity_id,
    old_data,
    new_data
  )
  VALUES (
    v_uid,
    NULLIF(v_email, ''),
    TG_OP,
    TG_TABLE_NAME,
    v_caminho,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN jsonb_build_object(
      'caminho', OLD.caminho,
      'drive_id', OLD.drive_id,
      'drive_pai_id', OLD.drive_pai_id,
      'sha256', OLD.sha256,
      'tamanho_bytes', OLD.tamanho_bytes,
      'validado_em', OLD.validado_em,
      'recuperacao_verificada_em', OLD.recuperacao_verificada_em
    ) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN jsonb_build_object(
      'caminho', NEW.caminho,
      'drive_id', NEW.drive_id,
      'drive_pai_id', NEW.drive_pai_id,
      'sha256', NEW.sha256,
      'tamanho_bytes', NEW.tamanho_bytes,
      'validado_em', NEW.validado_em,
      'recuperacao_verificada_em', NEW.recuperacao_verificada_em
    ) ELSE NULL END
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_backup_drive_enviados() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS audit_backup_drive_enviados ON public.backup_drive_enviados;
CREATE TRIGGER audit_backup_drive_enviados
  AFTER INSERT OR UPDATE OR DELETE ON public.backup_drive_enviados
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_backup_drive_enviados();

-- ── 4. Diagnóstico completo em drive_status() (LEFT JOIN seguro) ────────────
CREATE OR REPLACE FUNCTION public.drive_status()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  WITH flags AS (
    SELECT
      EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'google_drive_client_id') AS tem_client_id,
      EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'google_drive_client_secret') AS tem_client_secret,
      EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'google_drive_refresh_token') AS tem_refresh_token
  )
  SELECT CASE
    WHEN auth.uid() IS NULL OR NOT public.is_super_admin(auth.uid()) THEN NULL
    ELSE jsonb_build_object(
      'tem_credenciais', (f.tem_client_id AND f.tem_client_secret),
      'tem_client_id', f.tem_client_id,
      'tem_client_secret', f.tem_client_secret,
      'conectado', (f.tem_client_id AND f.tem_client_secret AND f.tem_refresh_token),
      'diagnostico_oauth', CASE
        WHEN NOT f.tem_client_id OR NOT f.tem_client_secret THEN 'Credenciais OAuth (Client ID / Client Secret) ausentes no Vault.'
        WHEN NOT f.tem_refresh_token THEN 'Credenciais salvas; falta concluir a autorização OAuth do Google (refresh_token ausente).'
        ELSE 'OAuth configurado no Vault.'
      END,
      'conectado_em', c.conectado_em,
      'conta_email', c.conta_email,
      'ultimo_envio_em', c.ultimo_envio_em,
      'ultimo_erro', c.ultimo_erro,
      'ultima_recuperacao_ok_em', c.ultima_recuperacao_ok_em,
      'dias_no_drive', (SELECT count(*) FROM public.backup_drive_enviados WHERE caminho LIKE 'dia:%' AND caminho NOT LIKE 'dia:%/%'),
      'dias_validados_no_drive', (SELECT count(*) FROM public.backup_drive_enviados WHERE caminho LIKE 'dia:%' AND caminho NOT LIKE 'dia:%/%' AND validado_em IS NOT NULL AND recuperacao_verificada_em IS NOT NULL),
      'arquivos_no_drive', (SELECT count(*) FROM public.backup_drive_enviados WHERE caminho LIKE 'arq:%'),
      'arquivos_validados_no_drive', (SELECT count(*) FROM public.backup_drive_enviados WHERE caminho LIKE 'arq:%' AND validado_em IS NOT NULL),
      'arquivos_recuperacao_verificada', (SELECT count(*) FROM public.backup_drive_enviados WHERE caminho LIKE 'arq:%' AND validado_em IS NOT NULL AND recuperacao_verificada_em IS NOT NULL),
      'bytes_no_drive', (SELECT COALESCE(sum(tamanho_bytes), 0)::bigint FROM public.backup_drive_enviados WHERE validado_em IS NOT NULL)
    )
  END
  FROM flags f
  LEFT JOIN public.backup_drive_config c ON c.id = true
$$;

REVOKE ALL ON FUNCTION public.drive_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.drive_status() TO authenticated, service_role;

-- ── 5. Auditoria fail-closed (whitelist positiva) para elegibilidade de limpeza ──
CREATE OR REPLACE FUNCTION public.backup_diagnostico_limpeza_storage()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT CASE
    WHEN COALESCE(auth.role(), '') = 'service_role'
      OR (auth.uid() IS NOT NULL AND public.is_super_admin(auth.uid()))
    THEN jsonb_build_object(
      'espelho_arquivos_total', (
        SELECT count(*) FROM storage.objects o
        WHERE o.bucket_id = 'backups-sistema' AND o.name LIKE 'arquivos/%'
      ),
      'espelho_arquivos_bytes', (
        SELECT COALESCE(sum((o.metadata->>'size')::bigint), 0)::bigint FROM storage.objects o
        WHERE o.bucket_id = 'backups-sistema' AND o.name LIKE 'arquivos/%'
      ),
      'espelho_validados_no_drive', (
        SELECT count(*) FROM storage.objects o
        JOIN public.backup_drive_enviados e
          ON e.caminho = 'arq:' || substring(o.name FROM '^arquivos/(.+)$')
        WHERE o.bucket_id = 'backups-sistema'
          AND o.name LIKE 'arquivos/%'
          AND e.validado_em IS NOT NULL
      ),
      'espelho_recuperacao_verificada_no_drive', (
        SELECT count(*) FROM storage.objects o
        JOIN public.backup_drive_enviados e
          ON e.caminho = 'arq:' || substring(o.name FROM '^arquivos/(.+)$')
        WHERE o.bucket_id = 'backups-sistema'
          AND o.name LIKE 'arquivos/%'
          AND e.validado_em IS NOT NULL
          AND e.recuperacao_verificada_em IS NOT NULL
      ),
      'espelho_com_original_ativo', (
        SELECT count(*) FROM storage.objects o
        WHERE o.bucket_id = 'backups-sistema'
          AND o.name LIKE 'arquivos/%'
          AND EXISTS (
            SELECT 1 FROM storage.objects orig
            WHERE orig.bucket_id = split_part(o.name, '/', 2)
              AND orig.name = regexp_replace(o.name, '^arquivos/[^/]+/', '')
          )
      ),
      'dias_diario_total', (
        SELECT count(DISTINCT split_part(o.name, '/', 2))
        FROM storage.objects o
        WHERE o.bucket_id = 'backups-sistema' AND o.name LIKE 'diario/%'
      ),
      'dias_diario_validados_e_recuperados_no_drive', (
        SELECT count(*)
        FROM public.backup_drive_enviados e
        WHERE e.caminho LIKE 'dia:%'
          AND e.caminho NOT LIKE 'dia:%/%'
          AND e.validado_em IS NOT NULL
          AND e.recuperacao_verificada_em IS NOT NULL
      )
    )
    ELSE NULL
  END
$$;

REVOKE ALL ON FUNCTION public.backup_diagnostico_limpeza_storage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.backup_diagnostico_limpeza_storage() TO authenticated, service_role;

COMMIT;
