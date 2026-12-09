-- =============================================================================
-- BLOCO 2 — Fecha as três tabelas do SST Express para quem é de fora
-- =============================================================================
--
-- APLICADA em 09/12/2026 (23:21 UTC), com aprovação expressa do responsável.
--
-- Falha C2 (auditoria de 09/12/2026): as tabelas
--   sst_inventario_riscos, sst_plano_acao, sst_documento_historico
-- têm, cada uma, duas políticas para o papel PUBLIC (inclui o visitante sem
-- login) com a condição "true":
--   - "Usuários podem editar ..."  FOR ALL     → qualquer um lê, inclui,
--                                                altera e apaga
--   - "Usuários podem ver ..."     FOR SELECT  → qualquer um lê
--
-- O que muda: só o PÚBLICO e a CONDIÇÃO dessas 6 políticas (ALTER POLICY).
-- Nenhuma política é apagada nem criada, nenhuma linha é lida ou alterada,
-- nenhuma outra tabela é tocada. Passa a valer o mesmo critério das telas de
-- coletas de campo e ASO: só usuário LOGADO, e só na EMPRESA ATIVA dele, que
-- precisa ser uma empresa autorizada para ele (is_active_empresa).
--
-- Sem WITH CHECK escrito, de propósito: numa política FOR ALL sem WITH CHECK
-- o Postgres aplica a MESMA condição do USING às linhas incluídas e ao
-- resultado das alterações (documentação do CREATE POLICY). Ou seja, o
-- INSERT e o UPDATE só passam se a linha final for da empresa ativa — o que
-- foi comprovado em homologação (inclusão em outra empresa e "mover" uma
-- linha para outra empresa: negados). Escrever o WITH CHECK não mudaria o
-- comportamento e impediria o rollback de voltar o texto exatamente ao que
-- era (o ALTER POLICY não consegue remover um WITH CHECK).
-- A política "ver" é só SELECT, e SELECT não admite WITH CHECK.
--
-- service_role (servidor) ignora RLS e continua com acesso total.
--
-- Desfazer: supabase/rollback/20261209232135_bloco2_sst_express_politicas.sql
-- (reabre a falha C2 — só em emergência)
-- =============================================================================

BEGIN;

-- 1. Trava de segurança: confere que tudo está exatamente como auditado.
--    Se algo for diferente, para sem mudar nada.
DO $$
DECLARE
  _t text;
  _n int;
  _sem_empresa int;
BEGIN
  FOREACH _t IN ARRAY ARRAY['sst_inventario_riscos','sst_plano_acao','sst_documento_historico'] LOOP
    -- RLS ligado
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || _t)::regclass) THEN
      RAISE EXCEPTION 'RLS desligado em %. Nada foi alterado.', _t;
    END IF;
    -- coluna empresa_id existe
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = _t AND column_name = 'empresa_id') THEN
      RAISE EXCEPTION 'Tabela % não tem empresa_id. Nada foi alterado.', _t;
    END IF;
    -- exatamente as 2 políticas auditadas, e nenhuma outra
    SELECT count(*) INTO _n FROM pg_policies WHERE schemaname = 'public' AND tablename = _t;
    IF _n <> 2 THEN
      RAISE EXCEPTION 'Tabela % tem % políticas (esperado 2). Nada foi alterado.', _t, _n;
    END IF;
    SELECT count(*) INTO _n FROM pg_policies
     WHERE schemaname = 'public' AND tablename = _t
       AND roles = '{public}' AND qual = 'true' AND with_check IS NULL
       AND ((cmd = 'ALL' AND policyname LIKE 'Usuários podem editar %')
         OR (cmd = 'SELECT' AND policyname LIKE 'Usuários podem ver %'));
    IF _n <> 2 THEN
      RAISE EXCEPTION 'Políticas de % mudaram desde a auditoria. Nada foi alterado.', _t;
    END IF;
    -- nenhuma linha sem empresa (ficaria invisível depois da correção)
    EXECUTE format('SELECT count(*) FROM public.%I WHERE empresa_id IS NULL', _t) INTO _sem_empresa;
    IF _sem_empresa > 0 THEN
      RAISE EXCEPTION 'Tabela % tem % linha(s) sem empresa_id. Nada foi alterado.', _t, _sem_empresa;
    END IF;
  END LOOP;

  -- Guarda impressões digitais para provar no fim que nada além das 6
  -- políticas mudou: as outras políticas, as permissões de tabela (GRANT)
  -- e as permissões de execução de funções.
  PERFORM set_config('bloco2.hash_grants', (
    SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants
     WHERE table_schema IN ('public','storage')), true);
  PERFORM set_config('bloco2.hash_funcoes', (
    SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,''), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'), true);
  PERFORM set_config('bloco2.hash_outras', (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies
     WHERE schemaname IN ('public','storage')
       AND tablename NOT IN ('sst_inventario_riscos','sst_plano_acao','sst_documento_historico')), true);
END $$;

-- 2. A mudança.
ALTER POLICY "Usuários podem editar inventário" ON public.sst_inventario_riscos
  TO authenticated USING (public.is_active_empresa(auth.uid(), empresa_id));
ALTER POLICY "Usuários podem ver inventário"    ON public.sst_inventario_riscos
  TO authenticated USING (public.is_active_empresa(auth.uid(), empresa_id));

ALTER POLICY "Usuários podem editar plano"      ON public.sst_plano_acao
  TO authenticated USING (public.is_active_empresa(auth.uid(), empresa_id));
ALTER POLICY "Usuários podem ver plano"         ON public.sst_plano_acao
  TO authenticated USING (public.is_active_empresa(auth.uid(), empresa_id));

ALTER POLICY "Usuários podem editar historico"  ON public.sst_documento_historico
  TO authenticated USING (public.is_active_empresa(auth.uid(), empresa_id));
ALTER POLICY "Usuários podem ver historico"     ON public.sst_documento_historico
  TO authenticated USING (public.is_active_empresa(auth.uid(), empresa_id));

-- 3. Confere o resultado antes de gravar. Qualquer diferença desfaz tudo.
DO $$
DECLARE
  _t text;
  _n int;
BEGIN
  FOREACH _t IN ARRAY ARRAY['sst_inventario_riscos','sst_plano_acao','sst_documento_historico'] LOOP
    SELECT count(*) INTO _n FROM pg_policies
     WHERE schemaname = 'public' AND tablename = _t
       AND roles = '{authenticated}'
       AND qual ~ '^\(?(public\.)?is_active_empresa\(auth\.uid\(\), empresa_id\)\)?$'
       AND with_check IS NULL;
    IF _n <> 2 THEN
      RAISE EXCEPTION 'Resultado inesperado em %: % política(s) no formato novo.', _t, _n;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies
                WHERE schemaname = 'public' AND tablename = _t
                  AND (roles && ARRAY['public','anon']::name[] OR qual = 'true')) THEN
      RAISE EXCEPTION 'Ainda existe política aberta em %.', _t;
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || _t)::regclass) THEN
      RAISE EXCEPTION 'RLS desligado em %.', _t;
    END IF;
  END LOOP;

  IF current_setting('bloco2.hash_outras', true) IS DISTINCT FROM (
    SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
                          array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),
                          E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies
     WHERE schemaname IN ('public','storage')
       AND tablename NOT IN ('sst_inventario_riscos','sst_plano_acao','sst_documento_historico')) THEN
    RAISE EXCEPTION 'Outra política mudou durante o Bloco 2. Tudo desfeito.';
  END IF;
  IF current_setting('bloco2.hash_grants', true) IS DISTINCT FROM (
    SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
                          ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants
     WHERE table_schema IN ('public','storage')) THEN
    RAISE EXCEPTION 'Permissão de tabela (GRANT) mudou durante o Bloco 2. Tudo desfeito.';
  END IF;
  IF current_setting('bloco2.hash_funcoes', true) IS DISTINCT FROM (
    SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,''), E'\n'
                          ORDER BY p.oid::regprocedure::text))
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public') THEN
    RAISE EXCEPTION 'Permissão de função mudou durante o Bloco 2. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
