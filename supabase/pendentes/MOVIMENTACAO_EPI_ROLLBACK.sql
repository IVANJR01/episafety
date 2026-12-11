-- =============================================================================
-- DESFAZ a MOVIMENTAÇÃO DE EPI (revisão 6) — volta os três gatilhos ao texto
-- de 10/12/2026, devolver_entrega_epi e substituir_entrega_epi ao texto da
-- migration 20261103120000, estornar_devolucao_epi ao texto lido em PRODUÇÃO
-- em 10/12/2026, apaga as cinco funções novas e as duas colunas novas.
--
-- ⚠️  Só usar em emergência e com autorização.
-- ⚠️  As colunas só saem se NENHUMA linha as usou. Se já houver movimentação
--     gravada pelo fluxo novo, o rollback PARA sem mudar nada: apagar a coluna
--     apagaria o vínculo entre a ocorrência e a entrega anterior (e a chave
--     que impede duplicidade). Nesse caso é preciso decidir à parte, com o
--     responsável, o que fazer com esses registros.
-- ⚠️  O rollback não apaga nem altera nenhuma linha de dados.
-- ⚠️  Depois que a etapa estiver em uso, o rollback fica BLOQUEADO: toda
--     substituição (inclusive da tela antiga), devolução e baixa por
--     desligamento passa a gravar entrega_origem_id. É de propósito (preserva
--     o histórico), mas significa que esta etapa NÃO é facilmente reversível.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'entregas'
       AND column_name IN ('entrega_origem_id', 'chave_movimentacao')) <> 2 THEN
    RAISE EXCEPTION 'A etapa não está aplicada (colunas ausentes). Nada foi alterado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.entregas WHERE entrega_origem_id IS NOT NULL OR chave_movimentacao IS NOT NULL) THEN
    RAISE EXCEPTION 'Já existem movimentações gravadas pelo fluxo novo. Nada foi alterado.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.sync_contrato_stock_on_entrega()'::regprocedure)
       IS DISTINCT FROM '47f9f8944c003f7e7b85bee07cb4dc78'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.reverse_contrato_stock_on_entrega_delete()'::regprocedure)
       IS DISTINCT FROM '147a144901bb35c229bb066714de2f34'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.auto_substituicao_epi()'::regprocedure)
       IS DISTINCT FROM '08c5c53869cd52055f3d11c3faca6ae6'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.devolver_entrega_epi(uuid,integer,date,text,uuid)'::regprocedure)
       IS DISTINCT FROM '75bc46864cd1f6e059a71e08a60e6c2c'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.substituir_entrega_epi(uuid,date,text,uuid)'::regprocedure)
       IS DISTINCT FROM '94b5f77f1c777090e1e0c1c5c81c80d7'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.estornar_devolucao_epi(uuid,uuid,text,text,integer)'::regprocedure)
       IS DISTINCT FROM '25d8ffa6de44d30bafffbbf333e705f2' THEN
    RAISE EXCEPTION 'Os gatilhos, a devolução, a substituição ou o estorno não estão como a etapa deixou. Nada foi alterado.';
  END IF;
  IF to_regprocedure('public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text)') IS NULL
  OR to_regprocedure('public.empresas_do_mesmo_grupo(uuid,uuid)') IS NULL
  OR to_regprocedure('public.quantidade_baixada_da_entrega(uuid)') IS NULL
  OR to_regprocedure('public.travar_estoque_da_movimentacao(uuid,uuid)') IS NULL
  OR to_regprocedure('public.baixar_epis_desligamento(uuid,date,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Alguma função da etapa não existe. Nada foi alterado.';
  END IF;
  -- Retrato dos dados e das permissões: o rollback não pode mudar nenhum dos dois.
  PERFORM set_config('rb.dados', md5(
      coalesce((SELECT string_agg(id::text||'|'||tipo::text||'|'||status::text||'|'||quantidade, ',' ORDER BY id) FROM public.entregas), '') || '#' ||
      coalesce((SELECT string_agg(id::text||'|'||estoque, ',' ORDER BY id) FROM public.epis), '') || '#' ||
      coalesce((SELECT string_agg(id::text||'|'||coalesce(estoque::text, '-'), ',' ORDER BY id) FROM public.contrato_epis), '')), true);
  PERFORM set_config('rb.politicas', (SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
      array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage')), true);
  PERFORM set_config('rb.grants', (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
      ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')), true);
  PERFORM set_config('rb.acl_funcoes', (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text, ''), E'\n'
      ORDER BY p.oid::regprocedure::text)) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname NOT IN ('registrar_movimentacao_epi', 'empresas_do_mesmo_grupo', 'quantidade_baixada_da_entrega',
                            'travar_estoque_da_movimentacao', 'baixar_epis_desligamento')), true);
END $$;

-- Os gatilhos voltam ANTES das colunas saírem: o texto novo cita entrega_origem_id.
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

CREATE OR REPLACE FUNCTION public.auto_substituicao_epi()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ca TEXT;
BEGIN
  IF NEW.tipo = 'substituicao' THEN
    -- Get the CA of the new EPI
    SELECT ca INTO v_ca FROM public.epis WHERE id = NEW.epi_id;
    
    IF v_ca IS NOT NULL THEN
      -- Mark all previous active entries with same CA for same employee as 'substituido'
      UPDATE public.entregas
      SET status = 'substituido'
      WHERE funcionario_id = NEW.funcionario_id
        AND status = 'ativo'
        AND id != NEW.id
        AND epi_id IN (SELECT id FROM public.epis WHERE ca = v_ca);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

-- devolver_entrega_epi volta ao texto da migration 20261103120000 (permissões
-- mantidas: CREATE OR REPLACE não mexe nelas).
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
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT * INTO _entrega FROM public.entregas WHERE id = _entrega_id;
  IF _entrega.id IS NULL THEN
    RAISE EXCEPTION 'Entrega não encontrada';
  END IF;

  -- A função é SECURITY DEFINER, então ela ignora RLS: a permissão tem
  -- de ser conferida aqui, na mão, ou qualquer usuário autenticado
  -- devolveria EPI de empresa que não é dele.
  _empresa_alvo := COALESCE(_entrega.empresa_id, _empresa_id);
  IF NOT (public.is_super_admin(auth.uid())
          OR public.is_principal(auth.uid())
          OR public.is_in_user_company_tree(auth.uid(), _empresa_alvo)) THEN
    RAISE EXCEPTION 'Sem permissão para devolver EPI desta empresa';
  END IF;

  -- Devolver duas vezes a mesma entrega creditava o EPI duas vezes no
  -- estoque. Dava para fazer sem querer, com a tela aberta em duas abas
  -- ou com dois toques no botão em conexão ruim.
  IF _entrega.status = 'devolvido' THEN
    RAISE EXCEPTION 'Esta entrega já foi devolvida';
  END IF;

  IF _quantidade < 0 THEN
    RAISE EXCEPTION 'Quantidade de devolução não pode ser negativa';
  END IF;

  -- funcionario_id e epi_id saem da entrega, não do que o navegador
  -- mandou: é a devolução DESTA entrega, e ninguém de fora escolhe isso.
  INSERT INTO public.entregas (
    funcionario_id, epi_id, quantidade, data, tipo, status,
    observacao, empresa_id, created_by
  ) VALUES (
    _entrega.funcionario_id, _entrega.epi_id, _quantidade, _data,
    'devolucao'::public.tipo_entrega, 'devolvido'::public.status_entrega,
    _observacao, _empresa_alvo, auth.uid()
  )
  RETURNING id INTO _devolucao_id;

  UPDATE public.entregas SET status = 'devolvido'::public.status_entrega WHERE id = _entrega_id;

  RETURN _devolucao_id;
END;
$function$;

-- substituir_entrega_epi volta ao texto da migration 20261103120000
-- (permissões mantidas: CREATE OR REPLACE não mexe nelas).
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
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT * INTO _antiga FROM public.entregas WHERE id = _entrega_antiga_id;
  IF _antiga.id IS NULL THEN
    RAISE EXCEPTION 'Entrega anterior não encontrada';
  END IF;

  _empresa_alvo := COALESCE(_antiga.empresa_id, _empresa_id);
  IF NOT (public.is_super_admin(auth.uid())
          OR public.is_principal(auth.uid())
          OR public.is_in_user_company_tree(auth.uid(), _empresa_alvo)) THEN
    RAISE EXCEPTION 'Sem permissão para substituir EPI desta empresa';
  END IF;

  IF _antiga.status <> 'ativo' THEN
    RAISE EXCEPTION 'Só entrega ativa pode ser substituída';
  END IF;

  IF _antiga.tipo = 'devolucao' THEN
    RAISE EXCEPTION 'Devolução não pode ser substituída';
  END IF;

  INSERT INTO public.entregas (
    funcionario_id, epi_id, quantidade, data, tipo, status,
    observacao, empresa_id, created_by
  ) VALUES (
    _antiga.funcionario_id, _antiga.epi_id, 0, _data,
    'devolucao'::public.tipo_entrega, 'devolvido'::public.status_entrega,
    _observacao, _empresa_alvo, auth.uid()
  )
  RETURNING id INTO _descarte_id;

  UPDATE public.entregas
     SET status = 'substituido'::public.status_entrega
   WHERE id = _entrega_antiga_id;

  RETURN _descarte_id;
END;
$function$;

-- estornar_devolucao_epi volta ao texto lido em PRODUÇÃO em 10/12/2026
-- (supabase/tests/resultados/2026-12-10_funcoes_estorno_permissao_producao.txt;
-- permissões mantidas: CREATE OR REPLACE não mexe nelas).
CREATE OR REPLACE FUNCTION public.estornar_devolucao_epi(_devolucao_id uuid, _entrega_origem_id uuid, _status_restaurado text, _observacao_origem text, _novo_estoque integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _devolucao public.entregas;
  _origem public.entregas;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT * INTO _devolucao FROM public.entregas WHERE id = _devolucao_id;
  IF _devolucao.id IS NULL THEN
    RAISE EXCEPTION 'Devolução não encontrada';
  END IF;

  SELECT * INTO _origem FROM public.entregas WHERE id = _entrega_origem_id;
  IF _origem.id IS NULL THEN
    RAISE EXCEPTION 'Entrega de origem não encontrada';
  END IF;

  IF NOT (public.is_super_admin(auth.uid())
          OR public.is_principal(auth.uid())
          OR public.is_in_user_company_tree(auth.uid(), COALESCE(_devolucao.empresa_id, _origem.empresa_id))) THEN
    RAISE EXCEPTION 'Sem permissão para desfazer devolução desta empresa';
  END IF;

  IF _devolucao.tipo <> 'devolucao' THEN
    RAISE EXCEPTION 'O registro informado não é uma devolução';
  END IF;

  IF _origem.funcionario_id <> _devolucao.funcionario_id
     OR _origem.epi_id <> _devolucao.epi_id THEN
    RAISE EXCEPTION 'A entrega de origem não corresponde a esta devolução';
  END IF;

  UPDATE public.entregas
     SET status = _status_restaurado::public.status_entrega,
         observacao = _observacao_origem
   WHERE id = _entrega_origem_id;

  DELETE FROM public.entregas WHERE id = _devolucao_id;

  IF _novo_estoque IS NOT NULL THEN
    UPDATE public.epis
       SET estoque = GREATEST(_novo_estoque, 0)
     WHERE id = _devolucao.epi_id;
  END IF;
END;
$function$;

DROP FUNCTION public.baixar_epis_desligamento(uuid,date,jsonb);
DROP FUNCTION public.travar_estoque_da_movimentacao(uuid,uuid);
DROP FUNCTION public.registrar_movimentacao_epi(uuid,text,uuid,uuid,uuid,uuid,integer,date,text,uuid,text,text);
DROP FUNCTION public.quantidade_baixada_da_entrega(uuid);
DROP FUNCTION public.empresas_do_mesmo_grupo(uuid,uuid);
DROP INDEX public.entregas_chave_movimentacao_key;
DROP INDEX public.entregas_entrega_origem_id_idx;
ALTER TABLE public.entregas DROP COLUMN entrega_origem_id, DROP COLUMN chave_movimentacao;

DO $$
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.sync_contrato_stock_on_entrega()'::regprocedure)
       IS DISTINCT FROM 'a947ee2602aaa0f658dd3d849fad385f'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.reverse_contrato_stock_on_entrega_delete()'::regprocedure)
       IS DISTINCT FROM '155f9c4944afd8ea38102653530bd979'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.auto_substituicao_epi()'::regprocedure)
       IS DISTINCT FROM '207a76d5c0baa433a29c0fd6fa809442'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.devolver_entrega_epi(uuid,integer,date,text,uuid)'::regprocedure)
       IS DISTINCT FROM '5cd4ca709639c4479f667f558ff552a7'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.substituir_entrega_epi(uuid,date,text,uuid)'::regprocedure)
       IS DISTINCT FROM '316e2fbef5f81e80678027bb485c9450'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.estornar_devolucao_epi(uuid,uuid,text,text,integer)'::regprocedure)
       IS DISTINCT FROM '8ae34ff7880c36c0eaae2be0f5478a15' THEN
    RAISE EXCEPTION 'Rollback não reproduziu o texto original dos gatilhos, da devolução, da substituição e do estorno. Tudo desfeito.';
  END IF;
  IF current_setting('rb.acl_funcoes', true) IS DISTINCT FROM (SELECT md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text, ''), E'\n'
      ORDER BY p.oid::regprocedure::text)) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) THEN
    RAISE EXCEPTION 'Permissão de alguma função existente mudou. Tudo desfeito.';
  END IF;
  IF current_setting('rb.dados', true) IS DISTINCT FROM md5(
      coalesce((SELECT string_agg(id::text||'|'||tipo::text||'|'||status::text||'|'||quantidade, ',' ORDER BY id) FROM public.entregas), '') || '#' ||
      coalesce((SELECT string_agg(id::text||'|'||estoque, ',' ORDER BY id) FROM public.epis), '') || '#' ||
      coalesce((SELECT string_agg(id::text||'|'||coalesce(estoque::text, '-'), ',' ORDER BY id) FROM public.contrato_epis), '')) THEN
    RAISE EXCEPTION 'Algum dado de entregas ou de estoque mudou. Tudo desfeito.';
  END IF;
  IF current_setting('rb.politicas', true) IS DISTINCT FROM (SELECT md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||
      array_to_string(roles, ',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' ORDER BY schemaname, tablename, policyname))
      FROM pg_policies WHERE schemaname IN ('public','storage'))
  OR current_setting('rb.grants', true) IS DISTINCT FROM (SELECT md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type, E'\n'
      ORDER BY table_schema, table_name, grantee, privilege_type))
      FROM information_schema.role_table_grants WHERE table_schema IN ('public','storage')) THEN
    RAISE EXCEPTION 'Política RLS ou GRANT mudou. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
