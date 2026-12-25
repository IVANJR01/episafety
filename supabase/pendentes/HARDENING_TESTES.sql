-- Testes Funcionais e de Segurança da Migração 20261224100000 (Hardening Pré-Produção)
-- Executar exclusivamente em homologação local (127.0.0.1:54322).
-- Tudo roda dentro de BEGIN ... ROLLBACK sem persistir dados fictícios.

BEGIN;

DO $$
DECLARE
  v_emp_a uuid := 'aaaa1111-0000-0000-0000-0000000000a1';
  v_emp_b uuid := 'bbbb2222-0000-0000-0000-0000000000b2';
  v_usr_a uuid := 'aaaa1111-1111-0000-0000-0000000000a1';
  v_usr_b uuid := 'bbbb2222-2222-0000-0000-0000000000b2';
  v_func_a uuid := 'aaaa1111-3333-0000-0000-0000000000a1';
  v_aso_a uuid := 'aaaa1111-4444-0000-0000-0000000000a1';
  v_cnt int;
  v_rpc jsonb;
  v_pub_cnt int;
  v_view_opts text[];
  v_denied boolean := false;
BEGIN
  -- 0. Garantir empresas e usuários de teste
  INSERT INTO public.empresa_config (id, nome, cnpj)
  VALUES
    (v_emp_a, 'EMPRESA TESTE HARDENING A', '11111111000111'),
    (v_emp_b, 'EMPRESA TESTE HARDENING B', '22222222000122')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.users (id, email, aud, role)
  VALUES
    (v_usr_a, 'hardening_a@teste.local', 'authenticated', 'authenticated'),
    (v_usr_b, 'hardening_b@teste.local', 'authenticated', 'authenticated')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, user_id, nome, email, empresa_id)
  VALUES
    (v_usr_a, v_usr_a, 'Usuario A', 'hardening_a@teste.local', v_emp_a),
    (v_usr_b, v_usr_b, 'Usuario B', 'hardening_b@teste.local', v_emp_b)
  ON CONFLICT (user_id) DO UPDATE SET empresa_id = EXCLUDED.empresa_id;

  INSERT INTO public.usuarios_liberados (email, empresa_id, ativo, is_principal, modulos_permitidos)
  VALUES
    ('hardening_a@teste.local', v_emp_a, true, false, ARRAY['asos:view']),
    ('hardening_b@teste.local', v_emp_b, true, false, ARRAY['asos:view'])
  ON CONFLICT DO NOTHING;

  INSERT INTO public.usuario_empresas (email, empresa_id)
  VALUES ('hardening_a@teste.local', v_emp_a), ('hardening_b@teste.local', v_emp_b)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.funcionarios (id, empresa_id, nome, cpf)
  VALUES (v_func_a, v_emp_a, 'COLABORADOR HARDENING A', '12345678901')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.asos (id, empresa_id, funcionario_id, numero_aso, tipo_exame, data_emissao, data_vencimento, status, status_aptidao)
  VALUES (v_aso_a, v_emp_a, v_func_a, 'ASO-HARD-001', 'periodico', current_date, current_date + 365, 'emitido', 'apto')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.aso_verificacao (hash, aso_id, empresa_id)
  VALUES ('HASHHARDENING1234', v_aso_a, v_emp_a)
  ON CONFLICT DO NOTHING;

  -- 1. Verificar buckets privados e vw_extintores_situacao
  SELECT count(*) INTO v_pub_cnt
    FROM storage.buckets
   WHERE id IN ('inspecoes', 'conformidades', 'videos-treinamento', 'fotos-reconhecimento')
     AND public = true;
  IF v_pub_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA: % buckets sensiveis ainda estao publicos', v_pub_cnt;
  END IF;

  IF to_regclass('public.vw_extintores_situacao') IS NOT NULL THEN
    SELECT c.reloptions INTO v_view_opts
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = 'vw_extintores_situacao';
    IF NOT ('security_invoker=true' = ANY(coalesce(v_view_opts, '{}')) OR 'security_invoker=on' = ANY(coalesce(v_view_opts, '{}'))) THEN
      RAISE EXCEPTION 'FALHA: vw_extintores_situacao sem security_invoker';
    END IF;
  END IF;

  -- 2. Testar profiles como usuario A (deve ver A, NAO deve ver B)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_usr_a::text, 'email', 'hardening_a@teste.local', 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  SELECT count(*) INTO v_cnt FROM public.profiles WHERE user_id = v_usr_a;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FALHA: Usuario A nao conseguiu ver proprio perfil';
  END IF;

  SELECT count(*) INTO v_cnt FROM public.profiles WHERE user_id = v_usr_b;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA: Usuario A conseguiu ver perfil da Empresa B (count=%)', v_cnt;
  END IF;

  -- 3. Testar storage.objects isolamento (Usuario A tentando inserir na pasta da Empresa B)
  v_denied := false;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('documentos-treinamento', v_emp_b::text || '/teste_invasao.pdf', v_usr_a);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FALHA: Usuario A conseguiu gravar em documentos-treinamento da Empresa B';
  END IF;

  v_denied := false;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('backups', v_emp_a::text || '/teste.zip', v_usr_a);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FALHA: Usuario comum conseguiu gravar no bucket backups';
  END IF;

  -- 4. Testar aso_verificacao como anon: tabela fechada, RPC funcionando com CPF mascarado
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', true);
  EXECUTE 'SET LOCAL ROLE anon';

  v_denied := false;
  BEGIN
    SELECT count(*) INTO v_cnt FROM public.aso_verificacao;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied AND v_cnt > 0 THEN
    RAISE EXCEPTION 'FALHA: anon conseguiu listar aso_verificacao (count=%)', v_cnt;
  END IF;

  SELECT public.verificar_aso_por_hash('HASHHARDENING1234') INTO v_rpc;
  IF v_rpc IS NULL OR v_rpc->>'numero_aso' <> 'ASO-HARD-001' OR (v_rpc->'funcionarios'->>'cpf_mascarado') <> '***.456.789-**' THEN
    RAISE EXCEPTION 'FALHA: verificar_aso_por_hash retornou resultado inesperado: %', v_rpc;
  END IF;

  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'HARDENING_TESTES_OK: todos os cenarios passaram.';
END $$;

ROLLBACK;
