-- =============================================================================
-- HOMOLOGAÇÃO DESCARTÁVEL — has_permission e as tabelas de ASO (pendência 4,
-- revisão 2 da proposta 8.2). Postgres local, sem ligação com o Supabase,
-- só dados fictícios.
--
-- Roda DEPOIS de supabase/tests/homologacao/movimentacao_epi_ambiente.sql,
-- que já cria: papéis anon/authenticated/service_role, auth.uid(),
-- empresa_config, profiles, user_roles, usuarios_liberados, funcionarios
-- (com funcionarios_rh_select_v3), is_super_admin, is_principal e
-- has_permission com o texto e as permissões de produção (lidos em 10/12/2026).
--
-- O que este arquivo acrescenta (texto copiado das migrations do repositório):
--   * funções de empresa ativa: get_user_empresas, is_empresa_authorized,
--     get_active_empresa_id, is_active_empresa
--     (20260705122801_9a1ba0f7-…sql) e has_aso_full_access
--     (20260624003057_08e12cde-…sql);
--   * tabelas asos, aso_exames, aso_riscos, aso_assinaturas, aso_medicos e
--     locais_emissao_aso, só com as colunas que as políticas usam;
--   * as 7 políticas que a leitura 8.1 de produção trouxe (bloco B), com os
--     MESMOS papéis de produção: aso_exames_select_v4 e aso_riscos_select_v4
--     sem "TO" (papel public); as outras 5 "TO authenticated";
--   * as políticas de escrita v4 de aso_exames e aso_riscos (também sem "TO"
--     no repositório), para conferir que a correção não as toca.
--
-- SUPOSIÇÕES (não lidas em produção; ver a leitura 8.4 proposta):
--   * anon tem SELECT nas tabelas de ASO (padrão do Supabase para tabelas
--     novas no esquema public). É o pior caso: sem esse SELECT, anon já
--     recebe "permission denied for table" e a correção não muda nada.
--   * anon tem EXECUTE nas funções auxiliares das políticas (padrão do
--     Supabase para funções novas). Também é o pior caso: é só nele que tirar
--     EXECUTE de has_permission muda o que anon recebe. O cenário oposto é
--     testado à parte no fim do roteiro.
--   * O texto das políticas em produção é o das migrations. A correção
--     confere o md5 do texto e para se for diferente.
-- =============================================================================

CREATE TABLE public.usuario_empresas (email text, empresa_id uuid);

CREATE OR REPLACE FUNCTION public.get_user_empresas(_user_id uuid)
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH base AS (
    SELECT empresa_id
      FROM public.profiles
     WHERE user_id = _user_id AND empresa_id IS NOT NULL
    UNION
    SELECT ue.empresa_id
      FROM public.usuario_empresas ue
      JOIN public.profiles p ON lower(p.email) = lower(ue.email)
     WHERE p.user_id = _user_id
  )
  SELECT COALESCE(array_agg(DISTINCT e), ARRAY[]::uuid[])
  FROM (
    SELECT empresa_id AS e FROM base
    UNION
    SELECT ec.id AS e
      FROM public.empresa_config ec
      JOIN base b ON ec.empresa_pai_id = b.empresa_id
  ) s
  WHERE e IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.is_empresa_authorized(_user_id uuid, _empresa_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    _empresa_id IS NOT NULL
    AND (
      public.is_super_admin(_user_id)
      OR _empresa_id = ANY(public.get_user_empresas(_user_id))
    );
$$;

CREATE TABLE public.user_active_empresa (
  user_id     uuid PRIMARY KEY,
  empresa_id  uuid NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.get_active_empresa_id(_user_id uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE
    WHEN public.is_super_admin(_user_id) THEN
      (SELECT empresa_id FROM public.user_active_empresa WHERE user_id = _user_id)
    ELSE
      COALESCE(
        (SELECT empresa_id FROM public.user_active_empresa WHERE user_id = _user_id),
        (SELECT empresa_id FROM public.profiles WHERE user_id = _user_id LIMIT 1)
      )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_active_empresa(_user_id uuid, _empresa_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    _empresa_id IS NOT NULL
    AND _empresa_id = public.get_active_empresa_id(_user_id)
    AND public.is_empresa_authorized(_user_id, _empresa_id);
$$;

create or replace function public.has_aso_full_access(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select
    public.is_super_admin(_user_id)
    or public.is_principal(_user_id)
    or exists (
      select 1
      from public.usuarios_liberados u
      where u.email = (select email from auth.users where id = _user_id)
        and coalesce(u.ativo, true) = true
        and (
          u.modulos_permitidos && array['aso','pcmso','cat','pgr','ltcat','ppp','admin']
          or exists (
            select 1 from unnest(u.modulos_permitidos) p
            where p like 'aso:%' or p like 'pcmso:%' or p like 'cat:%'
               or p like 'pgr:%' or p like 'ltcat:%' or p like 'ppp:%'
          )
        )
    )
$$;

-- Pior caso (suposição): todas as auxiliares com EXECUTE para anon,
-- como o padrão do Supabase dá para funções novas.
GRANT EXECUTE ON FUNCTION public.get_user_empresas(uuid), public.is_empresa_authorized(uuid,uuid),
  public.get_active_empresa_id(uuid), public.is_active_empresa(uuid,uuid), public.has_aso_full_access(uuid),
  public.is_super_admin(uuid), public.is_principal(uuid)
  TO anon, authenticated, service_role;

-- Tabelas de ASO (só as colunas que as políticas usam, mais um texto).
CREATE TABLE public.asos (id uuid PRIMARY KEY, empresa_id uuid NOT NULL, numero_aso text,
  liberado_portal_rh boolean NOT NULL DEFAULT false);
CREATE TABLE public.aso_exames (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), aso_id uuid NOT NULL REFERENCES public.asos(id),
  nome_exame text);
CREATE TABLE public.aso_riscos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), aso_id uuid NOT NULL REFERENCES public.asos(id),
  descricao text);
CREATE TABLE public.aso_assinaturas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), aso_id uuid NOT NULL REFERENCES public.asos(id),
  tipo text);
CREATE TABLE public.aso_medicos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, nome text);
CREATE TABLE public.locais_emissao_aso (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, nome text);

-- Pior caso (suposição): anon com privilégios nas tabelas (padrão do Supabase).
GRANT ALL ON public.asos, public.aso_exames, public.aso_riscos, public.aso_assinaturas,
  public.aso_medicos, public.locais_emissao_aso TO anon, authenticated, service_role;

ALTER TABLE public.asos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aso_exames ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aso_riscos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aso_assinaturas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aso_medicos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.locais_emissao_aso ENABLE ROW LEVEL SECURITY;

-- ---- Políticas, texto das migrations -------------------------------------
-- 20260705122801_9a1ba0f7-…sql (TO authenticated)
CREATE POLICY asos_select_v4 ON public.asos FOR SELECT TO authenticated
  USING (
    public.is_active_empresa(auth.uid(), empresa_id)
    AND (
      public.is_super_admin(auth.uid())
      OR public.is_principal(auth.uid())
      OR public.has_aso_full_access(auth.uid())
      OR (public.has_permission(auth.uid(), 'portal_rh:aso:visualizar') AND liberado_portal_rh = true)
    )
  );

CREATE POLICY aso_medicos_select_v4 ON public.aso_medicos FOR SELECT TO authenticated
  USING (
    public.is_active_empresa(auth.uid(), empresa_id)
    AND (
      public.is_super_admin(auth.uid())
      OR public.is_principal(auth.uid())
      OR public.has_aso_full_access(auth.uid())
      OR public.has_permission(auth.uid(), 'portal_rh:aso:visualizar')
    )
  );

CREATE POLICY aso_assinaturas_select_v4 ON public.aso_assinaturas FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.asos a
     WHERE a.id = aso_assinaturas.aso_id
       AND public.is_active_empresa(auth.uid(), a.empresa_id)
       AND (
         public.is_super_admin(auth.uid())
         OR public.is_principal(auth.uid())
         OR public.has_aso_full_access(auth.uid())
         OR (public.has_permission(auth.uid(), 'portal_rh:aso:visualizar') AND a.liberado_portal_rh = true)
       )
  ));

CREATE POLICY locais_emissao_select_v4 ON public.locais_emissao_aso FOR SELECT TO authenticated
  USING (
    public.is_active_empresa(auth.uid(), empresa_id)
    AND (
      public.is_super_admin(auth.uid())
      OR public.is_principal(auth.uid())
      OR public.has_aso_full_access(auth.uid())
      OR public.has_permission(auth.uid(), 'portal_rh:aso:visualizar')
    )
  );

-- 20260705123917_54eaae51-…sql (SEM "TO": papel public, como em produção)
CREATE POLICY aso_exames_select_v4 ON public.aso_exames
FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_exames.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (
        public.is_principal(auth.uid())
        OR public.has_aso_full_access(auth.uid())
        OR (public.has_permission(auth.uid(), 'portal_rh:aso:visualizar') AND a.liberado_portal_rh = true)
      )
  )
);

CREATE POLICY aso_exames_insert_v4 ON public.aso_exames
FOR INSERT WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_exames.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (public.is_principal(auth.uid()) OR public.has_aso_full_access(auth.uid()))
  )
);

CREATE POLICY aso_exames_update_v4 ON public.aso_exames
FOR UPDATE USING (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_exames.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (public.is_principal(auth.uid()) OR public.has_aso_full_access(auth.uid()))
  )
) WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_exames.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (public.is_principal(auth.uid()) OR public.has_aso_full_access(auth.uid()))
  )
);

CREATE POLICY aso_exames_delete_v4 ON public.aso_exames
FOR DELETE USING (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_exames.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (public.is_principal(auth.uid()) OR public.has_aso_full_access(auth.uid()))
  )
);

CREATE POLICY aso_riscos_select_v4 ON public.aso_riscos
FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_riscos.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (
        public.is_principal(auth.uid())
        OR public.has_aso_full_access(auth.uid())
        OR (public.has_permission(auth.uid(), 'portal_rh:aso:visualizar') AND a.liberado_portal_rh = true)
      )
  )
);

CREATE POLICY aso_riscos_insert_v4 ON public.aso_riscos
FOR INSERT WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_riscos.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (public.is_principal(auth.uid()) OR public.has_aso_full_access(auth.uid()))
  )
);

CREATE POLICY aso_riscos_update_v4 ON public.aso_riscos
FOR UPDATE USING (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_riscos.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (public.is_principal(auth.uid()) OR public.has_aso_full_access(auth.uid()))
  )
) WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_riscos.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (public.is_principal(auth.uid()) OR public.has_aso_full_access(auth.uid()))
  )
);

CREATE POLICY aso_riscos_delete_v4 ON public.aso_riscos
FOR DELETE USING (
  EXISTS (
    SELECT 1 FROM public.asos a
    WHERE a.id = aso_riscos.aso_id
      AND public.is_active_empresa(auth.uid(), a.empresa_id)
      AND (public.is_principal(auth.uid()) OR public.has_aso_full_access(auth.uid()))
  )
);

-- ---- Dados fictícios -----------------------------------------------------
-- Empresa M = ...0a, empresa Y = ...0b (as do ambiente de movimentação).
-- ASO M1 liberado ao Portal RH, ASO M2 não liberado, ASO Y1 liberado.
INSERT INTO public.asos (id, empresa_id, numero_aso, liberado_portal_rh) VALUES
 ('44444444-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000000a','M1 (fictício)',true),
 ('44444444-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-00000000000a','M2 (fictício)',false),
 ('44444444-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000b','Y1 (fictício)',true);
INSERT INTO public.aso_exames (aso_id, nome_exame) VALUES
 ('44444444-0000-0000-0000-0000000000a1','Audiometria (fictício)'),
 ('44444444-0000-0000-0000-0000000000a1','Hemograma (fictício)'),
 ('44444444-0000-0000-0000-0000000000a2','Audiometria (fictício)'),
 ('44444444-0000-0000-0000-0000000000a2','Espirometria (fictício)'),
 ('44444444-0000-0000-0000-0000000000b1','Audiometria (fictício)'),
 ('44444444-0000-0000-0000-0000000000b1','Acuidade visual (fictício)');
INSERT INTO public.aso_riscos (aso_id, descricao) VALUES
 ('44444444-0000-0000-0000-0000000000a1','Ruído (fictício)'),
 ('44444444-0000-0000-0000-0000000000a2','Poeira (fictício)'),
 ('44444444-0000-0000-0000-0000000000b1','Calor (fictício)');
INSERT INTO public.aso_assinaturas (aso_id, tipo) VALUES
 ('44444444-0000-0000-0000-0000000000a1','medico'),
 ('44444444-0000-0000-0000-0000000000a2','medico'),
 ('44444444-0000-0000-0000-0000000000b1','medico');
INSERT INTO public.aso_medicos (empresa_id, nome) VALUES
 ('00000000-0000-0000-0000-00000000000a','Médico M (fictício)'),
 ('00000000-0000-0000-0000-00000000000b','Médico Y (fictício)');
INSERT INTO public.locais_emissao_aso (empresa_id, nome) VALUES
 ('00000000-0000-0000-0000-00000000000a','Local M (fictício)'),
 ('00000000-0000-0000-0000-00000000000b','Local Y (fictício)');
-- Usuária com acesso total ao ASO (módulo "aso") na empresa M.
INSERT INTO auth.users VALUES ('11111111-0000-0000-0000-000000000011','aso.m@ficticio.test');
INSERT INTO public.profiles VALUES ('11111111-0000-0000-0000-000000000011','aso.m@ficticio.test','ASO M','00000000-0000-0000-0000-00000000000a');
INSERT INTO public.usuarios_liberados (email, empresa_id, ativo, modulos_permitidos) VALUES
 ('aso.m@ficticio.test','00000000-0000-0000-0000-00000000000a',true,ARRAY['aso']);
