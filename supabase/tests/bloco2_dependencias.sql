-- =============================================================================
-- Bloco 2 — verificação de dependências no banco (SOMENTE LEITURA)
-- =============================================================================
-- Não grava nada. Lista tudo no banco que lê ou grava nas três tabelas do
-- SST Express, para garantir que nenhuma rotina legítima dependa do acesso
-- aberto. Cada linha = (tipo, objeto, detalhe).
-- =============================================================================

WITH alvo(t) AS (VALUES ('sst_inventario_riscos'), ('sst_plano_acao'), ('sst_documento_historico'))

-- Situação atual de cada tabela
SELECT 'tabela' AS tipo, a.t AS objeto,
       format('linhas=%s | sem_empresa=%s | rls=%s | force_rls=%s',
              (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', a.t), false, true, '')))[1]::text,
              (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I where empresa_id is null', a.t), false, true, '')))[1]::text,
              c.relrowsecurity, c.relforcerowsecurity) AS detalhe
  FROM alvo a JOIN pg_class c ON c.oid = ('public.' || a.t)::regclass

UNION ALL
-- Colunas obrigatórias (para o teste saber o que preencher)
SELECT 'coluna obrigatória', table_name, column_name || ' ' || data_type || coalesce(' default ' || column_default, '')
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name IN (SELECT t FROM alvo) AND is_nullable = 'NO'

UNION ALL
-- Políticas atuais
SELECT 'política', tablename, policyname || ' [' || cmd || '] para ' || array_to_string(roles, ',')
       || ' USING ' || coalesce(qual, '-') || ' CHECK ' || coalesce(with_check, '-')
  FROM pg_policies WHERE schemaname = 'public' AND tablename IN (SELECT t FROM alvo)

UNION ALL
-- Permissões de tabela (GRANT)
SELECT 'grant', table_name, grantee || ': ' || string_agg(privilege_type, ',' ORDER BY privilege_type)
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND table_name IN (SELECT t FROM alvo)
 GROUP BY table_name, grantee

UNION ALL
-- Gatilhos nas tabelas
SELECT 'gatilho na tabela', c.relname, tg.tgname || ' → ' || tg.tgfoid::regproc::text
  FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
 WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN (SELECT t FROM alvo)

UNION ALL
-- Funções (inclusive de gatilho de OUTRAS tabelas) que citam as tabelas
SELECT 'função que cita', p.oid::regprocedure::text,
       CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'INVOKER' END
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
   AND p.prosrc ~ '(sst_inventario_riscos|sst_plano_acao|sst_documento_historico)'

UNION ALL
-- Views que leem as tabelas
SELECT 'view que lê', v.oid::regclass::text, ''
  FROM pg_class v
 WHERE v.relkind IN ('v', 'm')
   AND pg_get_viewdef(v.oid) ~ '(sst_inventario_riscos|sst_plano_acao|sst_documento_historico)'

UNION ALL
-- Chaves estrangeiras de/para as tabelas
SELECT 'chave estrangeira', conrelid::regclass::text, conname || ' → ' || confrelid::regclass::text
  FROM pg_constraint
 WHERE contype = 'f'
   AND (conrelid::regclass::text IN (SELECT t FROM alvo) OR confrelid::regclass::text IN (SELECT t FROM alvo))

UNION ALL
-- Tarefas agendadas (pg_cron)
SELECT 'tarefa agendada', j.jobname, left(j.command, 120)
  FROM cron.job j
 WHERE j.command ~ '(sst_inventario_riscos|sst_plano_acao|sst_documento_historico)'

UNION ALL
-- Publicação em tempo real
SELECT 'realtime', tablename, pubname
  FROM pg_publication_tables WHERE tablename IN (SELECT t FROM alvo)

ORDER BY 1, 2, 3;
