-- =============================================================================
-- Homologação LOCAL do Bloco 2 — casos extras de gravação (WITH CHECK,
-- service_role e super admin). Só para o banco descartável; nunca produção.
-- Tudo desfeito no fim (RAISE EXCEPTION).
-- =============================================================================
DO $$
DECLARE
  c_teste constant uuid := '82253a3f-b06d-4417-a926-36495ff249ca';
  c_outra constant uuid := '11111111-1111-1111-1111-111111111111';
  c_ativo constant uuid := 'eb4cd740-8b05-4358-99d7-ef536a8d9c14';
  c_super constant uuid := '99999999-9999-9999-9999-999999999999'; -- super admin fictício
  _t text; _id uuid; _id_outra uuid; _n int; _res text := '';
  _ins text;
BEGIN
  INSERT INTO public.user_roles VALUES (c_super, 'super_admin');
  INSERT INTO public.profiles VALUES (c_super, 'super@teste.invalid', NULL);

  FOREACH _t IN ARRAY ARRAY['sst_inventario_riscos','sst_plano_acao','sst_documento_historico'] LOOP
    _ins := CASE WHEN _t = 'sst_documento_historico'
      THEN 'INSERT INTO public.sst_documento_historico (empresa_id, documento_tipo, dados_json) VALUES ($1, ''TESTE'', ''{}'') RETURNING id'
      ELSE format('INSERT INTO public.%I (empresa_id) VALUES ($1) RETURNING id', _t) END;
    _res := _res || E'\n== ' || _t;

    -- usuário ativo
    PERFORM set_config('request.jwt.claims', json_build_object('sub', c_ativo, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    EXECUTE _ins USING c_teste INTO _id;
    _res := _res || E'\n  ativo inclui na própria: ok';
    BEGIN
      EXECUTE format('UPDATE public.%I SET empresa_id = $1 WHERE id = $2', _t) USING c_outra, _id;
      _res := _res || ' | MOVE linha para outra empresa: PERMITIDO (falha)';
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || ' | move para outra empresa: negado (WITH CHECK ok)'; END;
    EXECUTE format('WITH u AS (UPDATE public.%I SET created_at = now() WHERE id = $1 RETURNING 1) SELECT count(*) FROM u', _t) INTO _n USING _id;
    _res := _res || format(' | altera a própria: %s', _n);
    EXECUTE format('WITH d AS (DELETE FROM public.%I WHERE id = $1 RETURNING 1) SELECT count(*) FROM d', _t) INTO _n USING _id;
    _res := _res || format(' | apaga a própria: %s', _n);

    -- service_role: inclui, altera e apaga em qualquer empresa
    RESET role;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    PERFORM set_config('role', 'service_role', true);
    EXECUTE _ins USING c_outra INTO _id_outra;
    EXECUTE format('WITH u AS (UPDATE public.%I SET empresa_id = $1 WHERE id = $2 RETURNING 1) SELECT count(*) FROM u', _t) INTO _n USING c_teste, _id_outra;
    _res := _res || format(E'\n  service_role inclui em outra: ok | altera: %s', _n);
    EXECUTE format('WITH d AS (DELETE FROM public.%I WHERE id = $1 RETURNING 1) SELECT count(*) FROM d', _t) INTO _n USING _id_outra;
    _res := _res || format(' | apaga: %s', _n);

    -- super admin sem empresa ativa e depois com a empresa de teste ativa
    RESET role;
    EXECUTE _ins USING c_outra;
    EXECUTE _ins USING c_teste;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', c_super, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    EXECUTE format('SELECT count(*) FROM public.%I', _t) INTO _n;
    _res := _res || format(E'\n  super admin sem empresa ativa: lê %s', _n);
    RESET role;
    INSERT INTO public.user_active_empresa VALUES (c_super, c_teste) ON CONFLICT (user_id) DO UPDATE SET empresa_id = EXCLUDED.empresa_id;
    PERFORM set_config('role', 'authenticated', true);
    EXECUTE format('SELECT count(*) FROM public.%I WHERE empresa_id = $1', _t) INTO _n USING c_teste;
    _res := _res || format(' | com empresa de teste ativa: lê da teste %s', _n);
    EXECUTE format('SELECT count(*) FROM public.%I WHERE empresa_id = $1', _t) INTO _n USING c_outra;
    _res := _res || format(', da outra %s', _n);
    RESET role;
    DELETE FROM public.user_active_empresa WHERE user_id = c_super;
  END LOOP;

  RAISE EXCEPTION 'RESULTADO CASOS EXTRAS (tudo desfeito):%', _res;
END $$;
