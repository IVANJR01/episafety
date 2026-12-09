-- =============================================================================
-- Bloco 2 — teste de acesso às tabelas do SST Express, por perfil
-- =============================================================================
--
-- ⚠️  Este teste FAZ INSERT/UPDATE/DELETE, mas dentro de uma transação que
--     termina SEMPRE com RAISE EXCEPTION — ou seja, tudo é desfeito e nada
--     fica gravado. Só rodar com autorização do responsável.
--
-- Cria, em cada tabela, uma linha fictícia na empresa de TESTE e outra numa
-- segunda empresa (só como etiqueta, também desfeita) e mede o que cada
-- perfil consegue fazer:
--
--   anon            visitante sem login
--   sem_empresa     logado, sem empresa nenhuma
--   teste_ativo     usuário ativo da empresa de teste
--   teste_inativo   usuário desativado (item M1 — ainda aberto, ver nota)
--   outra empresa   o usuário de teste tentando ler/alterar/apagar a linha
--                   da OUTRA empresa e incluir linha nela
--   service_role    servidor (ignora RLS por natureza)
--
-- Esperado DEPOIS do Bloco 2:
--   anon / sem_empresa: lê 0 de outra empresa e 0 da de teste; inclui = negado
--   teste_ativo:        lê 0 de outra empresa e ≥1 da de teste; inclui = ok
--   outra empresa:      lê 0, altera 0, apaga 0, inclui = negado
--   service_role:       lê todas (ignora RLS)
--   teste_inativo:      ainda lê a própria empresa (M1, Bloco 6)
--
-- As contagens "da empresa de teste" crescem ao longo do teste porque cada
-- perfil que consegue incluir deixa mais uma linha — tudo desfeito no fim.
--
-- O resultado sai na mensagem de erro final "RESULTADO BLOCO 2".
-- =============================================================================

DO $$
DECLARE
  c_teste  constant uuid := '82253a3f-b06d-4417-a926-36495ff249ca'; -- TESTESAFETYSOLUÇÕES
  c_ativo  constant uuid := 'eb4cd740-8b05-4358-99d7-ef536a8d9c14';
  c_inativ constant uuid := '231d3315-fba1-43cb-b9b8-774b35f2ab0e';
  c_semEmp constant uuid := '00000000-0000-0000-0000-00000000dead';
  _outra   uuid;
  _t       text;
  _cols    text;
  _vals    text;
  _linha_outra uuid;
  _n       int;
  _res     text := '';

  -- monta um INSERT que preenche as colunas obrigatórias com valores neutros
  _ins     text;
BEGIN
  SELECT id INTO _outra FROM public.empresa_config WHERE id <> c_teste ORDER BY id LIMIT 1;

  FOREACH _t IN ARRAY ARRAY['sst_inventario_riscos','sst_plano_acao','sst_documento_historico'] LOOP
    SELECT coalesce(string_agg(quote_ident(column_name), ', '), ''),
           coalesce(string_agg(CASE
             WHEN data_type IN ('text','character varying','character') THEN '''TESTE BLOCO 2'''
             WHEN data_type IN ('integer','smallint','bigint','numeric','real','double precision') THEN '1'
             WHEN data_type = 'boolean' THEN 'false'
             WHEN data_type = 'uuid' THEN 'gen_random_uuid()'
             WHEN data_type = 'date' THEN 'current_date'
             WHEN data_type LIKE 'timestamp%' THEN 'now()'
             WHEN data_type IN ('json','jsonb') THEN '''{}'''
             WHEN data_type = 'ARRAY' THEN '''{}'''
             ELSE 'NULL' END, ', '), '')
      INTO _cols, _vals
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = _t
       AND is_nullable = 'NO' AND column_default IS NULL AND column_name <> 'empresa_id';

    _ins := format('INSERT INTO public.%I (empresa_id%s) VALUES ($1%s) RETURNING id', _t,
                   CASE WHEN _cols = '' THEN '' ELSE ', ' || _cols END,
                   CASE WHEN _vals = '' THEN '' ELSE ', ' || _vals END);

    -- linhas fictícias criadas como dono (desfeitas no fim)
    RESET role;
    EXECUTE _ins USING c_teste;
    EXECUTE _ins USING _outra INTO _linha_outra;
    _res := _res || E'\n== ' || _t;

    -- anon
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    PERFORM set_config('role', 'anon', true);
    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I WHERE empresa_id <> $1', _t) INTO _n USING c_teste;
      _res := _res || format(E'\n  anon: lê de outra empresa %s', _n);
      EXECUTE format('SELECT count(*) FROM public.%I WHERE empresa_id = $1', _t) INTO _n USING c_teste;
      _res := _res || format(' | lê da empresa de teste %s', _n);
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || E'\n  anon: lê NEGADO'; END;
    BEGIN
      EXECUTE _ins USING c_teste;
      _res := _res || ' | inclui PERMITIDO';
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || ' | inclui negado'; END;

    -- logado sem empresa, ativo, inativo
    DECLARE _uid uuid; _nome text;
    BEGIN
      FOR _uid, _nome IN SELECT * FROM (VALUES (c_semEmp, 'sem_empresa'), (c_ativo, 'teste_ativo'), (c_inativ, 'teste_inativo')) v LOOP
        RESET role;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
        PERFORM set_config('role', 'authenticated', true);
        EXECUTE format('SELECT count(*) FROM public.%I WHERE empresa_id <> $1', _t) INTO _n USING c_teste;
        _res := _res || format(E'\n  %s: lê de outra empresa %s', _nome, _n);
        EXECUTE format('SELECT count(*) FROM public.%I WHERE empresa_id = $1', _t) INTO _n USING c_teste;
        _res := _res || format(' | lê da empresa de teste %s', _n);
        BEGIN
          EXECUTE _ins USING c_teste;
          _res := _res || ' | inclui na empresa de teste: ok';
        EXCEPTION WHEN insufficient_privilege THEN _res := _res || ' | inclui na empresa de teste: negado'; END;
      END LOOP;
    END;

    -- outra empresa: usuário de teste mexendo na linha da outra empresa
    RESET role;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', c_ativo, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    EXECUTE format('SELECT count(*) FROM public.%I WHERE id = $1', _t) INTO _n USING _linha_outra;
    _res := _res || format(E'\n  outra empresa: lê %s', _n);
    EXECUTE format('WITH u AS (UPDATE public.%I SET empresa_id = empresa_id WHERE id = $1 RETURNING 1) SELECT count(*) FROM u', _t) INTO _n USING _linha_outra;
    _res := _res || format(' | altera %s', _n);
    EXECUTE format('WITH d AS (DELETE FROM public.%I WHERE id = $1 RETURNING 1) SELECT count(*) FROM d', _t) INTO _n USING _linha_outra;
    _res := _res || format(' | apaga %s', _n);
    BEGIN
      EXECUTE _ins USING _outra;
      _res := _res || ' | inclui PERMITIDO';
    EXCEPTION WHEN insufficient_privilege THEN _res := _res || ' | inclui negado'; END;

    -- service_role
    RESET role;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    PERFORM set_config('role', 'service_role', true);
    EXECUTE format('SELECT count(*) FROM public.%I WHERE id = $1 OR empresa_id = $2', _t) INTO _n USING _linha_outra, c_teste;
    _res := _res || format(E'\n  service_role: lê %s (linha da outra + linhas da empresa de teste)', _n);
    RESET role;
  END LOOP;

  RAISE EXCEPTION 'RESULTADO BLOCO 2 (tudo desfeito):%', _res;
END $$;
