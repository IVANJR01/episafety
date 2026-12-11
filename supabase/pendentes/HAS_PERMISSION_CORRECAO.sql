-- =============================================================================
-- PROPOSTA 8.2 — REVISÃO 2 (NÃO EXECUTAR SEM AUTORIZAÇÃO EXPRESSA)
-- has_permission sem EXECUTE para PUBLIC e anon, com as duas políticas de ASO
-- que valiam para o papel public passando a valer só para authenticated.
--
-- Por que a revisão 2: a leitura 8.1 de produção (11/12/2026,
-- supabase/tests/resultados/2026-12-11_pendencia4_has_permission_dependencias_producao.txt)
-- trouxe aso_exames_select_v4 e aso_riscos_select_v4 com papel "public"
-- (inclui anon). Só tirar EXECUTE de anon faria a leitura sem login dessas
-- tabelas passar de "vazia" para "erro". Por isso, na MESMA transação:
--   1. as duas políticas passam para "TO authenticated" (ALTER POLICY muda só
--      os papéis; o texto da regra, USING, fica igual);
--   2. depois, EXECUTE de has_permission sai de PUBLIC e anon e é reafirmado
--      para authenticated e service_role.
--
-- Não muda: o texto de has_permission, o texto das políticas, as outras
-- políticas, os GRANTs de tabela, nem dados.
-- Tudo ou nada: qualquer conferência que falhar desfaz tudo.
-- Reversão: HAS_PERMISSION_REVERSAO.sql.
--
-- Valores esperados (conferidos na entrada):
--   * has_permission: md5 do corpo fff5dd1e80db2cac04688067d285e2a2,
--     SECURITY DEFINER, search_path=public, permissões lidas em 10/12 e 11/12/2026;
--   * políticas que citam has_permission: exatamente as 7 do bloco B da leitura 8.1;
--   * texto das duas políticas (md5 sem o prefixo "public."):
--       aso_exames_select_v4 b2eb654e75ccf788f25fcf635a6b27cb
--       aso_riscos_select_v4 f38d7ec5b198938fcbecd05982e458e4
--     Esses dois md5 vêm do texto das migrations no Postgres 16 local.
--     PRECISAM ser confirmados em produção pela leitura 8.4 antes de qualquer
--     aplicação. Se forem diferentes, a correção para sem mudar nada.
-- =============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = public, pg_catalog;

DO $$
DECLARE
  _f regprocedure := to_regprocedure('public.has_permission(uuid,text)');
  _acl text[];
  _orig_acl constant text[] := ARRAY['=X/postgres','anon=X/postgres','authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres'];
  _novo_acl constant text[] := ARRAY['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres'];
  _pol_esperadas constant text[] := ARRAY[
    'public.aso_assinaturas.aso_assinaturas_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_exames.aso_exames_select_v4|SELECT|public|PERMISSIVE',
    'public.aso_medicos.aso_medicos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_riscos.aso_riscos_select_v4|SELECT|public|PERMISSIVE',
    'public.asos.asos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.funcionarios.funcionarios_rh_select_v3|SELECT|authenticated|PERMISSIVE',
    'public.locais_emissao_aso.locais_emissao_select_v4|SELECT|authenticated|PERMISSIVE'];
  _pol_aplicadas constant text[] := ARRAY[
    'public.aso_assinaturas.aso_assinaturas_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_exames.aso_exames_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_medicos.aso_medicos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.aso_riscos.aso_riscos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.asos.asos_select_v4|SELECT|authenticated|PERMISSIVE',
    'public.funcionarios.funcionarios_rh_select_v3|SELECT|authenticated|PERMISSIVE',
    'public.locais_emissao_aso.locais_emissao_select_v4|SELECT|authenticated|PERMISSIVE'];
  _pol text[];
  _textos text[];
BEGIN
  -- 1. has_permission igual à lida em produção.
  IF _f IS NULL THEN
    RAISE EXCEPTION 'has_permission(uuid,text) não existe. Nada foi alterado.';
  END IF;
  IF (SELECT count(*) FROM pg_proc WHERE proname = 'has_permission') <> 1 THEN
    RAISE EXCEPTION 'Existe mais de uma has_permission. Nada foi alterado.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = _f) IS DISTINCT FROM 'fff5dd1e80db2cac04688067d285e2a2'
  OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = _f)
  OR (SELECT proconfig FROM pg_proc WHERE oid = _f) IS DISTINCT FROM ARRAY['search_path=public'] THEN
    RAISE EXCEPTION 'has_permission mudou desde a leitura de produção. Nada foi alterado.';
  END IF;
  SELECT array_agg(a::text ORDER BY a::text COLLATE "C") INTO _acl FROM pg_proc p, unnest(p.proacl) a WHERE p.oid = _f;

  -- 2. Políticas que citam has_permission (todas as tabelas, todos os esquemas).
  SELECT array_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles, ',')||'|'||permissive
                   ORDER BY schemaname||'.'||tablename||'.'||policyname COLLATE "C")
    INTO _pol
    FROM pg_policies
   WHERE coalesce(qual, '') ILIKE '%has_permission%' OR coalesce(with_check, '') ILIKE '%has_permission%';

  -- 3. Texto das duas políticas (sem depender do search_path de quem roda).
  SELECT array_agg(c.relname||'.'||p.polname||'='||md5(replace(pg_get_expr(p.polqual, p.polrelid), 'public.', ''))
                   ||'/wc='||coalesce(md5(pg_get_expr(p.polwithcheck, p.polrelid)), '-')
                   ||'/rls='||c.relrowsecurity
                   ORDER BY c.relname COLLATE "C")
    INTO _textos
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relnamespace = 'public'::regnamespace
     AND (c.relname, p.polname) IN (('aso_exames','aso_exames_select_v4'), ('aso_riscos','aso_riscos_select_v4'));
  IF _textos IS DISTINCT FROM ARRAY['aso_exames.aso_exames_select_v4=b2eb654e75ccf788f25fcf635a6b27cb/wc=-/rls=true',
                                    'aso_riscos.aso_riscos_select_v4=f38d7ec5b198938fcbecd05982e458e4/wc=-/rls=true'] THEN
    RAISE EXCEPTION 'Texto das políticas de aso_exames/aso_riscos diferente do esperado (ou RLS desligada): %. Nada foi alterado.', _textos;
  END IF;

  -- 4. Estado: original, já aplicado ou parcial.
  IF _acl = _novo_acl AND _pol = _pol_aplicadas THEN
    RAISE EXCEPTION 'Correção já aplicada. Nada foi alterado.';
  END IF;
  IF _acl IS DISTINCT FROM _orig_acl THEN
    RAISE EXCEPTION 'Permissões de has_permission diferentes das lidas em produção: %. Nada foi alterado.', _acl;
  END IF;
  IF _pol IS DISTINCT FROM _pol_esperadas THEN
    RAISE EXCEPTION 'Políticas que usam has_permission diferentes das 7 lidas em produção: %. Nada foi alterado.', _pol;
  END IF;
END $$;

-- Passo 1: as duas políticas passam a valer só para usuários logados.
ALTER POLICY aso_exames_select_v4 ON public.aso_exames TO authenticated;
ALTER POLICY aso_riscos_select_v4 ON public.aso_riscos TO authenticated;

-- Passo 2: has_permission sem EXECUTE para PUBLIC e anon.
REVOKE EXECUTE ON FUNCTION public.has_permission(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.has_permission(uuid, text) TO authenticated, service_role;

-- Conferência final: se algo não bater, tudo é desfeito.
DO $$
DECLARE
  _f regprocedure := 'public.has_permission(uuid,text)'::regprocedure;
BEGIN
  IF (SELECT array_agg(a::text ORDER BY a::text COLLATE "C") FROM pg_proc p, unnest(p.proacl) a WHERE p.oid = _f)
       IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres']
  OR has_function_privilege('anon', _f, 'EXECUTE')
  OR NOT has_function_privilege('authenticated', _f, 'EXECUTE')
  OR NOT has_function_privilege('service_role', _f, 'EXECUTE')
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = _f) IS DISTINCT FROM 'fff5dd1e80db2cac04688067d285e2a2' THEN
    RAISE EXCEPTION 'Conferência final falhou (permissões de has_permission). Tudo desfeito.';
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
    RAISE EXCEPTION 'Conferência final falhou (políticas). Tudo desfeito.';
  END IF;
  IF (SELECT array_agg(c.relname||'.'||p.polname||'='||md5(replace(pg_get_expr(p.polqual, p.polrelid), 'public.', ''))
                       ||'/wc='||coalesce(md5(pg_get_expr(p.polwithcheck, p.polrelid)), '-')
                       ORDER BY c.relname COLLATE "C")
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
       WHERE c.relnamespace = 'public'::regnamespace
         AND (c.relname, p.polname) IN (('aso_exames','aso_exames_select_v4'), ('aso_riscos','aso_riscos_select_v4')))
     IS DISTINCT FROM ARRAY['aso_exames.aso_exames_select_v4=b2eb654e75ccf788f25fcf635a6b27cb/wc=-',
                            'aso_riscos.aso_riscos_select_v4=f38d7ec5b198938fcbecd05982e458e4/wc=-'] THEN
    RAISE EXCEPTION 'Conferência final falhou (texto das políticas mudou). Tudo desfeito.';
  END IF;
END $$;

COMMIT;
