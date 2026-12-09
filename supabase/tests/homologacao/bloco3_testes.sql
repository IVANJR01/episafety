-- =============================================================================
-- Homologação LOCAL do Bloco 3 — testes por perfil. SÓ no banco descartável.
-- Tudo desfeito no fim (RAISE EXCEPTION).
-- =============================================================================
DO $$
DECLARE
  c_a constant uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  c_b constant uuid := 'bbbbbbbb-0000-0000-0000-00000000000b';
  ext_a constant uuid := 'e000000a-0000-0000-0000-00000000000a';
  ext_b constant uuid := 'e000000b-0000-0000-0000-00000000000b';
  _p record; _t text; _n int; _m int; _res text := ''; _j jsonb; _id uuid;
BEGIN
  FOR _p IN SELECT * FROM (VALUES
      ('visitante',          NULL::uuid,                                'anon'),
      ('logado sem empresa', '00000000-0000-0000-0000-00000000dead'::uuid, 'authenticated'),
      ('ativo empresa A',    'a1a1a1a1-0000-0000-0000-0000000000a1'::uuid, 'authenticated'),
      ('inativo empresa A',  'a2a2a2a2-0000-0000-0000-0000000000a2'::uuid, 'authenticated'),
      ('ativo empresa B',    'b1b1b1b1-0000-0000-0000-0000000000b1'::uuid, 'authenticated'),
      ('super admin (A ativa)', '99999999-0000-0000-0000-000000000099'::uuid, 'authenticated'),
      ('service_role',       NULL::uuid,                                'service_role')) v(nome, uid, papel)
  LOOP
    RESET role;
    PERFORM set_config('request.jwt.claims',
      CASE WHEN _p.uid IS NULL THEN json_build_object('role', _p.papel)::text
           ELSE json_build_object('sub', _p.uid, 'role', _p.papel)::text END, true);
    PERFORM set_config('role', _p.papel, true);
    _res := _res || E'\n== ' || _p.nome || ':';

    -- leitura: linhas da empresa A / da empresa B, por tabela e na view
    FOREACH _t IN ARRAY ARRAY['extintores','extintor_inspecoes','extintor_manutencoes','extintores_cadastros_apoio','vw_extintores_situacao'] LOOP
      EXECUTE format('SELECT count(*) FILTER (WHERE empresa_id = $1), count(*) FILTER (WHERE empresa_id = $2) FROM public.%I', _t)
        INTO _n, _m USING c_a, c_b;
      _res := _res || format(' %s A=%s B=%s;', replace(replace(_t, 'extintor_', ''), 'extintores_', ''), _n, _m);
    END LOOP;

    -- gravação na empresa B (outra empresa para todos, menos o usuário B e o servidor)
    BEGIN
      INSERT INTO public.extintores (empresa_id, numero, agente, capacidade) VALUES (c_b, 'X', 'PQS', 1);
      _res := _res || E'\n   incluir extintor em B: PERMITIDO';
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || E'\n   incluir extintor em B: negado'; END;
    WITH u AS (UPDATE public.extintores SET observacoes = 'alterado' WHERE id = ext_b RETURNING 1) SELECT count(*) INTO _n FROM u;
    _res := _res || format(' | alterar extintor de B: %s', _n);
    WITH d AS (DELETE FROM public.extintores_cadastros_apoio WHERE empresa_id = c_b RETURNING 1) SELECT count(*) INTO _n FROM d;
    _res := _res || format(' | apagar apoio de B: %s', _n);
    BEGIN
      INSERT INTO public.extintor_inspecoes (extintor_id, empresa_id, resultado) VALUES (ext_b, c_b, 'CONFORME');
      _res := _res || ' | incluir inspeção em B: PERMITIDO';
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || ' | incluir inspeção em B: negado'; END;

    -- gravação na empresa A (própria para o usuário A, o super admin com A ativa e o servidor)
    BEGIN
      INSERT INTO public.extintores (empresa_id, numero, agente, capacidade) VALUES (c_a, 'Y', 'PQS', 1) RETURNING id INTO _id;
      _res := _res || E'\n   incluir extintor em A: ok';
      BEGIN
        UPDATE public.extintores SET empresa_id = c_b WHERE id = _id;
        GET DIAGNOSTICS _n = ROW_COUNT;
        _res := _res || format(' | mover para B: %s', CASE WHEN _n > 0 THEN 'PERMITIDO' ELSE 'nada movido' END);
      EXCEPTION WHEN insufficient_privilege THEN _res := _res || ' | mover para B: negado'; END;
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || E'\n   incluir extintor em A: negado'; END;
    BEGIN
      INSERT INTO public.extintor_inspecoes (extintor_id, empresa_id, resultado, lacre_intacto)
      VALUES (ext_a, c_a, 'NAO_CONFORME', false);
      SELECT ultima_inspecao_resultado INTO _t FROM public.extintores WHERE id = ext_a;
      _res := _res || format(' | inspeção NÃO CONFORME em A: ok (extintor ficou %s)', coalesce(_t, 'invisível'));
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || format(' | inspeção NÃO CONFORME em A: negado (%s)', SQLERRM); END;
    BEGIN
      INSERT INTO public.extintor_manutencoes (extintor_id, empresa_id, tipo) VALUES (ext_a, c_a, 'RECARGA');
      _res := _res || ' | manutenção em A: ok';
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || ' | manutenção em A: negado'; END;

    -- inspeção marcada como da empresa A apontando para o extintor de B
    BEGIN
      INSERT INTO public.extintor_inspecoes (extintor_id, empresa_id, resultado) VALUES (ext_b, c_a, 'CONFORME');
      _res := _res || E'\n   inspeção "de A" no extintor de B: PERMITIDO';
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || E'\n   inspeção "de A" no extintor de B: negado'; END;

    -- QR Code público
    _j := public.extintor_consultar_qr('f000000b-0000-0000-0000-00000000000b');
    _res := _res || format(E'\n   QR do extintor de B pela função pública: encontrado=%s', _j ->> 'encontrado');
  END LOOP;

  RESET role;
  RAISE EXCEPTION 'RESULTADO BLOCO 3 (tudo desfeito):%', _res;
END $$;
