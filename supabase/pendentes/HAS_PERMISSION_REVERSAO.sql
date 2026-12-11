-- =============================================================================
-- REVERSÃO DA PROPOSTA 8.2 — REVISÃO 2 (NÃO EXECUTAR SEM AUTORIZAÇÃO EXPRESSA)
-- Volta exatamente ao estado lido em produção (10/12 e 11/12/2026):
--   * has_permission com EXECUTE para PUBLIC e anon de novo;
--   * aso_exames_select_v4 e aso_riscos_select_v4 de volta ao papel public.
-- Só roda se a correção (HAS_PERMISSION_CORRECAO.sql) estiver aplicada por
-- inteiro. Estado parcial ou diferente: para sem mudar nada.
-- Não muda texto de função, texto de política, GRANTs de tabela nem dados.
-- =============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = public, pg_catalog;

DO $$
DECLARE
  _f regprocedure := to_regprocedure('public.has_permission(uuid,text)');
BEGIN
  IF _f IS NULL
  OR (SELECT count(*) FROM pg_proc WHERE proname = 'has_permission') <> 1
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = _f) IS DISTINCT FROM 'fff5dd1e80db2cac04688067d285e2a2' THEN
    RAISE EXCEPTION 'has_permission ausente, repetida ou com outro texto. Nada foi alterado.';
  END IF;
  IF (SELECT array_agg(a::text ORDER BY a::text COLLATE "C") FROM pg_proc p, unnest(p.proacl) a WHERE p.oid = _f)
       IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres'] THEN
    RAISE EXCEPTION 'A correção não está aplicada (permissões de has_permission diferentes). Nada foi alterado.';
  END IF;
  IF (SELECT array_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||permissive
                       ORDER BY schemaname||'.'||tablename||'.'||policyname COLLATE "C")
        FROM pg_policies
       WHERE coalesce(qual, '') ILIKE '%has_permission%' OR coalesce(with_check, '') ILIKE '%has_permission%')
     IS DISTINCT FROM ARRAY[
    'public.aso_assinaturas.aso_assinaturas_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_exames.aso_exames_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_medicos.aso_medicos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_riscos.aso_riscos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.asos.asos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.funcionarios.funcionarios_rh_select_v3|SELECT|authenticated|PERMISSIVE',
    'public.locais_emissao_aso.locais_emissao_select_v4|SELECT|authenticated|PERMISSIVE'] THEN
    RAISE EXCEPTION 'A correção não está aplicada por inteiro (políticas diferentes). Nada foi alterado.';
  END IF;
  IF (SELECT array_agg(c.relname||'.'||p.polname||'='||md5(replace(pg_get_expr(p.polqual, p.polrelid), 'public.', ''))
                       ||'/wc='||coalesce(md5(pg_get_expr(p.polwithcheck, p.polrelid)), '-')
                       ORDER BY c.relname COLLATE "C")
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
       WHERE c.relnamespace = 'public'::regnamespace
         AND (c.relname, p.polname) IN (('aso_exames','aso_exames_select_v4'), ('aso_riscos','aso_riscos_select_v4')))
     IS DISTINCT FROM ARRAY['aso_exames.aso_exames_select_v4=b2eb654e75ccf788f25fcf635a6b27cb/wc=-',
                            'aso_riscos.aso_riscos_select_v4=f38d7ec5b198938fcbecd05982e458e4/wc=-'] THEN
    RAISE EXCEPTION 'Texto das políticas de aso_exames/aso_riscos mudou. Nada foi alterado.';
  END IF;
END $$;

-- Ordem inversa da correção: primeiro a permissão, depois as políticas.
GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text) TO PUBLIC, anon;
ALTER POLICY aso_exames_select_v4 ON public.aso_exames TO public;
ALTER POLICY aso_riscos_select_v4 ON public.aso_riscos TO public;

DO $$
BEGIN
  IF (SELECT array_agg(a::text ORDER BY a::text COLLATE "C") FROM pg_proc p, unnest(p.proacl) a
       WHERE p.oid = 'public.has_permission(uuid,text)'::regprocedure)
       IS DISTINCT FROM ARRAY['=X/postgres','anon=X/postgres','authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres'] THEN
    RAISE EXCEPTION 'Conferência final falhou (permissões). Tudo desfeito.';
  END IF;
  IF (SELECT array_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||permissive
                       ORDER BY schemaname||'.'||tablename||'.'||policyname COLLATE "C")
        FROM pg_policies
       WHERE coalesce(qual, '') ILIKE '%has_permission%' OR coalesce(with_check, '') ILIKE '%has_permission%')
     IS DISTINCT FROM ARRAY[
    'public.aso_assinaturas.aso_assinaturas_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_exames.aso_exames_select_v4|SELECT|public|PERMISSIVE',
    'public.aso_medicos.aso_medicos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_riscos.aso_riscos_select_v4|SELECT|public|PERMISSIVE',
    'public.asos.asos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.funcionarios.funcionarios_rh_select_v3|SELECT|authenticated|PERMISSIVE',
    'public.locais_emissao_aso.locais_emissao_select_v4|SELECT|authenticated|PERMISSIVE'] THEN
    RAISE EXCEPTION 'Conferência final falhou (políticas). Tudo desfeito.';
  END IF;
  IF (SELECT array_agg(c.relname||'.'||p.polname||'='||md5(replace(pg_get_expr(p.polqual, p.polrelid), 'public.', ''))
                       ORDER BY c.relname COLLATE "C")
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
       WHERE c.relnamespace = 'public'::regnamespace
         AND (c.relname, p.polname) IN (('aso_exames','aso_exames_select_v4'), ('aso_riscos','aso_riscos_select_v4')))
     IS DISTINCT FROM ARRAY['aso_exames.aso_exames_select_v4=b2eb654e75ccf788f25fcf635a6b27cb',
                            'aso_riscos.aso_riscos_select_v4=f38d7ec5b198938fcbecd05982e458e4'] THEN
    RAISE EXCEPTION 'Conferência final falhou (texto das políticas). Tudo desfeito.';
  END IF;
END $$;

COMMIT;
