-- =============================================================================
-- MATRIZ DA ETAPA 4B — rodar só na homologação descartável.
-- Para cada uma das 9 tabelas da 4B (GHE e PCMSO) e para cada perfil, mostra, empresa por
-- empresa (M, F=filial de M, Y, W=filial de Y, Z, G=linha global sem empresa):
--   ver     : quais empresas o perfil enxerga
--   incluir : em quais empresas consegue incluir
--   alterar : em quais consegue alterar
--   apagar  : em quais consegue apagar
-- Letra = consegue; ponto = não consegue. Toda gravação é desfeita na hora e o
-- teste inteiro termina com RAISE EXCEPTION, que desfaz tudo.
-- =============================================================================
DO $$
DECLARE
  emp uuid[] := ARRAY['00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000f',
                      '00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000000b1',
                      '00000000-0000-0000-0000-00000000000c', NULL]::uuid[];
  letra text[] := ARRAY['M','F','Y','W','Z','G'];
  perfis text[][] := ARRAY[
    ['visitante',      ''],
    ['principal da M', '11111111-0000-0000-0000-000000000001'],
    ['principal da Y', '11111111-0000-0000-0000-000000000002'],
    ['comum da M',     '11111111-0000-0000-0000-000000000003'],
    ['comum da F',     '11111111-0000-0000-0000-000000000004'],
    ['super admin',    '11111111-0000-0000-0000-000000000005'],
    ['service_role',   'service']];
  i int; j int; uid uuid; papel text; email text; t text; k bigint;
  ver text; inc text; alt text; apa text; res text := '';
BEGIN
  FOR i IN 1 .. array_length(perfis, 1) LOOP
    uid := nullif(nullif(perfis[i][2], 'service'), '')::uuid;
    papel := CASE WHEN perfis[i][2] = 'service' THEN 'service_role' WHEN perfis[i][2] = '' THEN 'anon' ELSE 'authenticated' END;
    SELECT u.email INTO email FROM auth.users u WHERE u.id = uid;
    PERFORM set_config('request.jwt.claims',
      CASE WHEN uid IS NULL THEN json_build_object('role', papel)::text
           ELSE json_build_object('sub', uid, 'role', papel, 'email', email)::text END, true);
    PERFORM set_config('role', papel, true);
    FOR t IN SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
               AND c.relname ~ '^(ghe_|pcmso)' ORDER BY 1 LOOP
      ver := ''; inc := ''; alt := ''; apa := '';
      FOR j IN 1 .. 6 LOOP
        EXECUTE format('SELECT count(*) FROM public.%I WHERE empresa_id IS NOT DISTINCT FROM $1', t) USING emp[j] INTO k;
        ver := ver || CASE WHEN k > 0 THEN letra[j] ELSE '.' END;
        k := 0;
        BEGIN
          EXECUTE format('INSERT INTO public.%I (empresa_id) VALUES ($1)', t) USING emp[j];
          GET DIAGNOSTICS k = ROW_COUNT; RAISE EXCEPTION USING ERRCODE = 'ZZ999';
        EXCEPTION WHEN insufficient_privilege THEN k := 0; WHEN SQLSTATE 'ZZ999' THEN NULL; END;
        inc := inc || CASE WHEN k > 0 THEN letra[j] ELSE '.' END;
        k := 0;
        BEGIN
          EXECUTE format('UPDATE public.%I SET empresa_id = empresa_id WHERE empresa_id IS NOT DISTINCT FROM $1', t) USING emp[j];
          GET DIAGNOSTICS k = ROW_COUNT; RAISE EXCEPTION USING ERRCODE = 'ZZ999';
        EXCEPTION WHEN insufficient_privilege THEN k := 0; WHEN SQLSTATE 'ZZ999' THEN NULL; END;
        alt := alt || CASE WHEN k > 0 THEN letra[j] ELSE '.' END;
        k := 0;
        BEGIN
          EXECUTE format('DELETE FROM public.%I WHERE empresa_id IS NOT DISTINCT FROM $1', t) USING emp[j];
          GET DIAGNOSTICS k = ROW_COUNT; RAISE EXCEPTION USING ERRCODE = 'ZZ999';
        EXCEPTION WHEN insufficient_privilege THEN k := 0; WHEN SQLSTATE 'ZZ999' THEN NULL; END;
        apa := apa || CASE WHEN k > 0 THEN letra[j] ELSE '.' END;
      END LOOP;
      res := res || E'\n' || rpad(perfis[i][1], 15) || ' | ' || rpad(t, 28) || ' | ver ' || ver
                 || ' | incluir ' || inc || ' | alterar ' || alt || ' | apagar ' || apa;
    END LOOP;
    PERFORM set_config('role', 'postgres', true);
  END LOOP;
  RAISE EXCEPTION 'MATRIZ 4B (tudo desfeito):%', res;
END $$;
