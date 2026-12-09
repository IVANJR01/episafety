-- =============================================================================
-- Homologação LOCAL do Bloco 2 — banco Postgres descartável, fora do Supabase
-- =============================================================================
-- Recria só o necessário para testar o Bloco 2, com a MESMA estrutura de
-- produção (colunas, chaves, RLS e as 6 políticas, conforme a consulta
-- bloco2_dependencias.sql de 09/12/2026) e as funções de empresa copiadas das
-- migrations (is_super_admin, get_user_empresas, is_empresa_authorized,
-- get_active_empresa_id, is_active_empresa). Nenhum dado real.
-- =============================================================================

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

-- Tabelas de apoio (só as colunas que as funções usam)
CREATE TABLE public.empresa_config (id uuid PRIMARY KEY, nome text, empresa_pai_id uuid);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email text, empresa_id uuid);
CREATE TABLE public.usuario_empresas (email text, empresa_id uuid);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.user_active_empresa (user_id uuid PRIMARY KEY, empresa_id uuid NOT NULL);

-- Funções de empresa (texto das migrations)
CREATE FUNCTION public.is_super_admin(_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'super_admin')
$$;
CREATE FUNCTION public.get_user_empresas(_user_id uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH base AS (
    SELECT empresa_id FROM public.profiles WHERE user_id = _user_id AND empresa_id IS NOT NULL
    UNION
    SELECT ue.empresa_id FROM public.usuario_empresas ue
      JOIN public.profiles p ON lower(p.email) = lower(ue.email) WHERE p.user_id = _user_id
  )
  SELECT COALESCE(array_agg(DISTINCT e), ARRAY[]::uuid[])
  FROM (SELECT empresa_id AS e FROM base
        UNION SELECT ec.id FROM public.empresa_config ec JOIN base b ON ec.empresa_pai_id = b.empresa_id) s
  WHERE e IS NOT NULL;
$$;
CREATE FUNCTION public.is_empresa_authorized(_user_id uuid, _empresa_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _empresa_id IS NOT NULL
     AND (public.is_super_admin(_user_id) OR _empresa_id = ANY(public.get_user_empresas(_user_id)));
$$;
CREATE FUNCTION public.get_active_empresa_id(_user_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.is_super_admin(_user_id)
    THEN (SELECT empresa_id FROM public.user_active_empresa WHERE user_id = _user_id)
    ELSE COALESCE((SELECT empresa_id FROM public.user_active_empresa WHERE user_id = _user_id),
                  (SELECT empresa_id FROM public.profiles WHERE user_id = _user_id LIMIT 1)) END;
$$;
CREATE FUNCTION public.is_active_empresa(_user_id uuid, _empresa_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _empresa_id IS NOT NULL
     AND _empresa_id = public.get_active_empresa_id(_user_id)
     AND public.is_empresa_authorized(_user_id, _empresa_id);
$$;

-- As 3 tabelas, idênticas às de produção
CREATE TABLE public.sst_documento_historico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa_config(id),
  documento_tipo text NOT NULL, revisao text, dados_json jsonb NOT NULL,
  created_at timestamptz DEFAULT now());
CREATE TABLE public.sst_inventario_riscos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa_config(id),
  ambiente text, setor text, ghe text, funcao text, processo text, agente text, perigo text,
  fonte text, lesoes text, limite text, intensidade text, exposicao text, tecnica text,
  medidas text, epi text, atenuacao text, probabilidade integer, severidade integer,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.sst_plano_acao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa_config(id),
  setor text, ghe text, oque text, porque text, como text, onde text, quanto text,
  prioridade text, meses jsonb, responsavel text, status text, afericao text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());

GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;

ALTER TABLE public.sst_documento_historico ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sst_inventario_riscos   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sst_plano_acao          ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Usuários podem editar historico"  ON public.sst_documento_historico FOR ALL    USING (true);
CREATE POLICY "Usuários podem ver historico"     ON public.sst_documento_historico FOR SELECT USING (true);
CREATE POLICY "Usuários podem editar inventário" ON public.sst_inventario_riscos   FOR ALL    USING (true);
CREATE POLICY "Usuários podem ver inventário"    ON public.sst_inventario_riscos   FOR SELECT USING (true);
CREATE POLICY "Usuários podem editar plano"      ON public.sst_plano_acao          FOR ALL    USING (true);
CREATE POLICY "Usuários podem ver plano"         ON public.sst_plano_acao          FOR SELECT USING (true);

-- Uma política qualquer em outra tabela, para a trava "nenhuma outra política mudou"
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "perfil proprio" ON public.profiles FOR SELECT USING (user_id = auth.uid());

-- Pessoas e empresas fictícias (mesmos códigos usados no teste)
INSERT INTO public.empresa_config VALUES
  ('82253a3f-b06d-4417-a926-36495ff249ca', 'EMPRESA TESTE', NULL),
  ('11111111-1111-1111-1111-111111111111', 'OUTRA EMPRESA FICTICIA', NULL);
INSERT INTO public.profiles VALUES
  ('eb4cd740-8b05-4358-99d7-ef536a8d9c14', 'ativo@teste.invalid',   '82253a3f-b06d-4417-a926-36495ff249ca'),
  ('231d3315-fba1-43cb-b9b8-774b35f2ab0e', 'inativo@teste.invalid', '82253a3f-b06d-4417-a926-36495ff249ca');
INSERT INTO public.user_active_empresa VALUES
  ('eb4cd740-8b05-4358-99d7-ef536a8d9c14', '82253a3f-b06d-4417-a926-36495ff249ca');
