-- =============================================================================
-- BLOCO 1 — Fecha as funções que qualquer pessoa na internet podia chamar
-- =============================================================================
--
-- APLICADA em 09/12/2026 (22:49 UTC), com aprovação do responsável.
--
-- O que muda: só a PERMISSÃO DE EXECUTAR seis funções pela API
-- (/rest/v1/rpc/...). Nenhuma função é apagada, nenhuma linha de nenhuma
-- tabela é lida ou alterada, nenhuma política (RLS) muda.
--
-- Por quê (auditoria de 09/12/2026, item C1): as três primeiras são
-- SECURITY DEFINER — rodam com o poder do dono do banco, por cima de todas
-- as políticas — não conferem quem chamou e gravam/apagam em qualquer
-- empresa. Qualquer um com a chave pública do site conseguia chamá-las.
--
--   unificar_funcionarios_duplicados()      junta colaboradores de mesmo CPF
--                                           em TODAS as empresas e apaga os
--                                           duplicados
--   sst_unir_mover_vinculos(...)            em QUALQUER tabela, move vínculos
--                                           e apaga linhas em conflito
--   sst_unir_completar_campos(...)          em QUALQUER tabela, copia campos
--                                           de texto de um registro para outro
--   sst_unir_validar(...)                   validação do conjunto acima (sobra
--                                           sem uso; fecha junto)
--   sst_teste_tmp()                         sobra de teste
--   pgr_seed_textos(uuid)                   cria seções vazias num PGR; só o
--                                           gatilho do PGR precisa dela
--
-- Quem continua podendo executar: o dono (postgres) e o service_role (uso
-- interno do servidor). O gatilho trg_pgr_documentos_seed_textos continua
-- funcionando: a função dele (trg_pgr_seed_textos) é SECURITY DEFINER do
-- postgres, e chama pgr_seed_textos com a permissão do dono.
--
-- Nenhuma tela, Edge Function, gatilho de outra tabela ou tarefa agendada
-- chama as cinco primeiras (conferido no código e no banco em 09/12/2026).
--
-- Desfazer: supabase/rollback/20261209224956_bloco1_revogar_funcoes_abertas.sql
-- (reabre a falha C1 — só em emergência)
-- =============================================================================

BEGIN;

-- 1. Trava de segurança: só segue se as permissões ainda forem exatamente as
--    auditadas. Se alguém mexeu nelas depois, para tudo sem mudar nada.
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
      RAISE EXCEPTION 'Permissão de % mudou desde a auditoria (%). Nada foi alterado.', r.fn, r.acl;
    END IF;
  END LOOP;
END $$;

-- 2. A mudança.
REVOKE EXECUTE ON FUNCTION public.unificar_funcionarios_duplicados()            FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sst_unir_mover_vinculos(text, uuid, uuid[])   FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sst_unir_completar_campos(text, uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sst_unir_validar(text, uuid, uuid[])          FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sst_teste_tmp()                               FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pgr_seed_textos(uuid)                         FROM PUBLIC, anon, authenticated;

-- 3. Confere o resultado antes de gravar. Se algo não ficou como devia,
--    desfaz a transação inteira.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure::text AS fn,
           has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') AS logado,
           has_function_privilege('service_role', p.oid, 'EXECUTE')  AS servico
      FROM pg_proc p
     WHERE p.oid IN (
       'public.unificar_funcionarios_duplicados()'::regprocedure,
       'public.sst_unir_mover_vinculos(text, uuid, uuid[])'::regprocedure,
       'public.sst_unir_completar_campos(text, uuid, uuid[])'::regprocedure,
       'public.sst_unir_validar(text, uuid, uuid[])'::regprocedure,
       'public.sst_teste_tmp()'::regprocedure,
       'public.pgr_seed_textos(uuid)'::regprocedure)
  LOOP
    IF r.anon OR r.logado OR NOT r.servico THEN
      RAISE EXCEPTION 'Resultado inesperado em %: anon=% logado=% service_role=%',
        r.fn, r.anon, r.logado, r.servico;
    END IF;
  END LOOP;
END $$;

COMMIT;
