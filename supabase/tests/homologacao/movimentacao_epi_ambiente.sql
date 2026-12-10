-- =============================================================================
-- HOMOLOGAÇÃO DESCARTÁVEL — Movimentação de EPI (Entrega, Substituição, Perda,
-- Dano). Postgres local, sem ligação com o Supabase, só dados fictícios.
--
-- Reproduz de produção (lido em 10/12/2026, só leitura):
--   * a tabela entregas (colunas, enums, chaves e os 7 gatilhos);
--   * epis, contratos, contrato_epis e contrato_epis_movimentacoes;
--   * as funções de gatilho de estoque com o MESMO TEXTO (a homologação
--     confere o md5 contra o de produção);
--   * as políticas RLS de entregas, epis, contrato_epis,
--     contrato_epis_movimentacoes e contratos com o mesmo texto.
-- audit_trigger vira um gatilho que não faz nada (não interfere no teste).
--
-- Empresas: M (matriz) com filiais F e G; Y (outra matriz); Z (avulsa, com
-- o contrato Z1); X (terceirizada sem vínculo, com trabalhador lotado no
-- contrato Z1).
-- =============================================================================
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
DO $$ BEGIN
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $f$ SELECT nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $f$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
  $f$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE TYPE public.app_role AS ENUM ('super_admin','admin','usuario');
CREATE TYPE public.tipo_entrega AS ENUM ('entrega','troca','devolucao','substituicao','perda','dano');
CREATE TYPE public.status_entrega AS ENUM ('ativo','devolvido','trocado','substituido','perdido','danificado');
CREATE TABLE public.empresa_config (id uuid PRIMARY KEY, nome text, tipo text, empresa_pai_id uuid);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email text, nome text, empresa_id uuid);
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE public.usuarios_liberados (email text, empresa_id uuid, is_principal boolean DEFAULT false,
  ativo boolean DEFAULT true, contrato_id uuid, modulos_permitidos text[]);
CREATE TABLE public.funcionarios (id uuid PRIMARY KEY, nome text, empresa_id uuid, contrato_id uuid, user_id uuid, unidade_id uuid);
CREATE TABLE public.epis (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nome text NOT NULL, ca text, validade date,
  estoque integer NOT NULL DEFAULT 0, empresa_id uuid);
CREATE TABLE public.contratos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nome text, unidade_id uuid, empresa_id uuid);
CREATE TABLE public.contrato_epis (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contrato_id uuid, epi_id uuid,
  estoque integer, empresa_id uuid, created_by uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.contrato_epis_movimentacoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contrato_epi_id uuid NOT NULL,
  contrato_id uuid NOT NULL, epi_id uuid NOT NULL, empresa_id uuid, tipo text NOT NULL DEFAULT 'entrada',
  quantidade integer NOT NULL DEFAULT 0, motivo text, responsavel_nome text, created_by uuid, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.entregas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  funcionario_id uuid NOT NULL REFERENCES public.funcionarios(id) ON DELETE CASCADE,
  epi_id uuid NOT NULL REFERENCES public.epis(id) ON DELETE CASCADE,
  quantidade integer NOT NULL DEFAULT 1,
  data date NOT NULL DEFAULT CURRENT_DATE,
  tipo public.tipo_entrega NOT NULL DEFAULT 'entrega',
  observacao text,
  status public.status_entrega NOT NULL DEFAULT 'ativo',
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  empresa_id uuid REFERENCES public.empresa_config(id) ON DELETE CASCADE,
  assinatura_colaborador text, nome_assinatura text, foto_reconhecimento text,
  unidade_origem_id uuid REFERENCES public.empresa_config(id) ON DELETE SET NULL,
  codigo_verificacao text,
  vida_util_dias integer CHECK ((vida_util_dias IS NULL) OR ((vida_util_dias >= 1) AND (vida_util_dias <= 3650))),
  previsao_substituicao date);

-- Grants como os de produção (privilégios padrão do Supabase nas tabelas).
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
ALTER TABLE public.entregas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.epis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contratos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_epis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_epis_movimentacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funcionarios ENABLE ROW LEVEL SECURITY;
-- As tabelas de apoio de identidade não têm RLS aqui (só as funções as leem).

-- Funções de empresa com o mesmo texto de produção.
CREATE FUNCTION public.is_super_admin(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'super_admin'
  )
$f$;
CREATE FUNCTION public.is_principal(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT EXISTS (
    SELECT 1 FROM usuarios_liberados
    WHERE email = (SELECT email FROM auth.users WHERE id = _user_id)
    AND is_principal = true
  )
$f$;
CREATE FUNCTION public.get_user_empresa_id(_user_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT empresa_id FROM public.profiles WHERE user_id = _user_id LIMIT 1
$f$;
CREATE FUNCTION public.is_in_user_company_tree(_user_id uuid, _empresa_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT EXISTS (
    SELECT 1 FROM empresa_config
    WHERE id = _empresa_id
    AND (
      id = get_user_empresa_id(_user_id)
      OR empresa_pai_id = get_user_empresa_id(_user_id)
    )
  )
$f$;
CREATE FUNCTION public.audit_trigger() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN coalesce(NEW, OLD); END $f$;

CREATE OR REPLACE FUNCTION public.calcular_codigo_verificacao(p_id uuid, p_created_at timestamp with time zone, p_assinatura text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET "TimeZone" TO 'UTC'
 SET search_path TO ''
AS $function$
  select case
    when p_assinatura is null or p_assinatura = '' then null
    else left(
      encode(
        extensions.digest(
          p_id::text || '|' || (to_jsonb(p_created_at) #>> '{}') || '|' || p_assinatura,
          'sha256'
        ),
        'hex'
      ),
      40
    )
  end;
$function$;

CREATE OR REPLACE FUNCTION public.entregas_preencher_codigo()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.codigo_verificacao := public.calcular_codigo_verificacao(
    new.id, new.created_at, new.assinatura_colaborador
  );
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_contrato_target_for_entrega(_funcionario_id uuid, _unidade_id uuid, _selected_epi_id uuid)
 RETURNS TABLE(contrato_id uuid, contrato_epi_id uuid, resolved_epi_id uuid, resolved_empresa_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _func_contrato_id uuid;
  _selected_ca text;
  _selected_nome text;
  _candidate_count integer;
BEGIN
  SELECT f.contrato_id INTO _func_contrato_id
  FROM public.funcionarios f
  WHERE f.id = _funcionario_id;

  SELECT e.ca, e.nome INTO _selected_ca, _selected_nome
  FROM public.epis e
  WHERE e.id = _selected_epi_id;

  IF _selected_nome IS NULL THEN
    RETURN;
  END IF;

  IF _func_contrato_id IS NOT NULL THEN
    RETURN QUERY
    SELECT ce.contrato_id, ce.id, ce.epi_id, ce.empresa_id
    FROM public.contrato_epis ce
    JOIN public.epis ep ON ep.id = ce.epi_id
    WHERE ce.contrato_id = _func_contrato_id
      AND (
        (_selected_ca IS NOT NULL AND ep.ca = _selected_ca)
        OR ((_selected_ca IS NULL OR ep.ca IS NULL) AND lower(ep.nome) = lower(_selected_nome))
      )
    ORDER BY ce.id
    LIMIT 1;

    IF FOUND THEN
      RETURN;
    END IF;
  END IF;

  SELECT count(*) INTO _candidate_count
  FROM public.contrato_epis ce
  JOIN public.contratos c ON c.id = ce.contrato_id
  JOIN public.epis ep ON ep.id = ce.epi_id
  WHERE c.unidade_id = _unidade_id
    AND (
      (_selected_ca IS NOT NULL AND ep.ca = _selected_ca)
      OR ((_selected_ca IS NULL OR ep.ca IS NULL) AND lower(ep.nome) = lower(_selected_nome))
    );

  IF _candidate_count = 1 THEN
    RETURN QUERY
    SELECT ce.contrato_id, ce.id, ce.epi_id, ce.empresa_id
    FROM public.contrato_epis ce
    JOIN public.contratos c ON c.id = ce.contrato_id
    JOIN public.epis ep ON ep.id = ce.epi_id
    WHERE c.unidade_id = _unidade_id
      AND (
        (_selected_ca IS NOT NULL AND ep.ca = _selected_ca)
        OR ((_selected_ca IS NULL OR ep.ca IS NULL) AND lower(ep.nome) = lower(_selected_nome))
      )
    ORDER BY ce.id
    LIMIT 1;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.adjust_epi_stock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _target RECORD;
  _epi_empresa_id uuid;
BEGIN
  IF NEW.tipo IN ('entrega', 'substituicao') THEN
    SELECT empresa_id INTO _epi_empresa_id FROM public.epis WHERE id = NEW.epi_id;

    SELECT * INTO _target
    FROM public.resolve_contrato_target_for_entrega(NEW.funcionario_id, NEW.empresa_id, NEW.epi_id)
    LIMIT 1;

    IF _target.contrato_epi_id IS NOT NULL THEN
      RETURN NEW;
    END IF;

    IF _epi_empresa_id IS DISTINCT FROM NEW.empresa_id THEN
      RETURN NEW;
    END IF;

    UPDATE public.epis
    SET estoque = estoque - NEW.quantidade
    WHERE id = NEW.epi_id;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.restore_epi_stock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _target RECORD;
  _epi_empresa_id uuid;
BEGIN
  IF OLD.tipo IN ('entrega', 'substituicao') THEN
    SELECT empresa_id INTO _epi_empresa_id FROM public.epis WHERE id = OLD.epi_id;

    SELECT * INTO _target
    FROM public.resolve_contrato_target_for_entrega(OLD.funcionario_id, OLD.empresa_id, OLD.epi_id)
    LIMIT 1;

    IF _target.contrato_epi_id IS NOT NULL THEN
      RETURN OLD;
    END IF;

    IF _epi_empresa_id IS DISTINCT FROM OLD.empresa_id THEN
      RETURN OLD;
    END IF;

    UPDATE public.epis
    SET estoque = estoque + OLD.quantidade
    WHERE id = OLD.epi_id;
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

-- Permissões das funções como em produção.
REVOKE ALL ON FUNCTION public.sync_contrato_stock_on_entrega() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reverse_contrato_stock_on_entrega_delete() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_contrato_stock_on_entrega(), public.reverse_contrato_stock_on_entrega_delete() TO service_role;
REVOKE ALL ON FUNCTION public.resolve_contrato_target_for_entrega(uuid,uuid,uuid), public.is_super_admin(uuid),
  public.is_in_user_company_tree(uuid,uuid), public.get_user_empresa_id(uuid), public.is_principal(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_contrato_target_for_entrega(uuid,uuid,uuid), public.is_super_admin(uuid),
  public.is_in_user_company_tree(uuid,uuid), public.get_user_empresa_id(uuid), public.is_principal(uuid) TO authenticated, service_role;


-- Fluxo antigo: a função que encerra a entrega escolhida na tela, com o texto
-- da migration do repositório (supabase/migrations/20261103120000_devolucao_epi_atomica.sql).
-- Serve para provar que o fluxo antigo de substituição continua funcionando.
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
REVOKE EXECUTE ON FUNCTION public.substituir_entrega_epi(uuid, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.substituir_entrega_epi(uuid, date, text, uuid) TO authenticated;

-- Devolução da tela antiga, com o texto da migration do repositório
-- (supabase/migrations/20261103120000_devolucao_epi_atomica.sql). A migration
-- pendente confere o md5 deste texto antes de trocá-lo; se produção estiver
-- diferente, ela para sem mudar nada.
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
REVOKE EXECUTE ON FUNCTION public.devolver_entrega_epi(uuid, integer, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.devolver_entrega_epi(uuid, integer, date, text, uuid) TO authenticated;

-- Estorno de devolução com o texto de PRODUÇÃO, lido em 10/12/2026 (revisão 5;
-- supabase/tests/resultados/2026-12-10_funcoes_estorno_permissao_producao.txt).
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
REVOKE ALL ON FUNCTION public.estornar_devolucao_epi(uuid, uuid, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estornar_devolucao_epi(uuid, uuid, text, text, integer) TO authenticated, service_role;

-- Os 7 gatilhos de produção.
CREATE TRIGGER audit_entregas AFTER INSERT OR DELETE OR UPDATE ON public.entregas FOR EACH ROW EXECUTE FUNCTION audit_trigger();
CREATE TRIGGER on_entrega_created AFTER INSERT ON public.entregas FOR EACH ROW EXECUTE FUNCTION adjust_epi_stock();
CREATE TRIGGER on_entrega_deleted BEFORE DELETE ON public.entregas FOR EACH ROW EXECUTE FUNCTION restore_epi_stock();
CREATE TRIGGER trg_auto_substituicao AFTER INSERT ON public.entregas FOR EACH ROW EXECUTE FUNCTION auto_substituicao_epi();
CREATE TRIGGER trg_entregas_codigo_verificacao BEFORE INSERT OR UPDATE OF assinatura_colaborador, created_at ON public.entregas FOR EACH ROW EXECUTE FUNCTION entregas_preencher_codigo();
CREATE TRIGGER trg_reverse_contrato_stock BEFORE DELETE ON public.entregas FOR EACH ROW EXECUTE FUNCTION reverse_contrato_stock_on_entrega_delete();
CREATE TRIGGER trg_sync_contrato_stock AFTER INSERT ON public.entregas FOR EACH ROW EXECUTE FUNCTION sync_contrato_stock_on_entrega();

-- Políticas com o texto de produção.
\i supabase/tests/homologacao/movimentacao_epi_politicas.sql
-- funcionarios: as 9 políticas de produção, com o texto lido em 10/12/2026
-- (supabase/tests/resultados/2026-12-10_funcionarios_politicas_producao.txt).
-- has_permission com o texto REAL de produção, lido em 10/12/2026 (revisão 5;
-- supabase/tests/resultados/2026-12-10_funcoes_estorno_permissao_producao.txt).
-- Na revisão 4 era simulada (sempre falso).
CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    public.is_super_admin(_user_id)
    OR public.is_principal(_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.usuarios_liberados u
      WHERE u.email = (SELECT email FROM auth.users WHERE id = _user_id)
        AND COALESCE(u.ativo, true) = true
        AND (
          _permission = ANY(u.modulos_permitidos)
          OR split_part(_permission, ':', 1) = ANY(u.modulos_permitidos)
        )
    )
$function$;
-- Permissões como em produção: PUBLIC, anon, authenticated e service_role.
GRANT EXECUTE ON FUNCTION public.has_permission(uuid,text) TO anon, authenticated, service_role;
CREATE POLICY "Super admin full access funcionarios" ON public.funcionarios AS PERMISSIVE FOR ALL TO authenticated USING (is_super_admin(auth.uid()));
CREATE POLICY "Tenant delete funcionarios" ON public.funcionarios AS PERMISSIVE FOR DELETE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant insert funcionarios" ON public.funcionarios AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant read funcionarios by unidade" ON public.funcionarios AS PERMISSIVE FOR SELECT TO authenticated USING ((unidade_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Tenant read funcionarios from parent company" ON public.funcionarios AS PERMISSIVE FOR SELECT TO authenticated USING ((empresa_id IN ( SELECT empresa_config.empresa_pai_id
   FROM empresa_config
  WHERE (empresa_config.id = get_user_empresa_id(auth.uid())))));
CREATE POLICY "Tenant update funcionarios" ON public.funcionarios AS PERMISSIVE FOR UPDATE TO authenticated USING ((empresa_id = get_user_empresa_id(auth.uid())));
CREATE POLICY "Users read own funcionario" ON public.funcionarios AS PERMISSIVE FOR SELECT TO authenticated USING ((user_id = auth.uid()));
CREATE POLICY funcionarios_isolation_all ON public.funcionarios AS PERMISSIVE FOR ALL TO authenticated USING ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id))) WITH CHECK ((is_super_admin(auth.uid()) OR is_in_user_company_tree(auth.uid(), empresa_id)));
CREATE POLICY funcionarios_rh_select_v3 ON public.funcionarios AS PERMISSIVE FOR SELECT TO authenticated USING ((has_permission(auth.uid(), 'portal_rh:funcionarios:visualizar'::text) AND is_in_user_company_tree(auth.uid(), empresa_id)));

-- -------------------------------------------------------------------------
-- Dados fictícios
-- -------------------------------------------------------------------------
INSERT INTO public.empresa_config VALUES
 ('00000000-0000-0000-0000-00000000000a','Empresa M (fictícia)','matriz',NULL),
 ('00000000-0000-0000-0000-00000000000f','Filial F (fictícia)','filial','00000000-0000-0000-0000-00000000000a'),
 ('00000000-0000-0000-0000-00000000000b','Empresa Y (fictícia)','matriz',NULL),
 ('00000000-0000-0000-0000-00000000000c','Empresa Z (fictícia)','matriz',NULL),
 ('00000000-0000-0000-0000-00000000000e','Filial G (fictícia)','filial','00000000-0000-0000-0000-00000000000a'),
 ('00000000-0000-0000-0000-00000000000d','Terceirizada X (fictícia)','matriz',NULL);
INSERT INTO auth.users VALUES
 ('11111111-0000-0000-0000-000000000001','tecnico.m@ficticio.test'),
 ('11111111-0000-0000-0000-000000000002','tecnico.y@ficticio.test'),
 ('11111111-0000-0000-0000-000000000003','super@ficticio.test'),
 ('11111111-0000-0000-0000-000000000004','contrato.z@ficticio.test'),
 ('11111111-0000-0000-0000-000000000005','tecnico.f@ficticio.test'),
 ('11111111-0000-0000-0000-000000000006','principal.m@ficticio.test'),
 ('11111111-0000-0000-0000-000000000007','principal.y@ficticio.test'),
 ('11111111-0000-0000-0000-000000000008','rh.m@ficticio.test'),
 ('11111111-0000-0000-0000-000000000009','rh.inativo@ficticio.test'),
 ('11111111-0000-0000-0000-000000000010','rh.semempresa@ficticio.test');
INSERT INTO public.profiles VALUES
 ('11111111-0000-0000-0000-000000000001','tecnico.m@ficticio.test','Técnico M','00000000-0000-0000-0000-00000000000a'),
 ('11111111-0000-0000-0000-000000000002','tecnico.y@ficticio.test','Técnico Y','00000000-0000-0000-0000-00000000000b'),
 ('11111111-0000-0000-0000-000000000003','super@ficticio.test','Super','00000000-0000-0000-0000-00000000000c'),
 ('11111111-0000-0000-0000-000000000004','contrato.z@ficticio.test','Contrato Z','00000000-0000-0000-0000-00000000000c'),
 ('11111111-0000-0000-0000-000000000005','tecnico.f@ficticio.test','Técnico F','00000000-0000-0000-0000-00000000000f'),
 ('11111111-0000-0000-0000-000000000006','principal.m@ficticio.test','Principal M','00000000-0000-0000-0000-00000000000a'),
 ('11111111-0000-0000-0000-000000000007','principal.y@ficticio.test','Principal Y','00000000-0000-0000-0000-00000000000b'),
 ('11111111-0000-0000-0000-000000000008','rh.m@ficticio.test','RH M','00000000-0000-0000-0000-00000000000a'),
 ('11111111-0000-0000-0000-000000000009','rh.inativo@ficticio.test','RH inativo','00000000-0000-0000-0000-00000000000a');
INSERT INTO public.user_roles VALUES ('11111111-0000-0000-0000-000000000003','super_admin');
INSERT INTO public.contratos VALUES ('cccccccc-0000-0000-0000-00000000000c','Contrato Z1','00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000c');
INSERT INTO public.usuarios_liberados (email, empresa_id, contrato_id) VALUES
 ('contrato.z@ficticio.test','00000000-0000-0000-0000-00000000000c','cccccccc-0000-0000-0000-00000000000c');
INSERT INTO public.usuarios_liberados (email, empresa_id, is_principal) VALUES
 ('principal.m@ficticio.test','00000000-0000-0000-0000-00000000000a',true),
 ('principal.y@ficticio.test','00000000-0000-0000-0000-00000000000b',true);
-- Revisão 5: usuários de RH (permissão portal_rh) para a política funcionarios_rh_select_v3.
INSERT INTO public.usuarios_liberados (email, empresa_id, ativo, modulos_permitidos) VALUES
 ('rh.m@ficticio.test','00000000-0000-0000-0000-00000000000a',true,ARRAY['portal_rh']),
 ('rh.inativo@ficticio.test','00000000-0000-0000-0000-00000000000a',false,ARRAY['portal_rh']),
 ('rh.semempresa@ficticio.test',NULL,true,ARRAY['portal_rh:funcionarios:visualizar']);
INSERT INTO public.funcionarios (id, nome, empresa_id, contrato_id, unidade_id) VALUES
 ('22222222-0000-0000-0000-00000000000a','Trabalhador M (fictício)','00000000-0000-0000-0000-00000000000a',NULL,NULL),
 ('22222222-0000-0000-0000-00000000000f','Trabalhador F (fictício)','00000000-0000-0000-0000-00000000000f',NULL,NULL),
 ('22222222-0000-0000-0000-00000000000b','Trabalhador Y (fictício)','00000000-0000-0000-0000-00000000000b',NULL,NULL),
 ('22222222-0000-0000-0000-00000000000c','Trabalhador Z do contrato (fictício)','00000000-0000-0000-0000-00000000000c','cccccccc-0000-0000-0000-00000000000c',NULL),
 ('22222222-0000-0000-0000-00000000000e','Trabalhador G (fictício)','00000000-0000-0000-0000-00000000000e',NULL,NULL),
 ('22222222-0000-0000-0000-00000000000d','Trabalhador X terceirizado no contrato Z1 (fictício)','00000000-0000-0000-0000-00000000000d','cccccccc-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000c');
INSERT INTO public.epis (id, nome, ca, validade, estoque, empresa_id) VALUES
 ('33333333-0000-0000-0000-0000000000a1','Capacete (fictício)','10001','2030-01-01',10,'00000000-0000-0000-0000-00000000000a'),
 ('33333333-0000-0000-0000-0000000000a2','Luva (fictícia)','10002','2030-01-01',2,'00000000-0000-0000-0000-00000000000a'),
 ('33333333-0000-0000-0000-0000000000a3','Óculos CA vencido (fictício)','10003','2020-01-01',5,'00000000-0000-0000-0000-00000000000a'),
 ('33333333-0000-0000-0000-0000000000b1','Bota Y (fictícia)','20001','2030-01-01',10,'00000000-0000-0000-0000-00000000000b'),
 ('33333333-0000-0000-0000-0000000000c1','Protetor auricular Z (fictício)','30001','2030-01-01',0,'00000000-0000-0000-0000-00000000000c'),
 ('33333333-0000-0000-0000-0000000000a4','Botina M (fictícia)','10004','2030-01-01',100,'00000000-0000-0000-0000-00000000000a'),
 ('33333333-0000-0000-0000-0000000000a5','Óculos K, 1 unidade (fictício)','10005','2030-01-01',1,'00000000-0000-0000-0000-00000000000a'),
 ('33333333-0000-0000-0000-0000000000f1','Capacete F (fictício)','10001','2030-01-01',5,'00000000-0000-0000-0000-00000000000f'),
 ('33333333-0000-0000-0000-0000000000e1','Luva G (fictícia)','40001','2030-01-01',3,'00000000-0000-0000-0000-00000000000e');
INSERT INTO public.contrato_epis (id, contrato_id, epi_id, estoque, empresa_id) VALUES
 ('44444444-0000-0000-0000-0000000000c1','cccccccc-0000-0000-0000-00000000000c','33333333-0000-0000-0000-0000000000c1',3,'00000000-0000-0000-0000-00000000000c');
