-- =============================================================================
-- MOVIMENTAÇÃO DE EPI — Entrega, Substituição, Perda e Dano num passo só
-- (revisão 2: vínculo empresa × trabalhador × estoque, assinatura em imagem,
--  baixa parcial por quantidade, gatilho de substituição sem efeito em massa,
--  chave de idempotência que confere os dados)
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
--  3. Gatilho auto_substituicao_epi: deixa de marcar como "substituído" TODAS
--     as entregas ativas do trabalhador com o mesmo CA. A entrega anterior
--     passa a ser encerrada só por quem sabe qual é ela: a função nova (pela
--     entrega_origem_id, respeitando a quantidade) ou, no fluxo antigo,
--     substituir_entrega_epi (a entrega escolhida na tela). Nenhum registro
--     já gravado é alterado.
--  4. Duas funções de apoio, só leitura:
--       empresas_do_mesmo_grupo(a, b)       — as duas empresas existem e são
--                                             da mesma matriz (matriz e filiais);
--       quantidade_baixada_da_entrega(id)   — quanto de uma entrega já saiu por
--                                             substituição, perda ou dano.
--     São SECURITY DEFINER para dar a mesma resposta a qualquer usuário (a
--     conta não pode depender do que a RLS deixa cada um ver), e devolvem só
--     um sim/não e um número.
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
  OR to_regprocedure('public.quantidade_baixada_da_entrega(uuid)') IS NOT NULL THEN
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

  SELECT id, estoque INTO _contrato_epi_id, _current_stock
  FROM contrato_epis
  WHERE contrato_id = _contrato_id AND epi_id = OLD.epi_id
  LIMIT 1;

  IF _contrato_epi_id IS NULL THEN
    RETURN OLD;
  END IF;

  IF _is_outgoing THEN
    UPDATE contrato_epis SET estoque = _current_stock + OLD.quantidade WHERE id = _contrato_epi_id;
  ELSE
    UPDATE contrato_epis SET estoque = GREATEST(_current_stock - OLD.quantidade, 0) WHERE id = _contrato_epi_id;
  END IF;

  -- Find and delete the most recent matching movimentacao
  SELECT id INTO _mov_id
  FROM contrato_epis_movimentacoes
  WHERE contrato_epi_id = _contrato_epi_id
    AND epi_id = OLD.epi_id
    AND quantidade = OLD.quantidade
    AND created_at >= OLD.created_at
  ORDER BY created_at DESC
  LIMIT 1;

  IF _mov_id IS NOT NULL THEN
    DELETE FROM contrato_epis_movimentacoes WHERE id = _mov_id;
  END IF;

  RETURN OLD;
END;
$function$;

-- 4. Gatilho de substituição: nada de encerrar entregas em massa.
CREATE OR REPLACE FUNCTION public.auto_substituicao_epi()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Antes, toda substituição marcava como 'substituido' TODAS as entregas
  -- ativas do trabalhador com o mesmo CA do EPI novo, inclusive as que o
  -- técnico não escolheu. Este gatilho não encerra mais nada: a entrega
  -- anterior é encerrada só por quem sabe qual é ela —
  --   * fluxo novo: registrar_movimentacao_epi, pela entrega_origem_id e
  --     respeitando a quantidade (substituição parcial deixa o resto ativo);
  --   * fluxo antigo: substituir_entrega_epi, com a entrega escolhida na tela.
  -- Registros já gravados não são tocados.
  RETURN NEW;
END;
$function$;

-- 5. Funções de apoio (só leitura).
CREATE FUNCTION public.empresas_do_mesmo_grupo(_a uuid, _b uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Verdadeiro quando as duas empresas existem e têm a mesma matriz (a
  -- própria matriz conta como raiz dela mesma). É a mesma árvore que o
  -- aplicativo usa como escopo da empresa ativa (matriz + filiais).
  SELECT EXISTS (
    SELECT 1
      FROM public.empresa_config a
      JOIN public.empresa_config b
        ON coalesce(b.empresa_pai_id, b.id) = coalesce(a.empresa_pai_id, a.id)
     WHERE a.id = _a AND b.id = _b
  )
$function$;

CREATE FUNCTION public.quantidade_baixada_da_entrega(_entrega_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Quanto de uma entrega já saiu da posse do trabalhador por substituição,
  -- perda ou dano registrados no fluxo de movimentação.
  SELECT coalesce(sum(e.quantidade), 0)::integer
    FROM public.entregas e
   WHERE e.entrega_origem_id = _entrega_id
     AND e.tipo IN ('substituicao', 'perda', 'dano')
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

  -- 5. Substituição, perda e dano partem de uma entrega que o trabalhador
  --    tem, e só podem baixar o que ainda está com ele.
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

  -- 6. Entrega e substituição tiram EPI do estoque. O estoque é o mesmo que
  --    os gatilhos vão baixar (contrato ou empresa); ele precisa ser da
  --    empresa ativa e ter quantidade suficiente.
  IF _tipo IN ('entrega', 'substituicao') THEN
    SELECT * INTO _alvo FROM public.resolve_contrato_target_for_entrega(_funcionario_id, _empresa_id, _epi_id) LIMIT 1;
    IF _alvo.contrato_epi_id IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('estoque_contrato:' || _alvo.contrato_epi_id::text, 0));
      SELECT estoque INTO _estoque FROM public.contrato_epis WHERE id = _alvo.contrato_epi_id;
      IF _estoque IS NULL THEN
        RAISE EXCEPTION 'Sem acesso ao estoque do contrato deste EPI.';
      END IF;
    ELSE
      SELECT empresa_id INTO _epi_empresa FROM public.epis WHERE id = _epi_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'EPI não encontrado.';
      END IF;
      IF _epi_empresa IS DISTINCT FROM _empresa_id THEN
        RAISE EXCEPTION 'Este EPI é do estoque de outra empresa ou unidade. Selecione como empresa ativa a dona do estoque, ou escolha um EPI do estoque da empresa ativa.';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended('estoque_epi:' || _epi_id::text, 0));
      SELECT estoque INTO _estoque FROM public.epis WHERE id = _epi_id;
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

  RETURN _novo;
END;
$function$;

REVOKE ALL ON FUNCTION public.empresas_do_mesmo_grupo(uuid,uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.quantidade_baixada_da_entrega(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.empresas_do_mesmo_grupo(uuid,uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.quantidade_baixada_da_entrega(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text) TO authenticated, service_role;
COMMENT ON FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text) IS
  'Grava entrega, substituição, perda ou dano de EPI com assinatura, numa transação. Roda com as permissões de quem chama (RLS vale).';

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
      AND p.proname NOT IN ('registrar_movimentacao_epi', 'empresas_do_mesmo_grupo', 'quantidade_baixada_da_entrega')) THEN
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
       IS DISTINCT FROM '1faff9cf53ddb9dd4008d153ea5089a8' THEN
    RAISE EXCEPTION 'Texto novo de reverse_contrato_stock_on_entrega_delete não confere. Tudo desfeito.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.auto_substituicao_epi()'::regprocedure)
       IS DISTINCT FROM '3bbd1e4bb7f22110562442aa599cb97a' THEN
    RAISE EXCEPTION 'Texto novo de auto_substituicao_epi não confere. Tudo desfeito.';
  END IF;
  IF has_function_privilege('anon', 'public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.empresas_do_mesmo_grupo(uuid,uuid)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.quantidade_baixada_da_entrega(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Visitante (anon) não pode executar as funções novas. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
