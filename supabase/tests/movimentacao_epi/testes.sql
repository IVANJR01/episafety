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
  SELECT coalesce(sum(quantidade), 0)::int FROM entregas WHERE entrega_origem_id = origem AND tipo IN ('substituicao', 'perda', 'dano') $$;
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
SELECT pg_temp.confere('H06 visitante (anon) sem EXECUTE nas duas funções de apoio',
  NOT has_function_privilege('anon', 'public.quantidade_baixada_da_entrega(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.empresas_do_mesmo_grupo(uuid,uuid)', 'EXECUTE'));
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
-- sem informar a anterior): o gatilho encerra a mais recente — a mesma que a
-- tela escolheu — e a função antiga avisa que ela já não está ativa. Fica UMA
-- encerrada (antes: todas do mesmo CA).
SELECT set_config('t.w6a', pg_temp.leg(:tm, 'entrega', :W6, :botina)::text, false);
SELECT set_config('t.w6b', pg_temp.leg(:tm, 'entrega', :W6, :botina)::text, false);
SELECT set_config('t.w6n', pg_temp.leg(:tm, 'substituicao', :W6, :botina)::text, false);
SELECT pg_temp.caso('T15 aplicativo antigo: a função antiga recusa (a escolhida já foi encerrada pelo gatilho)',
  pg_temp.como(:tm, format('SELECT substituir_entrega_epi(%L, current_date, %L, %L)::text', current_setting('t.w6b'), 'x', :M)), 'Só entrega ativa');
SELECT pg_temp.confere('T15 só a escolhida ficou encerrada; a outra segue ativa',
  pg_temp.sid(current_setting('t.w6a')::uuid) = 'ativo' AND pg_temp.sid(current_setting('t.w6b')::uuid) = 'substituido',
  pg_temp.sid(current_setting('t.w6a')::uuid) || '/' || pg_temp.sid(current_setting('t.w6b')::uuid));
SELECT pg_temp.confere('T16 histórico: nenhuma linha antiga sem relação foi tocada (as entregas do E01 e do C01 continuam ativas)',
  pg_temp.st(pg_temp.k(101)) = 'ativo' AND pg_temp.st(pg_temp.k(403)) = 'ativo');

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
