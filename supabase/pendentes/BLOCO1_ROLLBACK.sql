-- =============================================================================
-- BLOCO 1 — DESFAZER
-- =============================================================================
--
-- Volta as seis funções exatamente às permissões registradas na auditoria de
-- 09/12/2026, antes do Bloco 1:
--
--   {=X/postgres,postgres=X/postgres,anon=X/postgres,
--    authenticated=X/postgres,service_role=X/postgres}
--
-- ⚠️  Desfazer REABRE a falha C1 (qualquer um na internet volta a poder
-- chamar funções que apagam dados de todas as empresas). Usar só se o
-- Bloco 1 quebrar alguma coisa, e pelo tempo mínimo.
-- =============================================================================

BEGIN;

GRANT EXECUTE ON FUNCTION public.unificar_funcionarios_duplicados()            TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sst_unir_mover_vinculos(text, uuid, uuid[])   TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sst_unir_completar_campos(text, uuid, uuid[]) TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sst_unir_validar(text, uuid, uuid[])          TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sst_teste_tmp()                               TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pgr_seed_textos(uuid)                         TO PUBLIC, anon, authenticated, service_role;

-- Confere que voltou ao estado auditado.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure::text AS fn,
           (SELECT string_agg(x::text, ',' ORDER BY x::text) FROM unnest(p.proacl) x) AS acl
      FROM pg_proc p
     WHERE p.oid IN (
       'public.unificar_funcionarios_duplicados()'::regprocedure,
       'public.sst_unir_mover_vinculos(text, uuid, uuid[])'::regprocedure,
       'public.sst_unir_completar_campos(text, uuid, uuid[])'::regprocedure,
       'public.sst_unir_validar(text, uuid, uuid[])'::regprocedure,
       'public.sst_teste_tmp()'::regprocedure,
       'public.pgr_seed_textos(uuid)'::regprocedure)
  LOOP
    -- Mesmo conjunto de permissões, comparado em ordem alfabética.
    IF r.acl IS DISTINCT FROM '=X/postgres,anon=X/postgres,authenticated=X/postgres,postgres=X/postgres,service_role=X/postgres' THEN
      RAISE EXCEPTION 'Rollback não voltou ao estado auditado em %: %', r.fn, r.acl;
    END IF;
  END LOOP;
END $$;

COMMIT;
