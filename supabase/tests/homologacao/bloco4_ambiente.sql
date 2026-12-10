-- =============================================================================
-- HOMOLOGAÇÃO DESCARTÁVEL DO BLOCO 4 (A3) — Postgres local, só dados fictícios.
-- Reproduz: funções de empresa de produção (texto igual), as 67 tabelas com as
-- colunas que as políticas usam e as 163 políticas exatas (bloco4_politicas.sql).
-- Empresas: M (mãe) com filial F; Y (outra mãe, com filial W); Z (avulsa).
-- =============================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$ BEGIN
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $f$ SELECT nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $f$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
  $f$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;

CREATE TYPE public.app_role AS ENUM ('super_admin','admin','usuario');
CREATE TABLE public.empresa_config (id uuid PRIMARY KEY, nome text, empresa_pai_id uuid);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email text, empresa_id uuid);
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE public.usuarios_liberados (email text, empresa_id uuid, is_principal boolean DEFAULT false,
  ativo boolean DEFAULT true, contrato_id uuid);
CREATE TABLE public.funcionarios (id uuid PRIMARY KEY, empresa_id uuid, user_id uuid);

-- Funções com o mesmo texto de produção.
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
-- Simplificada: funcionários ligados ao usuário logado (exceção da CAT).
CREATE FUNCTION public.get_my_funcionario_ids() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT id FROM public.funcionarios WHERE user_id = auth.uid()
$f$;

CREATE TABLE public.cat_agentes_causadores (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
ALTER TABLE public.cat_agentes_causadores ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cat_anexos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.cat_anexos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cat_comunicacoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, funcionario_id uuid);
ALTER TABLE public.cat_comunicacoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cat_historico (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.cat_historico ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cat_naturezas_lesao (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
ALTER TABLE public.cat_naturezas_lesao ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cat_numeracao (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.cat_numeracao ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cat_partes_atingidas (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
ALTER TABLE public.cat_partes_atingidas ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cat_situacoes_geradoras (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
ALTER TABLE public.cat_situacoes_geradoras ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cat_testemunhas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.cat_testemunhas ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.conferencia_itens (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, conferencia_id uuid);
ALTER TABLE public.conferencia_itens ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.conferencias_estoque (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, contrato_id uuid);
ALTER TABLE public.conferencias_estoque ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.cursos_documentos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.cursos_documentos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_config (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_config ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_eventos_historico (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_eventos_historico ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_eventos_s2210 (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_eventos_s2210 ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_eventos_s2240 (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_eventos_s2240 ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_retorno_ocorrencias (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_retorno_ocorrencias ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_s2240_agentes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_s2240_agentes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_s2240_epi (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_s2240_epi ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_s2240_historico (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_s2240_historico ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_s2240_mapeamentos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_s2240_mapeamentos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_s2240_ocorrencias (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_s2240_ocorrencias ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.esocial_s2240_transmissoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.esocial_s2240_transmissoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ghe_exames (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ghe_exames ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ghe_funcoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ghe_funcoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ghe_ges (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ghe_ges ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ghe_riscos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ghe_riscos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ghe_setores (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ghe_setores ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.historico_inventario (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, contrato_id uuid);
ALTER TABLE public.historico_inventario ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ordens_servico_sst (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ordens_servico_sst ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ordens_servico_sst_assinaturas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ordens_servico_sst_assinaturas ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ordens_servico_sst_pdf_versoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ordens_servico_sst_pdf_versoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pcmso (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pcmso ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pcmso_cronograma_acoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pcmso_cronograma_acoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pcmso_documentos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pcmso_documentos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pcmso_revisoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pcmso_revisoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_acao_eficacia (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_acao_eficacia ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_acao_evidencias (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_acao_evidencias ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_acao_historico (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_acao_historico ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_acao_marcos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_acao_marcos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_acao_riscos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_acao_riscos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_acoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_acoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_aprovacoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_aprovacoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_assinaturas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_assinaturas ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_avaliacao_medicoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_avaliacao_medicoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_cenario_riscos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_cenario_riscos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_cenarios_emergencia (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_cenarios_emergencia ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_documentos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_documentos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_gatilhos_revisao (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_gatilhos_revisao ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_inventario_itens (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_inventario_itens ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_levantamento_preliminar (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_levantamento_preliminar ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_pdf_versoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_pdf_versoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_perigos_catalogo (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_perigos_catalogo ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_responsaveis (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_responsaveis ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_revisoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_revisoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_risco_controles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_risco_controles ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.pgr_textos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.pgr_textos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ppp_assinaturas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ppp_assinaturas ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ppp_documentos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ppp_documentos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ppp_exames_referenciados (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ppp_exames_referenciados ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ppp_exposicoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ppp_exposicoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ppp_pdf_versoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ppp_pdf_versoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ppp_periodos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ppp_periodos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ppp_responsaveis_ambientais (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ppp_responsaveis_ambientais ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ppp_responsaveis_medicos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ppp_responsaveis_medicos ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ppp_revisoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.ppp_revisoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.sst_matriz_metodos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid);
ALTER TABLE public.sst_matriz_metodos ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
\i supabase/tests/homologacao/bloco4_politicas.sql

-- Empresas fictícias
INSERT INTO public.empresa_config VALUES
 ('00000000-0000-0000-0000-00000000000a','M (mãe)',NULL),
 ('00000000-0000-0000-0000-00000000000f','F (filial de M)','00000000-0000-0000-0000-00000000000a'),
 ('00000000-0000-0000-0000-00000000000b','Y (outra mãe)',NULL),
 ('00000000-0000-0000-0000-0000000000b1','W (filial de Y)','00000000-0000-0000-0000-00000000000b'),
 ('00000000-0000-0000-0000-00000000000c','Z (avulsa)',NULL);

-- Usuários fictícios
INSERT INTO auth.users VALUES
 ('11111111-0000-0000-0000-000000000001','principal.m@teste.invalid'),
 ('11111111-0000-0000-0000-000000000002','principal.y@teste.invalid'),
 ('11111111-0000-0000-0000-000000000003','comum.m@teste.invalid'),
 ('11111111-0000-0000-0000-000000000004','comum.f@teste.invalid'),
 ('11111111-0000-0000-0000-000000000005','super@teste.invalid'),
 ('11111111-0000-0000-0000-000000000006','contrato.z@teste.invalid'),
 ('11111111-0000-0000-0000-000000000007','sem.empresa@teste.invalid'),
 ('11111111-0000-0000-0000-000000000008','funcionario.y@teste.invalid');
INSERT INTO public.profiles VALUES
 ('11111111-0000-0000-0000-000000000001','principal.m@teste.invalid','00000000-0000-0000-0000-00000000000a'),
 ('11111111-0000-0000-0000-000000000002','principal.y@teste.invalid','00000000-0000-0000-0000-00000000000b'),
 ('11111111-0000-0000-0000-000000000003','comum.m@teste.invalid','00000000-0000-0000-0000-00000000000a'),
 ('11111111-0000-0000-0000-000000000004','comum.f@teste.invalid','00000000-0000-0000-0000-00000000000f'),
 ('11111111-0000-0000-0000-000000000005','super@teste.invalid','00000000-0000-0000-0000-00000000000c'),
 ('11111111-0000-0000-0000-000000000006','contrato.z@teste.invalid','00000000-0000-0000-0000-00000000000c'),
 ('11111111-0000-0000-0000-000000000008','funcionario.y@teste.invalid',NULL);
INSERT INTO public.user_roles VALUES ('11111111-0000-0000-0000-000000000005','super_admin');
INSERT INTO public.usuarios_liberados (email, empresa_id, is_principal, ativo, contrato_id) VALUES
 ('principal.m@teste.invalid','00000000-0000-0000-0000-00000000000a',true,true,NULL),
 ('principal.y@teste.invalid','00000000-0000-0000-0000-00000000000b',true,true,NULL),
 ('comum.m@teste.invalid','00000000-0000-0000-0000-00000000000a',false,true,NULL),
 ('comum.f@teste.invalid','00000000-0000-0000-0000-00000000000f',false,true,NULL),
 ('super@teste.invalid','00000000-0000-0000-0000-00000000000c',true,true,NULL),
 -- usuário de campo da Z, liberado num contrato da empresa Y (exceção legítima)
 ('contrato.z@teste.invalid','00000000-0000-0000-0000-00000000000c',false,true,'cccccccc-0000-0000-0000-00000000000b');
INSERT INTO public.funcionarios VALUES
 ('eeeeeeee-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000b','11111111-0000-0000-0000-000000000008');

-- Uma linha de cada empresa (M, F, Y, W, Z) em cada tabela; linhas globais onde existem.
DO $$
DECLARE t text; e uuid;
BEGIN
  FOR t IN SELECT c.table_name FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.column_name = 'empresa_id'
              AND c.table_name NOT IN ('profiles','usuarios_liberados','funcionarios','conferencia_itens') LOOP
    FOREACH e IN ARRAY ARRAY['00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000f',
                             '00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000000b1',
                             '00000000-0000-0000-0000-00000000000c']::uuid[] LOOP
      EXECUTE format('INSERT INTO public.%I (empresa_id) VALUES ($1)', t) USING e;
    END LOOP;
  END LOOP;
END $$;
UPDATE public.conferencias_estoque SET contrato_id = 'cccccccc-0000-0000-0000-00000000000b' WHERE empresa_id = '00000000-0000-0000-0000-00000000000b';
UPDATE public.historico_inventario SET contrato_id = 'cccccccc-0000-0000-0000-00000000000b' WHERE empresa_id = '00000000-0000-0000-0000-00000000000b';
INSERT INTO public.conferencia_itens (empresa_id, conferencia_id) SELECT empresa_id, id FROM public.conferencias_estoque;
UPDATE public.cat_comunicacoes SET funcionario_id = 'eeeeeeee-0000-0000-0000-00000000000b' WHERE empresa_id = '00000000-0000-0000-0000-00000000000b';
INSERT INTO public.pgr_perigos_catalogo (empresa_id) VALUES (NULL);
INSERT INTO public.sst_matriz_metodos (empresa_id) VALUES (NULL);
INSERT INTO public.cursos_documentos (empresa_id) VALUES (NULL);

INSERT INTO public.cat_agentes_causadores DEFAULT VALUES;
INSERT INTO public.cat_naturezas_lesao DEFAULT VALUES;
INSERT INTO public.cat_partes_atingidas DEFAULT VALUES;
INSERT INTO public.cat_situacoes_geradoras DEFAULT VALUES;
