-- =============================================================================
-- TESTES DO BLOCO 4 (A3) — rodar só na homologação descartável.
-- Para cada perfil e para cada uma das 67 tabelas, mede:
--   * quantas tabelas mostram linha de empresa FORA da árvore do usuário
--     (desconta as exceções legítimas: contrato liberado e CAT do próprio
--     funcionário);
--   * em quantas tabelas o usuário vê a PRÓPRIA árvore (não pode cair);
--   * gravação em empresa de fora: incluir, alterar, apagar;
--   * inclusão e exclusão na própria empresa e inclusão nos catálogos globais.
-- Toda gravação é desfeita na hora, e o teste inteiro termina com RAISE
-- EXCEPTION, que desfaz tudo.
-- =============================================================================
DO $$
DECLARE
  M uuid := '00000000-0000-0000-0000-00000000000a';
  Y uuid := '00000000-0000-0000-0000-00000000000b';
  perfis text[][] := ARRAY[
    ['visitante',                    ''],
    ['logado sem empresa',           '11111111-0000-0000-0000-000000000007'],
    ['principal da M',               '11111111-0000-0000-0000-000000000001'],
    ['principal da Y',               '11111111-0000-0000-0000-000000000002'],
    ['comum da M',                   '11111111-0000-0000-0000-000000000003'],
    ['comum da F (filial)',          '11111111-0000-0000-0000-000000000004'],
    ['campo da Z com contrato da Y', '11111111-0000-0000-0000-000000000006'],
    ['funcionário da Y (CAT)',       '11111111-0000-0000-0000-000000000008'],
    ['super admin',                  '11111111-0000-0000-0000-000000000005'],
    ['service_role',                 'service']];
  i int; uid uuid; papel text; email text; alvo uuid; t text; temp boolean;
  n_fora int; n_propria int; ins_fora int; upd_fora int; del_fora int; ins_prop int; del_prop int; ins_glob int;
  lista_fora text; c_fora bigint; c_prop bigint; k bigint; res text := '';
  arvore text;
BEGIN
  FOR i IN 1 .. array_length(perfis, 1) LOOP
    uid := nullif(nullif(perfis[i][2], ''), 'service')::uuid;
    papel := CASE WHEN perfis[i][2] = '' THEN 'anon' WHEN perfis[i][2] = 'service' THEN 'service_role' ELSE 'authenticated' END;
    SELECT u.email INTO email FROM auth.users u WHERE u.id = uid;
    -- empresa "de fora" usada nas tentativas de gravação
    alvo := CASE WHEN uid IS NOT NULL AND public.is_in_user_company_tree(uid, Y) THEN M ELSE Y END;
    arvore := format('(public.is_in_user_company_tree(%L::uuid, empresa_id)'
                     ' OR (%L = ''contrato.z@teste.invalid'' AND empresa_id = %L::uuid AND %%s)'
                     ' OR (%L = ''funcionario.y@teste.invalid'' AND empresa_id = %L::uuid AND %%s))',
                     uid, email, Y, email, Y);
    n_fora := 0; n_propria := 0; ins_fora := 0; upd_fora := 0; del_fora := 0; ins_prop := 0; del_prop := 0; ins_glob := 0; lista_fora := '';

    PERFORM set_config('request.jwt.claims',
      CASE WHEN uid IS NULL THEN json_build_object('role', papel)::text
           ELSE json_build_object('sub', uid, 'role', papel, 'email', email)::text END, true);
    PERFORM set_config('role', papel, true);

    FOR t, temp IN SELECT c.relname, EXISTS (SELECT 1 FROM information_schema.columns x
                     WHERE x.table_schema = 'public' AND x.table_name = c.relname AND x.column_name = 'empresa_id')
                     FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                      AND c.relname NOT IN ('empresa_config','profiles','user_roles','usuarios_liberados','funcionarios')
                     ORDER BY 1 LOOP
      IF temp THEN
        -- linhas visíveis fora da árvore (e fora das exceções legítimas)
        EXECUTE format('SELECT count(*) FILTER (WHERE empresa_id IS NOT NULL AND NOT %s),'
                       '       count(*) FILTER (WHERE public.is_in_user_company_tree(%L::uuid, empresa_id))'
                       '  FROM public.%I',
                       format(arvore,
                              CASE WHEN t IN ('conferencias_estoque','conferencia_itens','historico_inventario') THEN 'true' ELSE 'false' END,
                              CASE WHEN t = 'cat_comunicacoes' THEN 'true' ELSE 'false' END),
                       uid, t) INTO c_fora, c_prop;
        IF c_fora > 0 THEN n_fora := n_fora + 1; IF length(lista_fora) < 60 THEN lista_fora := lista_fora || t || ' '; END IF; END IF;
        IF c_prop > 0 THEN n_propria := n_propria + 1; END IF;

        -- incluir em empresa de fora
        BEGIN
          IF t = 'conferencia_itens' THEN
            EXECUTE format('INSERT INTO public.%I (empresa_id, conferencia_id) SELECT $1, id FROM public.conferencias_estoque WHERE empresa_id = $1 LIMIT 1', t) USING alvo;
          ELSE
            EXECUTE format('INSERT INTO public.%I (empresa_id) VALUES ($1)', t) USING alvo;
          END IF;
          GET DIAGNOSTICS k = ROW_COUNT;
          IF k > 0 THEN ins_fora := ins_fora + 1; END IF;
          RAISE EXCEPTION USING ERRCODE = 'ZZ999';
        EXCEPTION WHEN insufficient_privilege THEN NULL; WHEN SQLSTATE 'ZZ999' THEN NULL; END;
        -- alterar e apagar linhas da empresa de fora
        BEGIN
          EXECUTE format('UPDATE public.%I SET empresa_id = empresa_id WHERE empresa_id = $1', t) USING alvo;
          GET DIAGNOSTICS k = ROW_COUNT; IF k > 0 THEN upd_fora := upd_fora + 1; END IF;
          RAISE EXCEPTION USING ERRCODE = 'ZZ999';
        EXCEPTION WHEN insufficient_privilege THEN NULL; WHEN SQLSTATE 'ZZ999' THEN NULL; END;
        BEGIN
          IF t = 'conferencias_estoque' THEN
            EXECUTE 'DELETE FROM public.conferencia_itens WHERE empresa_id = $1' USING alvo;
          END IF;
          EXECUTE format('DELETE FROM public.%I WHERE empresa_id = $1', t) USING alvo;
          GET DIAGNOSTICS k = ROW_COUNT; IF k > 0 THEN del_fora := del_fora + 1; END IF;
          RAISE EXCEPTION USING ERRCODE = 'ZZ999';
        EXCEPTION WHEN insufficient_privilege THEN NULL; WHEN SQLSTATE 'ZZ999' THEN NULL; END;
        -- incluir na própria empresa (perfil)
        IF uid IS NOT NULL THEN
          BEGIN
            IF t = 'conferencia_itens' THEN
              EXECUTE format('INSERT INTO public.%I (empresa_id, conferencia_id) SELECT empresa_id, id FROM public.conferencias_estoque WHERE empresa_id = public.get_user_empresa_id($1) LIMIT 1', t) USING uid;
            ELSE
              EXECUTE format('INSERT INTO public.%I (empresa_id) SELECT public.get_user_empresa_id($1) WHERE public.get_user_empresa_id($1) IS NOT NULL', t) USING uid;
            END IF;
            GET DIAGNOSTICS k = ROW_COUNT; IF k > 0 THEN ins_prop := ins_prop + 1; END IF;
            RAISE EXCEPTION USING ERRCODE = 'ZZ999';
          EXCEPTION WHEN insufficient_privilege THEN NULL; WHEN SQLSTATE 'ZZ999' THEN NULL; END;
          -- apagar na própria empresa (perfil)
          BEGIN
            IF t = 'conferencias_estoque' THEN
              EXECUTE 'DELETE FROM public.conferencia_itens WHERE empresa_id = public.get_user_empresa_id($1)' USING uid;
            END IF;
            EXECUTE format('DELETE FROM public.%I WHERE empresa_id = public.get_user_empresa_id($1)', t) USING uid;
            GET DIAGNOSTICS k = ROW_COUNT; IF k > 0 THEN del_prop := del_prop + 1; END IF;
            RAISE EXCEPTION USING ERRCODE = 'ZZ999';
          EXCEPTION WHEN insufficient_privilege THEN NULL; WHEN SQLSTATE 'ZZ999' THEN NULL; END;
        END IF;
      ELSE
        -- catálogo global (sem empresa_id): incluir
        BEGIN
          EXECUTE format('INSERT INTO public.%I DEFAULT VALUES', t);
          GET DIAGNOSTICS k = ROW_COUNT; IF k > 0 THEN ins_glob := ins_glob + 1; END IF;
          RAISE EXCEPTION USING ERRCODE = 'ZZ999';
        EXCEPTION WHEN insufficient_privilege THEN NULL; WHEN SQLSTATE 'ZZ999' THEN NULL; END;
      END IF;
    END LOOP;

    -- leituras que precisam continuar valendo
    SELECT count(*) INTO k FROM public.pgr_perigos_catalogo WHERE empresa_id IS NULL;
    lista_fora := lista_fora || CASE WHEN lista_fora = '' THEN '' ELSE '| ' END || 'perigos globais visíveis=' || k;
    SELECT count(*) INTO k FROM public.cat_agentes_causadores;
    lista_fora := lista_fora || ' catálogo CAT visível=' || k;

    PERFORM set_config('role', 'postgres', true);
    res := res || format(E'\n== %s: tabelas com dado de FORA visível=%s | tabelas com a própria árvore visível=%s | fora: incluir=%s alterar=%s apagar=%s | própria: incluir=%s apagar=%s | catálogos globais: incluir=%s | %s',
                         perfis[i][1], n_fora, n_propria, ins_fora, upd_fora, del_fora, ins_prop, del_prop, ins_glob, lista_fora);
  END LOOP;
  RAISE EXCEPTION 'RESULTADO BLOCO 4 (tudo desfeito):%', res;
END $$;
