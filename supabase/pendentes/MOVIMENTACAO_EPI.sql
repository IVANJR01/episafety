-- =============================================================================
-- MOVIMENTAÇÃO DE EPI — Entrega, Substituição, Perda e Dano num passo só
-- =============================================================================
--
-- ⚠️  AGUARDANDO APROVAÇÃO. NÃO APLICAR antes do OK do responsável.
--
-- O que muda:
--  1. entregas ganha duas colunas (nulas, sem valor padrão; nenhum dado é
--     tocado):
--       entrega_origem_id  — a entrega anterior que a substituição, a perda
--                            ou o dano se refere (o vínculo do histórico);
--       chave_movimentacao — identificador gerado no aparelho para cada
--                            movimentação: o mesmo envio repetido (toque
--                            duplo, internet que cai e volta) não grava duas
--                            vezes. Índice único só onde está preenchida.
--  2. Nova função registrar_movimentacao_epi(...). SECURITY INVOKER: roda com
--     as permissões de quem chama, então as políticas RLS de entregas, epis e
--     contrato_epis continuam decidindo quem pode o quê. Ela só junta numa
--     transação: conferência de estoque, gravação da movimentação com a
--     assinatura e atualização da entrega anterior.
--  3. Os gatilhos de estoque de contrato (sync_contrato_stock_on_entrega e
--     reverse_contrato_stock_on_entrega_delete) ganham UMA condição no início:
--     perda ou dano com entrega_origem_id preenchido (só o fluxo novo grava
--     assim) não mexe no estoque do contrato — é ocorrência de um EPI que já
--     estava com o trabalhador. Todo o resto do texto é igual ao de produção,
--     e os registros antigos (sem entrega_origem_id) seguem como hoje.
--
-- Não muda: políticas RLS, GRANT de tabela, nenhuma outra função, nenhum dado.
-- A função nova recebe EXECUTE só para authenticated e service_role (mesmo
-- padrão das funções de entrega existentes, sem anon).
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
  IF to_regprocedure('public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'registrar_movimentacao_epi já existe. Nada foi alterado.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.sync_contrato_stock_on_entrega()'::regprocedure)
       IS DISTINCT FROM 'a947ee2602aaa0f658dd3d849fad385f' THEN
    RAISE EXCEPTION 'sync_contrato_stock_on_entrega mudou desde a leitura. Nada foi alterado.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.reverse_contrato_stock_on_entrega_delete()'::regprocedure)
       IS DISTINCT FROM '155f9c4944afd8ea38102653530bd979' THEN
    RAISE EXCEPTION 'reverse_contrato_stock_on_entrega_delete mudou desde a leitura. Nada foi alterado.';
  END IF;
  PERFORM set_config('mov.politicas', (SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
      array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage')), true);
  PERFORM set_config('mov.grants', (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
      ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')), true);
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

-- 4. A função que grava a movimentação inteira de uma vez.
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
  _existente uuid;
  _origem public.entregas;
  _ja_baixado integer;
  _epi_empresa uuid;
  _estoque integer;
  _alvo record;
  _novo uuid;
  _motivo_limpo text := nullif(btrim(coalesce(_motivo, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;
  IF _chave IS NULL THEN
    RAISE EXCEPTION 'Movimentação sem identificador.';
  END IF;

  -- Mesmo envio repetido: devolve o que já foi gravado, sem gravar de novo.
  PERFORM pg_advisory_xact_lock(hashtextextended('movimentacao_epi:' || _chave::text, 0));
  SELECT id INTO _existente FROM public.entregas WHERE chave_movimentacao = _chave;
  IF _existente IS NOT NULL THEN
    RETURN _existente;
  END IF;

  -- O trabalhador precisa estar visível para quem lança (RLS de funcionarios).
  IF NOT EXISTS (SELECT 1 FROM public.funcionarios WHERE id = _funcionario_id) THEN
    RAISE EXCEPTION 'Trabalhador não encontrado.';
  END IF;
  IF _tipo NOT IN ('entrega', 'substituicao', 'perda', 'dano') THEN
    RAISE EXCEPTION 'Tipo de movimentação inválido: %.', _tipo;
  END IF;
  IF _quantidade IS NULL OR _quantidade < 1 OR _quantidade > 9999 THEN
    RAISE EXCEPTION 'Quantidade inválida.';
  END IF;
  IF _data IS NULL OR _data > current_date THEN
    RAISE EXCEPTION 'A data não pode ser futura.';
  END IF;
  IF nullif(btrim(coalesce(_assinatura, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Falta a assinatura do trabalhador.';
  END IF;
  IF _tipo <> 'entrega' AND _motivo_limpo IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo.';
  END IF;

  -- Substituição, perda e dano partem de um EPI que o trabalhador tem.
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
    IF _tipo IN ('perda', 'dano') THEN
      IF _epi_id IS DISTINCT FROM _origem.epi_id THEN
        RAISE EXCEPTION 'O EPI informado não é o da entrega anterior.';
      END IF;
      SELECT coalesce(sum(quantidade), 0) INTO _ja_baixado
        FROM public.entregas
       WHERE entrega_origem_id = _origem.id AND tipo IN ('perda', 'dano');
      IF _ja_baixado + _quantidade > _origem.quantidade THEN
        RAISE EXCEPTION 'O trabalhador tem % unidade(s) deste EPI sem ocorrência registrada.',
          _origem.quantidade - _ja_baixado;
      END IF;
    END IF;
  ELSIF _entrega_origem_id IS NOT NULL THEN
    RAISE EXCEPTION 'Entrega não tem EPI anterior.';
  END IF;

  -- Entrega e substituição: não deixa o estoque ficar negativo. A decisão de
  -- qual estoque baixar é a mesma dos gatilhos (contrato ou empresa).
  IF _tipo IN ('entrega', 'substituicao') THEN
    SELECT * INTO _alvo FROM public.resolve_contrato_target_for_entrega(_funcionario_id, _empresa_id, _epi_id) LIMIT 1;
    IF _alvo.contrato_epi_id IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('estoque_contrato:' || _alvo.contrato_epi_id::text, 0));
      SELECT estoque INTO _estoque FROM public.contrato_epis WHERE id = _alvo.contrato_epi_id;
      IF _estoque IS NULL THEN
        RAISE EXCEPTION 'Sem acesso ao estoque do contrato deste EPI.';
      END IF;
    ELSE
      SELECT empresa_id, estoque INTO _epi_empresa, _estoque FROM public.epis WHERE id = _epi_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'EPI não encontrado.';
      END IF;
      IF _epi_empresa IS DISTINCT FROM _empresa_id THEN
        _estoque := NULL; -- o gatilho não baixa estoque de EPI de outra empresa
      ELSE
        PERFORM pg_advisory_xact_lock(hashtextextended('estoque_epi:' || _epi_id::text, 0));
        SELECT estoque INTO _estoque FROM public.epis WHERE id = _epi_id;
      END IF;
    END IF;
    IF _estoque IS NOT NULL AND _estoque < _quantidade THEN
      RAISE EXCEPTION 'Estoque insuficiente: há % unidade(s) disponível(is).', greatest(_estoque, 0);
    END IF;
  END IF;

  INSERT INTO public.entregas (
    funcionario_id, epi_id, quantidade, data, tipo, status, observacao,
    empresa_id, created_by, unidade_origem_id, assinatura_colaborador,
    nome_assinatura, entrega_origem_id, chave_movimentacao
  ) VALUES (
    _funcionario_id, _epi_id, _quantidade, _data,
    _tipo::public.tipo_entrega,
    (CASE _tipo WHEN 'perda' THEN 'perdido' WHEN 'dano' THEN 'danificado' ELSE 'ativo' END)::public.status_entrega,
    _motivo_limpo, _empresa_id, auth.uid(), coalesce(_unidade_origem_id, _empresa_id),
    _assinatura, nullif(btrim(coalesce(_nome_assinatura, '')), ''),
    CASE WHEN _tipo = 'entrega' THEN NULL ELSE _origem.id END, _chave
  )
  RETURNING id INTO _novo;

  -- A situação da entrega anterior.
  IF _tipo = 'substituicao' THEN
    UPDATE public.entregas SET status = 'substituido'::public.status_entrega WHERE id = _origem.id;
  ELSIF _tipo IN ('perda', 'dano') AND _ja_baixado + _quantidade = _origem.quantidade THEN
    UPDATE public.entregas
       SET status = (CASE _tipo WHEN 'perda' THEN 'perdido' ELSE 'danificado' END)::public.status_entrega
     WHERE id = _origem.id;
  END IF;

  RETURN _novo;
END;
$function$;

REVOKE ALL ON FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text) TO authenticated, service_role;
COMMENT ON FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text) IS
  'Grava entrega, substituição, perda ou dano de EPI com assinatura, numa transação. Roda com as permissões de quem chama (RLS vale).';

-- 5. Confere antes de gravar.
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
  -- Colunas novas nascem vazias em todas as linhas: nenhum dado foi tocado.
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
  IF (SELECT proacl::text FROM pg_proc WHERE oid = 'public.sync_contrato_stock_on_entrega()'::regprocedure)
       IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}'
  OR (SELECT proacl::text FROM pg_proc WHERE oid = 'public.reverse_contrato_stock_on_entrega_delete()'::regprocedure)
       IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Permissão dos gatilhos mudou. Tudo desfeito.';
  END IF;
  IF has_function_privilege('anon', 'public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Visitante (anon) não pode executar a função nova. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
