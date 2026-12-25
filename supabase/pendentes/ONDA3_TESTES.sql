-- ============================================================================
-- ONDA 3 — TESTES TRANSACIONAIS COM MASSA FICTÍCIA (TERMINA EM ROLLBACK)
-- ============================================================================
-- Executar APENAS no ambiente local (`--local`) após:
--   1) `supabase start`
--   2) `LIMPAR_CRON_LOCAL.sql`
--   3) Aplicação local dos 7 patches remotos de `scratch/`
-- Não altera nenhum dado real: toda a massa fictícia é revertida no ROLLBACK.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. VALIDAÇÕES ESTRUTURAIS DE POLÍTICAS E FUNÇÕES
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  _u_inativo uuid := gen_random_uuid();
BEGIN
  IF public.has_permission(_u_inativo, 'entregas:view') THEN
    RAISE EXCEPTION 'FALHA: usuário inexistente recebeu permissão';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'usuarios_liberados'
      AND policyname IN (
        'Anon can check email',
        'Tenant read usuarios_liberados',
        'Tenant insert usuarios_liberados',
        'Tenant update usuarios_liberados',
        'Tenant delete usuarios_liberados'
      )
  ) THEN
    RAISE EXCEPTION 'FALHA: policy antiga permissiva ainda existe em usuarios_liberados';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('entregas', 'contrato_epis', 'contrato_epis_movimentacoes', 'contratos')
      AND (policyname LIKE 'Tenant %' OR policyname LIKE 'Contract user %' OR policyname = 'Principal read entregas by employee company')
  ) THEN
    RAISE EXCEPTION 'FALHA: policy antiga permissiva ainda concede acesso por OR';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND policyname LIKE 'Onda3 update %'
      AND (with_check IS NULL OR btrim(with_check) = '')
  ) THEN
    RAISE EXCEPTION 'FALHA: policy Onda3 UPDATE sem WITH CHECK explícito';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. MASSA FICTÍCIA + CENÁRIOS RLS REAIS (ROLE authenticated)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_emp_matriz  uuid := gen_random_uuid();
  v_emp_outra   uuid := gen_random_uuid();
  v_contrato_a  uuid := gen_random_uuid();
  v_contrato_b  uuid := gen_random_uuid();
  v_contrato_outro uuid := gen_random_uuid();
  v_func_id     uuid := gen_random_uuid();
  v_epi_id      uuid := gen_random_uuid();
  v_entrega_a   uuid := gen_random_uuid();
  v_entrega_b   uuid := gen_random_uuid();
  v_entrega_null uuid := gen_random_uuid();
  v_cepi_a      uuid := gen_random_uuid();
  v_cepi_b      uuid := gen_random_uuid();
  v_imp_id      uuid := gen_random_uuid();
  v_local_aso   uuid := gen_random_uuid();
  v_medico_aso  uuid := gen_random_uuid();
  v_aso_outro   uuid := gen_random_uuid();

  v_u_super     uuid := gen_random_uuid();
  v_u_principal uuid := gen_random_uuid();
  v_u_comum_a   uuid := gen_random_uuid();
  v_u_comum_b   uuid := gen_random_uuid();
  v_u_enc       uuid := gen_random_uuid();
  v_u_inativo   uuid := gen_random_uuid();
  v_u_rh        uuid := gen_random_uuid();

  v_cnt         int;
  v_codigo      text;
  v_update_ok   boolean;
BEGIN
  -- Empresas (colunas reais: id, nome, nome_fantasia, tipo)
  INSERT INTO public.empresa_config (id, nome, nome_fantasia, tipo)
  VALUES
    (v_emp_matriz, 'Homolog Matriz LTDA', 'Homolog Matriz', 'empresa'),
    (v_emp_outra,  'Homolog Outra LTDA',  'Homolog Outra',  'empresa');

  -- Dois contratos compartilhando a MESMA unidade (v_emp_matriz) + 1 em empresa isolada
  INSERT INTO public.contratos (id, nome, unidade_id)
  VALUES
    (v_contrato_a,     'Contrato Alpha', v_emp_matriz),
    (v_contrato_b,     'Contrato Beta',  v_emp_matriz),
    (v_contrato_outro, 'Contrato Outro', v_emp_outra);

  -- Usuários fictícios em auth.users
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_u_super,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'super@onda3-teste.local',     'x', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_u_principal, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'principal@onda3-teste.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_u_comum_a,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'comuma@onda3-teste.local',    'x', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_u_comum_b,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'comumb@onda3-teste.local',    'x', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_u_enc,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'enc@onda3-teste.local',       'x', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_u_inativo,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inativo@onda3-teste.local',   'x', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_u_rh,        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rh@onda3-teste.local',        'x', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());

  -- Vínculo real de empresa em profiles e usuario_empresas (necessário para is_empresa_do_usuario)
  UPDATE public.profiles
     SET empresa_id = v_emp_matriz
   WHERE user_id IN (v_u_super, v_u_principal, v_u_comum_a, v_u_comum_b, v_u_enc, v_u_inativo, v_u_rh);

  INSERT INTO public.usuario_empresas (email, empresa_id)
  VALUES
    ('super@onda3-teste.local',     v_emp_matriz),
    ('principal@onda3-teste.local', v_emp_matriz),
    ('comuma@onda3-teste.local',    v_emp_matriz),
    ('comumb@onda3-teste.local',    v_emp_matriz),
    ('enc@onda3-teste.local',       v_emp_matriz),
    ('inativo@onda3-teste.local',   v_emp_matriz),
    ('rh@onda3-teste.local',        v_emp_matriz);

  -- Super Admin em user_roles
  INSERT INTO public.user_roles (user_id, role)
  VALUES (v_u_super, 'super_admin');

  -- Perfis em usuarios_liberados
  INSERT INTO public.usuarios_liberados (email, empresa_id, contrato_id, is_principal, ativo, modulos_permitidos)
  VALUES
    ('super@onda3-teste.local',     v_emp_matriz, NULL,         false, true,  ARRAY['entregas','usuarios']),
    ('principal@onda3-teste.local', v_emp_matriz, NULL,         true,  true,  ARRAY['entregas','usuarios']),
    ('comuma@onda3-teste.local',    v_emp_matriz, v_contrato_a, false, true,  ARRAY['entregas:view','entregas:create','entregas:edit']),
    ('comumb@onda3-teste.local',    v_emp_matriz, v_contrato_b, false, true,  ARRAY['entregas:view','entregas:create','entregas:edit']),
    ('enc@onda3-teste.local',       v_emp_matriz, v_contrato_a, false, true,  ARRAY['entregas','entregas:sem:historico_aba','entregas:sem:fichas_aba']),
    ('inativo@onda3-teste.local',   v_emp_matriz, v_contrato_a, true,  false, ARRAY['entregas','usuarios']),
    ('rh@onda3-teste.local',        v_emp_matriz, NULL,         false, true,  ARRAY['rh:view','rh:create']);

  -- Cadastros base para entregas e ASO
  INSERT INTO public.funcionarios (id, nome, empresa_id)
  VALUES (v_func_id, 'Colaborador Teste', v_emp_matriz);

  INSERT INTO public.epis (id, nome, empresa_id, estoque, estoque_minimo)
  VALUES (v_epi_id, 'Capacete Teste', v_emp_matriz, 100, 5);

  INSERT INTO public.entregas (id, epi_id, funcionario_id, empresa_id, contrato_id, quantidade, status)
  VALUES
    (v_entrega_a,    v_epi_id, v_func_id, v_emp_matriz, v_contrato_a, 1, 'ativo'),
    (v_entrega_b,    v_epi_id, v_func_id, v_emp_matriz, v_contrato_b, 1, 'ativo'),
    (v_entrega_null, v_epi_id, v_func_id, v_emp_matriz, NULL,         1, 'ativo');

  INSERT INTO public.contrato_epis (id, contrato_id, epi_id, empresa_id, estoque)
  VALUES
    (v_cepi_a, v_contrato_a, v_epi_id, v_emp_matriz, 10),
    (v_cepi_b, v_contrato_b, v_epi_id, v_emp_matriz, 10);

  INSERT INTO public.entregas_importadas (id, empresa_id, funcionario_id, epi_id, origem_ref, data_entrega, quantidade)
  VALUES (v_imp_id, v_emp_matriz, v_func_id, v_epi_id, 'homolog-ref-1', now(), 1);

  INSERT INTO public.locais_emissao_aso (id, empresa_id, nome)
  VALUES (v_local_aso, v_emp_matriz, 'Clínica Homolog');

  INSERT INTO public.aso_medicos (id, empresa_id, nome, crm)
  VALUES (v_medico_aso, v_emp_matriz, 'Dr. Homolog', 'CRM-RN-9999');

  INSERT INTO public.asos (id, empresa_id, funcionario_id, numero_aso, tipo_exame, created_by)
  VALUES (v_aso_outro, v_emp_matriz, v_func_id, 'ASO-999', 'periodico', v_u_super);

  -- --------------------------------------------------------------------------
  -- CENÁRIO 1: Usuário inativo (ativo = false, mesmo com is_principal = true)
  -- --------------------------------------------------------------------------
  IF public.has_permission(v_u_inativo, 'entregas:view') OR public.is_principal(v_u_inativo) THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 1: usuário inativo manteve permissão ou is_principal';
  END IF;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u_inativo, 'email', 'inativo@onda3-teste.local', 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_cnt FROM public.entregas WHERE empresa_id = v_emp_matriz;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 1: usuário inativo leu % entregas', v_cnt;
  END IF;

  -- --------------------------------------------------------------------------
  -- CENÁRIO 2: Usuário comum tentando escalar privilégio em usuarios_liberados
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u_comum_a, 'email', 'comuma@onda3-teste.local', 'role', 'authenticated')::text, true);

  UPDATE public.usuarios_liberados SET is_principal = true WHERE lower(email) = 'comuma@onda3-teste.local';
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 2: usuário comum alterou próprias permissões (% linhas)', v_cnt;
  END IF;

  -- --------------------------------------------------------------------------
  -- CENÁRIO 3: Controle positivo (A vê A) e isolamento entre contratos (A vs B)
  -- --------------------------------------------------------------------------
  SELECT count(*) INTO v_cnt FROM public.entregas WHERE id = v_entrega_a;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 3 (controle positivo): Contrato A não conseguiu ler sua própria entrega';
  END IF;

  SELECT count(*) INTO v_cnt FROM public.contrato_epis WHERE id = v_cepi_a;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 3 (controle positivo): Contrato A não conseguiu ler seu próprio estoque';
  END IF;

  SELECT count(*) INTO v_cnt FROM public.entregas WHERE id = v_entrega_b;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 3: Contrato A leu entrega do Contrato B na mesma unidade';
  END IF;

  SELECT count(*) INTO v_cnt FROM public.contrato_epis WHERE id = v_cepi_b;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 3: Contrato A leu estoque do Contrato B na mesma unidade';
  END IF;

  SELECT count(*) INTO v_cnt FROM public.entregas WHERE id = v_entrega_null;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 3: Contrato A leu entrega legada com contrato_id NULL';
  END IF;

  v_update_ok := false;
  BEGIN
    UPDATE public.entregas SET contrato_id = v_contrato_b WHERE id = v_entrega_a;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    IF v_cnt > 0 THEN v_update_ok := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    SELECT count(*) INTO v_cnt FROM public.entregas WHERE id = v_entrega_null;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 3: Contrato A leu entrega legada com contrato_id NULL';
  END IF;

  v_update_ok := false;
  END;
  IF v_update_ok THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 3: WITH CHECK permitiu mover entrega do Contrato A para o Contrato B';
  END IF;

  -- --------------------------------------------------------------------------
  -- CENÁRIO 4: Encarregado com bloqueio fino sem historico_aba e sem fichas_aba
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u_enc, 'email', 'enc@onda3-teste.local', 'role', 'authenticated')::text, true);

  IF public.has_permission(v_u_enc, 'entregas:historico_aba') OR public.has_permission(v_u_enc, 'entregas:fichas_aba') THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 4: bloqueio fino entregas:sem:historico_aba/fichas_aba foi ignorado';
  END IF;

  IF NOT public.has_permission(v_u_enc, 'entregas:create') THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 4 (controle positivo): encarregado perdeu entregas:create';
  END IF;

  SELECT count(*) INTO v_cnt FROM public.entregas_importadas WHERE id = v_imp_id;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 4: encarregado sem historico_aba leu entregas_importadas';
  END IF;

  -- --------------------------------------------------------------------------
  -- CENÁRIO 5: Principal (sem contrato fixo) vê matriz/legadas, não vê outra
  --            e não pode mover entrega para contrato de outra empresa
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u_principal, 'email', 'principal@onda3-teste.local', 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_cnt FROM public.usuarios_liberados WHERE empresa_id = v_emp_outra;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 5: Principal leu usuários de outra empresa';
  END IF;

  SELECT count(*) INTO v_cnt FROM public.entregas WHERE id = v_entrega_null;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 5: usuário sem contrato fixo não leu entrega legada contrato_id NULL';
  END IF;

  SELECT count(*) INTO v_cnt FROM public.usuarios_liberados WHERE empresa_id = v_emp_matriz;
  IF v_cnt < 1 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 5 (controle positivo): Principal não leu usuários da própria empresa';
  END IF;

  v_update_ok := false;
  BEGIN
    UPDATE public.entregas SET contrato_id = v_contrato_outro WHERE id = v_entrega_null;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    IF v_cnt > 0 THEN v_update_ok := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    v_update_ok := false;
  END;
  IF v_update_ok THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 5: WITH CHECK permitiu vincular entrega a contrato de outra empresa';
  END IF;

  -- --------------------------------------------------------------------------
  -- CENÁRIO 6: Migração 20261221121000 (RH emitindo ASO sem ver de terceiros)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u_rh, 'email', 'rh@onda3-teste.local', 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_cnt FROM public.locais_emissao_aso WHERE id = v_local_aso;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 6: RH não conseguiu ler locais_emissao_aso';
  END IF;

  INSERT INTO public.asos (empresa_id, funcionario_id, numero_aso, tipo_exame)
  VALUES (v_emp_matriz, v_func_id, 'ASO-RH-01', 'admissional');

  SELECT count(*) INTO v_cnt FROM public.asos WHERE id = v_aso_outro;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 6: RH leu ASO criado por outro usuário';
  END IF;

  -- --------------------------------------------------------------------------
  -- CENÁRIO 7: Migração 20261221190000 (ciência complementar sem UPDATE direto)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u_comum_a, 'email', 'comuma@onda3-teste.local', 'role', 'authenticated')::text, true);

  v_codigo := public.calcular_codigo_complementar(v_imp_id, now(), 'arquivo:teste/assinatura.png');
  IF v_codigo IS NULL OR length(v_codigo) <> 40 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 7: calcular_codigo_complementar inválido';
  END IF;

  UPDATE public.entregas_importadas SET assinatura_codigo = v_codigo WHERE id = v_imp_id;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA CENÁRIO 7: UPDATE direto em entregas_importadas foi permitido';
  END IF;

  RESET ROLE;
END $$;

ROLLBACK;
