-- Testes da movimentação de EPI no banco descartável (só dados fictícios).
-- Cada caso roda como um usuário de verdade (papel authenticated + JWT), com
-- RLS ligada. "ESPERADO: erro" marca os casos que precisam ser barrados.
\set QUIET on
\pset footer off
\set tm '\'11111111-0000-0000-0000-000000000001\''
\set ty '\'11111111-0000-0000-0000-000000000002\''
\set su '\'11111111-0000-0000-0000-000000000003\''
\set cz '\'11111111-0000-0000-0000-000000000004\''
\set M '\'00000000-0000-0000-0000-00000000000a\''
\set Y '\'00000000-0000-0000-0000-00000000000b\''
\set Z '\'00000000-0000-0000-0000-00000000000c\''
\set fM '\'22222222-0000-0000-0000-00000000000a\''
\set fF '\'22222222-0000-0000-0000-00000000000f\''
\set fY '\'22222222-0000-0000-0000-00000000000b\''
\set fZ '\'22222222-0000-0000-0000-00000000000c\''
\set capacete '\'33333333-0000-0000-0000-0000000000a1\''
\set luva '\'33333333-0000-0000-0000-0000000000a2\''
\set botaY '\'33333333-0000-0000-0000-0000000000b1\''
\set protZ '\'33333333-0000-0000-0000-0000000000c1\''
\set ass '\'data:image/jpeg;base64,ASSINATURA-FICTICIA\''

CREATE FUNCTION pg_temp.como(u uuid) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', u, 'email', (SELECT email FROM auth.users WHERE id = u), 'role', 'authenticated')::text, true);
$$;
CREATE VIEW pg_temp.estoque AS
  SELECT (SELECT estoque FROM epis WHERE id = '33333333-0000-0000-0000-0000000000a1') capacete,
         (SELECT estoque FROM epis WHERE id = '33333333-0000-0000-0000-0000000000a2') luva,
         (SELECT estoque FROM epis WHERE id = '33333333-0000-0000-0000-0000000000b1') bota_y,
         (SELECT estoque FROM contrato_epis WHERE id = '44444444-0000-0000-0000-0000000000c1') contrato_z,
         (SELECT count(*) FROM contrato_epis_movimentacoes) movs_contrato,
         (SELECT count(*) FROM entregas) linhas;

\echo '--- T1 ENTREGA: técnico M entrega 2 capacetes ao trabalhador M'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000001', 'entrega', :fM, :M, :capacete, NULL, 2, current_date, NULL, NULL, :ass, 'Trabalhador M') IS NOT NULL AS gravou;
COMMIT;
SELECT tipo, status, quantidade, created_by = :tm AS lancado_pelo_tecnico, assinatura_colaborador IS NOT NULL AS assinada,
       codigo_verificacao IS NOT NULL AS codigo, nome_assinatura FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000001';
SELECT capacete AS "estoque capacete (era 10)" FROM pg_temp.estoque;

\echo '--- T2 DUPLICADA: o mesmo envio repetido não grava de novo nem baixa estoque'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000001', 'entrega', :fM, :M, :capacete, NULL, 2, current_date, NULL, NULL, :ass, 'Trabalhador M')
     = (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000001') AS devolveu_o_mesmo_id;
COMMIT;
SELECT capacete AS "estoque capacete (continua 8)", linhas AS "linhas (continua 1)" FROM pg_temp.estoque;

\echo '--- T3 ESTOQUE INSUFICIENTE: 3 luvas com 2 no estoque. ESPERADO: erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000003', 'entrega', :fM, :M, :luva, NULL, 3, current_date, NULL, NULL, :ass, 'x');
COMMIT;
\echo '--- T4 Entrega exata das 2 luvas; depois mais 1. ESPERADO: ok e depois erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000004', 'entrega', :fM, :M, :luva, NULL, 2, current_date, NULL, NULL, :ass, 'x') IS NOT NULL AS gravou;
COMMIT;
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000005', 'entrega', :fM, :M, :luva, NULL, 1, current_date, NULL, NULL, :ass, 'x');
COMMIT;
SELECT luva AS "estoque luva (0, nunca negativo)" FROM pg_temp.estoque;

\echo '--- T5 SEM ASSINATURA. ESPERADO: erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000006', 'entrega', :fM, :M, :capacete, NULL, 1, current_date, NULL, NULL, '', 'x');
COMMIT;
\echo '--- T6 DATA FUTURA. ESPERADO: erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000007', 'entrega', :fM, :M, :capacete, NULL, 1, current_date + 1, NULL, NULL, :ass, 'x');
COMMIT;

\echo '--- T7 SUBSTITUIÇÃO do capacete de T1 por 1 capacete novo'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000008', 'substituicao', :fM, :M, :capacete,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000001'), 1, current_date, 'Casco trincado', NULL, :ass, 'x') IS NOT NULL AS gravou;
COMMIT;
SELECT n.tipo, n.status, n.observacao AS motivo, o.status AS "situação da anterior", n.entrega_origem_id = o.id AS vinculada
  FROM entregas n JOIN entregas o ON o.chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000001'
 WHERE n.chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000008';
SELECT capacete AS "estoque capacete (8 - 1 = 7)" FROM pg_temp.estoque;
\echo '--- T8 Substituir de novo a mesma entrega antiga. ESPERADO: erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000009', 'substituicao', :fM, :M, :capacete,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000001'), 1, current_date, 'De novo', NULL, :ass, 'x');
COMMIT;
\echo '--- T8b Substituição sem motivo. ESPERADO: erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-00000000000a', 'substituicao', :fM, :M, :capacete,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000008'), 1, current_date, '  ', NULL, :ass, 'x');
COMMIT;

\echo '--- T9 PERDA: entrega 2 capacetes; perde 1 (anterior continua ativa); perde 2 (ESPERADO: erro); perde 1 (anterior vira perdida)'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000010', 'entrega', :fF, :M, :capacete, NULL, 2, current_date, NULL, NULL, :ass, 'x') IS NOT NULL AS entregou;
COMMIT;
SELECT capacete AS "estoque capacete (7 - 2 = 5)" FROM pg_temp.estoque;
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000011', 'perda', :fF, :M, :capacete,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000010'), 1, current_date, 'Caiu do andaime', NULL, :ass, 'x') IS NOT NULL AS perda1;
COMMIT;
SELECT (SELECT status FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000011') AS "perda registrada",
       (SELECT status FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000010') AS "anterior (1 de 2 ainda com ele)";
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000012', 'perda', :fF, :M, :capacete,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000010'), 2, current_date, 'Mais', NULL, :ass, 'x');
COMMIT;
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000013', 'perda', :fF, :M, :capacete,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000010'), 1, current_date, 'Extraviado no alojamento', NULL, :ass, 'x') IS NOT NULL AS perda2;
COMMIT;
SELECT (SELECT status FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000010') AS "anterior (agora perdida)",
       capacete AS "estoque capacete (continua 5: perda não devolve nem baixa)" FROM pg_temp.estoque;

\echo '--- T10 DANO: entrega 1 capacete e registra dano'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000014', 'entrega', :fM, :M, :capacete, NULL, 1, current_date, NULL, NULL, :ass, 'x') IS NOT NULL AS entregou;
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000015', 'dano', :fM, :M, :capacete,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000014'), 1, current_date, 'Jugular rompida', NULL, :ass, 'x') IS NOT NULL AS dano;
COMMIT;
SELECT (SELECT status FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000015') AS "dano registrado",
       (SELECT status FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000014') AS "anterior",
       capacete AS "estoque capacete (5 - 1 da entrega = 4; o dano não devolve)" FROM pg_temp.estoque;
\echo '--- T11 Perda sem motivo / de EPI diferente / de entrega de outro trabalhador. ESPERADO: 3 erros'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000016', 'perda', :fM, :M, :capacete,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000008'), 1, current_date, NULL, NULL, :ass, 'x');
COMMIT;
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000017', 'perda', :fM, :M, :luva,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000008'), 1, current_date, 'x', NULL, :ass, 'x');
COMMIT;
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000018', 'perda', :fF, :M, :capacete,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000008'), 1, current_date, 'x', NULL, :ass, 'x');
COMMIT;

\echo '--- T12 ISOLAMENTO: técnico da empresa Y'
\echo '    a) entrega para trabalhador de M com empresa M. ESPERADO: erro (RLS)'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:ty) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000019', 'entrega', :fM, :M, :capacete, NULL, 1, current_date, NULL, NULL, :ass, 'x');
COMMIT;
\echo '    a2) entrega da bota de Y para trabalhador de M, lançada como empresa Y. ESPERADO: erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:ty) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000029', 'entrega', :fM, :Y, :botaY, NULL, 1, current_date, NULL, NULL, :ass, 'x');
COMMIT;
\echo '    b) perda de uma entrega de M (não enxerga). ESPERADO: erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:ty) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000020', 'perda', :fM, :Y, :capacete,
  (SELECT e.id FROM public.entregas e WHERE e.id = (SELECT id FROM entregas WHERE false) ) , 1, current_date, 'x', NULL, :ass, 'x');
COMMIT;
\echo '    b2) mesma tentativa passando o id real da entrega de M. ESPERADO: erro'
SELECT id AS id_m FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000008' \gset
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:ty) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000021', 'perda', :fM, :Y, :capacete, :'id_m', 1, current_date, 'x', NULL, :ass, 'x');
COMMIT;
\echo '    c) quantas entregas da empresa M o técnico Y enxerga (ESPERADO: 0)'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:ty) \g /dev/null
SELECT count(*) AS "entregas de M visíveis para Y" FROM entregas WHERE empresa_id = :M;
COMMIT;
\echo '    d) entrega dentro da própria empresa Y. ESPERADO: ok'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:ty) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000022', 'entrega', :fY, :Y, :botaY, NULL, 1, current_date, NULL, NULL, :ass, 'x') IS NOT NULL AS gravou;
COMMIT;
SELECT capacete AS "capacete de M (continua 4)", bota_y AS "bota de Y (10 - 1 = 9)" FROM pg_temp.estoque;

\echo '--- T13 CONTRATO: usuário do contrato Z entrega 2 protetores (estoque do contrato 3)'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:cz) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000023', 'entrega', :fZ, :Z, :protZ, NULL, 2, current_date, NULL, NULL, :ass, 'x') IS NOT NULL AS gravou;
COMMIT;
SELECT contrato_z AS "estoque do contrato (3 - 2 = 1)", movs_contrato AS "movimentações do contrato (1)" FROM pg_temp.estoque;
\echo '    mais 2 com 1 no contrato. ESPERADO: erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:cz) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000024', 'entrega', :fZ, :Z, :protZ, NULL, 2, current_date, NULL, NULL, :ass, 'x');
COMMIT;
\echo '--- T14 CONTRATO: perda de 1 protetor não mexe no estoque do contrato'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:cz) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000025', 'perda', :fZ, :Z, :protZ,
  (SELECT id FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000023'), 1, current_date, 'Perdeu no ônibus', NULL, :ass, 'x') IS NOT NULL AS gravou;
COMMIT;
SELECT contrato_z AS "estoque do contrato (continua 1)", movs_contrato AS "movimentações do contrato (continua 1)" FROM pg_temp.estoque;
\echo '    apagar a perda (como administrador do banco) também não mexe no estoque do contrato'
DELETE FROM entregas WHERE chave_movimentacao = 'aaaa0000-0000-0000-0000-000000000025';
SELECT contrato_z AS "estoque do contrato (continua 1)", movs_contrato AS "movimentações (continua 1)" FROM pg_temp.estoque;

\echo '--- T15 VISITANTE (anon) chamando a função. ESPERADO: erro de permissão'
BEGIN; SET LOCAL role anon;
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000026', 'entrega', :fM, :M, :capacete, NULL, 1, current_date, NULL, NULL, :ass, 'x');
COMMIT;
\echo '--- T16 SUPER ADMIN (perfil na empresa Z) entrega para trabalhador de M. ESPERADO: ok'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:su) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000027', 'entrega', :fM, :M, :capacete, NULL, 1, current_date, NULL, NULL, :ass, 'x') IS NOT NULL AS gravou;
COMMIT;

\echo '--- T17 Tipo inválido (devolução não passa por aqui). ESPERADO: erro'
BEGIN; SET LOCAL role authenticated; SELECT pg_temp.como(:tm) \g /dev/null
SELECT registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000028', 'devolucao', :fM, :M, :capacete, NULL, 1, current_date, NULL, NULL, :ass, 'x');
COMMIT;

\echo '--- T18 HISTÓRICO INDIVIDUAL do trabalhador M (nada apagado; vínculos preservados)'
SELECT e.data, ep.nome AS epi, ep.ca, e.quantidade AS qtd, e.tipo, e.status, coalesce(p.nome, '-') AS lancado_por,
       (e.assinatura_colaborador IS NOT NULL) AS assinada, coalesce(o.tipo::text || ' de ' || o.quantidade, '-') AS refere_se_a,
       coalesce(e.observacao, '') AS motivo
  FROM entregas e JOIN epis ep ON ep.id = e.epi_id LEFT JOIN profiles p ON p.user_id = e.created_by
  LEFT JOIN entregas o ON o.id = e.entrega_origem_id
 WHERE e.funcionario_id IN (:fM, :fF) ORDER BY e.created_at;
SELECT * FROM pg_temp.estoque;
