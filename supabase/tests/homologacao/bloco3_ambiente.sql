-- =============================================================================
-- Homologação LOCAL do Bloco 3 (extintores) — Postgres descartável
-- =============================================================================
-- Mesma estrutura de produção (lida em 09/12/2026, somente leitura): as 4
-- tabelas com as colunas e chaves que importam, os 3 gatilhos e suas funções,
-- a view vw_extintores_situacao, a função pública do QR Code, a tabela
-- conformidades com as 9 políticas de produção (o gatilho de inspeção grava
-- nela) e as funções de empresa com o texto exato de produção.
-- Só dados fictícios.
-- =============================================================================

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;

-- Apoio
CREATE TABLE public.empresa_config (id uuid PRIMARY KEY, nome text, empresa_pai_id uuid);
CREATE TABLE public.contratos (id uuid PRIMARY KEY);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email text, empresa_id uuid);
CREATE TABLE public.usuario_empresas (email text, empresa_id uuid);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.user_active_empresa (user_id uuid PRIMARY KEY, empresa_id uuid NOT NULL);
CREATE TABLE public.usuarios_liberados (email text, empresa_id uuid, ativo boolean, is_principal boolean DEFAULT false);

-- Funções de empresa (texto de produção)
CREATE FUNCTION public.is_super_admin(_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'super_admin') $$;
CREATE FUNCTION public.get_user_empresa_id(_user_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT empresa_id FROM public.profiles WHERE user_id = _user_id LIMIT 1 $$;
CREATE FUNCTION public.is_principal(_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM usuarios_liberados
    WHERE email = (SELECT email FROM auth.users WHERE id = _user_id) AND is_principal = true) $$;
CREATE FUNCTION public.is_in_user_company_tree(_user_id uuid, _empresa_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM empresa_config WHERE id = _empresa_id
    AND (id = get_user_empresa_id(_user_id) OR empresa_pai_id = get_user_empresa_id(_user_id))) $$;
CREATE FUNCTION public.get_user_empresas(_user_id uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH base AS (
    SELECT empresa_id FROM public.profiles WHERE user_id = _user_id AND empresa_id IS NOT NULL
    UNION
    SELECT ue.empresa_id FROM public.usuario_empresas ue
      JOIN public.profiles p ON lower(p.email) = lower(ue.email) WHERE p.user_id = _user_id)
  SELECT COALESCE(array_agg(DISTINCT e), ARRAY[]::uuid[])
  FROM (SELECT empresa_id AS e FROM base
        UNION SELECT ec.id AS e FROM public.empresa_config ec JOIN base b ON ec.empresa_pai_id = b.empresa_id) s
  WHERE e IS NOT NULL $$;
CREATE FUNCTION public.is_empresa_authorized(_user_id uuid, _empresa_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _empresa_id IS NOT NULL
     AND (public.is_super_admin(_user_id) OR _empresa_id = ANY(public.get_user_empresas(_user_id))) $$;
CREATE FUNCTION public.get_active_empresa_id(_user_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN public.is_super_admin(_user_id)
    THEN (SELECT empresa_id FROM public.user_active_empresa WHERE user_id = _user_id)
    ELSE COALESCE((SELECT empresa_id FROM public.user_active_empresa WHERE user_id = _user_id),
                  (SELECT empresa_id FROM public.profiles WHERE user_id = _user_id LIMIT 1)) END $$;
CREATE FUNCTION public.is_active_empresa(_user_id uuid, _empresa_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _empresa_id IS NOT NULL
     AND _empresa_id = public.get_active_empresa_id(_user_id)
     AND public.is_empresa_authorized(_user_id, _empresa_id) $$;

-- conformidades (colunas usadas pelo gatilho) + as 9 políticas de produção
CREATE SEQUENCE public.conformidades_numero_seq;
CREATE TABLE public.conformidades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero integer NOT NULL DEFAULT nextval('conformidades_numero_seq'),
  empresa_id uuid, data_inspecao date NOT NULL DEFAULT CURRENT_DATE,
  situacao_detectada text NOT NULL, gravidade text NOT NULL DEFAULT 'LEVE',
  status text NOT NULL DEFAULT 'PENDENTE', local text, foto_antes text, referencia_normativa text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.conformidades ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Principal delete conformidades company tree" ON public.conformidades FOR DELETE TO authenticated USING (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Principal insert conformidades company tree" ON public.conformidades FOR INSERT TO authenticated WITH CHECK (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Principal read conformidades company tree"   ON public.conformidades FOR SELECT TO authenticated USING (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Principal update conformidades company tree" ON public.conformidades FOR UPDATE TO authenticated USING (is_principal(auth.uid()) AND is_in_user_company_tree(auth.uid(), empresa_id));
CREATE POLICY "Super admin full access conformidades"       ON public.conformidades FOR ALL TO authenticated USING (is_super_admin(auth.uid())) WITH CHECK (is_super_admin(auth.uid()));
CREATE POLICY "Tenant delete conformidades" ON public.conformidades FOR DELETE TO authenticated USING (empresa_id = get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant insert conformidades" ON public.conformidades FOR INSERT TO authenticated WITH CHECK (empresa_id = get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant read conformidades"   ON public.conformidades FOR SELECT TO authenticated USING (empresa_id = get_user_empresa_id(auth.uid()));
CREATE POLICY "Tenant update conformidades" ON public.conformidades FOR UPDATE TO authenticated USING (empresa_id = get_user_empresa_id(auth.uid()));

-- As 4 tabelas dos extintores (colunas de produção)
CREATE TABLE public.extintores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa_config(id),
  contrato_id uuid REFERENCES public.contratos(id),
  numero text NOT NULL, agente text NOT NULL, classes text, capacidade numeric NOT NULL,
  unidade_capacidade text NOT NULL DEFAULT 'kg', fabricante text, numero_cilindro text, ano_fabricacao integer,
  selo_inmetro text, local_setor text, local_descricao text, latitude numeric, longitude numeric,
  status text NOT NULL DEFAULT 'ATIVO', motivo_baixa text,
  data_ultima_recarga date, data_proxima_recarga date, data_ultimo_teste_hidrostatico date, data_proximo_teste_hidrostatico date,
  data_ultima_inspecao date, ultima_inspecao_resultado text,
  qr_token uuid NOT NULL DEFAULT gen_random_uuid(), observacoes text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.extintor_inspecoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  extintor_id uuid NOT NULL REFERENCES public.extintores(id),
  empresa_id uuid NOT NULL REFERENCES public.empresa_config(id),
  inspetor_id uuid REFERENCES auth.users(id), inspetor_nome text,
  data_inspecao date NOT NULL DEFAULT CURRENT_DATE,
  acesso_desobstruido boolean NOT NULL DEFAULT true, sinalizacao_conforme boolean NOT NULL DEFAULT true,
  altura_instalacao_conforme boolean NOT NULL DEFAULT true, lacre_intacto boolean NOT NULL DEFAULT true,
  pino_seguranca_presente boolean NOT NULL DEFAULT true, manometro_pressao_adequada boolean NOT NULL DEFAULT true,
  manga_bico_sem_obstrucao boolean NOT NULL DEFAULT true, cilindro_sem_corrosao_ou_dano boolean NOT NULL DEFAULT true,
  rotulo_instrucoes_legivel boolean NOT NULL DEFAULT true, selo_inmetro_presente boolean NOT NULL DEFAULT true,
  quadro_demarcacao_piso_ok boolean NOT NULL DEFAULT true,
  resultado text NOT NULL, observacoes text, foto_url text,
  conformidade_gerada_id uuid REFERENCES public.conformidades(id),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.extintor_manutencoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  extintor_id uuid NOT NULL REFERENCES public.extintores(id),
  empresa_id uuid NOT NULL REFERENCES public.empresa_config(id),
  tipo text NOT NULL, tipo_servico text, nivel_manutencao integer,
  data_manutencao date NOT NULL DEFAULT CURRENT_DATE, data_servico date, data_validade_etiqueta date, data_proxima_prevista date,
  empresa_prestadora text, cnpj_prestadora text, registro_inmetro_prestadora text, numero_os text,
  selo_inmetro text, numero_novo_selo_inmetro text, custo numeric, laudo_url text, observacoes text,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.extintores_cadastros_apoio (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa_config(id),
  tipo text NOT NULL, nome text NOT NULL, setor_pai text,
  created_at timestamptz NOT NULL DEFAULT now());

-- Gatilhos (texto de produção)
CREATE FUNCTION public.ext_set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
begin
  new.updated_at := now();
  return new;
end; $$;
CREATE FUNCTION public.ext_trg_apos_inspecao() RETURNS trigger LANGUAGE plpgsql AS $$
declare
  v_ext record;
  v_nc_id uuid;
  v_motivos text := '';
  v_proximo_num integer;
begin
  select numero, local_setor, local_descricao, empresa_id
    into v_ext
    from public.extintores
   where id = new.extintor_id;

  new.empresa_id := coalesce(new.empresa_id, v_ext.empresa_id);

  update public.extintores
  set data_ultima_inspecao = new.data_inspecao,
      ultima_inspecao_resultado = new.resultado
  where id = new.extintor_id;

  if new.resultado = 'NAO_CONFORME' then
    if not new.acesso_desobstruido          then v_motivos := v_motivos || 'Acesso obstruído; '; end if;
    if not new.sinalizacao_conforme         then v_motivos := v_motivos || 'Sinalização ausente/inconforme; '; end if;
    if not new.lacre_intacto                then v_motivos := v_motivos || 'Lacre violado ou ausente; '; end if;
    if not new.pino_seguranca_presente      then v_motivos := v_motivos || 'Pino de segurança ausente; '; end if;
    if not new.manometro_pressao_adequada   then v_motivos := v_motivos || 'Pressão fora da faixa verde; '; end if;
    if not new.manga_bico_sem_obstrucao     then v_motivos := v_motivos || 'Mangueira/bico danificado ou obstruído; '; end if;
    if not new.cilindro_sem_corrosao_ou_dano then v_motivos := v_motivos || 'Cilindro com corrosão ou dano; '; end if;
    if not new.rotulo_instrucoes_legivel    then v_motivos := v_motivos || 'Rótulo ilegível; '; end if;
    if not new.selo_inmetro_presente        then v_motivos := v_motivos || 'Selo Inmetro ausente; '; end if;
    if not new.quadro_demarcacao_piso_ok    then v_motivos := v_motivos || 'Demarcação de piso inadequada; '; end if;
    if not new.altura_instalacao_conforme   then v_motivos := v_motivos || 'Altura de instalação fora do padrão; '; end if;

    select coalesce(max(numero), 0) + 1 into v_proximo_num
      from public.conformidades where empresa_id = v_ext.empresa_id;

    insert into public.conformidades (numero, empresa_id, data_inspecao, situacao_detectada, gravidade,
                                      status, local, foto_antes, referencia_normativa)
    values (v_proximo_num, v_ext.empresa_id, new.data_inspecao,
      format('Extintor TAG %s: reprovado na inspeção mensal NR-23. Apontamentos: %s Observações: %s',
             v_ext.numero, v_motivos, coalesce(new.observacoes, '—')),
      'ALTA', 'ABERTA',
      coalesce(v_ext.local_setor || ' - ' || coalesce(v_ext.local_descricao, ''), 'Local não informado'),
      new.foto_url, 'NR-23 / NBR 12962')
    returning id into v_nc_id;

    new.conformidade_gerada_id := v_nc_id;
  end if;
  return new;
end; $$;
CREATE FUNCTION public.ext_trg_apos_manutencao() RETURNS trigger LANGUAGE plpgsql AS $$
declare
  v_tipo text; v_data date; v_val date;
begin
  if new.empresa_id is null then
    select empresa_id into new.empresa_id from public.extintores where id = new.extintor_id;
  end if;
  v_tipo := coalesce(new.tipo, new.tipo_servico);
  v_data := coalesce(new.data_manutencao, new.data_servico, current_date);
  v_val  := coalesce(new.data_validade_etiqueta, new.data_proxima_prevista, v_data + interval '1 year');
  if v_tipo in ('RECARGA', 'RECARGA_ANUAL') then
    update public.extintores
    set data_ultima_recarga = v_data, data_proxima_recarga = v_val,
        selo_inmetro = coalesce(new.selo_inmetro, new.numero_novo_selo_inmetro, selo_inmetro), status = 'ATIVO'
    where id = new.extintor_id;
  elsif v_tipo in ('TESTE_HIDROSTATICO') then
    update public.extintores
    set data_ultimo_teste_hidrostatico = v_data, data_proximo_teste_hidrostatico = v_data + interval '5 years',
        data_ultima_recarga = coalesce(data_ultima_recarga, v_data), data_proxima_recarga = v_val,
        selo_inmetro = coalesce(new.selo_inmetro, new.numero_novo_selo_inmetro, selo_inmetro), status = 'ATIVO'
    where id = new.extintor_id;
  elsif v_tipo = 'BAIXA' then
    update public.extintores set status = 'BAIXADO' where id = new.extintor_id;
  end if;
  return new;
end; $$;
CREATE TRIGGER trg_extintores_updated_at BEFORE UPDATE ON public.extintores FOR EACH ROW EXECUTE FUNCTION public.ext_set_updated_at();
CREATE TRIGGER trg_ext_apos_inspecao BEFORE INSERT ON public.extintor_inspecoes FOR EACH ROW EXECUTE FUNCTION public.ext_trg_apos_inspecao();
CREATE TRIGGER trg_ext_apos_manutencao BEFORE INSERT ON public.extintor_manutencoes FOR EACH ROW EXECUTE FUNCTION public.ext_trg_apos_manutencao();

-- Função pública do QR Code (texto de produção, só os campos usados)
CREATE FUNCTION public.extintor_consultar_qr(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_ext record; v_empresa_nome text; v_inspecoes jsonb; v_manutencoes jsonb;
BEGIN
  SELECT e.* INTO v_ext FROM public.extintores e
   WHERE (e.qr_token::text = p_token OR e.id::text = p_token) LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('encontrado', false); END IF;
  SELECT nome INTO v_empresa_nome FROM public.empresa_config WHERE id = v_ext.empresa_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'resultado', i.resultado)), '[]'::jsonb)
    INTO v_inspecoes FROM public.extintor_inspecoes i WHERE i.extintor_id = v_ext.id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'tipo', m.tipo)), '[]'::jsonb)
    INTO v_manutencoes FROM public.extintor_manutencoes m WHERE m.extintor_id = v_ext.id;
  RETURN jsonb_build_object('encontrado', true, 'extintor', to_jsonb(v_ext),
    'empresa_nome', coalesce(v_empresa_nome, 'Empresa Cadastrada'),
    'inspecoes', v_inspecoes, 'manutencoes', v_manutencoes);
END; $$;

-- View (texto de produção), dono = postgres, sem security_invoker
CREATE VIEW public.vw_extintores_situacao AS
 SELECT e.id, e.empresa_id, e.contrato_id, e.numero, e.agente, e.classes, e.capacidade, e.unidade_capacidade,
    e.fabricante, e.numero_cilindro, e.ano_fabricacao, e.selo_inmetro, e.local_setor, e.local_descricao,
    e.latitude, e.longitude, e.status, e.motivo_baixa, e.data_ultima_recarga, e.data_proxima_recarga,
    e.data_ultimo_teste_hidrostatico, e.data_proximo_teste_hidrostatico,
    COALESCE(ui.data_inspecao, e.data_ultima_inspecao) AS data_ultima_inspecao,
    COALESCE(ui.resultado, e.ultima_inspecao_resultado) AS ultima_inspecao_resultado,
    e.qr_token, e.observacoes, e.created_at, e.updated_at,
    CASE
      WHEN e.status = 'BAIXADO' THEN 'BAIXADO'
      WHEN e.status = 'EM_MANUTENCAO' THEN 'CRITICO'
      WHEN COALESCE(ui.resultado, e.ultima_inspecao_resultado) = 'NAO_CONFORME' THEN 'CRITICO'
      WHEN e.data_proxima_recarga < CURRENT_DATE THEN 'CRITICO'
      WHEN e.data_proximo_teste_hidrostatico < CURRENT_DATE THEN 'CRITICO'
      WHEN COALESCE(ui.data_inspecao, e.data_ultima_inspecao) IS NULL
        OR COALESCE(ui.data_inspecao, e.data_ultima_inspecao) < (CURRENT_DATE - '35 days'::interval) THEN 'ATENCAO'
      WHEN e.data_proxima_recarga >= CURRENT_DATE AND e.data_proxima_recarga <= (CURRENT_DATE + '30 days'::interval) THEN 'ATENCAO'
      WHEN e.data_proximo_teste_hidrostatico >= CURRENT_DATE AND e.data_proximo_teste_hidrostatico <= (CURRENT_DATE + '60 days'::interval) THEN 'ATENCAO'
      ELSE 'OK'
    END AS situacao_geral
   FROM extintores e
   LEFT JOIN LATERAL (SELECT extintor_inspecoes.data_inspecao, extintor_inspecoes.resultado
                        FROM extintor_inspecoes WHERE extintor_inspecoes.extintor_id = e.id
                       ORDER BY extintor_inspecoes.data_inspecao DESC LIMIT 1) ui ON true;

-- GRANTs como em produção (tudo para anon, authenticated, service_role)
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;

-- RLS e as 7 políticas de produção
ALTER TABLE public.extintores                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extintor_inspecoes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extintor_manutencoes       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extintores_cadastros_apoio ENABLE ROW LEVEL SECURITY;
CREATE POLICY extintores_all_auth       ON public.extintores                 FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY extintores_anon_read      ON public.extintores                 FOR SELECT TO anon USING (true);
CREATE POLICY ext_inspecoes_all_auth    ON public.extintor_inspecoes         FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY ext_inspecoes_anon_read   ON public.extintor_inspecoes         FOR SELECT TO anon USING (true);
CREATE POLICY ext_manutencoes_all_auth  ON public.extintor_manutencoes       FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY ext_manutencoes_anon_read ON public.extintor_manutencoes       FOR SELECT TO anon USING (true);
CREATE POLICY ext_apoio_all_auth        ON public.extintores_cadastros_apoio FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Pessoas e empresas fictícias
INSERT INTO public.empresa_config VALUES
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'EMPRESA A (ficticia)', NULL),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'EMPRESA B (ficticia)', NULL);
INSERT INTO auth.users VALUES
  ('a1a1a1a1-0000-0000-0000-0000000000a1', 'ativo.a@teste.invalid'),
  ('a2a2a2a2-0000-0000-0000-0000000000a2', 'inativo.a@teste.invalid'),
  ('b1b1b1b1-0000-0000-0000-0000000000b1', 'ativo.b@teste.invalid'),
  ('99999999-0000-0000-0000-000000000099', 'super@teste.invalid');
INSERT INTO public.profiles VALUES
  ('a1a1a1a1-0000-0000-0000-0000000000a1', 'ativo.a@teste.invalid',   'aaaaaaaa-0000-0000-0000-00000000000a'),
  ('a2a2a2a2-0000-0000-0000-0000000000a2', 'inativo.a@teste.invalid', 'aaaaaaaa-0000-0000-0000-00000000000a'),
  ('b1b1b1b1-0000-0000-0000-0000000000b1', 'ativo.b@teste.invalid',   'bbbbbbbb-0000-0000-0000-00000000000b'),
  ('99999999-0000-0000-0000-000000000099', 'super@teste.invalid',     NULL);
INSERT INTO public.usuarios_liberados VALUES
  ('ativo.a@teste.invalid',   'aaaaaaaa-0000-0000-0000-00000000000a', true,  false),
  ('inativo.a@teste.invalid', 'aaaaaaaa-0000-0000-0000-00000000000a', false, false),
  ('ativo.b@teste.invalid',   'bbbbbbbb-0000-0000-0000-00000000000b', true,  false);
INSERT INTO public.user_roles VALUES ('99999999-0000-0000-0000-000000000099', 'super_admin');
INSERT INTO public.user_active_empresa VALUES
  ('a1a1a1a1-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-00000000000a'),
  ('b1b1b1b1-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-00000000000b'),
  ('99999999-0000-0000-0000-000000000099', 'aaaaaaaa-0000-0000-0000-00000000000a');

-- Um extintor em cada empresa, com 1 inspeção, 1 manutenção e 1 cadastro de apoio
INSERT INTO public.extintores (id, empresa_id, numero, agente, capacidade, qr_token) VALUES
  ('e000000a-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'A-01', 'PQS', 4, 'f000000a-0000-0000-0000-00000000000a'),
  ('e000000b-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-00000000000b', 'B-01', 'CO2', 6, 'f000000b-0000-0000-0000-00000000000b');
INSERT INTO public.extintor_inspecoes (extintor_id, empresa_id, resultado) VALUES
  ('e000000a-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'CONFORME'),
  ('e000000b-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-00000000000b', 'CONFORME');
INSERT INTO public.extintor_manutencoes (extintor_id, empresa_id, tipo) VALUES
  ('e000000a-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'RECARGA'),
  ('e000000b-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-00000000000b', 'RECARGA');
INSERT INTO public.extintores_cadastros_apoio (empresa_id, tipo, nome) VALUES
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'SETOR', 'Setor A'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'SETOR', 'Setor B');
