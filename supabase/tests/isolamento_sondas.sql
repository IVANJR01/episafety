-- =============================================================================
-- Teste de isolamento multiempresa — 2/2: sondas de leitura
-- =============================================================================
--
-- SOMENTE LEITURA. Assume, dentro de uma transação, a identidade de cada
-- perfil (exatamente como a API faria com o token dele) e conta, tabela por
-- tabela, quantas linhas de OUTRAS empresas ele consegue ler. Só contagens:
-- nenhum dado sai.
--
-- O bloco termina com RAISE EXCEPTION de propósito: o Postgres desfaz tudo
-- (inclusive a troca de papel) e a mensagem de erro carrega o resultado.
-- Por isso o "erro" no fim é o resultado esperado — leia a mensagem.
--
-- Perfis testados:
--   anon        — visitante sem login (o que qualquer um faz com a chave
--                 pública que vai dentro do site)
--   sem_empresa — login válido, mas sem cadastro em empresa nenhuma
--   teste_ativo — conta de teste da empresa TESTESAFETYSOLUÇÕES (ativa)
--   teste_inativo — conta de teste da mesma empresa, desativada
--
-- Resultado esperado depois das correções: todas as listas vazias, exceto
-- catálogos globais (empresa_id nulo) — que aparecem separados como
-- "globais" e não contam como vazamento.
-- =============================================================================

DO $$
DECLARE
  empresa_teste CONSTANT uuid := '82253a3f-b06d-4417-a926-36495ff249ca';
  perfis CONSTANT text[][] := ARRAY[
    ARRAY['anon',          'anon',          NULL],
    ARRAY['sem_empresa',   'authenticated', '00000000-0000-0000-0000-00000000dead'],
    ARRAY['teste_ativo',   'authenticated', 'eb4cd740-8b05-4358-99d7-ef536a8d9c14'],
    ARRAY['teste_inativo', 'authenticated', '231d3315-fba1-43cb-b9b8-774b35f2ab0e']
  ];
  i int; r record; outras bigint; globais bigint; total bigint; tem_emp boolean;
  vaza text; glob text; sem_col text; saida text := '';
BEGIN
  FOR i IN 1 .. array_length(perfis, 1) LOOP
    vaza := ''; glob := ''; sem_col := '';
    PERFORM set_config('request.jwt.claims',
      CASE WHEN perfis[i][3] IS NULL THEN '{"role":"anon"}'
           ELSE json_build_object('sub', perfis[i][3], 'role', 'authenticated')::text END, true);
    PERFORM set_config('role', perfis[i][2], true);

    FOR r IN
      SELECT c.relname FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
       WHERE ns.nspname = 'public' AND c.relkind IN ('r', 'p', 'v') ORDER BY 1
    LOOP
      BEGIN
        SELECT EXISTS (SELECT 1 FROM information_schema.columns k
                        WHERE k.table_schema = 'public' AND k.table_name = r.relname
                          AND k.column_name = 'empresa_id') INTO tem_emp;
        IF tem_emp THEN
          EXECUTE format('SELECT count(*) FILTER (WHERE empresa_id IS NOT NULL AND empresa_id <> %L),
                                 count(*) FILTER (WHERE empresa_id IS NULL)
                            FROM public.%I', empresa_teste, r.relname)
             INTO outras, globais;
          IF outras > 0 THEN vaza := vaza || r.relname || '=' || outras || ' '; END IF;
          IF globais > 0 THEN glob := glob || r.relname || '=' || globais || ' '; END IF;
        ELSE
          EXECUTE format('SELECT count(*) FROM public.%I', r.relname) INTO total;
          IF total > 0 THEN sem_col := sem_col || r.relname || '=' || total || ' '; END IF;
        END IF;
      EXCEPTION WHEN insufficient_privilege THEN NULL;  -- sem permissão = bloqueado (ok)
      END;
    END LOOP;

    -- Arquivos (storage): quantos objetos o perfil enxerga, por bucket.
    BEGIN
      FOR r IN SELECT bucket_id, count(*) n FROM storage.objects GROUP BY 1 LOOP
        vaza := vaza || 'storage:' || r.bucket_id || '=' || r.n || ' ';
      END LOOP;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    PERFORM set_config('role', 'postgres', true);
    saida := saida || E'\n## ' || perfis[i][1]
          || E'\n  OUTRAS EMPRESAS: ' || coalesce(nullif(vaza, ''), '(nenhuma)')
          || E'\n  sem coluna empresa_id: ' || coalesce(nullif(sem_col, ''), '(nenhuma)')
          || E'\n  globais (empresa_id nulo): ' || coalesce(nullif(glob, ''), '(nenhuma)');
  END LOOP;

  RAISE EXCEPTION 'RESULTADO DAS SONDAS (somente leitura, desfeito):%', saida;
END $$;
