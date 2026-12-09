-- =============================================================================
-- BLOCO 3 — Extintores separados por empresa (falha A1)
-- =============================================================================
--
-- APLICADA em 09/12/2026 (23:39 UTC), com aprovação expressa do responsável.
-- (O texto abaixo da linha BEGIN é exatamente o que foi enviado ao banco;
--  só este cabeçalho foi atualizado depois.)
--
-- Falha A1 (auditoria de 09/12/2026):
--   * extintores, extintor_inspecoes, extintor_manutencoes,
--     extintores_cadastros_apoio: política FOR ALL para authenticated com
--     USING (true) WITH CHECK (true) → qualquer usuário logado, de qualquer
--     cliente, lê, inclui, altera e apaga extintores de todos os clientes.
--   * extintores, extintor_inspecoes, extintor_manutencoes: política SELECT
--     para anon com USING (true) → qualquer pessoa sem login lê tudo.
--   * vw_extintores_situacao: view do dono do banco SEM security_invoker →
--     ignora a RLS das tabelas; legível por anon e por qualquer logado.
--
-- O que muda (nada é apagado nem criado):
--   1. As 4 políticas "*_all_auth" passam a exigir a empresa ativa
--      autorizada, na leitura (USING) e na gravação (WITH CHECK):
--        is_active_empresa(auth.uid(), empresa_id)
--      Em inspeções e manutenções, a gravação exige também que o extintor
--      apontado seja da mesma empresa da linha.
--   2. As 3 políticas "*_anon_read" passam a USING (false): o visitante
--      deixa de ler as tabelas. A página pública do QR Code continua
--      funcionando, porque usa a função extintor_consultar_qr (SECURITY
--      DEFINER, não depende dessas políticas).
--   3. A view passa a security_invoker = on: obedece à RLS de quem consulta.
--
-- Não muda: GRANTs, funções, gatilhos, outras políticas, outras views, dados.
-- service_role (servidor) ignora RLS e continua com acesso total.
--
-- Desfazer: supabase/rollback/20261209233956_bloco3_extintores_politicas.sql
-- =============================================================================

BEGIN;

-- 1. Trava de segurança: tudo exatamente como auditado, senão para.
DO $$
DECLARE
  _t text;
  _n int;
  _sem_empresa int;
BEGIN
  FOREACH _t IN ARRAY ARRAY['extintores','extintor_inspecoes','extintor_manutencoes','extintores_cadastros_apoio'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || _t)::regclass) THEN
      RAISE EXCEPTION 'RLS desligado em %. Nada foi alterado.', _t;
    END IF;
    EXECUTE format('SELECT count(*) FROM public.%I WHERE empresa_id IS NULL', _t) INTO _sem_empresa;
    IF _sem_empresa > 0 THEN
      RAISE EXCEPTION 'Tabela % tem % linha(s) sem empresa_id. Nada foi alterado.', _t, _sem_empresa;
    END IF;
  END LOOP;

  -- exatamente as 7 políticas auditadas, e nenhuma outra nessas tabelas
  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('extintores','extintor_inspecoes','extintor_manutencoes','extintores_cadastros_apoio');
  IF _n <> 7 THEN
    RAISE EXCEPTION 'As 4 tabelas têm % políticas (esperado 7). Nada foi alterado.', _n;
  END IF;
  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public' AND (
         (tablename, policyname) IN (('extintores','extintores_all_auth'),
                                     ('extintor_inspecoes','ext_inspecoes_all_auth'),
                                     ('extintor_manutencoes','ext_manutencoes_all_auth'),
                                     ('extintores_cadastros_apoio','ext_apoio_all_auth'))
         AND cmd = 'ALL' AND roles = '{authenticated}' AND qual = 'true' AND with_check = 'true')
      OR ((tablename, policyname) IN (('extintores','extintores_anon_read'),
                                      ('extintor_inspecoes','ext_inspecoes_anon_read'),
                                      ('extintor_manutencoes','ext_manutencoes_anon_read'))
         AND cmd = 'SELECT' AND roles = '{anon}' AND qual = 'true' AND with_check IS NULL);
  IF _n <> 7 THEN
    RAISE EXCEPTION 'Políticas dos extintores mudaram desde a auditoria (% de 7 conferem). Nada foi alterado.', _n;
  END IF;

  -- a view ainda sem security_invoker
  IF EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.vw_extintores_situacao'::regclass
                AND coalesce(reloptions::text, '') ~ 'security_invoker') THEN
    RAISE EXCEPTION 'A view vw_extintores_situacao já tem security_invoker. Nada foi alterado.';
  END IF;

  -- impressões digitais para provar no fim que nada além disso mudou
  PERFORM set_config('bloco3.hash_outras', (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies
     WHERE schemaname IN ('public','storage')
       AND tablename NOT IN ('extintores','extintor_inspecoes','extintor_manutencoes','extintores_cadastros_apoio')), true);
  PERFORM set_config('bloco3.hash_grants', (
    SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants
     WHERE table_schema IN ('public','storage')), true);
  PERFORM set_config('bloco3.hash_funcoes', (
    SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,''), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'), true);
  PERFORM set_config('bloco3.hash_opcoes', (
    SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')
       AND c.oid <> 'public.vw_extintores_situacao'::regclass), true);
END $$;

-- 2. A mudança.
ALTER POLICY extintores_all_auth        ON public.extintores
  USING      (public.is_active_empresa(auth.uid(), empresa_id))
  WITH CHECK (public.is_active_empresa(auth.uid(), empresa_id));
-- Inspeção e manutenção: além da empresa ativa, o extintor apontado precisa
-- ser da MESMA empresa da linha. Sem isso, um usuário da empresa A poderia
-- gravar uma inspeção (marcada como da empresa A) apontando para o extintor
-- da empresa B — cujo código aparece na página pública do QR Code — e essa
-- inspeção falsa passaria a aparecer no QR Code do extintor de B.
ALTER POLICY ext_inspecoes_all_auth     ON public.extintor_inspecoes
  USING      (public.is_active_empresa(auth.uid(), empresa_id))
  WITH CHECK (public.is_active_empresa(auth.uid(), empresa_id)
              AND EXISTS (SELECT 1 FROM public.extintores e
                           WHERE e.id = extintor_inspecoes.extintor_id
                             AND e.empresa_id = extintor_inspecoes.empresa_id));
ALTER POLICY ext_manutencoes_all_auth   ON public.extintor_manutencoes
  USING      (public.is_active_empresa(auth.uid(), empresa_id))
  WITH CHECK (public.is_active_empresa(auth.uid(), empresa_id)
              AND EXISTS (SELECT 1 FROM public.extintores e
                           WHERE e.id = extintor_manutencoes.extintor_id
                             AND e.empresa_id = extintor_manutencoes.empresa_id));
ALTER POLICY ext_apoio_all_auth         ON public.extintores_cadastros_apoio
  USING      (public.is_active_empresa(auth.uid(), empresa_id))
  WITH CHECK (public.is_active_empresa(auth.uid(), empresa_id));

-- Visitante: a política continua existindo (para o rollback ser um ALTER),
-- mas não libera nenhuma linha. Leitura pública só pela função do QR Code.
ALTER POLICY extintores_anon_read       ON public.extintores           USING (false);
ALTER POLICY ext_inspecoes_anon_read    ON public.extintor_inspecoes   USING (false);
ALTER POLICY ext_manutencoes_anon_read  ON public.extintor_manutencoes USING (false);

ALTER VIEW public.vw_extintores_situacao SET (security_invoker = on);

-- 3. Confere o resultado antes de gravar. Qualquer diferença desfaz tudo.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('extintores','extintor_inspecoes','extintor_manutencoes','extintores_cadastros_apoio')
     AND policyname LIKE '%\_all\_auth' AND cmd = 'ALL' AND roles = '{authenticated}'
     AND qual ~ '^\(?(public\.)?is_active_empresa\(auth\.uid\(\), empresa_id\)\)?$'
     AND with_check LIKE '%is_active_empresa(auth.uid(), empresa_id)%'
     AND (tablename IN ('extintores','extintores_cadastros_apoio')
          OR (with_check LIKE '%FROM extintores e%' AND with_check LIKE '%e.empresa_id = ' || tablename || '.empresa_id%'));
  IF _n <> 4 THEN
    RAISE EXCEPTION 'Resultado inesperado: % de 4 políticas *_all_auth no formato novo.', _n;
  END IF;

  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('extintores','extintor_inspecoes','extintor_manutencoes')
     AND policyname LIKE '%\_anon\_read' AND cmd = 'SELECT' AND roles = '{anon}' AND qual = 'false';
  IF _n <> 3 THEN
    RAISE EXCEPTION 'Resultado inesperado: % de 3 políticas *_anon_read fechadas.', _n;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies
              WHERE schemaname = 'public'
                AND tablename IN ('extintores','extintor_inspecoes','extintor_manutencoes','extintores_cadastros_apoio')
                AND (qual = 'true' OR with_check = 'true')) THEN
    RAISE EXCEPTION 'Ainda existe política aberta (true) nos extintores.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.vw_extintores_situacao'::regclass
                    AND reloptions::text ~ 'security_invoker=(on|true)') THEN
    RAISE EXCEPTION 'A view não ficou com security_invoker.';
  END IF;

  IF current_setting('bloco3.hash_outras', true) IS DISTINCT FROM (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies
     WHERE schemaname IN ('public','storage')
       AND tablename NOT IN ('extintores','extintor_inspecoes','extintor_manutencoes','extintores_cadastros_apoio')) THEN
    RAISE EXCEPTION 'Outra política mudou durante o Bloco 3. Tudo desfeito.';
  END IF;
  IF current_setting('bloco3.hash_grants', true) IS DISTINCT FROM (
    SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants
     WHERE table_schema IN ('public','storage')) THEN
    RAISE EXCEPTION 'Permissão de tabela (GRANT) mudou durante o Bloco 3. Tudo desfeito.';
  END IF;
  IF current_setting('bloco3.hash_funcoes', true) IS DISTINCT FROM (
    SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,''), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public') THEN
    RAISE EXCEPTION 'Permissão de função mudou durante o Bloco 3. Tudo desfeito.';
  END IF;
  IF current_setting('bloco3.hash_opcoes', true) IS DISTINCT FROM (
    SELECT md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,
                          E'\n' ORDER BY c.oid::regclass::text))
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')
       AND c.oid <> 'public.vw_extintores_situacao'::regclass) THEN
    RAISE EXCEPTION 'Opção de outra tabela/view mudou durante o Bloco 3. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
