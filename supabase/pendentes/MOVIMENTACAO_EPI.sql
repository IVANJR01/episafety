-- =============================================================================
-- MOVIMENTAÇÃO DE EPI — Entrega, Substituição, Perda e Dano num passo só
-- (revisão 7: no histórico do contrato, o estorno só apaga um registro
--  quando ele corresponde exatamente a uma linha; se houver dúvida, recusa;
--  revisão 6: o gatilho que desfaz o estoque do contrato ao apagar uma linha
--  trava o estoque ANTES de ler (sem atualização perdida), recusa estoque
--  duplicado do mesmo EPI no contrato e apaga do histórico só o registro
--  daquela linha;
--  revisão 5: estorno de devolução decidido pelo banco — vínculo, saldo,
--  situação, observação e estoque —, prova mais forte da substituição da tela
--  antiga, baixa por desligamento trava todas as entregas antes de gravar;
--  revisão 4: devolução parcial que mantém a entrega ativa, baixa por
--  desligamento numa transação, compatibilidade do aplicativo antigo com prova
--  de mesma substituição, trava real da linha de estoque, permissão de
--  principal amarrada à empresa;
--  revisão 3: funções de apoio só respondem dentro da movimentação, devolução
--  limitada ao saldo da entrega, gatilho da tela antiga encerrando UMA entrega;
--  revisão 2: vínculo empresa × trabalhador × estoque, assinatura em imagem,
--  baixa parcial por quantidade, chave de idempotência que confere os dados)
-- =============================================================================
--
-- ⚠️  AGUARDANDO APROVAÇÃO. NÃO APLICAR antes do OK do responsável.
--
-- O que muda:
--  1. entregas ganha duas colunas (nulas, sem valor padrão; nenhum dado é
--     tocado):
--       entrega_origem_id  — a entrega anterior a que a substituição, a perda
--                            ou o dano se refere (o vínculo do histórico);
--       chave_movimentacao — identificador gerado no aparelho para cada
--                            movimentação: o mesmo envio repetido (toque
--                            duplo, internet que cai e volta) não grava duas
--                            vezes. Índice único só onde está preenchida.
--  2. Gatilhos de estoque de contrato (sync_contrato_stock_on_entrega e
--     reverse_contrato_stock_on_entrega_delete): perda ou dano com
--     entrega_origem_id (só o fluxo novo grava assim) não mexe no estoque do
--     contrato — é ocorrência de um EPI que já estava com o trabalhador. O
--     resto do texto é igual ao de produção; registros antigos seguem iguais.
--     Revisão 6, em reverse_contrato_stock_on_entrega_delete (usado pelo
--     estorno e por qualquer exclusão de entrega):
--       * trava (FOR UPDATE) a linha do estoque do contrato ANTES de ler o
--         saldo; antes lia sem trava e podia sobrescrever outra gravação;
--       * se houver mais de uma linha de estoque do mesmo EPI no contrato,
--         recusa (não escolhe uma qualquer);
--       * apaga do histórico do contrato só o registro gerado por aquela
--         linha (mesmo sentido, quantidade, autor e momento), não o mais
--         recente de mesma quantidade.
--     Revisão 7, no mesmo gatilho: conta os registros do histórico que
--     correspondem à linha apagada. Nenhum: não apaga nada do histórico.
--     Mais de um: desempata pelo motivo gravado; continuando a dúvida,
--     recusa e nada é gravado. Um: apaga, salvo se o registro também for de
--     outra linha ainda gravada (o gatilho de inclusão junta linhas iguais
--     gravadas juntas); aí ele sai com a última delas.
--  3. Gatilho auto_substituicao_epi: deixa de marcar como "substituído" TODAS
--     as entregas ativas do trabalhador com o mesmo CA. Encerra no máximo UMA:
--       * fluxo novo: nenhuma (quem encerra é registrar_movimentacao_epi, pela
--         entrega_origem_id e pela quantidade);
--       * tela antiga com a entrega anterior informada (entrega_origem_id):
--         nenhuma (quem encerra é substituir_entrega_epi, logo depois);
--       * tela antiga sem a anterior informada (sem internet, descarte
--         desmarcado, aplicativo antigo em cache): a entrega ativa MAIS
--         RECENTE do mesmo EPI (a mesma que a tela antiga escolhe) ou, se não
--         houver, a mais recente de outro cadastro com o mesmo CA.
--     Nenhum registro já gravado é alterado.
--  4. Duas funções de apoio, só leitura:
--       empresas_do_mesmo_grupo(a, b)       — as duas empresas existem e são
--                                             da mesma matriz (matriz e filiais);
--       quantidade_baixada_da_entrega(id)   — quanto de uma entrega já saiu por
--                                             substituição, perda ou dano.
--       travar_estoque_da_movimentacao(c, e) — trava (FOR UPDATE) a linha do
--                                             estoque do contrato ou da empresa
--                                             e devolve o saldo (revisão 4).
--     São SECURITY DEFINER para dar a mesma resposta a qualquer usuário (a
--     conta não pode depender do que a RLS deixa cada um ver). Por isso NÃO
--     respondem a chamada direta: só funcionam enquanto
--     registrar_movimentacao_epi ou baixar_epis_desligamento está rodando
--     (marcador da transação que só elas ligam e desligam). Chamadas pela
--     API, recusam.
--  4b. devolver_entrega_epi (já existe; mesma assinatura e mesmas permissões):
--     trava a entrega (FOR UPDATE), recusa entrega que não está ativa e
--     quantidade maior que o saldo (o entregue menos o que já saiu por
--     substituição, perda, dano ou devolução anterior). Revisão 4:
--       * devolução parcial: grava a devolução ligada à entrega
--         (entrega_origem_id) e a entrega CONTINUA ATIVA com o restante;
--       * só encerra a entrega quando o saldo chega a zero;
--       * quantidade 0 é DESCARTE do saldo inteiro: identificado na
--         observação ("[DESCARTE/AVARIA ...]" e quantas unidades), encerra a
--         entrega e não volta nada ao estoque;
--       * permissão de "principal" só vale para a empresa (ou filial) em que
--         ele é principal (antes valia para qualquer empresa).
--  4c. substituir_entrega_epi (já existe; mesma assinatura e mesmas
--     permissões): trava a entrega; mesma correção de permissão; e, quando a
--     entrega já foi encerrada, só responde OK se o banco provar que é a
--     MESMA substituição da tela antiga (a linha nova ligada a ela pelo
--     gatilho, sem chave do fluxo novo, gravada há no máximo 15 minutos). Nos
--     demais casos, erro sem gravar nada. Revisão 5: a prova exige também a
--     substituição lançada pelo MESMO usuário que chama, do mesmo EPI ou do
--     mesmo CA, e ser a ÚNICA movimentação ligada à entrega.
--  4d. Nova função baixar_epis_desligamento(funcionario, data, itens):
--     baixa por desligamento numa transação só, com a entrega travada, o
--     saldo conferido no banco e cada gravação verificada. Revisão 5: trava
--     TODAS as entregas (em ordem de id) antes da primeira gravação; assim
--     nunca segura o estoque do contrato esperando outra entrega (impasse). SECURITY INVOKER:
--     as permissões (RLS) são as mesmas da gravação direta que a tela fazia.
--  4e. estornar_devolucao_epi (já existe; mesma assinatura, mesmo retorno e
--     mesmas permissões — CREATE OR REPLACE). Revisão 5:
--       * os três últimos parâmetros (_status_restaurado, _observacao_origem,
--         _novo_estoque) vêm da tela e são IGNORADOS: chamada direta com valores
--         forjados não muda situação, observação nem estoque;
--       * permissão pela empresa da entrega (ou do trabalhador) e também pela
--         empresa gravada na devolução: super admin, árvore da empresa ou
--         principal daquela empresa ou da matriz dela;
--       * trava a entrega e a devolução; confere devolução × entrega ×
--         trabalhador × EPI (pelo vínculo gravado; devolução antiga, pela
--         trilha gravada nela ou pela entrega mais recente até a devolução);
--       * recalcula o saldo com todas as movimentações ligadas e só reabre a
--         entrega se sobrar EPI com o trabalhador; entrega encerrada depois
--         por outra movimentação (substituição, perda, dano) não é reaberta;
--       * mantém a observação da entrega e acrescenta a nota do estorno (o
--         texto da devolução fica na linha da devolução, que é apagada);
--       * estoque: só o que a devolução movimentou. Estoque de contrato: o
--         gatilho do DELETE tira o que a devolução somou. Estoque da empresa:
--         nada (a devolução nunca somou nele).
--  5. Nova função registrar_movimentacao_epi(...). SECURITY INVOKER: roda com
--     as permissões de quem chama, então as políticas RLS de entregas, epis,
--     funcionarios, contratos e contrato_epis continuam decidindo quem pode o
--     quê. Por cima da RLS ela confere o vínculo entre empresa ativa,
--     trabalhador e estoque, a imagem da assinatura e a quantidade disponível.
--
-- Não muda: políticas RLS, GRANT de tabela, permissão de função existente,
-- nenhum dado. As funções novas recebem EXECUTE só para authenticated e
-- service_role (mesmo padrão das funções de entrega existentes, sem anon).
--
-- Gatilho auto_substituicao_epi (revisão 4): quando encerra a entrega
-- anterior, grava na linha nova de substituição o vínculo com ela
-- (entrega_origem_id). É isso que permite provar depois que se trata da
-- mesma substituição (item 4c).
--
-- Desfazer: supabase/pendentes/MOVIMENTACAO_EPI_ROLLBACK.sql
-- =============================================================================

BEGIN;

-- 1. Trava: o banco precisa estar exatamente como na leitura de 10/12/2026.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'entregas'
              AND column_name IN ('entrega_origem_id', 'chave_movimentacao')) THEN
    RAISE EXCEPTION 'entregas já tem as colunas novas. Nada foi alterado.';
  END IF;
  IF to_regprocedure('public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text)') IS NOT NULL
  OR to_regprocedure('public.empresas_do_mesmo_grupo(uuid,uuid)') IS NOT NULL
  OR to_regprocedure('public.quantidade_baixada_da_entrega(uuid)') IS NOT NULL
  OR to_regprocedure('public.travar_estoque_da_movimentacao(uuid,uuid)') IS NOT NULL
  OR to_regprocedure('public.baixar_epis_desligamento(uuid,date,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'Alguma função nova já existe. Nada foi alterado.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.sync_contrato_stock_on_entrega()'::regprocedure)
       IS DISTINCT FROM 'a947ee2602aaa0f658dd3d849fad385f' THEN
    RAISE EXCEPTION 'sync_contrato_stock_on_entrega mudou desde a leitura. Nada foi alterado.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.reverse_contrato_stock_on_entrega_delete()'::regprocedure)
       IS DISTINCT FROM '155f9c4944afd8ea38102653530bd979' THEN
    RAISE EXCEPTION 'reverse_contrato_stock_on_entrega_delete mudou desde a leitura. Nada foi alterado.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.auto_substituicao_epi()'::regprocedure)
       IS DISTINCT FROM '207a76d5c0baa433a29c0fd6fa809442' THEN
    RAISE EXCEPTION 'auto_substituicao_epi mudou desde a leitura. Nada foi alterado.';
  END IF;
  -- Texto da migration 20261103120000 do repositório (não conferido contra
  -- produção nesta revisão: SQL em produção não foi autorizado). Se produção
  -- estiver diferente, a etapa para aqui sem mudar nada.
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.devolver_entrega_epi(uuid,integer,date,text,uuid)'::regprocedure)
       IS DISTINCT FROM '5cd4ca709639c4479f667f558ff552a7' THEN
    RAISE EXCEPTION 'devolver_entrega_epi está diferente do texto revisado. Nada foi alterado.';
  END IF;
  -- Idem para substituir_entrega_epi (mesma migration do repositório).
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.substituir_entrega_epi(uuid,date,text,uuid)'::regprocedure)
       IS DISTINCT FROM '316e2fbef5f81e80678027bb485c9450' THEN
    RAISE EXCEPTION 'substituir_entrega_epi está diferente do texto revisado. Nada foi alterado.';
  END IF;
  -- Revisão 5: texto de PRODUÇÃO de estornar_devolucao_epi, lido em
  -- 10/12/2026 (supabase/tests/resultados/2026-12-10_funcoes_estorno_permissao_producao.txt).
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.estornar_devolucao_epi(uuid,uuid,text,text,integer)'::regprocedure)
       IS DISTINCT FROM '8ae34ff7880c36c0eaae2be0f5478a15' THEN
    RAISE EXCEPTION 'estornar_devolucao_epi está diferente do texto lido em produção. Nada foi alterado.';
  END IF;
  -- Retratos para a conferência final: políticas, GRANTs de tabela,
  -- permissões das funções que já existem e os dados que a etapa não pode tocar.
  PERFORM set_config('mov.politicas', (SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
      array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage')), true);
  PERFORM set_config('mov.grants', (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
      ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')), true);
  PERFORM set_config('mov.acl_funcoes', (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text, ''), E'\n'
      ORDER BY p.oid::regprocedure::text)) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace), true);
  PERFORM set_config('mov.dados', md5(
      coalesce((SELECT string_agg(id::text||'|'||tipo::text||'|'||status::text||'|'||quantidade, ',' ORDER BY id) FROM public.entregas), '') || '#' ||
      coalesce((SELECT string_agg(id::text||'|'||estoque, ',' ORDER BY id) FROM public.epis), '') || '#' ||
      coalesce((SELECT string_agg(id::text||'|'||coalesce(estoque::text, '-'), ',' ORDER BY id) FROM public.contrato_epis), '')), true);
END $$;

-- 2. Colunas novas (nulas: nenhuma linha existente muda de valor).
ALTER TABLE public.entregas
  ADD COLUMN entrega_origem_id uuid REFERENCES public.entregas(id) ON DELETE SET NULL,
  ADD COLUMN chave_movimentacao uuid;
CREATE UNIQUE INDEX entregas_chave_movimentacao_key ON public.entregas (chave_movimentacao)
  WHERE chave_movimentacao IS NOT NULL;
CREATE INDEX entregas_entrega_origem_id_idx ON public.entregas (entrega_origem_id)
  WHERE entrega_origem_id IS NOT NULL;
COMMENT ON COLUMN public.entregas.entrega_origem_id IS
  'Entrega anterior a que esta substituição, perda ou dano se refere.';
COMMENT ON COLUMN public.entregas.chave_movimentacao IS
  'Identificador da movimentação gerado no aparelho; impede gravar o mesmo envio duas vezes.';

-- 3. Gatilhos de estoque de contrato: perda/dano do fluxo novo não mexem no estoque.
CREATE OR REPLACE FUNCTION public.sync_contrato_stock_on_entrega()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _target RECORD;
  _current_stock integer;
  _next_stock integer;
  _is_outgoing boolean;
  _is_return boolean;
  _tipo_mov text;
  _motivo text;
  _label text;
BEGIN
  -- Perda/dano ligados a uma entrega anterior (fluxo de movimentação) são
  -- ocorrência do EPI que já estava com o trabalhador: o estoque não muda.
  IF NEW.tipo IN ('perda', 'dano') AND NEW.entrega_origem_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  _is_outgoing := NEW.tipo IN ('entrega', 'troca', 'substituicao', 'perda', 'dano');
  _is_return := NEW.tipo = 'devolucao';

  IF NOT _is_outgoing AND NOT _is_return THEN
    RETURN NEW;
  END IF;

  SELECT * INTO _target
  FROM public.resolve_contrato_target_for_entrega(NEW.funcionario_id, NEW.empresa_id, NEW.epi_id)
  LIMIT 1;

  IF _target.contrato_epi_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT estoque INTO _current_stock
  FROM public.contrato_epis
  WHERE id = _target.contrato_epi_id
  FOR UPDATE;

  IF _is_return THEN
    _next_stock := COALESCE(_current_stock, 0) + NEW.quantidade;
    _tipo_mov := 'entrada';
  ELSE
    _next_stock := GREATEST(COALESCE(_current_stock, 0) - NEW.quantidade, 0);
    _tipo_mov := 'saida';
  END IF;

  UPDATE public.contrato_epis
  SET estoque = _next_stock,
      updated_at = now()
  WHERE id = _target.contrato_epi_id;

  _label := CASE NEW.tipo::text
    WHEN 'entrega' THEN 'Entrega'
    WHEN 'troca' THEN 'Troca'
    WHEN 'substituicao' THEN 'Substituição'
    WHEN 'devolucao' THEN 'Devolução'
    WHEN 'perda' THEN 'Perda'
    WHEN 'dano' THEN 'Dano'
    ELSE NEW.tipo::text
  END;

  _motivo := _label || ' via módulo de entregas';
  IF NEW.observacao IS NOT NULL AND NEW.observacao <> '' THEN
    _motivo := _motivo || ' — ' || NEW.observacao;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.contrato_epis_movimentacoes m
    WHERE m.contrato_epi_id = _target.contrato_epi_id
      AND m.tipo = _tipo_mov
      AND m.quantidade = NEW.quantidade
      AND m.created_by IS NOT DISTINCT FROM NEW.created_by
      AND m.epi_id = _target.resolved_epi_id
      AND m.motivo = _motivo
      AND abs(extract(epoch from (m.created_at - NEW.created_at))) < 2
  ) THEN
    INSERT INTO public.contrato_epis_movimentacoes (
      contrato_epi_id, contrato_id, epi_id, empresa_id,
      tipo, quantidade, motivo, created_by
    ) VALUES (
      _target.contrato_epi_id,
      _target.contrato_id,
      _target.resolved_epi_id,
      _target.resolved_empresa_id,
      _tipo_mov,
      NEW.quantidade,
      _motivo,
      NEW.created_by
    );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_contrato_stock_on_entrega_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _contrato_id uuid;
  _func_empresa_id uuid;
  _contrato_epi_id uuid;
  _current_stock integer;
  _is_outgoing boolean;
  _is_return boolean;
  _mov_id uuid;
  _linhas integer;
  _tipo_mov text;
  _motivo text;
  _achados integer;
  _mov_motivo text;
  _mov_criado timestamptz;
BEGIN
  -- Perda/dano do fluxo de movimentação não mexeram no estoque ao entrar;
  -- por isso também não mexem ao sair.
  IF OLD.tipo IN ('perda', 'dano') AND OLD.entrega_origem_id IS NOT NULL THEN
    RETURN OLD;
  END IF;

  _is_outgoing := OLD.tipo IN ('entrega', 'troca', 'substituicao', 'perda', 'dano');
  _is_return := OLD.tipo = 'devolucao';

  IF NOT _is_outgoing AND NOT _is_return THEN
    RETURN OLD;
  END IF;

  SELECT contrato_id, empresa_id INTO _contrato_id, _func_empresa_id
  FROM funcionarios WHERE id = OLD.funcionario_id;

  IF _contrato_id IS NULL THEN
    RETURN OLD;
  END IF;

  -- (revisão 6) Trava a linha do estoque do contrato ANTES de ler o saldo.
  -- Sem a trava, duas gravações podiam ler o mesmo saldo e a segunda
  -- sobrescrevia a primeira (atualização perdida). PERFORM trava TODAS as
  -- linhas daquele contrato e EPI e conta quantas são.
  PERFORM 1
    FROM contrato_epis
   WHERE contrato_id = _contrato_id AND epi_id = OLD.epi_id
   FOR UPDATE;
  GET DIAGNOSTICS _linhas = ROW_COUNT;

  IF _linhas = 0 THEN
    RETURN OLD;
  END IF;
  -- (revisão 6) Mais de uma linha de estoque para o mesmo contrato e EPI: não
  -- dá para saber qual corrigir. Recusa em vez de escolher uma qualquer.
  IF _linhas > 1 THEN
    RAISE EXCEPTION 'Há % estoques do mesmo EPI neste contrato; não dá para saber qual corrigir. Nada foi gravado.', _linhas;
  END IF;

  -- Lido DEPOIS da trava: já inclui o que outra gravação acabou de gravar.
  SELECT id, estoque INTO _contrato_epi_id, _current_stock
  FROM contrato_epis
  WHERE contrato_id = _contrato_id AND epi_id = OLD.epi_id;

  IF _is_outgoing THEN
    UPDATE contrato_epis SET estoque = _current_stock + OLD.quantidade WHERE id = _contrato_epi_id;
  ELSE
    UPDATE contrato_epis SET estoque = GREATEST(_current_stock - OLD.quantidade, 0) WHERE id = _contrato_epi_id;
  END IF;

  -- (revisão 6/7) Apaga do histórico do contrato o registro que ESTA linha
  -- gerou, e só ele. Antes apagava o mais RECENTE de mesma quantidade, que
  -- podia ser de outra movimentação.
  --
  -- Correspondência: mesmo estoque, EPI, quantidade, sentido (saída para
  -- entrega/substituição, entrada para devolução), autor e gravado junto
  -- (a mesma janela de 2 segundos que o gatilho de inclusão usa).
  --   * nenhum registro → nada é apagado do histórico (linha antiga, gravada
  --     antes do histórico existir, ou cujo registro já foi apagado junto com
  --     outra linha que o dividia — ver abaixo);
  --   * mais de um → desempata pelo motivo que o gatilho de inclusão grava
  --     ("<Tipo> via módulo de entregas — <observação>"); se ainda não for
  --     exatamente um, RECUSA: não dá para saber qual apagar;
  --   * exatamente um → apaga essa linha do histórico, a não ser que ela
  --     também registre OUTRA linha de entregas que continua gravada (o
  --     gatilho de inclusão junta num registro só as linhas iguais gravadas
  --     juntas — por exemplo, duas devoluções iguais da baixa por
  --     desligamento). Nesse caso o registro fica e sai com a última delas.
  _tipo_mov := CASE WHEN _is_outgoing THEN 'saida' ELSE 'entrada' END;

  SELECT count(*), (array_agg(id))[1] INTO _achados, _mov_id
  FROM contrato_epis_movimentacoes
  WHERE contrato_epi_id = _contrato_epi_id
    AND epi_id = OLD.epi_id
    AND quantidade = OLD.quantidade
    AND tipo = _tipo_mov
    AND created_by IS NOT DISTINCT FROM OLD.created_by
    AND abs(extract(epoch FROM (created_at - OLD.created_at))) < 2;

  IF _achados > 1 THEN
    _motivo := CASE OLD.tipo::text
                 WHEN 'entrega' THEN 'Entrega'
                 WHEN 'troca' THEN 'Troca'
                 WHEN 'substituicao' THEN 'Substituição'
                 WHEN 'devolucao' THEN 'Devolução'
                 WHEN 'perda' THEN 'Perda'
                 WHEN 'dano' THEN 'Dano'
                 ELSE OLD.tipo::text
               END || ' via módulo de entregas'
               || CASE WHEN OLD.observacao IS NOT NULL AND OLD.observacao <> ''
                       THEN ' — ' || OLD.observacao ELSE '' END;

    SELECT count(*), (array_agg(id))[1] INTO _achados, _mov_id
    FROM contrato_epis_movimentacoes
    WHERE contrato_epi_id = _contrato_epi_id
      AND epi_id = OLD.epi_id
      AND quantidade = OLD.quantidade
      AND tipo = _tipo_mov
      AND created_by IS NOT DISTINCT FROM OLD.created_by
      AND abs(extract(epoch FROM (created_at - OLD.created_at))) < 2
      AND motivo = _motivo;

    IF _achados <> 1 THEN
      RAISE EXCEPTION 'Há registros parecidos no histórico do estoque do contrato e não dá para saber qual é desta movimentação. Nada foi gravado.';
    END IF;
  END IF;

  IF _achados = 1 THEN
    SELECT motivo, created_at INTO _mov_motivo, _mov_criado
    FROM contrato_epis_movimentacoes WHERE id = _mov_id;

    -- Outra linha de entregas, ainda gravada, que o gatilho de inclusão juntou
    -- neste mesmo registro (mesmas condições que ele usa para juntar).
    IF NOT EXISTS (
      SELECT 1
      FROM entregas e
      JOIN funcionarios f ON f.id = e.funcionario_id
      WHERE e.id <> OLD.id
        AND f.contrato_id = _contrato_id
        AND e.epi_id = OLD.epi_id
        AND e.tipo = OLD.tipo
        AND NOT (e.tipo IN ('perda', 'dano') AND e.entrega_origem_id IS NOT NULL)
        AND e.quantidade = OLD.quantidade
        AND e.created_by IS NOT DISTINCT FROM OLD.created_by
        AND abs(extract(epoch FROM (_mov_criado - e.created_at))) < 2
        AND CASE e.tipo::text
              WHEN 'entrega' THEN 'Entrega'
              WHEN 'troca' THEN 'Troca'
              WHEN 'substituicao' THEN 'Substituição'
              WHEN 'devolucao' THEN 'Devolução'
              WHEN 'perda' THEN 'Perda'
              WHEN 'dano' THEN 'Dano'
              ELSE e.tipo::text
            END || ' via módulo de entregas'
            || CASE WHEN e.observacao IS NOT NULL AND e.observacao <> ''
                    THEN ' — ' || e.observacao ELSE '' END
            = _mov_motivo
    ) THEN
      DELETE FROM contrato_epis_movimentacoes WHERE id = _mov_id;
    END IF;
  END IF;

  RETURN OLD;
END;
$function$;

-- 4. Gatilho de substituição: encerra no máximo UMA entrega, e só quando
--    ninguém informou qual.
CREATE OR REPLACE FUNCTION public.auto_substituicao_epi()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ca TEXT;
  v_alvo uuid;
BEGIN
  -- Antes, toda substituição marcava como 'substituido' TODAS as entregas
  -- ativas do trabalhador com o mesmo CA, inclusive as que o técnico não
  -- escolheu. Agora encerra no máximo uma, e só quando ninguém disse qual:
  --   * fluxo novo (chave_movimentacao preenchida): quem encerra é
  --     registrar_movimentacao_epi, pela entrega_origem_id e pela quantidade;
  --   * tela antiga com a anterior informada (entrega_origem_id preenchida):
  --     quem encerra é substituir_entrega_epi, chamada logo em seguida;
  --   * tela antiga sem a anterior informada (sem internet, descarte
  --     desmarcado, aplicativo antigo): encerra a entrega ativa mais recente
  --     do mesmo EPI (a mesma que a tela antiga escolhe: a primeira da lista,
  --     que vem da mais nova para a mais velha) ou, se não houver, a mais
  --     recente de outro cadastro com o mesmo CA.
  -- Revisão 4: a linha nova (esta substituição) passa a apontar a entrega que
  -- ela encerrou (entrega_origem_id). É a prova, para substituir_entrega_epi,
  -- de que a tela antiga está pedindo a MESMA substituição.
  -- Registros antigos não são tocados.
  IF NEW.tipo = 'substituicao'
     AND NEW.chave_movimentacao IS NULL
     AND NEW.entrega_origem_id IS NULL THEN
    SELECT ca INTO v_ca FROM public.epis WHERE id = NEW.epi_id;

    IF v_ca IS NOT NULL THEN
      SELECT e.id INTO v_alvo
        FROM public.entregas e
       WHERE e.funcionario_id = NEW.funcionario_id
         AND e.status = 'ativo'
         AND e.id <> NEW.id
         AND e.tipo <> 'devolucao'
         AND e.epi_id IN (SELECT id FROM public.epis WHERE ca = v_ca)
       ORDER BY (e.epi_id = NEW.epi_id) DESC, e.created_at DESC, e.id DESC
       LIMIT 1
       FOR UPDATE;

      IF v_alvo IS NOT NULL THEN
        UPDATE public.entregas SET status = 'substituido' WHERE id = v_alvo;
        UPDATE public.entregas SET entrega_origem_id = v_alvo WHERE id = NEW.id;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

-- 5. Funções de apoio. Leem sem a RLS para dar a mesma conta a qualquer
--    usuário; por isso só respondem dentro de registrar_movimentacao_epi ou
--    baixar_epis_desligamento, que ligam o marcador da transação
--    'episafety.movimentacao_epi' e o desligam antes de terminar. Chamada
--    direta (API ou SQL) é recusada.
CREATE FUNCTION public.empresas_do_mesmo_grupo(_a uuid, _b uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(current_setting('episafety.movimentacao_epi', true), '') <> 'em_andamento' THEN
    RAISE EXCEPTION 'Função interna da movimentação de EPI: use registrar_movimentacao_epi.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Verdadeiro quando as duas empresas existem e têm a mesma matriz (a
  -- própria matriz conta como raiz dela mesma). É a mesma árvore que o
  -- aplicativo usa como escopo da empresa ativa (matriz + filiais).
  RETURN EXISTS (
    SELECT 1
      FROM public.empresa_config a
      JOIN public.empresa_config b
        ON coalesce(b.empresa_pai_id, b.id) = coalesce(a.empresa_pai_id, a.id)
     WHERE a.id = _a AND b.id = _b
  );
END;
$function$;

CREATE FUNCTION public.quantidade_baixada_da_entrega(_entrega_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(current_setting('episafety.movimentacao_epi', true), '') <> 'em_andamento' THEN
    RAISE EXCEPTION 'Função interna da movimentação de EPI: use registrar_movimentacao_epi.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Quanto de uma entrega já saiu da posse do trabalhador por substituição,
  -- perda, dano ou devolução (parcial) ligados a ela.
  RETURN (SELECT coalesce(sum(e.quantidade), 0)::integer
            FROM public.entregas e
           WHERE e.entrega_origem_id = _entrega_id
             AND e.tipo IN ('substituicao', 'perda', 'dano', 'devolucao'));
END;
$function$;

-- Trava a linha do estoque que a movimentação vai baixar e devolve o saldo
-- já atualizado. FOR UPDATE de verdade: a gravação antiga (gatilhos de
-- estoque, que atualizam a mesma linha) espera esta transação terminar, e
-- esta espera a gravação antiga que chegou antes. Fica numa função de apoio
-- porque quem lança nem sempre tem permissão de UPDATE na tabela de estoque
-- (a RLS de FOR UPDATE exige isso); o acesso de leitura é conferido antes,
-- pela RLS, em registrar_movimentacao_epi.
CREATE FUNCTION public.travar_estoque_da_movimentacao(_contrato_epi_id uuid, _epi_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _estoque integer;
BEGIN
  IF coalesce(current_setting('episafety.movimentacao_epi', true), '') <> 'em_andamento' THEN
    RAISE EXCEPTION 'Função interna da movimentação de EPI: use registrar_movimentacao_epi.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF _contrato_epi_id IS NOT NULL THEN
    SELECT c.estoque INTO _estoque FROM public.contrato_epis c WHERE c.id = _contrato_epi_id FOR UPDATE;
  ELSE
    SELECT e.estoque INTO _estoque FROM public.epis e WHERE e.id = _epi_id FOR UPDATE;
  END IF;
  RETURN _estoque;
END;
$function$;

-- 5b. Devolução: só o saldo da entrega pode voltar; parcial mantém a entrega.
--     Mesmo nome, mesmos parâmetros, mesmo retorno: CREATE OR REPLACE mantém
--     as permissões que a função já tem. Muda só o que está marcado (novo).
CREATE OR REPLACE FUNCTION public.devolver_entrega_epi(
  _entrega_id uuid,
  _quantidade integer,
  _data date,
  _observacao text,
  _empresa_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _entrega public.entregas;
  _empresa_alvo uuid;
  _devolucao_id uuid;
  _baixado integer;
  _disponivel integer;
  _obs text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  -- (novo) FOR UPDATE: a devolução e uma substituição, perda, dano ou outra
  -- devolução sobre a mesma entrega esperam uma pela outra. A segunda já
  -- enxerga o que a primeira gravou.
  SELECT * INTO _entrega FROM public.entregas WHERE id = _entrega_id FOR UPDATE;
  IF _entrega.id IS NULL THEN
    RAISE EXCEPTION 'Entrega não encontrada';
  END IF;

  -- Empresa da entrega: a gravada nela ou, se vazia, a do trabalhador. O
  -- parâmetro _empresa_id (que vem do navegador) não decide permissão.
  _empresa_alvo := coalesce(_entrega.empresa_id,
                            (SELECT f.empresa_id FROM public.funcionarios f WHERE f.id = _entrega.funcionario_id));
  -- A função é SECURITY DEFINER, então ela ignora RLS: a permissão tem
  -- de ser conferida aqui. (novo) "Principal" só vale na empresa em que ele
  -- é principal e nas filiais dela; antes valia para qualquer empresa.
  IF NOT (public.is_super_admin(auth.uid())
          OR (_empresa_alvo IS NOT NULL AND (
                public.is_in_user_company_tree(auth.uid(), _empresa_alvo)
             OR EXISTS (SELECT 1
                          FROM public.usuarios_liberados ul
                          JOIN auth.users u ON u.email = ul.email
                         WHERE u.id = auth.uid()
                           AND ul.is_principal = true
                           AND coalesce(ul.ativo, true)
                           AND ul.empresa_id IS NOT NULL
                           AND (ul.empresa_id = _empresa_alvo
                                OR ul.empresa_id = (SELECT ec.empresa_pai_id FROM public.empresa_config ec
                                                     WHERE ec.id = _empresa_alvo)))))) THEN
    RAISE EXCEPTION 'Sem permissão para devolver EPI desta empresa';
  END IF;

  -- Devolver duas vezes a mesma entrega creditava o EPI duas vezes no
  -- estoque. Dava para fazer sem querer, com a tela aberta em duas abas
  -- ou com dois toques no botão em conexão ruim.
  IF _entrega.status = 'devolvido' THEN
    RAISE EXCEPTION 'Esta entrega já foi devolvida';
  END IF;

  -- (novo) Só volta o que ainda está com o trabalhador. Entrega encerrada por
  -- substituição, perda ou dano não tem o que devolver.
  IF _entrega.status <> 'ativo' THEN
    RAISE EXCEPTION 'Este EPI não está mais com o trabalhador (situação: %).', _entrega.status;
  END IF;

  IF _quantidade IS NULL OR _quantidade < 0 THEN
    RAISE EXCEPTION 'Quantidade de devolução não pode ser negativa';
  END IF;

  -- (novo) Saldo = o que foi entregue menos o que já saiu por substituição,
  -- perda, dano ou devolução parcial ligados a esta entrega.
  SELECT coalesce(sum(e.quantidade), 0)::integer INTO _baixado
    FROM public.entregas e
   WHERE e.entrega_origem_id = _entrega.id
     AND e.tipo IN ('substituicao', 'perda', 'dano', 'devolucao');
  _disponivel := greatest(_entrega.quantidade - _baixado, 0);
  IF _quantidade > _disponivel THEN
    RAISE EXCEPTION 'O trabalhador tem % unidade(s) desta entrega ainda com ele; não dá para devolver %.',
      _disponivel, _quantidade;
  END IF;

  -- (novo) A observação diz o que aconteceu, para a trilha não depender da tela:
  --   quantidade 0      = descarte do saldo inteiro (nada volta ao estoque);
  --   menos que o saldo = devolução parcial (a entrega continua com o resto);
  --   o saldo inteiro   = devolução que encerra a entrega (texto como antes).
  _obs := nullif(btrim(coalesce(_observacao, '')), '');
  IF _quantidade = 0 THEN
    IF position('[DESCARTE' IN coalesce(_obs, '')) = 0 THEN
      _obs := concat_ws(' • ', _obs, '[DESCARTE/AVARIA - não retornado ao estoque]');
    END IF;
    _obs := concat_ws(' • ', _obs, format('Descarte do saldo: %s un. (nenhuma volta ao estoque)', _disponivel));
  ELSIF _quantidade < _disponivel THEN
    _obs := concat_ws(' • ', _obs, format('Devolução parcial: %s de %s un.; continuam com o trabalhador: %s',
                                          _quantidade, _disponivel, _disponivel - _quantidade));
  END IF;

  -- funcionario_id e epi_id saem da entrega, não do que o navegador
  -- mandou. (novo) A devolução fica ligada à entrega (entrega_origem_id).
  INSERT INTO public.entregas (
    funcionario_id, epi_id, quantidade, data, tipo, status,
    observacao, empresa_id, created_by, entrega_origem_id
  ) VALUES (
    _entrega.funcionario_id, _entrega.epi_id, _quantidade, _data,
    'devolucao'::public.tipo_entrega, 'devolvido'::public.status_entrega,
    _obs, _empresa_alvo, auth.uid(), _entrega.id
  )
  RETURNING id INTO _devolucao_id;

  -- (novo) Só encerra quando nada mais fica com o trabalhador: devolução do
  -- saldo inteiro ou descarte. Devolução parcial deixa a entrega ativa.
  IF _quantidade = 0 OR _quantidade = _disponivel THEN
    UPDATE public.entregas SET status = 'devolvido'::public.status_entrega WHERE id = _entrega_id;
  END IF;

  RETURN _devolucao_id;
END;
$function$;

-- 5c. Substituição da tela antiga. Mesmo nome, parâmetros e retorno
--     (CREATE OR REPLACE mantém as permissões). Muda o que está marcado (novo).
CREATE OR REPLACE FUNCTION public.substituir_entrega_epi(
  _entrega_antiga_id uuid,
  _data date,
  _observacao text,
  _empresa_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _antiga public.entregas;
  _empresa_alvo uuid;
  _descarte_id uuid;
  _descarte_por uuid;
  _sub public.entregas;
  _ligadas integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  -- (novo) FOR UPDATE: espera o gatilho de substituição (que trava a mesma
  -- linha) e qualquer outra movimentação sobre esta entrega.
  SELECT * INTO _antiga FROM public.entregas WHERE id = _entrega_antiga_id FOR UPDATE;
  IF _antiga.id IS NULL THEN
    RAISE EXCEPTION 'Entrega anterior não encontrada';
  END IF;

  -- Empresa da entrega: a gravada nela ou, se vazia, a do trabalhador. O
  -- parâmetro _empresa_id (que vem do navegador) não decide permissão.
  _empresa_alvo := coalesce(_antiga.empresa_id,
                            (SELECT f.empresa_id FROM public.funcionarios f WHERE f.id = _antiga.funcionario_id));
  -- A função é SECURITY DEFINER, então ela ignora RLS: a permissão tem
  -- de ser conferida aqui. (novo) "Principal" só vale na empresa em que ele
  -- é principal e nas filiais dela; antes valia para qualquer empresa.
  IF NOT (public.is_super_admin(auth.uid())
          OR (_empresa_alvo IS NOT NULL AND (
                public.is_in_user_company_tree(auth.uid(), _empresa_alvo)
             OR EXISTS (SELECT 1
                          FROM public.usuarios_liberados ul
                          JOIN auth.users u ON u.email = ul.email
                         WHERE u.id = auth.uid()
                           AND ul.is_principal = true
                           AND coalesce(ul.ativo, true)
                           AND ul.empresa_id IS NOT NULL
                           AND (ul.empresa_id = _empresa_alvo
                                OR ul.empresa_id = (SELECT ec.empresa_pai_id FROM public.empresa_config ec
                                                     WHERE ec.id = _empresa_alvo)))))) THEN
    RAISE EXCEPTION 'Sem permissão para substituir EPI desta empresa';
  END IF;

  IF _antiga.status = 'ativo' THEN
    IF _antiga.tipo = 'devolucao' THEN
      RAISE EXCEPTION 'Devolução não pode ser substituída';
    END IF;

    INSERT INTO public.entregas (
      funcionario_id, epi_id, quantidade, data, tipo, status,
      observacao, empresa_id, created_by, entrega_origem_id
    ) VALUES (
      _antiga.funcionario_id, _antiga.epi_id, 0, _data,
      'devolucao'::public.tipo_entrega, 'devolvido'::public.status_entrega,
      _observacao, _empresa_alvo, auth.uid(), _antiga.id
    )
    RETURNING id INTO _descarte_id;

    UPDATE public.entregas
       SET status = 'substituido'::public.status_entrega
     WHERE id = _entrega_antiga_id;

    RETURN _descarte_id;
  END IF;

  -- (novo) A tela antiga grava a substituição nova ANTES de chamar esta
  -- função, e o gatilho já encerrou esta entrega. Só é a MESMA substituição
  -- quando o banco prova TUDO isto (revisão 5):
  --   * a substituição está ligada a ESTA entrega (entrega_origem_id) e é a
  --     ÚNICA movimentação (substituição, perda ou dano) ligada a ela;
  --   * é do mesmo trabalhador, do mesmo EPI ou do mesmo CA;
  --   * foi lançada pelo MESMO usuário que chama agora (created_by);
  --   * não tem chave do fluxo novo e foi gravada há no máximo 15 minutos;
  --   * nenhuma devolução com peças foi ligada a esta entrega.
  -- Provado:
  --   * descarte desta substituição já registrado pelo mesmo usuário ->
  --     devolve o mesmo, sem gravar nada (pedido repetido);
  --   * ainda não registrado -> registra UMA vez o descarte que a tela pediu,
  --     ligado a esta entrega (é a segunda metade da mesma operação).
  -- Sem prova: erro, nada gravado.
  IF _antiga.status = 'substituido' THEN
    SELECT count(*) INTO _ligadas
      FROM public.entregas l
     WHERE l.entrega_origem_id = _antiga.id
       AND l.tipo IN ('substituicao', 'perda', 'dano');
    SELECT * INTO _sub
      FROM public.entregas s
     WHERE s.entrega_origem_id = _antiga.id
       AND s.tipo = 'substituicao'
     LIMIT 1;

    IF _ligadas = 1
       AND _sub.id IS NOT NULL
       AND _sub.chave_movimentacao IS NULL
       AND _sub.funcionario_id = _antiga.funcionario_id
       AND _sub.created_by = auth.uid()
       AND _sub.created_at >= now() - interval '15 minutes'
       AND (_sub.epi_id = _antiga.epi_id
            OR EXISTS (SELECT 1 FROM public.epis a JOIN public.epis b ON b.ca = a.ca
                        WHERE a.id = _sub.epi_id AND b.id = _antiga.epi_id AND a.ca IS NOT NULL))
       AND NOT EXISTS (SELECT 1 FROM public.entregas d
                        WHERE d.entrega_origem_id = _antiga.id AND d.tipo = 'devolucao' AND d.quantidade > 0) THEN
      SELECT d.id, d.created_by INTO _descarte_id, _descarte_por
        FROM public.entregas d
       WHERE d.entrega_origem_id = _antiga.id
         AND d.tipo = 'devolucao'
         AND d.quantidade = 0
       ORDER BY d.created_at, d.id
       LIMIT 1;
      IF _descarte_id IS NOT NULL THEN
        IF _descarte_por IS DISTINCT FROM auth.uid() THEN
          RAISE EXCEPTION 'O descarte desta substituição foi registrado por outro usuário. Nada foi gravado.';
        END IF;
        RETURN _descarte_id;
      END IF;

      INSERT INTO public.entregas (
        funcionario_id, epi_id, quantidade, data, tipo, status,
        observacao, empresa_id, created_by, entrega_origem_id
      ) VALUES (
        _antiga.funcionario_id, _antiga.epi_id, 0, _data,
        'devolucao'::public.tipo_entrega, 'devolvido'::public.status_entrega,
        _observacao, _empresa_alvo, auth.uid(), _antiga.id
      )
      RETURNING id INTO _descarte_id;
      RETURN _descarte_id;
    END IF;
  END IF;

  RAISE EXCEPTION 'Só entrega ativa pode ser substituída (situação atual: %). Nada foi gravado.', _antiga.status;
END;
$function$;

-- 5d. Baixa por desligamento numa transação só. SECURITY INVOKER: a RLS de
--     quem chama decide, exatamente como na gravação direta que a tela fazia.
--     _itens: [{"entrega_id": "...", "acao": "retorno" | "descarte" | "nao_devolvido"}]
--       retorno       -> devolução do SALDO (ligada à entrega) e entrega encerrada;
--       descarte      -> entrega "danificado" (nada volta ao estoque);
--       nao_devolvido -> entrega "perdido".
--     Qualquer recusa desfaz a baixa inteira.
CREATE FUNCTION public.baixar_epis_desligamento(
  _funcionario_id uuid,
  _data date,
  _itens jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
DECLARE
  _item record;
  _entrega public.entregas;
  _baixado integer;
  _saldo integer;
  _dev uuid;
  _linhas integer;
  _resultado jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;
  IF _funcionario_id IS NULL OR _data IS NULL THEN
    RAISE EXCEPTION 'Informe o trabalhador e a data do desligamento.';
  END IF;
  IF _itens IS NULL OR jsonb_typeof(_itens) <> 'array' OR jsonb_array_length(_itens) = 0 THEN
    RAISE EXCEPTION 'Nenhum EPI informado para a baixa.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_itens) i
              WHERE jsonb_typeof(i) <> 'object'
                 OR coalesce(i->>'acao', '') NOT IN ('retorno', 'descarte', 'nao_devolvido')
                 OR coalesce(i->>'entrega_id', '') !~ '^[0-9a-fA-F-]{36}$') THEN
    RAISE EXCEPTION 'Item da baixa inválido (entrega ou ação).';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(_itens))
     <> (SELECT count(DISTINCT i->>'entrega_id') FROM jsonb_array_elements(_itens) i) THEN
    RAISE EXCEPTION 'A mesma entrega aparece duas vezes na baixa.';
  END IF;

  PERFORM set_config('episafety.movimentacao_epi', 'em_andamento', true);

  -- 1ª volta (revisão 5): trava e confere TODAS as entregas, em ordem de id,
  -- antes de gravar qualquer coisa. Duas baixas ao mesmo tempo travam na
  -- mesma ordem; e a baixa nunca segura o estoque do contrato (travado pelo
  -- gatilho da devolução) enquanto espera outra entrega — sem impasse com
  -- devolução, substituição, perda ou estorno, que travam a entrega antes do
  -- estoque do contrato.
  FOR _item IN
    SELECT (i->>'entrega_id')::uuid AS entrega_id
      FROM jsonb_array_elements(_itens) i
     ORDER BY 1
  LOOP
    SELECT * INTO _entrega FROM public.entregas WHERE id = _item.entrega_id FOR UPDATE;
    IF _entrega.id IS NULL THEN
      RAISE EXCEPTION 'Entrega % não encontrada ou sem permissão. Nada foi gravado.', _item.entrega_id;
    END IF;
    IF _entrega.funcionario_id <> _funcionario_id THEN
      RAISE EXCEPTION 'A entrega % é de outro trabalhador. Nada foi gravado.', _item.entrega_id;
    END IF;
    IF _entrega.tipo = 'devolucao' OR _entrega.status <> 'ativo' THEN
      RAISE EXCEPTION 'Um dos EPIs não está mais com o trabalhador (situação: %). Nada foi gravado.', _entrega.status;
    END IF;
  END LOOP;

  -- 2ª volta: grava, com as entregas já travadas por esta transação.
  FOR _item IN
    SELECT (i->>'entrega_id')::uuid AS entrega_id, i->>'acao' AS acao
      FROM jsonb_array_elements(_itens) i
     ORDER BY 1
  LOOP
    SELECT * INTO _entrega FROM public.entregas WHERE id = _item.entrega_id;

    _baixado := public.quantidade_baixada_da_entrega(_entrega.id);
    _saldo := greatest(_entrega.quantidade - _baixado, 0);
    _dev := NULL;

    IF _item.acao = 'retorno' THEN
      IF _saldo > 0 THEN
        INSERT INTO public.entregas (
          funcionario_id, epi_id, quantidade, data, tipo, status,
          observacao, empresa_id, created_by, entrega_origem_id
        ) VALUES (
          _entrega.funcionario_id, _entrega.epi_id, _saldo, _data,
          'devolucao'::public.tipo_entrega, 'devolvido'::public.status_entrega,
          'Devolução por desligamento', _entrega.empresa_id, auth.uid(), _entrega.id
        )
        RETURNING id INTO _dev;
      END IF;
      UPDATE public.entregas SET status = 'devolvido'::public.status_entrega WHERE id = _entrega.id;
    ELSIF _item.acao = 'descarte' THEN
      UPDATE public.entregas
         SET status = 'danificado'::public.status_entrega,
             observacao = concat_ws(' • ', nullif(btrim(coalesce(observacao, '')), ''), 'Descarte por desgaste — Desligamento')
       WHERE id = _entrega.id;
    ELSE
      UPDATE public.entregas
         SET status = 'perdido'::public.status_entrega,
             observacao = concat_ws(' • ', nullif(btrim(coalesce(observacao, '')), ''), 'Não devolvido — Desligamento')
       WHERE id = _entrega.id;
    END IF;
    GET DIAGNOSTICS _linhas = ROW_COUNT;
    IF _linhas <> 1 THEN
      RAISE EXCEPTION 'Sem permissão para alterar a entrega %. Nada foi gravado.', _entrega.id;
    END IF;

    _resultado := _resultado || jsonb_build_object('entrega_id', _entrega.id, 'acao', _item.acao,
                                                   'saldo', _saldo, 'devolucao_id', _dev);
  END LOOP;

  PERFORM set_config('episafety.movimentacao_epi', '', true);
  RETURN _resultado;
END;
$function$;

-- 5e. Desfazer devolução (estorno). Mesmo nome, parâmetros e retorno
--     (CREATE OR REPLACE mantém as permissões). Revisão 5: o banco decide
--     tudo; _status_restaurado, _observacao_origem e _novo_estoque ficam na
--     assinatura só para a tela antiga continuar chamando, e NÃO são usados.
CREATE OR REPLACE FUNCTION public.estornar_devolucao_epi(
  _devolucao_id uuid,
  _entrega_origem_id uuid,
  _status_restaurado text,
  _observacao_origem text,
  _novo_estoque integer DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _devolucao public.entregas;
  _origem public.entregas;
  _empresa_alvo uuid;
  _empresa uuid;
  _trilha_origem text;
  _trilha_status text;
  _palpite uuid;
  _baixado integer;
  _saldo integer;
  _novo_status public.status_entrega;
  _operador text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF _devolucao_id IS NULL OR _entrega_origem_id IS NULL THEN
    RAISE EXCEPTION 'Informe a devolução e a entrega de origem. Nada foi gravado.';
  END IF;

  -- Travas: primeiro a entrega, depois a devolução (a entrega antes de
  -- qualquer linha ligada a ela, como em devolver, substituir, registrar e
  -- na baixa por desligamento). O estoque do contrato vem por último, pelo
  -- gatilho do DELETE.
  SELECT * INTO _origem FROM public.entregas WHERE id = _entrega_origem_id FOR UPDATE;
  IF _origem.id IS NULL THEN
    RAISE EXCEPTION 'Entrega de origem não encontrada';
  END IF;
  SELECT * INTO _devolucao FROM public.entregas WHERE id = _devolucao_id FOR UPDATE;
  IF _devolucao.id IS NULL THEN
    RAISE EXCEPTION 'Devolução não encontrada';
  END IF;

  -- Permissão (SECURITY DEFINER ignora a RLS, então é conferida aqui):
  -- empresa da entrega (ou do trabalhador) E empresa gravada na devolução.
  -- Vale super admin, árvore da empresa ou principal daquela empresa ou da
  -- matriz dela. Antes, qualquer "principal" valia para qualquer empresa.
  _empresa_alvo := coalesce(_origem.empresa_id,
                            (SELECT f.empresa_id FROM public.funcionarios f WHERE f.id = _origem.funcionario_id));
  FOREACH _empresa IN ARRAY ARRAY[_empresa_alvo, coalesce(_devolucao.empresa_id, _empresa_alvo)] LOOP
    IF NOT (public.is_super_admin(auth.uid())
            OR (_empresa IS NOT NULL AND (
                  public.is_in_user_company_tree(auth.uid(), _empresa)
               OR EXISTS (SELECT 1
                            FROM public.usuarios_liberados ul
                            JOIN auth.users u ON u.email = ul.email
                           WHERE u.id = auth.uid()
                             AND ul.is_principal = true
                             AND coalesce(ul.ativo, true)
                             AND ul.empresa_id IS NOT NULL
                             AND (ul.empresa_id = _empresa
                                  OR ul.empresa_id = (SELECT ec.empresa_pai_id FROM public.empresa_config ec
                                                       WHERE ec.id = _empresa)))))) THEN
      RAISE EXCEPTION 'Sem permissão para desfazer devolução desta empresa';
    END IF;
  END LOOP;

  -- Só devolução se desfaz, e só a desta entrega, deste trabalhador e EPI.
  IF _devolucao.tipo <> 'devolucao' THEN
    RAISE EXCEPTION 'O registro informado não é uma devolução';
  END IF;
  IF _origem.tipo = 'devolucao' THEN
    RAISE EXCEPTION 'A entrega de origem informada é outra devolução. Nada foi gravado.';
  END IF;
  IF _origem.funcionario_id <> _devolucao.funcionario_id
     OR _origem.epi_id <> _devolucao.epi_id THEN
    RAISE EXCEPTION 'A entrega de origem não corresponde a esta devolução';
  END IF;

  IF _devolucao.entrega_origem_id IS NOT NULL THEN
    -- Devolução gravada pelo banco (revisão 4 em diante): o vínculo decide.
    IF _devolucao.entrega_origem_id <> _origem.id THEN
      RAISE EXCEPTION 'A entrega de origem não corresponde a esta devolução. Nada foi gravado.';
    END IF;
    -- Entrega encerrada depois por substituição, perda ou dano: o estorno
    -- reabriria um EPI que já saiu por outro motivo. Desfaça aquela primeiro.
    IF _origem.status NOT IN ('ativo', 'devolvido') THEN
      RAISE EXCEPTION 'A entrega foi encerrada por outra movimentação (situação: %). Nada foi gravado.', _origem.status;
    END IF;
    DELETE FROM public.entregas WHERE id = _devolucao.id;
    -- Saldo depois do estorno: entregue menos tudo o que continua ligado.
    SELECT coalesce(sum(e.quantidade), 0)::integer INTO _baixado
      FROM public.entregas e
     WHERE e.entrega_origem_id = _origem.id
       AND e.tipo IN ('substituicao', 'perda', 'dano', 'devolucao');
    _saldo := greatest(_origem.quantidade - _baixado, 0);
    _novo_status := CASE WHEN _saldo > 0 THEN 'ativo'::public.status_entrega ELSE _origem.status END;
  ELSE
    -- Devolução antiga (antes da revisão 4), sem vínculo gravado. A origem
    -- sai do que está GRAVADO na devolução: a trilha "Entrega origem: <id>"
    -- ou, sem trilha, a entrega mais recente do mesmo trabalhador e EPI
    -- feita até a devolução. Tem de ser a informada.
    _trilha_origem := lower(substring(_devolucao.observacao FROM 'Entrega origem:[[:space:]]*([0-9a-fA-F-]{36})'));
    IF _trilha_origem IS NOT NULL THEN
      IF _trilha_origem <> _origem.id::text THEN
        RAISE EXCEPTION 'A entrega de origem não corresponde a esta devolução. Nada foi gravado.';
      END IF;
    ELSE
      SELECT e.id INTO _palpite
        FROM public.entregas e
       WHERE e.funcionario_id = _devolucao.funcionario_id
         AND e.epi_id = _devolucao.epi_id
         AND e.tipo <> 'devolucao'
         AND e.id <> _devolucao.id
         AND e.created_at <= _devolucao.created_at
       ORDER BY e.created_at DESC, e.id DESC
       LIMIT 1;
      IF _palpite IS DISTINCT FROM _origem.id THEN
        RAISE EXCEPTION 'A entrega de origem não corresponde a esta devolução. Nada foi gravado.';
      END IF;
    END IF;
    IF _origem.status <> 'devolvido' THEN
      RAISE EXCEPTION 'Esta entrega não está devolvida (situação: %). Nada foi gravado.', _origem.status;
    END IF;
    IF EXISTS (SELECT 1 FROM public.entregas e WHERE e.entrega_origem_id = _origem.id) THEN
      RAISE EXCEPTION 'A entrega tem movimentações novas ligadas a ela; desfaça pela devolução ligada. Nada foi gravado.';
    END IF;
    -- A situação de antes vem da trilha GRAVADA na devolução, nunca do que
    -- a tela manda agora; sem trilha válida, volta como ativa.
    _trilha_status := lower(substring(_devolucao.observacao FROM 'Status anterior:[[:space:]]*([a-z_]+)'));
    _novo_status := CASE WHEN _trilha_status IN ('ativo', 'substituido', 'perdido', 'danificado')
                         THEN _trilha_status::public.status_entrega ELSE 'ativo'::public.status_entrega END;
    DELETE FROM public.entregas WHERE id = _devolucao.id;
  END IF;

  -- A observação da entrega é mantida; o texto da devolução saiu junto com
  -- a linha dela. Acrescenta a nota do estorno (quem, quando, o quê).
  SELECT u.email INTO _operador FROM auth.users u WHERE u.id = auth.uid();
  UPDATE public.entregas
     SET status = _novo_status,
         observacao = concat_ws(' • ', nullif(btrim(coalesce(observacao, '')), ''),
                                format('Estorno de devolução em %s por %s: desfeita a devolução de %s un. de %s (registro %s)',
                                       to_char(current_date, 'DD/MM/YYYY'), coalesce(_operador, auth.uid()::text),
                                       _devolucao.quantidade, to_char(_devolucao.data, 'DD/MM/YYYY'), _devolucao.id))
   WHERE id = _origem.id;

  -- Estoque: nada aqui. O que a devolução somou no estoque do CONTRATO o
  -- gatilho do DELETE (reverse_contrato_stock_on_entrega_delete) já tirou;
  -- no estoque da EMPRESA a devolução nunca somou, então não há o que tirar.
END;
$function$;

-- 6. A função que grava a movimentação inteira de uma vez.
CREATE FUNCTION public.registrar_movimentacao_epi(
  _chave uuid,
  _tipo text,
  _funcionario_id uuid,
  _empresa_id uuid,
  _epi_id uuid,
  _entrega_origem_id uuid,
  _quantidade integer,
  _data date,
  _motivo text,
  _unidade_origem_id uuid,
  _assinatura text,
  _nome_assinatura text
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
DECLARE
  _motivo_limpo text := nullif(btrim(coalesce(_motivo, '')), '');
  _unidade uuid := coalesce(_unidade_origem_id, _empresa_id);
  _existente public.entregas;
  _func_empresa uuid;
  _func_contrato uuid;
  _contrato_unidade uuid;
  _contrato_empresa uuid;
  _formato text;
  _conteudo text;
  _bytes bytea;
  _origem public.entregas;
  _baixado integer := 0;
  _disponivel integer;
  _alvo record;
  _epi_empresa uuid;
  _estoque integer;
  _novo uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;
  IF _chave IS NULL THEN
    RAISE EXCEPTION 'Movimentação sem identificador.';
  END IF;

  -- 1. Idempotência. O mesmo envio repetido (toque duplo, reenvio) devolve o
  --    que já foi gravado. A mesma chave com QUALQUER dado diferente é
  --    recusada: não é reenvio, é outra operação usando a chave errada.
  PERFORM pg_advisory_xact_lock(hashtextextended('movimentacao_epi:' || _chave::text, 0));
  SELECT * INTO _existente FROM public.entregas WHERE chave_movimentacao = _chave;
  IF _existente.id IS NOT NULL THEN
    IF _existente.tipo::text = _tipo
       AND _existente.funcionario_id = _funcionario_id
       AND _existente.epi_id = _epi_id
       AND _existente.quantidade = _quantidade
       AND _existente.data = _data
       AND _existente.empresa_id IS NOT DISTINCT FROM _empresa_id
       AND _existente.entrega_origem_id IS NOT DISTINCT FROM _entrega_origem_id
       AND _existente.observacao IS NOT DISTINCT FROM _motivo_limpo THEN
      RETURN _existente.id;
    END IF;
    RAISE EXCEPTION 'Esta chave de movimentação já foi usada em outra operação, com dados diferentes. Nada foi gravado.';
  END IF;

  -- Liga o marcador que deixa as funções de apoio responderem. Vale só
  -- nesta transação e é desligado no fim; se algo der erro, o Postgres
  -- desfaz junto com o resto.
  PERFORM set_config('episafety.movimentacao_epi', 'em_andamento', true);

  -- 2. Dados básicos.
  IF _tipo IS NULL OR _tipo NOT IN ('entrega', 'substituicao', 'perda', 'dano') THEN
    RAISE EXCEPTION 'Tipo de movimentação inválido: %.', coalesce(_tipo, '(vazio)');
  END IF;
  IF _quantidade IS NULL OR _quantidade < 1 OR _quantidade > 9999 THEN
    RAISE EXCEPTION 'Quantidade inválida.';
  END IF;
  IF _data IS NULL OR _data > current_date THEN
    RAISE EXCEPTION 'A data não pode ser futura.';
  END IF;
  IF _tipo <> 'entrega' AND _motivo_limpo IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo.';
  END IF;

  -- 3. Assinatura: só imagem PNG ou JPEG em data URL base64, de tamanho
  --    razoável, cujo conteúdo é de fato PNG ou JPEG (assinatura do arquivo).
  IF _assinatura IS NULL OR btrim(_assinatura) = '' THEN
    RAISE EXCEPTION 'Falta a assinatura do trabalhador.';
  END IF;
  IF length(_assinatura) > 2000000 THEN
    RAISE EXCEPTION 'A imagem da assinatura passou do tamanho máximo (2 MB).';
  END IF;
  _formato := substring(_assinatura FROM '^data:image/(png|jpeg);base64,');
  IF _formato IS NULL THEN
    RAISE EXCEPTION 'A assinatura precisa ser uma imagem PNG ou JPEG capturada no quadro de assinatura.';
  END IF;
  _conteudo := substr(_assinatura, length('data:image/' || _formato || ';base64,') + 1);
  IF _conteudo !~ '^[A-Za-z0-9+/]+={0,2}$' THEN
    RAISE EXCEPTION 'A imagem da assinatura está corrompida.';
  END IF;
  BEGIN
    _bytes := decode(_conteudo, 'base64');
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'A imagem da assinatura está corrompida.';
  END;
  IF octet_length(_bytes) < 100 THEN
    RAISE EXCEPTION 'A imagem da assinatura está vazia ou incompleta.';
  END IF;
  IF (_formato = 'png' AND substring(_bytes FROM 1 FOR 8) <> '\x89504e470d0a1a0a'::bytea)
  OR (_formato = 'jpeg' AND substring(_bytes FROM 1 FOR 3) <> '\xffd8ff'::bytea) THEN
    RAISE EXCEPTION 'O conteúdo da assinatura não é uma imagem %.', upper(_formato);
  END IF;

  -- 4. Trabalhador × empresa ativa. Primeiro a RLS: o trabalhador precisa
  --    estar visível para quem lança. Depois a regra de negócio: a empresa
  --    ativa precisa ser do mesmo grupo (matriz + filiais) do trabalhador ou
  --    do contrato em que ele está lotado.
  SELECT f.empresa_id, f.contrato_id INTO _func_empresa, _func_contrato
    FROM public.funcionarios f WHERE f.id = _funcionario_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trabalhador não encontrado.';
  END IF;
  IF NOT public.empresas_do_mesmo_grupo(_empresa_id, _empresa_id) THEN
    RAISE EXCEPTION 'Empresa ativa não encontrada.';
  END IF;
  IF NOT public.empresas_do_mesmo_grupo(_unidade, _empresa_id) THEN
    RAISE EXCEPTION 'A unidade de origem não é da empresa ativa nem das filiais dela.';
  END IF;
  IF NOT public.empresas_do_mesmo_grupo(_func_empresa, _empresa_id) THEN
    IF _func_contrato IS NOT NULL THEN
      SELECT c.unidade_id, c.empresa_id INTO _contrato_unidade, _contrato_empresa
        FROM public.contratos c WHERE c.id = _func_contrato;
    END IF;
    IF NOT (public.empresas_do_mesmo_grupo(_contrato_unidade, _empresa_id)
            OR public.empresas_do_mesmo_grupo(_contrato_empresa, _empresa_id)) THEN
      RAISE EXCEPTION 'Este trabalhador não é da empresa ativa, das filiais dela nem de um contrato dela. Selecione a empresa do trabalhador como empresa ativa.';
    END IF;
  END IF;

  -- 4b. (revisão 4) Trava a linha do estoque ANTES da entrega anterior, na
  --     mesma ordem em que a gravação antiga trava (estoque da empresa, depois
  --     a entrega; no contrato, a entrega e depois o estoque — passo 6). Ordem
  --     igual nos dois caminhos: um espera o outro, sem impasse.
  IF _tipo IN ('entrega', 'substituicao') THEN
    SELECT * INTO _alvo FROM public.resolve_contrato_target_for_entrega(_funcionario_id, _empresa_id, _epi_id) LIMIT 1;
    IF _alvo.contrato_epi_id IS NULL THEN
      SELECT empresa_id INTO _epi_empresa FROM public.epis WHERE id = _epi_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'EPI não encontrado.';
      END IF;
      IF _epi_empresa IS DISTINCT FROM _empresa_id THEN
        RAISE EXCEPTION 'Este EPI é do estoque de outra empresa ou unidade. Selecione como empresa ativa a dona do estoque, ou escolha um EPI do estoque da empresa ativa.';
      END IF;
      _estoque := public.travar_estoque_da_movimentacao(NULL, _epi_id);
    END IF;
  END IF;

  -- 5. Substituição, perda e dano partem de uma entrega que o trabalhador
  --    tem, e só podem baixar o que ainda está com ele (revisão 4: devolução
  --    parcial também conta como saída da posse).
  IF _tipo <> 'entrega' THEN
    IF _entrega_origem_id IS NULL THEN
      RAISE EXCEPTION 'Escolha o EPI que o trabalhador recebeu.';
    END IF;
    -- FOR UPDATE: duas movimentações sobre a mesma entrega esperam uma a outra.
    SELECT * INTO _origem FROM public.entregas WHERE id = _entrega_origem_id FOR UPDATE;
    IF _origem.id IS NULL THEN
      RAISE EXCEPTION 'Entrega anterior não encontrada.';
    END IF;
    IF _origem.funcionario_id <> _funcionario_id THEN
      RAISE EXCEPTION 'A entrega anterior é de outro trabalhador.';
    END IF;
    IF _origem.status <> 'ativo' OR _origem.tipo NOT IN ('entrega', 'substituicao') THEN
      RAISE EXCEPTION 'Este EPI não está mais com o trabalhador (situação: %).', _origem.status;
    END IF;
    IF _data < _origem.data THEN
      RAISE EXCEPTION 'A data não pode ser anterior à entrega do EPI.';
    END IF;
    IF _tipo IN ('perda', 'dano') AND _epi_id IS DISTINCT FROM _origem.epi_id THEN
      RAISE EXCEPTION 'O EPI informado não é o da entrega anterior.';
    END IF;
    _baixado := public.quantidade_baixada_da_entrega(_origem.id);
    _disponivel := _origem.quantidade - _baixado;
    IF _quantidade > _disponivel THEN
      RAISE EXCEPTION 'O trabalhador tem % unidade(s) desta entrega ainda com ele; não dá para registrar %.',
        greatest(_disponivel, 0), _quantidade;
    END IF;
  ELSIF _entrega_origem_id IS NOT NULL THEN
    RAISE EXCEPTION 'Entrega não tem EPI anterior.';
  END IF;

  -- 6. Entrega e substituição tiram EPI do estoque (passo 4b trava a linha).
  --    O estoque precisa ser da empresa ativa e ter quantidade suficiente,
  --    lido DEPOIS da trava: o que outra gravação (nova ou antiga) baixou
  --    antes já está na conta.
  IF _tipo IN ('entrega', 'substituicao') THEN
    IF _alvo.contrato_epi_id IS NOT NULL THEN
      -- Primeiro a RLS: quem lança precisa enxergar o estoque do contrato.
      SELECT estoque INTO _estoque FROM public.contrato_epis WHERE id = _alvo.contrato_epi_id;
      IF _estoque IS NULL THEN
        RAISE EXCEPTION 'Sem acesso ao estoque do contrato deste EPI.';
      END IF;
      _estoque := public.travar_estoque_da_movimentacao(_alvo.contrato_epi_id, NULL);
      IF _estoque IS NULL THEN
        RAISE EXCEPTION 'Sem acesso ao estoque do contrato deste EPI.';
      END IF;
    END IF;
    IF _estoque < _quantidade THEN
      RAISE EXCEPTION 'Estoque insuficiente: há % unidade(s) disponível(is).', greatest(_estoque, 0);
    END IF;
  END IF;

  -- 7. Grava a movimentação, já assinada.
  BEGIN
    INSERT INTO public.entregas (
      funcionario_id, epi_id, quantidade, data, tipo, status, observacao,
      empresa_id, created_by, unidade_origem_id, assinatura_colaborador,
      nome_assinatura, entrega_origem_id, chave_movimentacao
    ) VALUES (
      _funcionario_id, _epi_id, _quantidade, _data,
      _tipo::public.tipo_entrega,
      (CASE _tipo WHEN 'perda' THEN 'perdido' WHEN 'dano' THEN 'danificado' ELSE 'ativo' END)::public.status_entrega,
      _motivo_limpo, _empresa_id, auth.uid(), _unidade,
      _assinatura, nullif(btrim(coalesce(_nome_assinatura, '')), ''),
      CASE WHEN _tipo = 'entrega' THEN NULL ELSE _origem.id END, _chave
    )
    RETURNING id INTO _novo;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Esta chave de movimentação já foi usada. Nada foi gravado.';
  END;

  -- 8. A entrega anterior só é encerrada quando TODA a quantidade dela saiu
  --    (por substituição, perda ou dano). Antes disso continua ativa com o
  --    que sobra. Encerrada, fica com a situação da movimentação que a fechou.
  IF _tipo <> 'entrega' AND _baixado + _quantidade >= _origem.quantidade THEN
    UPDATE public.entregas
       SET status = (CASE _tipo WHEN 'substituicao' THEN 'substituido' WHEN 'perda' THEN 'perdido'
                                ELSE 'danificado' END)::public.status_entrega
     WHERE id = _origem.id;
  END IF;

  PERFORM set_config('episafety.movimentacao_epi', '', true);
  RETURN _novo;
END;
$function$;

REVOKE ALL ON FUNCTION public.empresas_do_mesmo_grupo(uuid,uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.quantidade_baixada_da_entrega(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.travar_estoque_da_movimentacao(uuid,uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.baixar_epis_desligamento(uuid,date,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.empresas_do_mesmo_grupo(uuid,uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.quantidade_baixada_da_entrega(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.travar_estoque_da_movimentacao(uuid,uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baixar_epis_desligamento(uuid,date,jsonb) TO authenticated, service_role;
COMMENT ON FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text) IS
  'Grava entrega, substituição, perda ou dano de EPI com assinatura, numa transação. Roda com as permissões de quem chama (RLS vale).';
COMMENT ON FUNCTION public.baixar_epis_desligamento(uuid,date,jsonb) IS
  'Baixa dos EPIs no desligamento, numa transação: devolve o saldo, descarta ou registra não devolvido. Roda com as permissões de quem chama (RLS vale).';

-- 7. Confere antes de gravar.
DO $$
BEGIN
  IF current_setting('mov.politicas', true) IS DISTINCT FROM (SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
      array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage')) THEN
    RAISE EXCEPTION 'Alguma política RLS mudou. Tudo desfeito.';
  END IF;
  IF current_setting('mov.grants', true) IS DISTINCT FROM (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
      ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')) THEN
    RAISE EXCEPTION 'GRANT de tabela mudou. Tudo desfeito.';
  END IF;
  -- Permissões das funções que já existiam: iguais (as três novas ficam de fora).
  IF current_setting('mov.acl_funcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text, ''), E'\n'
      ORDER BY p.oid::regprocedure::text)) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname NOT IN ('registrar_movimentacao_epi', 'empresas_do_mesmo_grupo', 'quantidade_baixada_da_entrega',
                            'travar_estoque_da_movimentacao', 'baixar_epis_desligamento')) THEN
    RAISE EXCEPTION 'Permissão de alguma função existente mudou. Tudo desfeito.';
  END IF;
  -- Nenhum dado foi tocado: entregas (tipo, situação, quantidade), estoques.
  IF current_setting('mov.dados', true) IS DISTINCT FROM md5(
      coalesce((SELECT string_agg(id::text||'|'||tipo::text||'|'||status::text||'|'||quantidade, ',' ORDER BY id) FROM public.entregas), '') || '#' ||
      coalesce((SELECT string_agg(id::text||'|'||estoque, ',' ORDER BY id) FROM public.epis), '') || '#' ||
      coalesce((SELECT string_agg(id::text||'|'||coalesce(estoque::text, '-'), ',' ORDER BY id) FROM public.contrato_epis), '')) THEN
    RAISE EXCEPTION 'Algum dado de entregas ou de estoque mudou. Tudo desfeito.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.entregas WHERE entrega_origem_id IS NOT NULL OR chave_movimentacao IS NOT NULL) THEN
    RAISE EXCEPTION 'Alguma linha de entregas ganhou valor nas colunas novas. Tudo desfeito.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.sync_contrato_stock_on_entrega()'::regprocedure)
       IS DISTINCT FROM '47f9f8944c003f7e7b85bee07cb4dc78' THEN
    RAISE EXCEPTION 'Texto novo de sync_contrato_stock_on_entrega não confere. Tudo desfeito.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.reverse_contrato_stock_on_entrega_delete()'::regprocedure)
       IS DISTINCT FROM '1ab3006766dd49a746396b117e2718cf' THEN
    RAISE EXCEPTION 'Texto novo de reverse_contrato_stock_on_entrega_delete não confere. Tudo desfeito.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.auto_substituicao_epi()'::regprocedure)
       IS DISTINCT FROM '08c5c53869cd52055f3d11c3faca6ae6' THEN
    RAISE EXCEPTION 'Texto novo de auto_substituicao_epi não confere. Tudo desfeito.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.devolver_entrega_epi(uuid,integer,date,text,uuid)'::regprocedure)
       IS DISTINCT FROM '75bc46864cd1f6e059a71e08a60e6c2c' THEN
    RAISE EXCEPTION 'Texto novo de devolver_entrega_epi não confere. Tudo desfeito.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.substituir_entrega_epi(uuid,date,text,uuid)'::regprocedure)
       IS DISTINCT FROM '94b5f77f1c777090e1e0c1c5c81c80d7' THEN
    RAISE EXCEPTION 'Texto novo de substituir_entrega_epi não confere. Tudo desfeito.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.estornar_devolucao_epi(uuid,uuid,text,text,integer)'::regprocedure)
       IS DISTINCT FROM '25d8ffa6de44d30bafffbbf333e705f2' THEN
    RAISE EXCEPTION 'Texto novo de estornar_devolucao_epi não confere. Tudo desfeito.';
  END IF;
  -- Revisão 5: estornar_devolucao_epi continua SECURITY DEFINER com as mesmas
  -- permissões (conferidas acima, no retrato das funções existentes) e sem anon.
  IF has_function_privilege('anon', 'public.estornar_devolucao_epi(uuid,uuid,text,text,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Visitante (anon) não pode executar estornar_devolucao_epi. Tudo desfeito.';
  END IF;
  -- As funções de apoio não respondem fora de registrar_movimentacao_epi.
  BEGIN
    PERFORM public.quantidade_baixada_da_entrega(NULL);
    RAISE EXCEPTION 'quantidade_baixada_da_entrega respondeu a chamada direta. Tudo desfeito.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.empresas_do_mesmo_grupo(NULL, NULL);
    RAISE EXCEPTION 'empresas_do_mesmo_grupo respondeu a chamada direta. Tudo desfeito.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.travar_estoque_da_movimentacao(NULL, NULL);
    RAISE EXCEPTION 'travar_estoque_da_movimentacao respondeu a chamada direta. Tudo desfeito.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- registrar_movimentacao_epi e baixar_epis_desligamento rodam com as
  -- permissões de quem chama; as de apoio, como dona, mas travadas.
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text)'::regprocedure)
  OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.baixar_epis_desligamento(uuid,date,jsonb)'::regprocedure) THEN
    RAISE EXCEPTION 'Função que deveria rodar com as permissões de quem chama está como SECURITY DEFINER. Tudo desfeito.';
  END IF;
  IF has_function_privilege('anon', 'public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.empresas_do_mesmo_grupo(uuid,uuid)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.quantidade_baixada_da_entrega(uuid)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.travar_estoque_da_movimentacao(uuid,uuid)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.baixar_epis_desligamento(uuid,date,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Visitante (anon) não pode executar as funções novas. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
