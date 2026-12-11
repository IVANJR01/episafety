-- Testes da movimentação de EPI no banco descartável (só dados fictícios).
-- Cada chamada roda como um usuário de verdade (papel authenticated + JWT),
-- com RLS ligada. Cada caso compara o resultado com o esperado e grava
-- PASSOU/FALHOU; no fim sai o placar. "ERRO:" no resultado é a recusa do banco.
-- A concorrência (duas sessões ao mesmo tempo) fica no roteiro, à parte.
\set QUIET on
\pset footer off
\set tm '\'11111111-0000-0000-0000-000000000001\''
\set ty '\'11111111-0000-0000-0000-000000000002\''
\set su '\'11111111-0000-0000-0000-000000000003\''
\set cz '\'11111111-0000-0000-0000-000000000004\''
\set tf '\'11111111-0000-0000-0000-000000000005\''
\set pm '\'11111111-0000-0000-0000-000000000006\''
\set py '\'11111111-0000-0000-0000-000000000007\''
\set rh '\'11111111-0000-0000-0000-000000000008\''
\set rhi '\'11111111-0000-0000-0000-000000000009\''
\set rhs '\'11111111-0000-0000-0000-000000000010\''
\set M '\'00000000-0000-0000-0000-00000000000a\''
\set F '\'00000000-0000-0000-0000-00000000000f\''
\set G '\'00000000-0000-0000-0000-00000000000e\''
\set Y '\'00000000-0000-0000-0000-00000000000b\''
\set Z '\'00000000-0000-0000-0000-00000000000c\''
\set fM '\'22222222-0000-0000-0000-00000000000a\''
\set fF '\'22222222-0000-0000-0000-00000000000f\''
\set fG '\'22222222-0000-0000-0000-00000000000e\''
\set fY '\'22222222-0000-0000-0000-00000000000b\''
\set fZ '\'22222222-0000-0000-0000-00000000000c\''
\set fX '\'22222222-0000-0000-0000-00000000000d\''
\set capacete '\'33333333-0000-0000-0000-0000000000a1\''
\set botina '\'33333333-0000-0000-0000-0000000000a4\''
\set capF '\'33333333-0000-0000-0000-0000000000f1\''
\set luvaG '\'33333333-0000-0000-0000-0000000000e1\''
\set botaY '\'33333333-0000-0000-0000-0000000000b1\''
\set protZ '\'33333333-0000-0000-0000-0000000000c1\''
-- Assinaturas: imagens de verdade geradas pelo roteiro (PNG e JPEG).
\set png `cat "$D/assinatura_png.txt"`
\set jpeg `cat "$D/assinatura_jpeg.txt"`
\set ass '\'':jpeg'\''

CREATE TEMP TABLE resultado (n serial, caso text, ok boolean, obtido text);
-- Chama a função como o usuário dado; devolve 'OK <id>' ou 'ERRO: <mensagem>'.
CREATE FUNCTION pg_temp.mov(u uuid, chave text, tipo text, func uuid, emp uuid, epi uuid, origem uuid, qtd int,
                            dia date, motivo text, assinatura text, unidade uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE _id uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'email', (SELECT email FROM auth.users WHERE id = u), 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  _id := public.registrar_movimentacao_epi(chave::uuid, tipo, func, emp, epi, origem, qtd, dia, motivo, unidade, assinatura, 'Assinante fictício');
  EXECUTE 'RESET ROLE';
  RETURN 'OK ' || _id;
EXCEPTION WHEN others THEN
  RETURN 'ERRO: ' || SQLERRM;
END $$;
CREATE FUNCTION pg_temp.caso(nome text, obtido text, esperado text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO resultado (caso, ok, obtido) VALUES (nome, obtido ~ esperado, obtido);
$$;
CREATE FUNCTION pg_temp.confere(nome text, condicao boolean, detalhe text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  INSERT INTO resultado (caso, ok, obtido) VALUES (nome, coalesce(condicao, false), coalesce(detalhe, ''));
$$;
CREATE FUNCTION pg_temp.id(chave text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM entregas WHERE chave_movimentacao = chave::uuid $$;
CREATE FUNCTION pg_temp.st(chave text) RETURNS text LANGUAGE sql AS $$ SELECT status::text FROM entregas WHERE chave_movimentacao = chave::uuid $$;
CREATE FUNCTION pg_temp.est(epi uuid) RETURNS int LANGUAGE sql AS $$ SELECT estoque FROM epis WHERE id = epi $$;
CREATE FUNCTION pg_temp.ctr() RETURNS int LANGUAGE sql AS $$ SELECT estoque FROM contrato_epis WHERE id = '44444444-0000-0000-0000-0000000000c1' $$;
CREATE FUNCTION pg_temp.k(n int) RETURNS text LANGUAGE sql AS $$ SELECT 'aaaa0000-0000-0000-0000-' || lpad(n::text, 12, '0') $$;
-- Quanto de uma entrega já saiu (soma direta, como superusuário do teste: as
-- funções de apoio do banco não respondem fora da movimentação).
CREATE FUNCTION pg_temp.baixado(origem uuid) RETURNS int LANGUAGE sql AS $$
  SELECT coalesce(sum(quantidade), 0)::int FROM entregas WHERE entrega_origem_id = origem AND tipo IN ('substituicao', 'perda', 'dano', 'devolucao') $$;
-- Roda um comando SQL como o usuário dado (papel authenticated + JWT, RLS ligada).
CREATE FUNCTION pg_temp.como(u uuid, comando text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE _r text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'email', (SELECT email FROM auth.users WHERE id = u), 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE comando INTO _r;
  EXECUTE 'RESET ROLE';
  RETURN 'OK ' || coalesce(_r, '');
EXCEPTION WHEN others THEN
  RETURN 'ERRO: ' || SQLERRM;
END $$;
-- Devolução pela função da tela antiga (devolver_entrega_epi), como o usuário dado.
CREATE FUNCTION pg_temp.dev(u uuid, entrega uuid, qtd int) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.como(u, format('SELECT public.devolver_entrega_epi(%L, %s, current_date, %L, NULL)::text', entrega, qtd, 'Devolução de teste')) $$;
-- Linha gravada direto na tabela, como a tela antiga faz (online ou pela fila
-- offline). created_at pelo relógio, para a ordem ficar inequívoca.
CREATE FUNCTION pg_temp.leg(u uuid, tipo text, func uuid, epi uuid, origem uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE _id uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'email', (SELECT email FROM auth.users WHERE id = u), 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO entregas (funcionario_id, epi_id, quantidade, tipo, status, empresa_id, created_by, assinatura_colaborador, created_at, entrega_origem_id)
  VALUES (func, epi, 1, tipo::tipo_entrega, 'ativo', '00000000-0000-0000-0000-00000000000a', u, 'legado', clock_timestamp(), origem)
  RETURNING id INTO _id;
  EXECUTE 'RESET ROLE';
  RETURN _id;
END $$;
CREATE FUNCTION pg_temp.sid(id uuid) RETURNS text LANGUAGE sql AS $$ SELECT status::text FROM entregas WHERE entregas.id = $1 $$;
-- Substituição pela função da tela antiga (substituir_entrega_epi), como o usuário dado.
CREATE FUNCTION pg_temp.subst(u uuid, entrega uuid, obs text DEFAULT 'Descarte pela tela antiga') RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.como(u, format('SELECT public.substituir_entrega_epi(%L, current_date, %L, NULL)::text', entrega, obs)) $$;
-- Baixa por desligamento (baixar_epis_desligamento), como o usuário dado.
CREATE FUNCTION pg_temp.desl(u uuid, func uuid, itens text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.como(u, format('SELECT public.baixar_epis_desligamento(%L, current_date, %L::jsonb)::text', func, itens)) $$;
-- Estorno de devolução (estornar_devolucao_epi), como o usuário dado. Os três
-- últimos parâmetros são os que a tela antiga mandava (o banco os ignora).
CREATE FUNCTION pg_temp.estorno(u uuid, dev uuid, origem uuid, st text DEFAULT NULL, obs text DEFAULT NULL, novo int DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.como(u, format('SELECT public.estornar_devolucao_epi(%L, %L, %L, %L, %s)::text', dev, origem, st, obs, coalesce(novo::text, 'NULL'))) $$;
-- A n-ésima devolução ligada a uma entrega (ordem de gravação).
CREATE FUNCTION pg_temp.devn(origem uuid, n int) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM entregas WHERE entrega_origem_id = origem AND tipo = 'devolucao' ORDER BY created_at, id OFFSET n - 1 LIMIT 1 $$;
-- Retrato de uma pessoa: entregas (id, situação, quantidade, observação) e estoque do contrato.
CREATE FUNCTION pg_temp.retrato(func uuid) RETURNS text LANGUAGE sql AS $$
  SELECT md5(coalesce(string_agg(id||'|'||status||'|'||quantidade||'|'||coalesce(observacao,''), ',' ORDER BY id), '')) || '/' || pg_temp.ctr()
    FROM entregas WHERE funcionario_id = func $$;
\o /dev/null

-- ==== 1. EMPRESA × TRABALHADOR × ESTOQUE ====================================
-- Matriz M lança para trabalhador da filial F, com EPI do estoque da matriz.
SELECT pg_temp.caso('E01 matriz → trabalhador da filial F (EPI da matriz)',
  pg_temp.mov(:tm, pg_temp.k(101), 'entrega', :fF, :M, :capacete, NULL, 1, current_date, NULL, :ass), '^OK');
SELECT pg_temp.confere('E01 estoque baixou da matriz (10 → 9)', pg_temp.est(:capacete) = 9, pg_temp.est(:capacete)::text);
-- Filial F lança para o próprio trabalhador com EPI do estoque da filial.
SELECT pg_temp.caso('E02 filial F → trabalhador da filial (EPI da filial)',
  pg_temp.mov(:tf, pg_temp.k(102), 'entrega', :fF, :F, :capF, NULL, 1, current_date, NULL, :ass), '^OK');
SELECT pg_temp.confere('E02 estoque baixou da filial (5 → 4)', pg_temp.est(:capF) = 4, pg_temp.est(:capF)::text);
-- Filial F lança para trabalhador da matriz (a RLS deixa a filial ver a matriz).
SELECT pg_temp.caso('E03 filial F → trabalhador da matriz (EPI da filial)',
  pg_temp.mov(:tf, pg_temp.k(103), 'entrega', :fM, :F, :capF, NULL, 1, current_date, NULL, :ass), '^OK');
-- Filial F tentando usar EPI do estoque da matriz: baixaria estoque de outra unidade.
SELECT pg_temp.caso('E04 filial F usando EPI do estoque da matriz → recusa',
  pg_temp.mov(:tf, pg_temp.k(104), 'entrega', :fF, :F, :capacete, NULL, 1, current_date, NULL, :ass), 'estoque de outra empresa');
SELECT pg_temp.confere('E04 estoques intactos (matriz 9, filial 3)', pg_temp.est(:capacete) = 9 AND pg_temp.est(:capF) = 3,
  pg_temp.est(:capacete) || '/' || pg_temp.est(:capF));
-- Trabalhador de outra empresa (Y), por usuário comum: a RLS esconde.
SELECT pg_temp.caso('E05 técnico M → trabalhador da empresa Y → recusa',
  pg_temp.mov(:tm, pg_temp.k(105), 'entrega', :fY, :M, :capacete, NULL, 1, current_date, NULL, :ass), 'Trabalhador não encontrado');
-- Super admin vê tudo; quem barra é a regra de vínculo da função.
SELECT pg_temp.caso('E06 super admin: empresa M + trabalhador da Y → recusa',
  pg_temp.mov(:su, pg_temp.k(106), 'entrega', :fY, :M, :capacete, NULL, 1, current_date, NULL, :ass), 'não é da empresa ativa');
SELECT pg_temp.caso('E07 super admin: empresa M + EPI da empresa Y → recusa',
  pg_temp.mov(:su, pg_temp.k(107), 'entrega', :fM, :M, :botaY, NULL, 1, current_date, NULL, :ass), 'estoque de outra empresa');
SELECT pg_temp.caso('E08 super admin: empresa Y + trabalhador da M → recusa',
  pg_temp.mov(:su, pg_temp.k(108), 'entrega', :fM, :Y, :botaY, NULL, 1, current_date, NULL, :ass), 'não é da empresa ativa');
SELECT pg_temp.confere('E06–E08 estoques intactos (Y 10, matriz 9)', pg_temp.est(:botaY) = 10 AND pg_temp.est(:capacete) = 9,
  pg_temp.est(:botaY) || '/' || pg_temp.est(:capacete));
-- Técnico M informando a empresa Y como ativa (valor forjado).
SELECT pg_temp.caso('E09 técnico M com empresa ativa forjada (Y) → recusa',
  pg_temp.mov(:tm, pg_temp.k(109), 'entrega', :fM, :Y, :capacete, NULL, 1, current_date, NULL, :ass), '^ERRO');
-- Principal da matriz, com a filial G ativa, para trabalhador da filial G.
SELECT pg_temp.caso('E10 principal da matriz, filial G ativa → trabalhador de G (EPI de G)',
  pg_temp.mov(:pm, pg_temp.k(110), 'entrega', :fG, :G, :luvaG, NULL, 1, current_date, NULL, :ass), '^OK');
SELECT pg_temp.confere('E10 estoque baixou da filial G (3 → 2)', pg_temp.est(:luvaG) = 2, pg_temp.est(:luvaG)::text);
-- Técnico da filial F para trabalhador da filial irmã G: a RLS esconde.
SELECT pg_temp.caso('E11 técnico F → trabalhador da filial irmã G → recusa',
  pg_temp.mov(:tf, pg_temp.k(111), 'entrega', :fG, :F, :capF, NULL, 1, current_date, NULL, :ass), 'Trabalhador não encontrado');
-- Unidade de origem de outro grupo.
SELECT pg_temp.caso('E12 unidade de origem de outro grupo (Y) → recusa',
  pg_temp.mov(:tm, pg_temp.k(112), 'entrega', :fM, :M, :capacete, NULL, 1, current_date, NULL, :ass, :Y), 'unidade de origem');
-- Contrato: usuário do contrato Z1 com o trabalhador lotado nele.
SELECT pg_temp.caso('E13 contrato Z1 → trabalhador de Z (estoque do contrato)',
  pg_temp.mov(:cz, pg_temp.k(113), 'entrega', :fZ, :Z, :protZ, NULL, 2, current_date, NULL, :ass), '^OK');
SELECT pg_temp.confere('E13 estoque do contrato 3 → 1; estoque da empresa Z intacto (0)',
  pg_temp.ctr() = 1 AND pg_temp.est(:protZ) = 0, pg_temp.ctr()::text);
-- Terceirizado da empresa X lotado no contrato Z1 (vínculo pelo contrato).
SELECT pg_temp.caso('E14 contrato Z1 → terceirizado da empresa X lotado no contrato',
  pg_temp.mov(:cz, pg_temp.k(114), 'entrega', :fX, :Z, :protZ, NULL, 1, current_date, NULL, :ass), '^OK');
SELECT pg_temp.confere('E14 estoque do contrato 1 → 0', pg_temp.ctr() = 0, pg_temp.ctr()::text);
SELECT pg_temp.caso('E15 contrato sem saldo → recusa (nunca negativo)',
  pg_temp.mov(:cz, pg_temp.k(115), 'entrega', :fZ, :Z, :protZ, NULL, 1, current_date, NULL, :ass), 'Estoque insuficiente');
SELECT pg_temp.caso('E16 super admin: empresa M + terceirizado do contrato Z1 → recusa',
  pg_temp.mov(:su, pg_temp.k(116), 'entrega', :fX, :M, :capacete, NULL, 1, current_date, NULL, :ass), 'não é da empresa ativa');
SELECT pg_temp.caso('E17 perda de EPI entregue pelo contrato',
  pg_temp.mov(:cz, pg_temp.k(117), 'perda', :fZ, :Z, :protZ, pg_temp.id(pg_temp.k(113)), 1, current_date, 'Extraviado', :ass), '^OK');
SELECT pg_temp.confere('E17 perda não mexe no estoque do contrato (continua 0; 2 movimentações)',
  pg_temp.ctr() = 0 AND (SELECT count(*) FROM contrato_epis_movimentacoes) = 2, (SELECT count(*) FROM contrato_epis_movimentacoes)::text);

-- ==== 2. ASSINATURA ==========================================================
SELECT pg_temp.caso('A01 assinatura PNG válida',
  pg_temp.mov(:tm, pg_temp.k(201), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, :'png'), '^OK');
SELECT pg_temp.confere('A01 imagem gravada exatamente como enviada',
  (SELECT assinatura_colaborador FROM entregas WHERE id = pg_temp.id(pg_temp.k(201))) = :'png');
SELECT pg_temp.caso('A02 assinatura JPEG válida',
  pg_temp.mov(:tm, pg_temp.k(202), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, :'jpeg'), '^OK');
SELECT pg_temp.caso('A03 texto comum → recusa',
  pg_temp.mov(:tm, pg_temp.k(203), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, 'Assinado por João'), 'PNG ou JPEG');
SELECT pg_temp.caso('A04 vazia → recusa',
  pg_temp.mov(:tm, pg_temp.k(204), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, ''), 'Falta a assinatura');
SELECT pg_temp.caso('A05 nula → recusa',
  pg_temp.mov(:tm, pg_temp.k(205), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, NULL), 'Falta a assinatura');
SELECT pg_temp.caso('A06 só espaços → recusa',
  pg_temp.mov(:tm, pg_temp.k(206), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, '   '), 'Falta a assinatura');
SELECT pg_temp.caso('A07 prefixo GIF → recusa',
  pg_temp.mov(:tm, pg_temp.k(207), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, replace(:'png', 'image/png', 'image/gif')), 'PNG ou JPEG');
SELECT pg_temp.caso('A08 SVG → recusa',
  pg_temp.mov(:tm, pg_temp.k(208), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL,
    'data:image/svg+xml;base64,' || encode(convert_to(repeat('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 5), 'UTF8'), 'base64')), 'PNG ou JPEG');
SELECT pg_temp.caso('A09 prefixo PNG com texto dentro → recusa',
  pg_temp.mov(:tm, pg_temp.k(209), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL,
    'data:image/png;base64,' || replace(encode(convert_to(repeat('isto não é uma imagem ', 10), 'UTF8'), 'base64'), E'\n', '')), 'não é uma imagem PNG');
SELECT pg_temp.caso('A10 prefixo JPEG com PNG dentro → recusa',
  pg_temp.mov(:tm, pg_temp.k(210), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, replace(:'png', 'image/png', 'image/jpeg')), 'não é uma imagem JPEG');
SELECT pg_temp.caso('A11 base64 inválido → recusa',
  pg_temp.mov(:tm, pg_temp.k(211), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, 'data:image/png;base64,@@@###'), 'corrompida');
SELECT pg_temp.caso('A12 só o prefixo, sem imagem → recusa',
  pg_temp.mov(:tm, pg_temp.k(212), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, 'data:image/png;base64,'), 'corrompida');
SELECT pg_temp.caso('A13 imagem minúscula (< 100 bytes) → recusa',
  pg_temp.mov(:tm, pg_temp.k(213), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, 'data:image/png;base64,iVBORw0KGgo='), 'vazia ou incompleta');
SELECT pg_temp.caso('A14 acima de 2 MB → recusa',
  pg_temp.mov(:tm, pg_temp.k(214), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, 'data:image/jpeg;base64,' || repeat('A', 2000000)), 'tamanho máximo');
SELECT pg_temp.confere('A03–A14 nenhuma linha gravada; botina só caiu as 2 de A01/A02 (100 → 98)',
  pg_temp.est(:botina) = 98 AND (SELECT count(*) FROM entregas WHERE chave_movimentacao::text LIKE 'aaaa0000-0000-0000-0000-0000000002%') = 2,
  pg_temp.est(:botina)::text);

-- ==== 3. SUBSTITUIÇÃO TOTAL E PARCIAL =========================================
SELECT pg_temp.mov(:tm, pg_temp.k(301), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.caso('S01 substituição TOTAL (2 de 2)',
  pg_temp.mov(:tm, pg_temp.k(302), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(301)), 2, current_date, 'Desgaste', :ass), '^OK');
SELECT pg_temp.confere('S01 anterior substituida; nova ativa, com 2, ligada à anterior',
  pg_temp.st(pg_temp.k(301)) = 'substituido' AND pg_temp.st(pg_temp.k(302)) = 'ativo'
  AND (SELECT entrega_origem_id = pg_temp.id(pg_temp.k(301)) AND quantidade = 2 FROM entregas WHERE id = pg_temp.id(pg_temp.k(302))),
  pg_temp.st(pg_temp.k(301)) || '/' || pg_temp.st(pg_temp.k(302)));
SELECT pg_temp.mov(:tm, pg_temp.k(311), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.caso('S02 substituição PARCIAL (1 de 2)',
  pg_temp.mov(:tm, pg_temp.k(312), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(311)), 1, current_date, 'Rasgou', :ass), '^OK');
SELECT pg_temp.confere('S02 anterior CONTINUA ativa (1 un. ainda com ele); baixado = 1',
  pg_temp.st(pg_temp.k(311)) = 'ativo' AND pg_temp.baixado(pg_temp.id(pg_temp.k(311))) = 1, pg_temp.st(pg_temp.k(311)));
SELECT pg_temp.caso('S03 substituir 2 quando só resta 1 → recusa',
  pg_temp.mov(:tm, pg_temp.k(313), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(311)), 2, current_date, 'x', :ass), 'tem 1 unidade');
SELECT pg_temp.caso('S04 nova substituição da quantidade restante (1)',
  pg_temp.mov(:tm, pg_temp.k(314), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(311)), 1, current_date, 'Rasgou', :ass), '^OK');
SELECT pg_temp.confere('S04 agora a anterior está substituida (2 de 2 baixadas)',
  pg_temp.st(pg_temp.k(311)) = 'substituido' AND pg_temp.baixado(pg_temp.id(pg_temp.k(311))) = 2, pg_temp.st(pg_temp.k(311)));
SELECT pg_temp.caso('S05 substituir de novo a mesma entrega → recusa',
  pg_temp.mov(:tm, pg_temp.k(315), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(311)), 1, current_date, 'x', :ass), 'não está mais com o trabalhador');

-- ==== 4. DUAS ENTREGAS INDEPENDENTES COM O MESMO CA (gatilho corrigido) =======
SELECT pg_temp.mov(:tm, pg_temp.k(401), 'entrega', :fF, :M, :capacete, NULL, 1, current_date - 2, NULL, :ass);
SELECT pg_temp.mov(:tm, pg_temp.k(402), 'entrega', :fF, :M, :capacete, NULL, 1, current_date - 1, NULL, :ass);
SELECT pg_temp.caso('C01 substitui só a 1ª de duas entregas com o mesmo CA',
  pg_temp.mov(:tm, pg_temp.k(403), 'substituicao', :fF, :M, :capacete, pg_temp.id(pg_temp.k(401)), 1, current_date, 'Trincado', :ass), '^OK');
SELECT pg_temp.confere('C01 a 1ª foi substituida e a 2ª CONTINUA ativa (sem efeito em massa)',
  pg_temp.st(pg_temp.k(401)) = 'substituido' AND pg_temp.st(pg_temp.k(402)) = 'ativo',
  pg_temp.st(pg_temp.k(401)) || '/' || pg_temp.st(pg_temp.k(402)));
SELECT pg_temp.confere('C01 a entrega de E01 (mesmo CA, mesmo trabalhador) também continua ativa',
  pg_temp.st(pg_temp.k(101)) = 'ativo', pg_temp.st(pg_temp.k(101)));
-- Fluxo antigo, com internet e "descarte" marcado: a tela grava a substituição
-- já apontando a entrega escolhida (entrega_origem_id) e depois chama a função
-- antiga, que encerra essa entrega e grava o descarte. O gatilho não encerra nada.
SELECT set_config('teste.leg1', pg_temp.leg(:tm, 'substituicao', :fF, :capacete, pg_temp.id(pg_temp.k(402)))::text, false);
SELECT pg_temp.confere('L00 fluxo antigo: logo depois da gravação, a escolhida ainda está ativa (gatilho não mexeu)',
  pg_temp.st(pg_temp.k(402)) = 'ativo', pg_temp.st(pg_temp.k(402)));
SELECT pg_temp.caso('L01 fluxo antigo: a função antiga encerra a escolhida (sem o erro "Só entrega ativa")',
  pg_temp.como(:tm, format('SELECT substituir_entrega_epi(%L, current_date, %L, %L)::text', pg_temp.id(pg_temp.k(402)), 'Substituição pela tela antiga', :M)), '^OK');
SELECT pg_temp.confere('L01 a escolhida ficou substituida',
  pg_temp.st(pg_temp.k(402)) = 'substituido', pg_temp.st(pg_temp.k(402)));
SELECT pg_temp.confere('L02 fluxo antigo: as outras do mesmo CA continuam ativas (E01, C01 nova e a do próprio legado)',
  pg_temp.st(pg_temp.k(101)) = 'ativo' AND pg_temp.st(pg_temp.k(403)) = 'ativo' AND pg_temp.sid(current_setting('teste.leg1')::uuid) = 'ativo');
SELECT pg_temp.confere('L03 fluxo antigo: a entrega legada baixou o estoque como sempre (capacete 9 − 3 novas − 1 legado = 5)',
  pg_temp.est(:capacete) = 5, pg_temp.est(:capacete)::text);

-- ==== 5. SEQUÊNCIAS: PERDA, DANO E SUBSTITUIÇÃO NA MESMA ENTREGA ===============
-- Entrega de 2: perda 1, dano 1 → nada mais com ele; substituição recusada.
SELECT pg_temp.mov(:tm, pg_temp.k(501), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.caso('Q01 perda de 1 (de 2)', pg_temp.mov(:tm, pg_temp.k(502), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(501)), 1, current_date, 'Extraviada', :ass), '^OK');
SELECT pg_temp.confere('Q01 entrega continua ativa', pg_temp.st(pg_temp.k(501)) = 'ativo', pg_temp.st(pg_temp.k(501)));
SELECT pg_temp.caso('Q02 dano de 2 quando resta 1 → recusa', pg_temp.mov(:tm, pg_temp.k(503), 'dano', :fM, :M, :botina, pg_temp.id(pg_temp.k(501)), 2, current_date, 'Rasgada', :ass), 'tem 1 unidade');
SELECT pg_temp.caso('Q03 dano de 1 (a última)', pg_temp.mov(:tm, pg_temp.k(504), 'dano', :fM, :M, :botina, pg_temp.id(pg_temp.k(501)), 1, current_date, 'Rasgada', :ass), '^OK');
SELECT pg_temp.confere('Q03 entrega encerrada (danificado, pela última ocorrência); baixado = 2',
  pg_temp.st(pg_temp.k(501)) = 'danificado' AND pg_temp.baixado(pg_temp.id(pg_temp.k(501))) = 2, pg_temp.st(pg_temp.k(501)));
SELECT pg_temp.caso('Q04 substituição depois de tudo baixado → recusa',
  pg_temp.mov(:tm, pg_temp.k(505), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(501)), 1, current_date, 'x', :ass), 'não está mais com o trabalhador');
-- Entrega de 4: perda 1, dano 1, substituição parcial 1, substituição do restante 1.
SELECT pg_temp.mov(:tm, pg_temp.k(511), 'entrega', :fM, :M, :botina, NULL, 4, current_date, NULL, :ass);
SELECT pg_temp.caso('Q05 perda 1 (de 4)', pg_temp.mov(:tm, pg_temp.k(512), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(511)), 1, current_date, 'Perdida', :ass), '^OK');
SELECT pg_temp.caso('Q06 dano 1', pg_temp.mov(:tm, pg_temp.k(513), 'dano', :fM, :M, :botina, pg_temp.id(pg_temp.k(511)), 1, current_date, 'Sola soltou', :ass), '^OK');
SELECT pg_temp.caso('Q07 substituição de 3 quando restam 2 → recusa', pg_temp.mov(:tm, pg_temp.k(514), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(511)), 3, current_date, 'x', :ass), 'tem 2 unidade');
SELECT pg_temp.caso('Q08 substituição parcial (1)', pg_temp.mov(:tm, pg_temp.k(515), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(511)), 1, current_date, 'Desgaste', :ass), '^OK');
SELECT pg_temp.confere('Q08 entrega ainda ativa (resta 1; baixado = 3)',
  pg_temp.st(pg_temp.k(511)) = 'ativo' AND pg_temp.baixado(pg_temp.id(pg_temp.k(511))) = 3, pg_temp.st(pg_temp.k(511)));
SELECT pg_temp.caso('Q09 substituição do restante (1)', pg_temp.mov(:tm, pg_temp.k(516), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(511)), 1, current_date, 'Desgaste', :ass), '^OK');
SELECT pg_temp.confere('Q09 entrega encerrada (substituido); as 4 ocorrências apontam para ela e somam 4',
  pg_temp.st(pg_temp.k(511)) = 'substituido'
  AND (SELECT count(*) = 4 AND sum(quantidade) = 4 FROM entregas WHERE entrega_origem_id = pg_temp.id(pg_temp.k(511))), pg_temp.st(pg_temp.k(511)));
SELECT pg_temp.caso('Q10 perda depois de tudo baixado → recusa', pg_temp.mov(:tm, pg_temp.k(517), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(511)), 1, current_date, 'x', :ass), 'não está mais com o trabalhador');
-- Perda parcial seguida de substituição.
SELECT pg_temp.mov(:tm, pg_temp.k(521), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.caso('Q11 perda parcial (1 de 2)', pg_temp.mov(:tm, pg_temp.k(522), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(521)), 1, current_date, 'Perdida', :ass), '^OK');
SELECT pg_temp.caso('Q12 substituição de 2 depois da perda → recusa', pg_temp.mov(:tm, pg_temp.k(523), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(521)), 2, current_date, 'x', :ass), 'tem 1 unidade');
SELECT pg_temp.caso('Q13 substituição de 1 depois da perda', pg_temp.mov(:tm, pg_temp.k(524), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(521)), 1, current_date, 'Desgaste', :ass), '^OK');
SELECT pg_temp.confere('Q13 entrega encerrada como substituido', pg_temp.st(pg_temp.k(521)) = 'substituido', pg_temp.st(pg_temp.k(521)));
-- Dano parcial seguido de substituição.
SELECT pg_temp.mov(:tm, pg_temp.k(531), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.caso('Q14 dano parcial (1 de 2)', pg_temp.mov(:tm, pg_temp.k(532), 'dano', :fM, :M, :botina, pg_temp.id(pg_temp.k(531)), 1, current_date, 'Rasgada', :ass), '^OK');
SELECT pg_temp.caso('Q15 substituição de 2 depois do dano → recusa', pg_temp.mov(:tm, pg_temp.k(533), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(531)), 2, current_date, 'x', :ass), 'tem 1 unidade');
SELECT pg_temp.caso('Q16 substituição de 1 depois do dano', pg_temp.mov(:tm, pg_temp.k(534), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(531)), 1, current_date, 'Desgaste', :ass), '^OK');
SELECT pg_temp.confere('Q16 entrega encerrada como substituido', pg_temp.st(pg_temp.k(531)) = 'substituido', pg_temp.st(pg_temp.k(531)));
-- A substituição nova é uma posse própria: a perda nela respeita a quantidade dela.
SELECT pg_temp.caso('Q17 perda de 2 na substituição de 1 → recusa', pg_temp.mov(:tm, pg_temp.k(535), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(534)), 2, current_date, 'x', :ass), 'tem 1 unidade');
SELECT pg_temp.caso('Q18 perda de 1 na substituição de 1', pg_temp.mov(:tm, pg_temp.k(536), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(534)), 1, current_date, 'Perdida', :ass), '^OK');
SELECT pg_temp.confere('Q01–Q18 perda e dano não mexeram no estoque: só entregas e substituições baixaram a botina',
  pg_temp.est(:botina) = 100 - (SELECT sum(quantidade) FROM entregas WHERE epi_id = :botina AND tipo IN ('entrega', 'substituicao')),
  pg_temp.est(:botina)::text);
-- Outras recusas da origem.
SELECT pg_temp.caso('Q19 perda com EPI diferente do da entrega → recusa', pg_temp.mov(:tm, pg_temp.k(537), 'perda', :fF, :M, :botina, pg_temp.id(pg_temp.k(101)), 1, current_date, 'x', :ass), 'não é o da entrega anterior');
SELECT pg_temp.caso('Q20 perda de entrega de outro trabalhador → recusa', pg_temp.mov(:tm, pg_temp.k(538), 'perda', :fM, :M, :capacete, pg_temp.id(pg_temp.k(101)), 1, current_date, 'x', :ass), 'outro trabalhador');
SELECT pg_temp.caso('Q21 perda sem motivo → recusa', pg_temp.mov(:tm, pg_temp.k(539), 'perda', :fF, :M, :capacete, pg_temp.id(pg_temp.k(101)), 1, current_date, '  ', :ass), 'Informe o motivo');
SELECT pg_temp.caso('Q22 data futura → recusa', pg_temp.mov(:tm, pg_temp.k(540), 'entrega', :fM, :M, :botina, NULL, 1, current_date + 1, NULL, :ass), 'futura');
SELECT pg_temp.caso('Q23 devolução não passa por aqui → recusa', pg_temp.mov(:tm, pg_temp.k(541), 'devolucao', :fM, :M, :botina, NULL, 1, current_date, NULL, :ass), 'inválido');

-- ==== 6. IDEMPOTÊNCIA ========================================================
SELECT set_config('teste.linhas', (SELECT count(*)::text FROM entregas), false);
SELECT set_config('teste.botina', pg_temp.est(:botina)::text, false);
SELECT pg_temp.caso('I01 mesma chave, mesmos dados (toque duplo) → devolve o mesmo registro',
  pg_temp.mov(:tm, pg_temp.k(201), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, :'png'), 'OK ' || pg_temp.id(pg_temp.k(201)));
SELECT pg_temp.caso('I02 mesma chave, quantidade diferente → recusa',
  pg_temp.mov(:tm, pg_temp.k(201), 'entrega', :fM, :M, :botina, NULL, 5, current_date, NULL, :'png'), 'dados diferentes');
SELECT pg_temp.caso('I03 mesma chave, outro trabalhador → recusa',
  pg_temp.mov(:tm, pg_temp.k(201), 'entrega', :fF, :M, :botina, NULL, 1, current_date, NULL, :'png'), 'dados diferentes');
SELECT pg_temp.caso('I04 mesma chave, outro EPI → recusa',
  pg_temp.mov(:tm, pg_temp.k(201), 'entrega', :fM, :M, :capacete, NULL, 1, current_date, NULL, :'png'), 'dados diferentes');
SELECT pg_temp.caso('I05 mesma chave, outro tipo → recusa',
  pg_temp.mov(:tm, pg_temp.k(201), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(201)), 1, current_date, 'x', :'png'), 'dados diferentes');
SELECT pg_temp.caso('I06 mesma chave, outra data → recusa',
  pg_temp.mov(:tm, pg_temp.k(201), 'entrega', :fM, :M, :botina, NULL, 1, current_date - 1, NULL, :'png'), 'dados diferentes');
SELECT pg_temp.confere('I01–I06 nenhuma linha nova e estoque intacto',
  (SELECT count(*) FROM entregas)::text = current_setting('teste.linhas') AND pg_temp.est(:botina)::text = current_setting('teste.botina'),
  (SELECT count(*) FROM entregas)::text);

-- ==== 7. PERMISSÃO E ISOLAMENTO ==============================================
SET ROLE anon;
DO $$ BEGIN
  PERFORM registrar_movimentacao_epi(gen_random_uuid(), 'entrega', NULL, NULL, NULL, NULL, 1, current_date, NULL, NULL, 'x', 'x');
  PERFORM set_config('teste.anon', 'executou', false);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM set_config('teste.anon', 'recusado: ' || SQLERRM, false);
END $$;
RESET ROLE;
SELECT pg_temp.confere('P01 visitante (anon) → recusa', current_setting('teste.anon') LIKE 'recusado:%', current_setting('teste.anon'));
SELECT pg_temp.caso('P02 super admin, com vínculo correto', pg_temp.mov(:su, pg_temp.k(701), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, :ass), '^OK');
SELECT set_config('request.jwt.claims', json_build_object('sub', :ty, 'email', 'tecnico.y@ficticio.test')::text, false);
SET ROLE authenticated;
SELECT set_config('teste.visiveis', (SELECT count(*)::text FROM entregas WHERE empresa_id <> :Y), false);
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
SELECT pg_temp.confere('P03 técnico da empresa Y não enxerga nenhuma entrega de outra empresa',
  current_setting('teste.visiveis') = '0', current_setting('teste.visiveis'));

-- ==== 8. FUNÇÕES DE APOIO: NÃO RESPONDEM A CHAMADA DIRETA (revisão 3) ======
-- Técnico da empresa Y tentando saber da entrega e das empresas do grupo M.
SELECT pg_temp.caso('H01 técnico Y → quantidade_baixada_da_entrega(entrega da empresa M) → recusa',
  pg_temp.como(:ty, format('SELECT public.quantidade_baixada_da_entrega(%L)::text', pg_temp.id(pg_temp.k(511)))), 'Função interna');
SELECT pg_temp.caso('H02 técnico Y → empresas_do_mesmo_grupo(M, F) → recusa',
  pg_temp.como(:ty, format('SELECT public.empresas_do_mesmo_grupo(%L, %L)::text', :M, :F)), 'Função interna');
SELECT pg_temp.caso('H03 técnico M, sobre a própria entrega, chamando direto → recusa (só a movimentação usa)',
  pg_temp.como(:tm, format('SELECT public.quantidade_baixada_da_entrega(%L)::text', pg_temp.id(pg_temp.k(511)))), 'Função interna');
SELECT pg_temp.caso('H04 super admin chamando direto → recusa',
  pg_temp.como(:su, format('SELECT public.empresas_do_mesmo_grupo(%L, %L)::text', :M, :Y)), 'Função interna');
SELECT pg_temp.caso('H05 técnico M chamando direto a trava de estoque (revisão 4) → recusa',
  pg_temp.como(:tm, format('SELECT public.travar_estoque_da_movimentacao(NULL, %L)::text', :botina)), 'Função interna');
SELECT pg_temp.confere('H06 visitante (anon) sem EXECUTE nas funções de apoio e nas funções novas',
  NOT has_function_privilege('anon', 'public.quantidade_baixada_da_entrega(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.empresas_do_mesmo_grupo(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.travar_estoque_da_movimentacao(uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.baixar_epis_desligamento(uuid,date,jsonb)', 'EXECUTE'));
SELECT pg_temp.caso('H07 a movimentação continua usando as funções de apoio normalmente',
  pg_temp.mov(:tm, pg_temp.k(801), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, :ass), '^OK');
SELECT pg_temp.confere('H08 depois da movimentação o marcador fica desligado',
  coalesce(current_setting('episafety.movimentacao_epi', true), '') = '', coalesce(current_setting('episafety.movimentacao_epi', true), '(nulo)'));

-- ==== 9. DEVOLUÇÃO LIMITADA AO SALDO DA ENTREGA (revisão 3) =================
-- D01 perda parcial e depois devolução.
SELECT pg_temp.mov(:tm, pg_temp.k(1801), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.mov(:tm, pg_temp.k(1802), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(1801)), 1, current_date, 'Perdida', :ass);
SELECT pg_temp.caso('D01 devolver 2 depois de perder 1 (de 2) → recusa', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1801)), 2), 'tem 1 unidade');
SELECT pg_temp.confere('D01 a recusa não gravou nada (entrega ativa, nenhuma devolução)',
  pg_temp.st(pg_temp.k(1801)) = 'ativo' AND NOT EXISTS (SELECT 1 FROM entregas WHERE tipo = 'devolucao' AND funcionario_id = :fM AND observacao = 'Devolução de teste'));
SELECT pg_temp.caso('D01 devolver o saldo (1) → aceita', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1801)), 1), '^OK');
SELECT pg_temp.confere('D01 entrega devolvida; a devolução gravou 1',
  pg_temp.st(pg_temp.k(1801)) = 'devolvido' AND (SELECT max(quantidade) FROM entregas WHERE tipo = 'devolucao' AND funcionario_id = :fM AND observacao = 'Devolução de teste') = 1);
SELECT pg_temp.caso('D01 perda depois da devolução → recusa', pg_temp.mov(:tm, pg_temp.k(1803), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(1801)), 1, current_date, 'x', :ass), 'não está mais com o trabalhador');
-- D02 dano parcial e depois devolução.
SELECT pg_temp.mov(:tm, pg_temp.k(1811), 'entrega', :fM, :M, :botina, NULL, 3, current_date, NULL, :ass);
SELECT pg_temp.mov(:tm, pg_temp.k(1812), 'dano', :fM, :M, :botina, pg_temp.id(pg_temp.k(1811)), 1, current_date, 'Rasgada', :ass);
SELECT pg_temp.caso('D02 devolver 3 depois de 1 danificada (de 3) → recusa', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1811)), 3), 'tem 2 unidade');
SELECT pg_temp.caso('D02 devolver o saldo (2) → aceita', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1811)), 2), '^OK');
SELECT pg_temp.confere('D02 entrega devolvida', pg_temp.st(pg_temp.k(1811)) = 'devolvido', pg_temp.st(pg_temp.k(1811)));
-- D03 substituição parcial e depois devolução.
SELECT pg_temp.mov(:tm, pg_temp.k(1821), 'entrega', :fM, :M, :botina, NULL, 3, current_date, NULL, :ass);
SELECT pg_temp.mov(:tm, pg_temp.k(1822), 'substituicao', :fM, :M, :botina, pg_temp.id(pg_temp.k(1821)), 1, current_date, 'Desgaste', :ass);
SELECT pg_temp.caso('D03 devolver 3 depois de substituir 1 (de 3) → recusa', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1821)), 3), 'tem 2 unidade');
SELECT pg_temp.caso('D03 devolver o saldo (2) → aceita', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1821)), 2), '^OK');
SELECT pg_temp.confere('D03 entrega antiga devolvida; a substituição nova continua ativa com o trabalhador',
  pg_temp.st(pg_temp.k(1821)) = 'devolvido' AND pg_temp.st(pg_temp.k(1822)) = 'ativo');
-- D04 devolução integral do saldo restante — no estoque do contrato, onde a
-- devolução soma de volta (E13 entregou 2 ao trabalhador Z; E17 registrou 1 perdida).
SELECT set_config('teste.ctr', pg_temp.ctr()::text, false);
SELECT pg_temp.caso('D04 contrato: devolver 2 da entrega de E13 (1 perdida em E17) → recusa', pg_temp.dev(:cz, pg_temp.id(pg_temp.k(113)), 2), 'tem 1 unidade');
SELECT pg_temp.caso('D04 contrato: devolver o saldo restante (1) → aceita', pg_temp.dev(:cz, pg_temp.id(pg_temp.k(113)), 1), '^OK');
SELECT pg_temp.confere('D04 estoque do contrato subiu só 1 (a perdida não voltou)',
  pg_temp.ctr() = current_setting('teste.ctr')::int + 1, current_setting('teste.ctr') || ' → ' || pg_temp.ctr());
SELECT pg_temp.mov(:tm, pg_temp.k(1831), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.caso('D04 entrega sem nenhuma baixa: devolução integral (2 de 2) continua aceita', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1831)), 2), '^OK');
-- D05 mais que o saldo.
SELECT pg_temp.mov(:tm, pg_temp.k(1841), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.caso('D05 devolver 2 de uma entrega de 1 → recusa', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1841)), 2), 'tem 1 unidade');
SELECT pg_temp.confere('D05 a entrega continua ativa', pg_temp.st(pg_temp.k(1841)) = 'ativo', pg_temp.st(pg_temp.k(1841)));
-- D06 descarte (quantidade zero) depois de baixa parcial continua possível.
SELECT pg_temp.mov(:tm, pg_temp.k(1851), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.mov(:tm, pg_temp.k(1852), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(1851)), 1, current_date, 'Perdida', :ass);
SELECT pg_temp.caso('D06 descarte (0) depois de perda parcial → aceita', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1851)), 0), '^OK');
-- D07–D09 recusas que já valiam ou ficaram mais claras.
SELECT pg_temp.caso('D07 devolver entrega já encerrada por substituição total → recusa', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(301)), 1), 'não está mais com o trabalhador');
SELECT pg_temp.caso('D08 devolver de novo a mesma entrega → recusa', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1831)), 1), 'já foi devolvida');
SELECT pg_temp.caso('D09 técnico Y devolvendo entrega da empresa M → recusa', pg_temp.dev(:ty, pg_temp.id(pg_temp.k(1841)), 1), 'Sem permissão');

-- ==== 10. BAIXA POR DESLIGAMENTO COM PERDAS E SUBSTITUIÇÕES ANTERIORES =======
-- A tela de desligamento grava direto na tabela (como sempre): marca a entrega
-- como devolvida e insere a devolução. A revisão 3 faz a tela mandar o SALDO
-- de cada entrega (src/lib/desligamentoEpi.ts, com teste próprio). Aqui: o que
-- o banco faz com esse saldo, no estoque do contrato.
UPDATE contrato_epis SET estoque = 10 WHERE id = '44444444-0000-0000-0000-0000000000c1';
SELECT pg_temp.mov(:cz, pg_temp.k(1001), 'entrega', :fZ, :Z, :protZ, NULL, 3, current_date, NULL, :ass);
SELECT pg_temp.mov(:cz, pg_temp.k(1002), 'perda', :fZ, :Z, :protZ, pg_temp.id(pg_temp.k(1001)), 1, current_date, 'Perdido', :ass);
SELECT pg_temp.mov(:cz, pg_temp.k(1003), 'substituicao', :fZ, :Z, :protZ, pg_temp.id(pg_temp.k(1001)), 1, current_date, 'Desgaste', :ass);
SELECT pg_temp.confere('G01 antes do desligamento: contrato 10 − 3 − 1 (substituição) = 6; perda não baixa', pg_temp.ctr() = 6, pg_temp.ctr()::text);
SELECT pg_temp.confere('G02 saldo das entregas ativas do trabalhador: 1 (da entrega de 3) e 1 (da substituição)',
  (SELECT string_agg((quantidade - pg_temp.baixado(id))::text, ',' ORDER BY created_at) FROM entregas WHERE funcionario_id = :fZ AND status = 'ativo' AND tipo IN ('entrega','substituicao')) = '1,1',
  (SELECT string_agg((quantidade - pg_temp.baixado(id))::text, ',' ORDER BY created_at) FROM entregas WHERE funcionario_id = :fZ AND status = 'ativo' AND tipo IN ('entrega','substituicao')));
-- O que a tela de desligamento grava, item a item ("retorno ao estoque"), com o saldo.
SELECT pg_temp.como(:cz, format($q$WITH m AS (UPDATE entregas SET status = 'devolvido' WHERE id = %L RETURNING 1)
  INSERT INTO entregas (funcionario_id, epi_id, quantidade, data, tipo, status, observacao, empresa_id)
  SELECT %L, %L, 1, current_date, 'devolucao', 'devolvido', 'Devolução por desligamento', %L FROM m RETURNING id::text$q$,
  pg_temp.id(pg_temp.k(1001)), :fZ, :protZ, :Z));
SELECT pg_temp.como(:cz, format($q$WITH m AS (UPDATE entregas SET status = 'devolvido' WHERE id = %L RETURNING 1)
  INSERT INTO entregas (funcionario_id, epi_id, quantidade, data, tipo, status, observacao, empresa_id)
  SELECT %L, %L, 1, current_date, 'devolucao', 'devolvido', 'Devolução por desligamento', %L FROM m RETURNING id::text$q$,
  pg_temp.id(pg_temp.k(1003)), :fZ, :protZ, :Z));
SELECT pg_temp.confere('G03 depois do desligamento: contrato 6 + 1 + 1 = 8 (a peça perdida e a substituída não voltaram)',
  pg_temp.ctr() = 8, pg_temp.ctr()::text);
SELECT pg_temp.confere('G04 nada ficou ativo com o trabalhador desligado',
  NOT EXISTS (SELECT 1 FROM entregas WHERE funcionario_id = :fZ AND status = 'ativo'));

-- ==== 11. SUBSTITUIÇÃO PELA TELA ANTIGA: ONLINE, OFFLINE, DESMARCADA, MESMO CA
-- Trabalhadores e um 2º cadastro de botina com o MESMO CA, só para estes casos.
INSERT INTO funcionarios (id, nome, empresa_id) VALUES
 ('22222222-0000-0000-0000-0000000001a1', 'W1 (fictício)', :M), ('22222222-0000-0000-0000-0000000001a2', 'W2 (fictício)', :M),
 ('22222222-0000-0000-0000-0000000001a3', 'W3 (fictício)', :M), ('22222222-0000-0000-0000-0000000001a4', 'W4 (fictício)', :M),
 ('22222222-0000-0000-0000-0000000001a5', 'W5 (fictício)', :M), ('22222222-0000-0000-0000-0000000001a6', 'W6 (fictício)', :M);
INSERT INTO epis (id, nome, ca, validade, estoque, empresa_id) VALUES
 ('33333333-0000-0000-0000-0000000000a6', 'Botina M, 2º cadastro, mesmo CA (fictícia)', '10004', '2030-01-01', 50, :M);
\set W1 '\'22222222-0000-0000-0000-0000000001a1\''
\set W2 '\'22222222-0000-0000-0000-0000000001a2\''
\set W3 '\'22222222-0000-0000-0000-0000000001a3\''
\set W4 '\'22222222-0000-0000-0000-0000000001a4\''
\set W5 '\'22222222-0000-0000-0000-0000000001a5\''
\set W6 '\'22222222-0000-0000-0000-0000000001a6\''
\set botina2 '\'33333333-0000-0000-0000-0000000000a6\''
-- T09/T10/T11: duas entregas do mesmo EPI; tela antiga online com descarte
-- marcado substitui só a escolhida (a mais recente, como a lista da tela).
SELECT set_config('t.w1a', pg_temp.leg(:tm, 'entrega', :W1, :botina)::text, false);
SELECT set_config('t.w1b', pg_temp.leg(:tm, 'entrega', :W1, :botina)::text, false);
SELECT set_config('t.w1n', pg_temp.leg(:tm, 'substituicao', :W1, :botina, current_setting('t.w1b')::uuid)::text, false);
SELECT pg_temp.caso('T11 online, descarte marcado: a função antiga encerra a escolhida',
  pg_temp.como(:tm, format('SELECT substituir_entrega_epi(%L, current_date, %L, %L)::text', current_setting('t.w1b'), 'Descarte pela tela antiga', :M)), '^OK');
SELECT pg_temp.confere('T09/T10 das duas entregas do mesmo EPI, só a escolhida foi substituída; a outra e a nova seguem ativas',
  pg_temp.sid(current_setting('t.w1a')::uuid) = 'ativo' AND pg_temp.sid(current_setting('t.w1b')::uuid) = 'substituido' AND pg_temp.sid(current_setting('t.w1n')::uuid) = 'ativo',
  pg_temp.sid(current_setting('t.w1a')::uuid) || '/' || pg_temp.sid(current_setting('t.w1b')::uuid) || '/' || pg_temp.sid(current_setting('t.w1n')::uuid));
SELECT pg_temp.confere('T11 o descarte (devolução de quantidade 0) ficou registrado para a escolhida',
  EXISTS (SELECT 1 FROM entregas WHERE funcionario_id = :W1 AND tipo = 'devolucao' AND quantidade = 0 AND observacao = 'Descarte pela tela antiga'));
-- T12: sem internet. A fila grava a substituição sem dizer qual era a anterior.
SELECT set_config('t.w2a', pg_temp.leg(:tm, 'entrega', :W2, :botina)::text, false);
SELECT set_config('t.w2b', pg_temp.leg(:tm, 'entrega', :W2, :botina)::text, false);
SELECT set_config('t.w2n', pg_temp.leg(:tm, 'substituicao', :W2, :botina)::text, false);
SELECT pg_temp.confere('T12 offline: ao sincronizar, encerra UMA entrega — a mais recente do mesmo EPI; a mais antiga segue ativa',
  pg_temp.sid(current_setting('t.w2a')::uuid) = 'ativo' AND pg_temp.sid(current_setting('t.w2b')::uuid) = 'substituido' AND pg_temp.sid(current_setting('t.w2n')::uuid) = 'ativo',
  pg_temp.sid(current_setting('t.w2a')::uuid) || '/' || pg_temp.sid(current_setting('t.w2b')::uuid) || '/' || pg_temp.sid(current_setting('t.w2n')::uuid));
SELECT pg_temp.confere('T12 (revisão 4) a substituição sincronizada ficou ligada à entrega que encerrou',
  (SELECT entrega_origem_id FROM entregas WHERE id = current_setting('t.w2n')::uuid) = current_setting('t.w2b')::uuid);
-- T13: online com o descarte desmarcado (mesma gravação sem a anterior), com
-- outro EPI ativo no trabalhador: só o do mesmo EPI é encerrado.
SELECT set_config('t.w3a', pg_temp.leg(:tm, 'entrega', :W3, :botina)::text, false);
SELECT set_config('t.w3c', pg_temp.leg(:tm, 'entrega', :W3, :capacete)::text, false);
SELECT set_config('t.w3n', pg_temp.leg(:tm, 'substituicao', :W3, :botina)::text, false);
SELECT pg_temp.confere('T13 descarte desmarcado: a botina antiga foi encerrada (como antes); o capacete não foi tocado',
  pg_temp.sid(current_setting('t.w3a')::uuid) = 'substituido' AND pg_temp.sid(current_setting('t.w3c')::uuid) = 'ativo' AND pg_temp.sid(current_setting('t.w3n')::uuid) = 'ativo',
  pg_temp.sid(current_setting('t.w3a')::uuid) || '/' || pg_temp.sid(current_setting('t.w3c')::uuid));
SELECT pg_temp.confere('T13 sem descarte marcado não se grava devolução de descarte (igual a antes)',
  NOT EXISTS (SELECT 1 FROM entregas WHERE funcionario_id = :W3 AND tipo = 'devolucao'));
-- T14: mesmo CA, cadastro diferente.
SELECT set_config('t.w4a', pg_temp.leg(:tm, 'entrega', :W4, :botina2)::text, false);
SELECT set_config('t.w4n', pg_temp.leg(:tm, 'substituicao', :W4, :botina)::text, false);
SELECT pg_temp.confere('T14a só existe o outro cadastro (mesmo CA) ativo: ele é encerrado, como antes',
  pg_temp.sid(current_setting('t.w4a')::uuid) = 'substituido', pg_temp.sid(current_setting('t.w4a')::uuid));
SELECT set_config('t.w5a', pg_temp.leg(:tm, 'entrega', :W5, :botina)::text, false);
SELECT set_config('t.w5b', pg_temp.leg(:tm, 'entrega', :W5, :botina2)::text, false);
SELECT set_config('t.w5n', pg_temp.leg(:tm, 'substituicao', :W5, :botina)::text, false);
SELECT pg_temp.confere('T14b há o mesmo cadastro e outro do mesmo CA: só o MESMO cadastro é encerrado (antes, os dois)',
  pg_temp.sid(current_setting('t.w5a')::uuid) = 'substituido' AND pg_temp.sid(current_setting('t.w5b')::uuid) = 'ativo',
  pg_temp.sid(current_setting('t.w5a')::uuid) || '/' || pg_temp.sid(current_setting('t.w5b')::uuid));
-- T15: aplicativo antigo ainda em cache no aparelho (online, descarte marcado,
-- sem informar a anterior): grava a substituição (o gatilho encerra a mais
-- recente — a mesma que a tela escolheu — e LIGA a linha nova a ela) e depois
-- chama a função antiga. Revisão 4: o banco prova que é a mesma substituição
-- e responde OK, registrando o descarte que a tela pediu. Sem aviso falso.
SELECT set_config('t.w6a', pg_temp.leg(:tm, 'entrega', :W6, :botina)::text, false);
SELECT set_config('t.w6b', pg_temp.leg(:tm, 'entrega', :W6, :botina)::text, false);
SELECT set_config('t.w6n', pg_temp.leg(:tm, 'substituicao', :W6, :botina)::text, false);
SELECT set_config('t.w6d', pg_temp.subst(:tm, current_setting('t.w6b')::uuid), false);
SELECT pg_temp.caso('T15 aplicativo antigo: a função antiga responde OK (mesma substituição, provada pelo vínculo)',
  current_setting('t.w6d'), '^OK');
SELECT pg_temp.confere('T15 só a escolhida ficou encerrada; a outra segue ativa',
  pg_temp.sid(current_setting('t.w6a')::uuid) = 'ativo' AND pg_temp.sid(current_setting('t.w6b')::uuid) = 'substituido',
  pg_temp.sid(current_setting('t.w6a')::uuid) || '/' || pg_temp.sid(current_setting('t.w6b')::uuid));
SELECT pg_temp.confere('T15 um descarte só, ligado à escolhida, com o texto da tela',
  (SELECT count(*) FROM entregas WHERE tipo = 'devolucao' AND funcionario_id = :W6) = 1
  AND EXISTS (SELECT 1 FROM entregas WHERE tipo = 'devolucao' AND quantidade = 0 AND entrega_origem_id = current_setting('t.w6b')::uuid
              AND observacao = 'Descarte pela tela antiga'));
SELECT pg_temp.caso('C01 a tela antiga repete o pedido (reenvio) → OK com o MESMO registro',
  pg_temp.subst(:tm, current_setting('t.w6b')::uuid), '^' || current_setting('t.w6d') || '$');
SELECT pg_temp.confere('C01 o reenvio não gravou nada novo',
  (SELECT count(*) FROM entregas WHERE funcionario_id = :W6) = 4, (SELECT count(*) FROM entregas WHERE funcionario_id = :W6)::text);
-- C02–C05: entrega encerrada SEM a prova de mesma substituição → erro, nada gravado.
INSERT INTO funcionarios (id, nome, empresa_id) VALUES ('22222222-0000-0000-0000-0000000001a7', 'W7 (fictício)', :M);
\set W7 '\'22222222-0000-0000-0000-0000000001a7\''
SELECT pg_temp.mov(:tm, pg_temp.k(2201), 'entrega', :W7, :M, :botina, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.mov(:tm, pg_temp.k(2202), 'substituicao', :W7, :M, :botina, pg_temp.id(pg_temp.k(2201)), 1, current_date, 'Desgaste', :ass);
SELECT set_config('t.w7', pg_temp.retrato(:W7), false);
SELECT pg_temp.caso('C02 entrega encerrada pelo fluxo NOVO → a função antiga recusa',
  pg_temp.subst(:tm, pg_temp.id(pg_temp.k(2201))), 'Só entrega ativa.*Nada foi gravado');
SELECT pg_temp.confere('C02 nada gravado', pg_temp.retrato(:W7) = current_setting('t.w7'));
SELECT set_config('t.w7b', pg_temp.leg(:tm, 'entrega', :W7, :capacete)::text, false);
SELECT set_config('t.w7n', pg_temp.leg(:tm, 'substituicao', :W7, :capacete)::text, false);
UPDATE entregas SET created_at = now() - interval '20 minutes' WHERE id = current_setting('t.w7n')::uuid;
SELECT set_config('t.w7', pg_temp.retrato(:W7), false);
SELECT pg_temp.caso('C03 substituição da tela antiga gravada há mais de 15 minutos → recusa (não é o mesmo pedido)',
  pg_temp.subst(:tm, current_setting('t.w7b')::uuid), 'Só entrega ativa.*Nada foi gravado');
SELECT pg_temp.confere('C03 nada gravado', pg_temp.retrato(:W7) = current_setting('t.w7'));
SELECT pg_temp.mov(:tm, pg_temp.k(2203), 'entrega', :W7, :M, :botina, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.mov(:tm, pg_temp.k(2204), 'perda', :W7, :M, :botina, pg_temp.id(pg_temp.k(2203)), 1, current_date, 'Perdida', :ass);
SELECT set_config('t.w7', pg_temp.retrato(:W7), false);
SELECT pg_temp.caso('C04 entrega perdida → recusa', pg_temp.subst(:tm, pg_temp.id(pg_temp.k(2203))), 'situação atual: perdido\). Nada foi gravado');
SELECT pg_temp.confere('C04 nada gravado', pg_temp.retrato(:W7) = current_setting('t.w7'));
SELECT pg_temp.mov(:tm, pg_temp.k(2205), 'entrega', :W7, :M, :botina, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.dev(:tm, pg_temp.id(pg_temp.k(2205)), 1);
SELECT set_config('t.w7', pg_temp.retrato(:W7), false);
SELECT pg_temp.caso('C05 entrega devolvida → recusa', pg_temp.subst(:tm, pg_temp.id(pg_temp.k(2205))), 'situação atual: devolvido\). Nada foi gravado');
SELECT pg_temp.confere('C05 nada gravado', pg_temp.retrato(:W7) = current_setting('t.w7'));
SELECT pg_temp.caso('C06 fluxo antigo online da tela NOVA (L01) repetido → OK com o mesmo descarte, nada novo',
  pg_temp.subst(:tm, pg_temp.id(pg_temp.k(402)), 'Substituição pela tela antiga'),
  '^OK ' || (SELECT id::text FROM entregas WHERE entrega_origem_id = pg_temp.id(pg_temp.k(402)) AND tipo = 'devolucao') || '$');
-- C07–C10 (revisão 5): a prova exige o MESMO usuário, o mesmo EPI ou CA, e que
-- a substituição seja a ÚNICA movimentação ligada. Sem isso: erro, nada gravado.
INSERT INTO funcionarios (id, nome, empresa_id) VALUES ('22222222-0000-0000-0000-0000000001a8', 'W8 (fictício)', :M);
\set W8 '\'22222222-0000-0000-0000-0000000001a8\''
SELECT set_config('t.w8a', pg_temp.leg(:tm, 'entrega', :W8, :botina)::text, false);
SELECT set_config('t.w8an', pg_temp.leg(:tm, 'substituicao', :W8, :botina)::text, false);
SELECT set_config('t.w8', pg_temp.retrato(:W8), false);
SELECT pg_temp.caso('C07 substituição lançada pelo técnico M; outro usuário (principal M) pede o descarte → recusa',
  pg_temp.subst(:pm, current_setting('t.w8a')::uuid), 'Só entrega ativa.*Nada foi gravado');
SELECT pg_temp.confere('C07 nada gravado', pg_temp.retrato(:W8) = current_setting('t.w8'));
SELECT pg_temp.caso('C07 o mesmo usuário que lançou → aceita (descarte gravado uma vez)',
  pg_temp.subst(:tm, current_setting('t.w8a')::uuid), '^OK');
-- C08: duas movimentações ligadas à mesma entrega (não dá para saber qual é a "mesma").
SELECT set_config('t.w8b', pg_temp.leg(:tm, 'entrega', :W8, :botina)::text, false);
SELECT pg_temp.leg(:tm, 'substituicao', :W8, :botina, current_setting('t.w8b')::uuid);
SELECT pg_temp.leg(:tm, 'substituicao', :W8, :botina, current_setting('t.w8b')::uuid);
UPDATE entregas SET status = 'substituido' WHERE id = current_setting('t.w8b')::uuid;
SELECT set_config('t.w8', pg_temp.retrato(:W8), false);
SELECT pg_temp.caso('C08 duas substituições ligadas à mesma entrega → recusa', pg_temp.subst(:tm, current_setting('t.w8b')::uuid), 'Só entrega ativa.*Nada foi gravado');
SELECT pg_temp.confere('C08 nada gravado', pg_temp.retrato(:W8) = current_setting('t.w8'));
-- C09: a substituição ligada é de outro EPI, de outro CA.
SELECT set_config('t.w8c', pg_temp.leg(:tm, 'entrega', :W8, :capacete)::text, false);
SELECT pg_temp.leg(:tm, 'substituicao', :W8, :botina, current_setting('t.w8c')::uuid);
UPDATE entregas SET status = 'substituido' WHERE id = current_setting('t.w8c')::uuid;
SELECT set_config('t.w8', pg_temp.retrato(:W8), false);
SELECT pg_temp.caso('C09 substituição ligada de outro EPI e outro CA → recusa', pg_temp.subst(:tm, current_setting('t.w8c')::uuid), 'Só entrega ativa.*Nada foi gravado');
SELECT pg_temp.confere('C09 nada gravado', pg_temp.retrato(:W8) = current_setting('t.w8'));
-- C10: descarte desta substituição já gravado por OUTRO usuário.
SELECT set_config('t.w8d', pg_temp.leg(:tm, 'entrega', :W8, :botina)::text, false);
SELECT pg_temp.leg(:tm, 'substituicao', :W8, :botina);
INSERT INTO entregas (funcionario_id, epi_id, quantidade, tipo, status, empresa_id, created_by, entrega_origem_id, observacao)
VALUES (:W8, :botina, 0, 'devolucao', 'devolvido', :M, :pm, current_setting('t.w8d')::uuid, 'Descarte de outro usuário');
SELECT set_config('t.w8', pg_temp.retrato(:W8), false);
SELECT pg_temp.caso('C10 descarte já gravado por outro usuário → recusa', pg_temp.subst(:tm, current_setting('t.w8d')::uuid), 'outro usuário. Nada foi gravado');
SELECT pg_temp.confere('C10 nada gravado', pg_temp.retrato(:W8) = current_setting('t.w8'));
SELECT pg_temp.confere('T16 histórico: nenhuma linha antiga sem relação foi tocada (as entregas do E01 e do C01 continuam ativas)',
  pg_temp.st(pg_temp.k(101)) = 'ativo' AND pg_temp.st(pg_temp.k(403)) = 'ativo');

-- ==== 12. DEVOLUÇÃO PARCIAL (revisão 4) =====================================
-- A entrega continua ativa enquanto houver saldo; cada devolução é registrada
-- e ligada a ela; nunca passa do saldo; só encerra no zero.
SELECT pg_temp.mov(:tm, pg_temp.k(1901), 'entrega', :fM, :M, :botina, NULL, 3, current_date, NULL, :ass);
SELECT set_config('t.p1', pg_temp.id(pg_temp.k(1901))::text, false);
SELECT pg_temp.caso('P01 devolver 1 de 3 → aceita', pg_temp.dev(:tm, current_setting('t.p1')::uuid, 1), '^OK');
SELECT pg_temp.confere('P01 a entrega CONTINUA ativa (2 com o trabalhador)',
  pg_temp.sid(current_setting('t.p1')::uuid) = 'ativo' AND pg_temp.baixado(current_setting('t.p1')::uuid) = 1,
  pg_temp.sid(current_setting('t.p1')::uuid) || ' / saiu ' || pg_temp.baixado(current_setting('t.p1')::uuid));
SELECT pg_temp.confere('P01 a devolução parcial ficou registrada, ligada à entrega, com o que aconteceu na observação',
  EXISTS (SELECT 1 FROM entregas WHERE entrega_origem_id = current_setting('t.p1')::uuid AND tipo = 'devolucao' AND quantidade = 1
          AND observacao LIKE 'Devolução de teste • Devolução parcial: 1 de 3 un.; continuam com o trabalhador: 2'));
SELECT pg_temp.caso('P02 devolver mais 1 → aceita', pg_temp.dev(:tm, current_setting('t.p1')::uuid, 1), '^OK');
SELECT pg_temp.confere('P02 a entrega segue ativa (1 com o trabalhador)', pg_temp.sid(current_setting('t.p1')::uuid) = 'ativo');
SELECT pg_temp.caso('P03 devolver 2 quando só resta 1 → recusa', pg_temp.dev(:tm, current_setting('t.p1')::uuid, 2), 'tem 1 unidade');
SELECT pg_temp.caso('P04 perda de 2 quando só resta 1 (movimentação nova) → recusa',
  pg_temp.mov(:tm, pg_temp.k(1902), 'perda', :fM, :M, :botina, current_setting('t.p1')::uuid, 2, current_date, 'x', :ass), 'tem 1 unidade');
SELECT pg_temp.caso('P05 devolver o último → aceita', pg_temp.dev(:tm, current_setting('t.p1')::uuid, 1), '^OK');
SELECT pg_temp.confere('P05 só agora a entrega foi encerrada; 3 devoluções registradas, somando 3',
  pg_temp.sid(current_setting('t.p1')::uuid) = 'devolvido'
  AND (SELECT count(*) || '/' || sum(quantidade) FROM entregas WHERE entrega_origem_id = current_setting('t.p1')::uuid AND tipo = 'devolucao') = '3/3',
  (SELECT count(*) || '/' || sum(quantidade) FROM entregas WHERE entrega_origem_id = current_setting('t.p1')::uuid AND tipo = 'devolucao'));
SELECT pg_temp.confere('P05 a última devolução (do saldo inteiro) não leva a nota de parcial',
  (SELECT observacao FROM entregas WHERE entrega_origem_id = current_setting('t.p1')::uuid AND tipo = 'devolucao' ORDER BY created_at DESC, id DESC LIMIT 1) = 'Devolução de teste');
-- P06 parcial e depois perda do resto: encerra como perdida.
SELECT pg_temp.mov(:tm, pg_temp.k(1911), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1911)), 1);
SELECT pg_temp.caso('P06 perda do que sobrou depois de devolução parcial → aceita',
  pg_temp.mov(:tm, pg_temp.k(1912), 'perda', :fM, :M, :botina, pg_temp.id(pg_temp.k(1911)), 1, current_date, 'Perdida', :ass), '^OK');
SELECT pg_temp.confere('P06 a entrega fechou como perdida', pg_temp.st(pg_temp.k(1911)) = 'perdido', pg_temp.st(pg_temp.k(1911)));
-- P07 descarte (quantidade 0) depois de devolução parcial: operação distinta, identificada.
SELECT pg_temp.mov(:tm, pg_temp.k(1921), 'entrega', :fM, :M, :botina, NULL, 3, current_date, NULL, :ass);
SELECT pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1921)), 1);
SELECT pg_temp.caso('P07 descarte do saldo (0) → aceita', pg_temp.dev(:tm, pg_temp.id(pg_temp.k(1921)), 0), '^OK');
SELECT pg_temp.confere('P07 a entrega foi encerrada (devolvido) e o descarte diz quantas unidades e que nada voltou ao estoque',
  pg_temp.st(pg_temp.k(1921)) = 'devolvido'
  AND EXISTS (SELECT 1 FROM entregas WHERE entrega_origem_id = pg_temp.id(pg_temp.k(1921)) AND tipo = 'devolucao' AND quantidade = 0
              AND observacao = 'Devolução de teste • [DESCARTE/AVARIA - não retornado ao estoque] • Descarte do saldo: 2 un. (nenhuma volta ao estoque)'));
SELECT pg_temp.mov(:tm, pg_temp.k(1931), 'entrega', :fM, :M, :botina, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.caso('P07 descarte que já vem marcado pela tela → aceita',
  pg_temp.como(:tm, format('SELECT public.devolver_entrega_epi(%L, 0, current_date, %L, NULL)::text', pg_temp.id(pg_temp.k(1931)),
    'Devolução ref. • [DESCARTE/AVARIA - não retornado ao estoque]')), '^OK');
SELECT pg_temp.confere('P07 … e não ganha marca repetida (só a quantidade descartada)',
  (SELECT observacao FROM entregas WHERE entrega_origem_id = pg_temp.id(pg_temp.k(1931)) AND tipo = 'devolucao')
      = 'Devolução ref. • [DESCARTE/AVARIA - não retornado ao estoque] • Descarte do saldo: 1 un. (nenhuma volta ao estoque)',
  (SELECT observacao FROM entregas WHERE entrega_origem_id = pg_temp.id(pg_temp.k(1931)) AND tipo = 'devolucao'));
-- P08 contrato: a devolução parcial soma de volta só o que voltou.
INSERT INTO funcionarios (id, nome, empresa_id, contrato_id) VALUES
 ('22222222-0000-0000-0000-0000000000c2', 'Trabalhador Z2 do contrato (fictício)', :Z, 'cccccccc-0000-0000-0000-00000000000c');
\set fZ2 '\'22222222-0000-0000-0000-0000000000c2\''
UPDATE contrato_epis SET estoque = 10 WHERE id = '44444444-0000-0000-0000-0000000000c1';
SELECT pg_temp.mov(:cz, pg_temp.k(1941), 'entrega', :fZ2, :Z, :protZ, NULL, 3, current_date, NULL, :ass);
SELECT pg_temp.caso('P08 contrato: devolver 1 de 3 → aceita', pg_temp.dev(:cz, pg_temp.id(pg_temp.k(1941)), 1), '^OK');
SELECT pg_temp.confere('P08 estoque do contrato 10 − 3 + 1 = 8; entrega ativa', pg_temp.ctr() = 8 AND pg_temp.st(pg_temp.k(1941)) = 'ativo',
  pg_temp.ctr() || '/' || pg_temp.st(pg_temp.k(1941)));
SELECT pg_temp.caso('P09 quantidade negativa → recusa', pg_temp.dev(:cz, pg_temp.id(pg_temp.k(1941)), -1), 'negativa');
SELECT pg_temp.caso('P10 quantidade vazia → recusa', pg_temp.como(:cz, format('SELECT public.devolver_entrega_epi(%L, NULL, current_date, %L, NULL)::text', pg_temp.id(pg_temp.k(1941)), 'x')), 'negativa');

-- ==== 13. BAIXA POR DESLIGAMENTO NUMA TRANSAÇÃO (revisão 4) =================
-- Trabalhador Z2 (contrato): entrega de 3 com 1 devolvida (P08); mais 1 perdida;
-- mais duas entregas. Saldo da 1ª: 1.
SELECT pg_temp.mov(:cz, pg_temp.k(2001), 'perda', :fZ2, :Z, :protZ, pg_temp.id(pg_temp.k(1941)), 1, current_date, 'Perdido', :ass);
SELECT pg_temp.mov(:cz, pg_temp.k(2002), 'entrega', :fZ2, :Z, :protZ, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.mov(:cz, pg_temp.k(2003), 'entrega', :fZ2, :Z, :protZ, NULL, 1, current_date, 'Observação anterior', :ass);
SELECT pg_temp.confere('DS00 antes: contrato 8 − 2 − 1 = 5 (a perda não baixa)', pg_temp.ctr() = 5, pg_temp.ctr()::text);
-- Uma entrega já encerrada do mesmo trabalhador, com o maior id possível: é a
-- última que a função processa, então as outras já foram gravadas quando ela recusa.
INSERT INTO entregas (id, funcionario_id, epi_id, quantidade, tipo, status, empresa_id, created_by)
VALUES ('ffffffff-ffff-ffff-ffff-ffffffffffff', :fZ2, :botina, 1, 'entrega', 'perdido', :Z, :cz);
SELECT set_config('t.z2', pg_temp.retrato(:fZ2), false);
SELECT pg_temp.caso('DS01 uma das entregas já não está com o trabalhador → recusa a baixa INTEIRA',
  pg_temp.desl(:cz, :fZ2, format('[{"entrega_id":"%s","acao":"retorno"},{"entrega_id":"%s","acao":"retorno"},{"entrega_id":"ffffffff-ffff-ffff-ffff-ffffffffffff","acao":"retorno"}]',
    pg_temp.id(pg_temp.k(1941)), pg_temp.id(pg_temp.k(2002)))), 'não está mais com o trabalhador.*Nada foi gravado');
SELECT pg_temp.confere('DS01 nada gravado (entregas, devoluções e estoque do contrato iguais)', pg_temp.retrato(:fZ2) = current_setting('t.z2'));
SELECT pg_temp.caso('DS02 a mesma entrega duas vezes → recusa',
  pg_temp.desl(:cz, :fZ2, format('[{"entrega_id":"%1$s","acao":"retorno"},{"entrega_id":"%1$s","acao":"descarte"}]', pg_temp.id(pg_temp.k(2002)))), 'duas vezes');
SELECT pg_temp.caso('DS03 ação desconhecida → recusa',
  pg_temp.desl(:cz, :fZ2, format('[{"entrega_id":"%s","acao":"apagar"}]', pg_temp.id(pg_temp.k(2002)))), 'inválido');
SELECT pg_temp.caso('DS04 entrega de outro trabalhador → recusa',
  pg_temp.desl(:cz, :fZ2, format('[{"entrega_id":"%s","acao":"retorno"}]', pg_temp.id(pg_temp.k(113)))), 'outro trabalhador');
SELECT pg_temp.caso('DS05 técnico de outra empresa (Y) → recusa (a RLS não deixa ver a entrega)',
  pg_temp.desl(:ty, :fZ2, format('[{"entrega_id":"%s","acao":"retorno"}]', pg_temp.id(pg_temp.k(2002)))), 'não encontrada ou sem permissão');
SELECT pg_temp.confere('DS02–DS05 nada gravado', pg_temp.retrato(:fZ2) = current_setting('t.z2'));
SELECT pg_temp.caso('DS06 usuário do contrato: retorno, descarte e não devolvido numa chamada → aceita',
  pg_temp.desl(:cz, :fZ2, format('[{"entrega_id":"%s","acao":"retorno"},{"entrega_id":"%s","acao":"descarte"},{"entrega_id":"%s","acao":"nao_devolvido"}]',
    pg_temp.id(pg_temp.k(1941)), pg_temp.id(pg_temp.k(2002)), pg_temp.id(pg_temp.k(2003)))), '^OK');
SELECT pg_temp.confere('DS06 retorno devolveu só o SALDO (1 de 3: 1 já devolvida, 1 perdida): contrato 5 + 1 = 6', pg_temp.ctr() = 6, pg_temp.ctr()::text);
SELECT pg_temp.confere('DS06 a devolução do desligamento ficou ligada à entrega, com 1 unidade',
  EXISTS (SELECT 1 FROM entregas WHERE entrega_origem_id = pg_temp.id(pg_temp.k(1941)) AND tipo = 'devolucao' AND quantidade = 1
          AND observacao = 'Devolução por desligamento'));
SELECT pg_temp.confere('DS06 situações: devolvido / danificado / perdido',
  pg_temp.st(pg_temp.k(1941)) || '/' || pg_temp.st(pg_temp.k(2002)) || '/' || pg_temp.st(pg_temp.k(2003)) = 'devolvido/danificado/perdido',
  pg_temp.st(pg_temp.k(1941)) || '/' || pg_temp.st(pg_temp.k(2002)) || '/' || pg_temp.st(pg_temp.k(2003)));
SELECT pg_temp.confere('DS06 a observação anterior foi mantida e a nota do desligamento acrescentada',
  (SELECT observacao FROM entregas WHERE id = pg_temp.id(pg_temp.k(2003))) = 'Observação anterior • Não devolvido — Desligamento'
  AND (SELECT observacao FROM entregas WHERE id = pg_temp.id(pg_temp.k(2002))) = 'Descarte por desgaste — Desligamento');
SELECT set_config('t.z2', pg_temp.retrato(:fZ2), false);
SELECT pg_temp.caso('DS07 repetir a baixa → recusa (nada mais está com o trabalhador)',
  pg_temp.desl(:cz, :fZ2, format('[{"entrega_id":"%s","acao":"retorno"}]', pg_temp.id(pg_temp.k(1941)))), 'não está mais com o trabalhador');
SELECT pg_temp.confere('DS07 nada gravado', pg_temp.retrato(:fZ2) = current_setting('t.z2'));
SELECT pg_temp.confere('DS08 marcador das funções de apoio desligado depois da baixa',
  coalesce(current_setting('episafety.movimentacao_epi', true), '') = '');
SELECT pg_temp.confere('DS09 baixar_epis_desligamento roda com as permissões de quem chama (SECURITY INVOKER)',
  NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.baixar_epis_desligamento(uuid,date,jsonb)'::regprocedure));

-- ==== 14. PRINCIPAL DE OUTRA EMPRESA NAS FUNÇÕES DA TELA ANTIGA (revisão 4) =
SELECT pg_temp.mov(:tm, pg_temp.k(2101), 'entrega', :fM, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT set_config('t.fm', pg_temp.retrato(:fM), false);
SELECT pg_temp.caso('I01 principal da empresa Y devolvendo entrega da empresa M → recusa',
  pg_temp.dev(:py, pg_temp.id(pg_temp.k(2101)), 1), 'Sem permissão');
SELECT pg_temp.caso('I02 principal da empresa Y substituindo entrega da empresa M → recusa',
  pg_temp.subst(:py, pg_temp.id(pg_temp.k(2101))), 'Sem permissão');
SELECT pg_temp.confere('I01/I02 nada gravado', pg_temp.retrato(:fM) = current_setting('t.fm'));
SELECT pg_temp.caso('I03 principal da empresa M devolvendo entrega da própria empresa → aceita',
  pg_temp.dev(:pm, pg_temp.id(pg_temp.k(2101)), 1), '^OK');
SELECT pg_temp.caso('I04 principal da matriz M devolvendo entrega da filial F → aceita',
  pg_temp.dev(:pm, pg_temp.id(pg_temp.k(102)), 1), '^OK');
-- Entrega antiga gravada sem empresa: antes valia a empresa que o navegador mandava.
INSERT INTO entregas (id, funcionario_id, epi_id, quantidade, tipo, status, empresa_id)
VALUES ('eeeeeeee-0000-0000-0000-000000000001', :fM, :botina, 1, 'entrega', 'ativo', NULL);
SELECT set_config('t.fm', pg_temp.retrato(:fM), false);
SELECT pg_temp.caso('I05 entrega sem empresa: técnico Y informando a própria empresa como alvo → recusa (vale a empresa do trabalhador)',
  pg_temp.como(:ty, format('SELECT public.devolver_entrega_epi(%L, 1, current_date, %L, %L)::text', 'eeeeeeee-0000-0000-0000-000000000001', 'x', :Y)), 'Sem permissão');
SELECT pg_temp.caso('I05 o mesmo pela substituição → recusa',
  pg_temp.como(:ty, format('SELECT public.substituir_entrega_epi(%L, current_date, %L, %L)::text', 'eeeeeeee-0000-0000-0000-000000000001', 'x', :Y)), 'Sem permissão');
SELECT pg_temp.confere('I05 nada gravado', pg_temp.retrato(:fM) = current_setting('t.fm'));
SELECT pg_temp.caso('I06 a mesma entrega pelo técnico da empresa do trabalhador (M) → aceita',
  pg_temp.dev(:tm, 'eeeeeeee-0000-0000-0000-000000000001', 1), '^OK');

-- ==== 15. ESTORNO DE DEVOLUÇÃO DECIDIDO PELO BANCO (revisão 5) ================
-- Trabalhador Z3 (contrato): entrega de 3; devolve 1 e depois 2 (encerra).
INSERT INTO funcionarios (id, nome, empresa_id, contrato_id) VALUES
 ('22222222-0000-0000-0000-0000000000c3', 'Trabalhador Z3 do contrato (fictício)', :Z, 'cccccccc-0000-0000-0000-00000000000c');
\set fZ3 '\'22222222-0000-0000-0000-0000000000c3\''
UPDATE contrato_epis SET estoque = 20 WHERE id = '44444444-0000-0000-0000-0000000000c1';
SELECT pg_temp.mov(:cz, pg_temp.k(2301), 'entrega', :fZ3, :Z, :protZ, NULL, 3, current_date, 'Observação da entrega', :ass);
SELECT pg_temp.dev(:cz, pg_temp.id(pg_temp.k(2301)), 1);
SELECT pg_temp.dev(:cz, pg_temp.id(pg_temp.k(2301)), 2);
SELECT set_config('t.es', pg_temp.id(pg_temp.k(2301))::text, false);
SELECT set_config('t.d1', pg_temp.devn(current_setting('t.es')::uuid, 1)::text, false);
SELECT set_config('t.d2', pg_temp.devn(current_setting('t.es')::uuid, 2)::text, false);
SELECT pg_temp.confere('ES00 antes: entrega devolvida em 2 vezes (1 + 2); contrato 20 − 3 + 1 + 2 = 20',
  pg_temp.st(pg_temp.k(2301)) = 'devolvido' AND pg_temp.ctr() = 20, pg_temp.st(pg_temp.k(2301)) || '/' || pg_temp.ctr());
SELECT set_config('t.pz', (SELECT estoque FROM epis WHERE id = :protZ)::text, false);
SELECT pg_temp.caso('ES01 estorno da 1ª devolução (fora de ordem: a 2ª encerrou a entrega) → aceita',
  pg_temp.estorno(:cz, current_setting('t.d1')::uuid, current_setting('t.es')::uuid), '^OK');
SELECT pg_temp.confere('ES01 o banco reabre a entrega porque sobra 1 com o trabalhador (3 − 2); só a 2ª devolução continua',
  pg_temp.st(pg_temp.k(2301)) = 'ativo' AND pg_temp.baixado(current_setting('t.es')::uuid) = 2
  AND NOT EXISTS (SELECT 1 FROM entregas WHERE id = current_setting('t.d1')::uuid),
  pg_temp.st(pg_temp.k(2301)) || '/' || pg_temp.baixado(current_setting('t.es')::uuid));
SELECT pg_temp.confere('ES01 estoque do contrato tira só o que a devolução somou: 20 − 1 = 19', pg_temp.ctr() = 19, pg_temp.ctr()::text);
SELECT pg_temp.confere('ES02 observação da entrega mantida, com a nota do estorno acrescentada',
  (SELECT observacao FROM entregas WHERE id = current_setting('t.es')::uuid)
    LIKE 'Observação da entrega • Estorno de devolução em % por contrato.z@ficticio.test: desfeita a devolução de 1 un. de %',
  (SELECT observacao FROM entregas WHERE id = current_setting('t.es')::uuid));
SELECT pg_temp.caso('ES03 estorno da 2ª devolução → aceita', pg_temp.estorno(:cz, current_setting('t.d2')::uuid, current_setting('t.es')::uuid), '^OK');
SELECT pg_temp.confere('ES03 entrega ativa com as 3; nenhuma devolução ligada; contrato 19 − 2 = 17',
  pg_temp.st(pg_temp.k(2301)) = 'ativo' AND pg_temp.baixado(current_setting('t.es')::uuid) = 0 AND pg_temp.ctr() = 17,
  pg_temp.st(pg_temp.k(2301)) || '/' || pg_temp.baixado(current_setting('t.es')::uuid) || '/' || pg_temp.ctr());
SELECT pg_temp.caso('ES04 repetir o estorno da mesma devolução → recusa', pg_temp.estorno(:cz, current_setting('t.d2')::uuid, current_setting('t.es')::uuid), 'Devolução não encontrada');
-- ES05 descarte (quantidade 0) desfeito: a entrega volta com o saldo; estoque não mexe.
SELECT pg_temp.dev(:cz, current_setting('t.es')::uuid, 0);
SELECT pg_temp.caso('ES05 estorno do descarte → aceita', pg_temp.estorno(:cz, pg_temp.devn(current_setting('t.es')::uuid, 1), current_setting('t.es')::uuid), '^OK');
SELECT pg_temp.confere('ES05 entrega ativa de novo, estoque do contrato igual (17)', pg_temp.st(pg_temp.k(2301)) = 'ativo' AND pg_temp.ctr() = 17,
  pg_temp.st(pg_temp.k(2301)) || '/' || pg_temp.ctr());
-- ES06 chamada direta com os parâmetros antigos FORJADOS: situação "perdido",
-- observação apagada e estoque 999. O banco ignora os três.
SELECT pg_temp.dev(:cz, current_setting('t.es')::uuid, 1);
SELECT pg_temp.caso('ES06 estorno com situação, observação e estoque forjados → aceita, mas o banco decide',
  pg_temp.estorno(:cz, pg_temp.devn(current_setting('t.es')::uuid, 1), current_setting('t.es')::uuid, 'perdido', 'APAGADO', 999), '^OK');
SELECT pg_temp.confere('ES06 situação = ativo (não "perdido"); observação NÃO foi trocada; contrato 17 (não 999); estoque da empresa intacto',
  pg_temp.st(pg_temp.k(2301)) = 'ativo'
  AND (SELECT observacao FROM entregas WHERE id = current_setting('t.es')::uuid) LIKE 'Observação da entrega • Estorno %'
  AND pg_temp.ctr() = 17 AND (SELECT estoque FROM epis WHERE id = :protZ)::text = current_setting('t.pz'),
  pg_temp.st(pg_temp.k(2301)) || '/' || pg_temp.ctr() || '/' || (SELECT estoque FROM epis WHERE id = :protZ));
SELECT pg_temp.caso('ES07 situação inventada no parâmetro antigo não vira erro de gravação nem é usada',
  (SELECT pg_temp.dev(:cz, current_setting('t.es')::uuid, 1) || ' / ' ||
          pg_temp.estorno(:cz, pg_temp.devn(current_setting('t.es')::uuid, 1), current_setting('t.es')::uuid, 'inventado', NULL, -5)), '^OK .* / OK');
SELECT pg_temp.confere('ES07 entrega ativa e contrato 17', pg_temp.st(pg_temp.k(2301)) = 'ativo' AND pg_temp.ctr() = 17, pg_temp.st(pg_temp.k(2301)) || '/' || pg_temp.ctr());
-- Estoque da EMPRESA: a devolução nunca soma nele; o estorno não pode tirar.
INSERT INTO funcionarios (id, nome, empresa_id) VALUES ('22222222-0000-0000-0000-0000000001a9', 'W9 (fictício)', :M);
\set W9 '\'22222222-0000-0000-0000-0000000001a9\''
SELECT pg_temp.mov(:tm, pg_temp.k(2311), 'entrega', :W9, :M, :botina, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.mov(:tm, pg_temp.k(2312), 'entrega', :W9, :M, :botina, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.dev(:tm, pg_temp.id(pg_temp.k(2311)), 1);
SELECT set_config('t.bot', pg_temp.est(:botina)::text, false);
SELECT set_config('t.w9', pg_temp.retrato(:W9), false);
SELECT set_config('t.d9', pg_temp.devn(pg_temp.id(pg_temp.k(2311)), 1)::text, false);
SELECT pg_temp.caso('ES08 devolução informada com OUTRA entrega do mesmo trabalhador e EPI → recusa',
  pg_temp.estorno(:tm, current_setting('t.d9')::uuid, pg_temp.id(pg_temp.k(2312))), 'não corresponde');
SELECT pg_temp.caso('ES09 entrega no lugar da devolução → recusa',
  pg_temp.estorno(:tm, pg_temp.id(pg_temp.k(2312)), pg_temp.id(pg_temp.k(2311))), 'não é uma devolução');
SELECT pg_temp.caso('ES10 técnico da empresa Y → recusa', pg_temp.estorno(:ty, current_setting('t.d9')::uuid, pg_temp.id(pg_temp.k(2311))), 'Sem permissão');
SELECT pg_temp.caso('ES11 principal da empresa Y → recusa', pg_temp.estorno(:py, current_setting('t.d9')::uuid, pg_temp.id(pg_temp.k(2311))), 'Sem permissão');
SELECT pg_temp.caso('ES12 sem informar devolução ou entrega → recusa', pg_temp.estorno(:tm, current_setting('t.d9')::uuid, NULL), 'Informe a devolução');
SELECT pg_temp.confere('ES08–ES12 nada gravado (entregas e estoque da empresa iguais)',
  pg_temp.retrato(:W9) = current_setting('t.w9') AND pg_temp.est(:botina)::text = current_setting('t.bot'));
SELECT pg_temp.caso('ES13 principal da empresa M, com estoque forjado 0 → aceita',
  pg_temp.estorno(:pm, current_setting('t.d9')::uuid, pg_temp.id(pg_temp.k(2311)), 'ativo', NULL, 0), '^OK');
SELECT pg_temp.confere('ES13 estoque da empresa NÃO mudou (a devolução nunca tinha somado nele)', pg_temp.est(:botina)::text = current_setting('t.bot'),
  pg_temp.est(:botina) || ' (antes ' || current_setting('t.bot') || ')');
-- Entrega encerrada DEPOIS por outra movimentação: não reabre.
SELECT pg_temp.caso('ES14 devolução parcial seguida de perda do resto (P06) → recusa',
  pg_temp.estorno(:tm, pg_temp.devn(pg_temp.id(pg_temp.k(1911)), 1), pg_temp.id(pg_temp.k(1911))), 'encerrada por outra movimentação \(situação: perdido\)');
SELECT pg_temp.caso('ES15 descarte de uma substituição (T11) → recusa',
  pg_temp.estorno(:tm, (SELECT id FROM entregas WHERE entrega_origem_id = current_setting('t.w1b')::uuid AND tipo = 'devolucao'), current_setting('t.w1b')::uuid),
  'encerrada por outra movimentação \(situação: substituido\)');
SELECT pg_temp.confere('ES14/ES15 nada gravado', pg_temp.st(pg_temp.k(1911)) = 'perdido' AND pg_temp.sid(current_setting('t.w1b')::uuid) = 'substituido');
-- Devoluções ANTIGAS (antes da revisão 4), sem vínculo gravado.
SELECT set_config('t.l1', pg_temp.leg(:tm, 'entrega', :W9, :capacete)::text, false);
UPDATE entregas SET status = 'devolvido' WHERE id = current_setting('t.l1')::uuid;
INSERT INTO entregas (funcionario_id, epi_id, quantidade, tipo, status, empresa_id, created_by, created_at, observacao) VALUES
 (:W9, :capacete, 1, 'devolucao', 'devolvido', :M, :tm, clock_timestamp(),
  'Devolução ref. entrega de x • Entrega origem: ' || current_setting('t.l1') || ' • Status anterior: substituido • Processado por: teste');
SELECT set_config('t.l1d', (SELECT id FROM entregas WHERE funcionario_id = :W9 AND tipo = 'devolucao' AND epi_id = :capacete)::text, false);
SELECT set_config('t.l2', pg_temp.leg(:tm, 'entrega', :W9, :capacete)::text, false);
UPDATE entregas SET status = 'devolvido' WHERE id = current_setting('t.l2')::uuid;
SELECT set_config('t.w9', pg_temp.retrato(:W9), false);
SELECT pg_temp.caso('ES16 devolução antiga cuja trilha aponta OUTRA entrega → recusa',
  pg_temp.estorno(:tm, current_setting('t.l1d')::uuid, current_setting('t.l2')::uuid), 'não corresponde');
SELECT pg_temp.confere('ES16 nada gravado', pg_temp.retrato(:W9) = current_setting('t.w9'));
SELECT pg_temp.caso('ES17 devolução antiga com trilha, pedindo "ativo" → aceita', pg_temp.estorno(:tm, current_setting('t.l1d')::uuid, current_setting('t.l1')::uuid, 'ativo'), '^OK');
SELECT pg_temp.confere('ES17 a situação veio da trilha GRAVADA (substituido), não do parâmetro (ativo)',
  pg_temp.sid(current_setting('t.l1')::uuid) = 'substituido', pg_temp.sid(current_setting('t.l1')::uuid));
-- Sem trilha: vale a entrega mais recente do mesmo trabalhador e EPI até a devolução.
INSERT INTO entregas (funcionario_id, epi_id, quantidade, tipo, status, empresa_id, created_by, created_at, observacao) VALUES
 (:W9, :capacete, 1, 'devolucao', 'devolvido', :M, :tm, clock_timestamp(), 'Devolução sem trilha');
SELECT set_config('t.l2d', (SELECT id FROM entregas WHERE funcionario_id = :W9 AND tipo = 'devolucao' AND observacao = 'Devolução sem trilha')::text, false);
UPDATE entregas SET status = 'devolvido' WHERE id = current_setting('t.l1')::uuid;
SELECT set_config('t.w9', pg_temp.retrato(:W9), false);
SELECT pg_temp.caso('ES18 devolução antiga sem trilha, informando a entrega MAIS ANTIGA → recusa',
  pg_temp.estorno(:tm, current_setting('t.l2d')::uuid, current_setting('t.l1')::uuid), 'não corresponde');
SELECT pg_temp.confere('ES18 nada gravado', pg_temp.retrato(:W9) = current_setting('t.w9'));
SELECT pg_temp.caso('ES19 … informando a mais recente → aceita; volta como ativa', pg_temp.estorno(:tm, current_setting('t.l2d')::uuid, current_setting('t.l2')::uuid), '^OK');
SELECT pg_temp.confere('ES19 situação ativo', pg_temp.sid(current_setting('t.l2')::uuid) = 'ativo', pg_temp.sid(current_setting('t.l2')::uuid));
SELECT pg_temp.confere('ES20 estornar_devolucao_epi: SECURITY DEFINER, sem EXECUTE para anon, com EXECUTE para authenticated',
  (SELECT prosecdef FROM pg_proc WHERE oid = 'public.estornar_devolucao_epi(uuid,uuid,text,text,integer)'::regprocedure)
  AND NOT has_function_privilege('anon', 'public.estornar_devolucao_epi(uuid,uuid,text,text,integer)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.estornar_devolucao_epi(uuid,uuid,text,text,integer)', 'EXECUTE'));

-- ==== 16. POLÍTICA DE RH DE funcionarios COM has_permission REAL (revisão 5) ==
-- has_permission tem o texto de produção. funcionarios_rh_select_v3 exige a
-- permissão E a árvore da empresa; testa quem tem e quem não tem.
SELECT pg_temp.confere('R01 has_permission real: RH M sim; técnico M não; RH inativo não; RH sem empresa sim; principal Y sim',
  has_permission(:rh, 'portal_rh:funcionarios:visualizar') AND NOT has_permission(:tm, 'portal_rh:funcionarios:visualizar')
  AND NOT has_permission(:rhi, 'portal_rh:funcionarios:visualizar') AND has_permission(:rhs, 'portal_rh:funcionarios:visualizar')
  AND has_permission(:py, 'portal_rh:funcionarios:visualizar'));
SELECT set_config('t.arvm', (SELECT count(*) FROM funcionarios WHERE empresa_id IN (:M, :F, :G))::text, false);
SELECT pg_temp.caso('R02 RH M (com permissão) vê os trabalhadores de M e filiais, e nenhum de fora',
  pg_temp.como(:rh, format('SELECT count(*) FILTER (WHERE empresa_id IN (%L, %L, %L)) || ''/'' || count(*) FILTER (WHERE empresa_id NOT IN (%L, %L, %L)) FROM funcionarios', :M, :F, :G, :M, :F, :G)),
  '^OK ' || current_setting('t.arvm') || '/0$');
SELECT pg_temp.caso('R03 RH inativo (sem permissão, mesmo perfil M) vê o mesmo pelo isolamento da empresa — a permissão de RH não amplia',
  pg_temp.como(:rhi, format('SELECT count(*) FILTER (WHERE empresa_id IN (%L, %L, %L)) || ''/'' || count(*) FILTER (WHERE empresa_id NOT IN (%L, %L, %L)) FROM funcionarios', :M, :F, :G, :M, :F, :G)),
  '^OK ' || current_setting('t.arvm') || '/0$');
SELECT pg_temp.caso('R04 RH com permissão mas sem empresa → não vê ninguém',
  pg_temp.como(:rhs, 'SELECT count(*)::text FROM funcionarios'), '^OK 0$');
SELECT pg_temp.caso('R05 principal da empresa Y (permissão de RH por ser principal) → não vê ninguém de M e filiais',
  pg_temp.como(:py, format('SELECT count(*)::text FROM funcionarios WHERE empresa_id IN (%L, %L, %L)', :M, :F, :G)), '^OK 0$');
SELECT pg_temp.caso('R06 RH M não vê o trabalhador da empresa Y nem pela política de RH',
  pg_temp.como(:rh, format('SELECT count(*)::text FROM funcionarios WHERE id = %L', :fY)), '^OK 0$');

-- ==== 17. ESTOQUE DO CONTRATO NO ESTORNO: LINHA ÚNICA E HISTÓRICO (revisão 6) ==
-- Um 2º EPI do contrato Z1, com uma linha de estoque.
INSERT INTO epis (id, nome, ca, validade, estoque, empresa_id) VALUES
 ('33333333-0000-0000-0000-0000000000c2', 'Luva Z2 (fictícia)', '30002', '2030-01-01', 0, :Z);
\set protZ2 '\'33333333-0000-0000-0000-0000000000c2\''
INSERT INTO contrato_epis (id, contrato_id, epi_id, estoque, empresa_id) VALUES
 ('44444444-0000-0000-0000-0000000000c2', 'cccccccc-0000-0000-0000-00000000000c', :protZ2, 10, :Z);
CREATE FUNCTION pg_temp.ctr2() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(estoque::text, '/' ORDER BY id) FROM contrato_epis WHERE epi_id = '33333333-0000-0000-0000-0000000000c2' $$;
CREATE FUNCTION pg_temp.hist2() RETURNS text LANGUAGE sql AS $$
  SELECT count(*) FILTER (WHERE tipo = 'saida') || ' saída(s) / ' || count(*) FILTER (WHERE tipo = 'entrada') || ' entrada(s)'
    FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c2' $$;
SELECT pg_temp.mov(:cz, pg_temp.k(2401), 'entrega', :fZ3, :Z, :protZ2, NULL, 2, current_date, NULL, :ass);
SELECT pg_temp.dev(:cz, pg_temp.id(pg_temp.k(2401)), 1);
SELECT pg_temp.mov(:cz, pg_temp.k(2402), 'entrega', :fZ3, :Z, :protZ2, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.confere('ES21 antes: estoque 10 − 2 + 1 − 1 = 8; histórico com 2 saídas e 1 entrada',
  pg_temp.ctr2() = '8' AND pg_temp.hist2() = '2 saída(s) / 1 entrada(s)', pg_temp.ctr2() || ' | ' || pg_temp.hist2());
-- Uma 2ª linha de estoque do MESMO EPI no MESMO contrato (cadastro duplicado).
INSERT INTO contrato_epis (id, contrato_id, epi_id, estoque, empresa_id) VALUES
 ('44444444-0000-0000-0000-0000000000c3', 'cccccccc-0000-0000-0000-00000000000c', :protZ2, 5, :Z);
SELECT set_config('t.z3', pg_temp.retrato(:fZ3), false);
SELECT pg_temp.caso('ES22 estoque duplicado no contrato → estorno recusado (não escolhe uma linha qualquer)',
  pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2401)), 1), pg_temp.id(pg_temp.k(2401))), 'estoques do mesmo EPI neste contrato.*Nada foi gravado');
SELECT pg_temp.confere('ES22 nada gravado: entregas iguais, as duas linhas de estoque intactas (8 e 5), histórico igual',
  pg_temp.retrato(:fZ3) = current_setting('t.z3') AND pg_temp.ctr2() = '8/5' AND pg_temp.hist2() = '2 saída(s) / 1 entrada(s)',
  pg_temp.ctr2() || ' | ' || pg_temp.hist2());
DELETE FROM contrato_epis WHERE id = '44444444-0000-0000-0000-0000000000c3';
SELECT pg_temp.caso('ES23 sem a duplicidade → estorno aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2401)), 1), pg_temp.id(pg_temp.k(2401))), '^OK');
SELECT pg_temp.confere('ES23 estoque 8 − 1 = 7; o histórico perdeu SÓ a entrada da devolução (as 2 saídas ficam, inclusive a gravada depois)',
  pg_temp.ctr2() = '7' AND pg_temp.hist2() = '2 saída(s) / 0 entrada(s)', pg_temp.ctr2() || ' | ' || pg_temp.hist2());


-- ==== 18. HISTÓRICO DO CONTRATO NO ESTORNO: SÓ UMA CORRESPONDÊNCIA (revisão 7) ==
-- Trabalhador Z4 (contrato) e um 3º EPI do contrato, com estoque próprio, para
-- as contas ficarem isoladas.
INSERT INTO funcionarios (id, nome, empresa_id, contrato_id) VALUES
 ('22222222-0000-0000-0000-0000000000c4', 'Trabalhador Z4 do contrato (fictício)', :Z, 'cccccccc-0000-0000-0000-00000000000c');
\set fZ4 '\'22222222-0000-0000-0000-0000000000c4\''
INSERT INTO epis (id, nome, ca, validade, estoque, empresa_id) VALUES
 ('33333333-0000-0000-0000-0000000000c4', 'Óculos Z3 (fictício)', '30004', '2030-01-01', 0, :Z);
\set protZ3 '\'33333333-0000-0000-0000-0000000000c4\''
INSERT INTO contrato_epis (id, contrato_id, epi_id, estoque, empresa_id) VALUES
 ('44444444-0000-0000-0000-0000000000c4', 'cccccccc-0000-0000-0000-00000000000c', :protZ3, 10, :Z);
CREATE FUNCTION pg_temp.ctr3() RETURNS int LANGUAGE sql AS $$
  SELECT estoque FROM contrato_epis WHERE id = '44444444-0000-0000-0000-0000000000c4' $$;
-- Entradas do histórico deste estoque: quantidade e motivos, em ordem.
CREATE FUNCTION pg_temp.ent3() RETURNS text LANGUAGE sql AS $$
  SELECT count(*) || ' entrada(s)' || coalesce(': ' || string_agg(motivo, ' | ' ORDER BY motivo), '')
    FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c4' AND tipo = 'entrada' $$;
CREATE FUNCTION pg_temp.tudo3() RETURNS text LANGUAGE sql AS $$
  SELECT md5(coalesce((SELECT string_agg(id||'|'||status||'|'||quantidade||'|'||coalesce(observacao,''), ',' ORDER BY id) FROM entregas WHERE funcionario_id = '22222222-0000-0000-0000-0000000000c4'), '')
         || '/' || coalesce((SELECT string_agg(id::text, ',' ORDER BY id) FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c4'), ''))
         || '/' || pg_temp.ctr3() $$;
SELECT pg_temp.mov(:cz, pg_temp.k(2501), 'entrega', :fZ4, :Z, :protZ3, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.mov(:cz, pg_temp.k(2502), 'entrega', :fZ4, :Z, :protZ3, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.mov(:cz, pg_temp.k(2503), 'entrega', :fZ4, :Z, :protZ3, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.mov(:cz, pg_temp.k(2504), 'entrega', :fZ4, :Z, :protZ3, NULL, 1, current_date, NULL, :ass);

-- (a) Duas devoluções IGUAIS em quantidade, autor e momento, com observações
-- diferentes (um comando só): dois registros no histórico, que só o motivo separa.
SELECT pg_temp.como(:cz, format('SELECT public.devolver_entrega_epi(%L, 1, current_date, %L, NULL)::text || public.devolver_entrega_epi(%L, 1, current_date, %L, NULL)::text',
  pg_temp.id(pg_temp.k(2503)), 'Devolução A', pg_temp.id(pg_temp.k(2504)), 'Devolução B'));
SELECT pg_temp.confere('ES24 antes: estoque 10 − 4 + 2 = 8; duas entradas no histórico, com motivos diferentes',
  pg_temp.ctr3() = 8 AND pg_temp.ent3() LIKE '2 entrada(s):%Devolução A%Devolução B%', pg_temp.ctr3() || ' | ' || pg_temp.ent3());
SELECT pg_temp.caso('ES25 estorno da devolução A → aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2503)), 1), pg_temp.id(pg_temp.k(2503))), '^OK');
SELECT pg_temp.confere('ES25 estoque 8 − 1 = 7; saiu do histórico SÓ a entrada da devolução A (a de B fica)',
  pg_temp.ctr3() = 7 AND pg_temp.ent3() LIKE '1 entrada(s):%Devolução B%' AND pg_temp.ent3() NOT LIKE '%Devolução A%', pg_temp.ctr3() || ' | ' || pg_temp.ent3());

-- (b) Registro duplicado no histórico (cópia exata da entrada de B, como um
-- dado sujo): não dá para saber qual apagar → recusa, nada gravado.
INSERT INTO contrato_epis_movimentacoes (contrato_epi_id, contrato_id, epi_id, empresa_id, tipo, quantidade, motivo, created_by, created_at)
SELECT contrato_epi_id, contrato_id, epi_id, empresa_id, tipo, quantidade, motivo, created_by, created_at
  FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c4' AND tipo = 'entrada';
SELECT set_config('t.z4', pg_temp.tudo3(), false);
SELECT pg_temp.caso('ES26 dois registros iguais no histórico → estorno recusado (não escolhe um qualquer)',
  pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2504)), 1), pg_temp.id(pg_temp.k(2504))), 'não dá para saber qual é desta movimentação.*Nada foi gravado');
SELECT pg_temp.confere('ES26 nada gravado: entregas, histórico e estoque iguais (7)', pg_temp.tudo3() = current_setting('t.z4'), pg_temp.ctr3()::text);
DELETE FROM contrato_epis_movimentacoes
 WHERE id = (SELECT id FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c4' AND tipo = 'entrada' ORDER BY id LIMIT 1);
SELECT pg_temp.caso('ES27 sem a duplicidade → estorno da devolução B aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2504)), 1), pg_temp.id(pg_temp.k(2504))), '^OK');
SELECT pg_temp.confere('ES27 estoque 7 − 1 = 6; nenhuma entrada no histórico', pg_temp.ctr3() = 6 AND pg_temp.ent3() = '0 entrada(s)', pg_temp.ctr3() || ' | ' || pg_temp.ent3());

-- (c) Devolução sem registro no histórico (linha antiga, gravada antes do
-- histórico existir): o estoque é corrigido e nada é apagado do histórico.
SELECT pg_temp.dev(:cz, pg_temp.id(pg_temp.k(2503)), 1);
DELETE FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c4' AND tipo = 'entrada';
SELECT set_config('t.z4h', (SELECT count(*)::text FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c4'), false);
SELECT pg_temp.caso('ES28 devolução sem registro no histórico → estorno aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2503)), 1), pg_temp.id(pg_temp.k(2503))), '^OK');
SELECT pg_temp.confere('ES28 estoque 6 + 1 − 1 = 6; nenhum registro do histórico apagado',
  pg_temp.ctr3() = 6 AND (SELECT count(*)::text FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c4') = current_setting('t.z4h'),
  pg_temp.ctr3() || ' | ' || current_setting('t.z4h'));

-- (d) Baixa por desligamento com duas devoluções iguais: o gatilho de
-- inclusão (texto de produção) junta as duas num registro só do histórico.
-- O registro é das DUAS: o 1º estorno não pode apagá-lo; o 2º apaga.
SELECT pg_temp.caso('ES29 baixa por desligamento: duas devoluções iguais → aceita',
  pg_temp.desl(:cz, :fZ4, format('[{"entrega_id":"%s","acao":"retorno"},{"entrega_id":"%s","acao":"retorno"}]', pg_temp.id(pg_temp.k(2501)), pg_temp.id(pg_temp.k(2502)))), '^OK');
SELECT pg_temp.confere('ES29 estoque 6 + 2 = 8; UM registro de entrada no histórico (as duas linhas juntas)',
  pg_temp.ctr3() = 8 AND pg_temp.ent3() LIKE '1 entrada(s):%desligamento%', pg_temp.ctr3() || ' | ' || pg_temp.ent3());
SELECT pg_temp.caso('ES30 estorno da 1ª devolução do desligamento → aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2501)), 1), pg_temp.id(pg_temp.k(2501))), '^OK');
SELECT pg_temp.confere('ES30 estoque 8 − 1 = 7; o registro FICA (ainda é da 2ª devolução)',
  pg_temp.ctr3() = 7 AND pg_temp.ent3() LIKE '1 entrada(s):%desligamento%', pg_temp.ctr3() || ' | ' || pg_temp.ent3());
SELECT pg_temp.caso('ES31 estorno da 2ª devolução do desligamento → aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2502)), 1), pg_temp.id(pg_temp.k(2502))), '^OK');
SELECT pg_temp.confere('ES31 estoque 7 − 1 = 6; agora o registro sai', pg_temp.ctr3() = 6 AND pg_temp.ent3() = '0 entrada(s)', pg_temp.ctr3() || ' | ' || pg_temp.ent3());


-- ==== 19. CANDIDATO ÚNICO COM MOTIVO DIFERENTE (revisão 8) ===================
-- Devoluções C e D iguais em quantidade, autor e momento, com observações
-- diferentes. A entrada de C some do histórico (linha antiga sem registro):
-- sobra UM candidato, o de D, com motivo diferente. Estornar C não pode
-- apagar o registro de D.
SELECT pg_temp.mov(:cz, pg_temp.k(2505), 'entrega', :fZ4, :Z, :protZ3, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.mov(:cz, pg_temp.k(2506), 'entrega', :fZ4, :Z, :protZ3, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.como(:cz, format('SELECT public.devolver_entrega_epi(%L, 1, current_date, %L, NULL)::text || public.devolver_entrega_epi(%L, 1, current_date, %L, NULL)::text',
  pg_temp.id(pg_temp.k(2505)), 'Devolução C', pg_temp.id(pg_temp.k(2506)), 'Devolução D'));
DELETE FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c4' AND tipo = 'entrada' AND motivo LIKE '%Devolução C';
SELECT pg_temp.confere('ES32 antes: estoque 6 − 2 + 2 = 6; UMA entrada no histórico, a da devolução D',
  pg_temp.ctr3() = 6 AND pg_temp.ent3() LIKE '1 entrada(s):%Devolução D', pg_temp.ctr3() || ' | ' || pg_temp.ent3());
SELECT pg_temp.caso('ES33 estorno da devolução C (sem registro próprio) → aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2505)), 1), pg_temp.id(pg_temp.k(2505))), '^OK');
SELECT pg_temp.confere('ES33 estoque 6 − 1 = 5; o registro da devolução D CONTINUA no histórico',
  pg_temp.ctr3() = 5 AND pg_temp.ent3() LIKE '1 entrada(s):%Devolução D', pg_temp.ctr3() || ' | ' || pg_temp.ent3());
SELECT pg_temp.caso('ES34 estorno da devolução D → aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2506)), 1), pg_temp.id(pg_temp.k(2506))), '^OK');
SELECT pg_temp.confere('ES34 estoque 5 − 1 = 4; agora sai o registro de D', pg_temp.ctr3() = 4 AND pg_temp.ent3() = '0 entrada(s)', pg_temp.ctr3() || ' | ' || pg_temp.ent3());


-- Mesmo cenário, mas a observação da devolução F é editada depois de gravada
-- (a tela antiga grava direto na tabela). Agora nenhuma linha "reivindica" o
-- registro de F pelo motivo; só a conferência do motivo da linha apagada (E)
-- impede que o registro de F seja apagado no estorno de E.
SELECT pg_temp.mov(:cz, pg_temp.k(2507), 'entrega', :fZ4, :Z, :protZ3, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.mov(:cz, pg_temp.k(2508), 'entrega', :fZ4, :Z, :protZ3, NULL, 1, current_date, NULL, :ass);
SELECT pg_temp.como(:cz, format('SELECT public.devolver_entrega_epi(%L, 1, current_date, %L, NULL)::text || public.devolver_entrega_epi(%L, 1, current_date, %L, NULL)::text',
  pg_temp.id(pg_temp.k(2507)), 'Devolução E', pg_temp.id(pg_temp.k(2508)), 'Devolução F'));
DELETE FROM contrato_epis_movimentacoes WHERE contrato_epi_id = '44444444-0000-0000-0000-0000000000c4' AND tipo = 'entrada' AND motivo LIKE '%Devolução E';
UPDATE entregas SET observacao = 'Devolução F (observação corrigida depois)' WHERE id = pg_temp.devn(pg_temp.id(pg_temp.k(2508)), 1);
SELECT pg_temp.confere('ES35 antes: estoque 4 − 2 + 2 = 4; UMA entrada no histórico, a da devolução F',
  pg_temp.ctr3() = 4 AND pg_temp.ent3() LIKE '1 entrada(s):%Devolução F', pg_temp.ctr3() || ' | ' || pg_temp.ent3());
SELECT pg_temp.caso('ES36 estorno da devolução E (sem registro próprio) → aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2507)), 1), pg_temp.id(pg_temp.k(2507))), '^OK');
SELECT pg_temp.confere('ES36 estoque 4 − 1 = 3; o registro da devolução F CONTINUA no histórico',
  pg_temp.ctr3() = 3 AND pg_temp.ent3() LIKE '1 entrada(s):%Devolução F', pg_temp.ctr3() || ' | ' || pg_temp.ent3());
SELECT pg_temp.caso('ES37 estorno da devolução F (observação mudou) → aceito', pg_temp.estorno(:cz, pg_temp.devn(pg_temp.id(pg_temp.k(2508)), 1), pg_temp.id(pg_temp.k(2508))), '^OK');
SELECT pg_temp.confere('ES37 estoque 3 − 1 = 2; sem prova pelo motivo, o registro de F é PRESERVADO (nada é apagado)',
  pg_temp.ctr3() = 2 AND pg_temp.ent3() LIKE '1 entrada(s):%Devolução F', pg_temp.ctr3() || ' | ' || pg_temp.ent3());

\o
\echo
\echo '=== RESULTADO DOS CASOS ==='
SELECT n AS "nº", CASE WHEN ok THEN 'PASSOU' ELSE 'FALHOU' END AS resultado, caso, left(obtido, 120) AS obtido FROM resultado ORDER BY n;
SELECT count(*) AS casos, count(*) FILTER (WHERE ok) AS passaram, count(*) FILTER (WHERE NOT ok) AS falharam FROM resultado;

\echo
\echo '=== HISTÓRICO DO TRABALHADOR M (botina): cada ocorrência ligada à sua entrega ==='
SELECT e.data, e.tipo, e.status, e.quantidade AS qtd, coalesce(o.tipo::text || ' de ' || o.quantidade || ' (' || o.status || ')', '-') AS refere_se_a,
       coalesce(p.nome, '-') AS lancado_por, left(e.assinatura_colaborador, 15) AS assinatura, coalesce(e.observacao, '') AS motivo
  FROM entregas e LEFT JOIN entregas o ON o.id = e.entrega_origem_id LEFT JOIN profiles p ON p.user_id = e.created_by
 WHERE e.funcionario_id = :fM AND e.epi_id = :botina ORDER BY e.created_at, e.id;
