-- =============================================================================
-- Teste de isolamento multiempresa — 1/2: catálogo de permissões
-- =============================================================================
--
-- SOMENTE LEITURA. Não grava nada, não muda política, não chama função.
-- Lê o catálogo do Postgres e lista cada permissão que pode deixar uma
-- empresa ver ou mexer em dado de outra. Resultado vazio = aprovado.
--
-- Como rodar: cole no editor SQL do Supabase (ou execute pelo MCP).
--
-- Cada linha devolvida é uma violação, com:
--   regra     — qual verificação falhou (R1..R7, explicadas abaixo)
--   objeto    — tabela, função, view ou bucket
--   detalhe   — política / permissão encontrada
--
-- A lista PERMITIDOS no topo guarda as exceções aprovadas (catálogos globais,
-- páginas públicas por QR). Para aprovar uma exceção nova, ela entra ali com
-- o motivo — nunca se apaga a regra.
-- =============================================================================

WITH permitidos(objeto, motivo) AS (
  VALUES
    -- Catálogos globais (sem dado de cliente): leitura aberta para logados.
    ('cat_agentes_causadores',  'catálogo eSocial'),
    ('cat_naturezas_lesao',     'catálogo eSocial'),
    ('cat_partes_atingidas',    'catálogo eSocial'),
    ('cat_situacoes_geradoras', 'catálogo eSocial'),
    ('esocial_cid10',           'catálogo CID-10'),
    ('esocial_municipios_ibge', 'catálogo IBGE'),
    ('esocial_tabela24_agentes','catálogo eSocial tabela 24'),
    ('sst_perigos_catalogo',    'catálogo de perigos'),
    ('emissor_documentos',      'dados do emissor da plataforma'),
    ('edge_rate_limit',         'política false (bloqueio total)'),
    -- Validação pública por QR/código: só identificadores, sem dado pessoal.
    ('aso_verificacao',         'validação pública de ASO por QR'),
    -- Funções públicas de propósito (página do QR, verificação de ficha,
    -- links de aprovação/assinatura com token) — analisadas uma a uma.
    ('extintor_consultar_qr',              'QR do extintor'),
    ('verificar_ficha',                    'verificação pública de ficha'),
    ('pgr_validar_publico',                'validação pública de PGR'),
    ('pcmso_validar_publico',              'validação pública de PCMSO'),
    ('consultar_solicitacao_publica',      'link com token'),
    ('aprovar_solicitacao_publica',        'link com token'),
    ('consultar_entregas_pendentes_publico','link de assinatura (M3)'),
    ('assinar_entregas_publico',           'link de assinatura (M3)'),
    -- Confere o usuário dentro de _pode_importar() (auth.uid() lá dentro).
    ('vincular_assinatura_importada',      'checa _pode_importar antes de gravar')
),
tem_empresa AS (
  SELECT table_name FROM information_schema.columns
   WHERE table_schema = 'public' AND column_name = 'empresa_id'
),
pol AS (
  SELECT tablename, policyname, cmd, roles::text AS roles,
         coalesce(qual, '') AS qual, coalesce(with_check, '') AS chk
    FROM pg_policies WHERE schemaname = 'public'
),
violacoes AS (
  -- R1: função SECURITY DEFINER que qualquer um (anon) pode chamar pela API,
  --     que grava dados e não confere quem chamou.
  SELECT 'R1 função aberta grava sem checar usuário' AS regra,
         p.oid::regprocedure::text AS objeto,
         'anon pode executar; SECURITY DEFINER; sem auth.uid()' AS detalhe
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef
     AND pg_get_function_result(p.oid) <> 'trigger'
     AND has_function_privilege('anon', p.oid, 'EXECUTE')
     AND p.prosrc ~* '\m(insert|update|delete)\M'
     AND p.prosrc !~* 'auth\.uid\(\)'
     AND p.proname NOT IN (SELECT objeto FROM permitidos)

  UNION ALL
  -- R2: política que libera tudo (condição true) em tabela com dado de empresa.
  SELECT 'R2 política sem filtro de empresa', tablename,
         policyname || ' [' || cmd || '] para ' || roles
    FROM pol
   WHERE tablename IN (SELECT table_name FROM tem_empresa)
     AND (qual IN ('true', '(true)') OR chk IN ('true', '(true)'))
     AND roles <> '{service_role}'
     AND tablename NOT IN (SELECT objeto FROM permitidos)

  UNION ALL
  -- R3: política que dá algo ao visitante anônimo em tabela com dado de empresa.
  SELECT 'R3 acesso anônimo a dado de empresa', tablename,
         policyname || ' [' || cmd || '] ' || left(qual, 120)
    FROM pol
   WHERE (roles LIKE '%anon%' OR roles = '{public}')
     AND tablename IN (SELECT table_name FROM tem_empresa)
     AND qual NOT IN ('false', '(false)')
     AND qual !~ 'auth\.uid\(\)|auth\.jwt\(\)|is_super_admin|is_active_empresa|is_in_user_company_tree|get_user_empresa_id'
     AND chk !~ 'auth\.uid\(\)|is_active_empresa|is_in_user_company_tree|get_user_empresa_id'
     AND tablename NOT IN (SELECT objeto FROM permitidos)

  UNION ALL
  -- R4: "usuário principal" liberado sem limite de empresa.
  --     Padrão perigoso: "is_super_admin(...) OR is_principal(...)" solto.
  --     Não conta quando vem depois de "...empresa_id) AND (", que já
  --     prende à empresa (é o caso de asos, aso_exames, locais_emissao_aso).
  SELECT 'R4 principal sem limite de empresa', tablename,
         policyname || ' [' || cmd || ']'
    FROM pol
   WHERE (qual || ' ' || chk) ~ 'is_super_admin\(auth\.uid\(\)\) OR is_principal\(auth\.uid\(\)\)'
     AND NOT (qual || ' ' || chk) ~ 'empresa_id\) AND \(+is_super_admin\(auth\.uid\(\)\) OR is_principal'

  UNION ALL
  -- R5: view que ignora as políticas (SECURITY DEFINER) e é legível pela API.
  SELECT 'R5 view ignora políticas', c.relname,
         'sem security_invoker; anon=' || has_table_privilege('anon', c.oid, 'SELECT')
         || ' authenticated=' || has_table_privilege('authenticated', c.oid, 'SELECT')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'v'
     AND NOT coalesce(c.reloptions::text ~ 'security_invoker=(on|true)', false)
     AND (has_table_privilege('anon', c.oid, 'SELECT')
          OR has_table_privilege('authenticated', c.oid, 'SELECT'))

  UNION ALL
  -- R6: bucket de arquivos público (o link abre sem checar ninguém).
  SELECT 'R6 bucket público', b.id, 'public = true'
    FROM storage.buckets b
   WHERE b.public

  UNION ALL
  -- R7: política de arquivos que filtra só pelo bucket, não pela empresa.
  SELECT 'R7 arquivos sem filtro de empresa', p.policyname,
         '[' || p.cmd || '] ' || left(coalesce(p.qual, p.with_check, ''), 120)
    FROM pg_policies p
   WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
     AND coalesce(p.qual, p.with_check, '') ~ '^\(?bucket_id = ''[^'']+''::text\)?$'
)
SELECT regra, objeto, detalhe
  FROM violacoes
 ORDER BY regra, objeto, detalhe;
