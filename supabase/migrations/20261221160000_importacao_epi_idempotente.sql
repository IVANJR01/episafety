-- Reimportar o mesmo arquivo não pode mais criar EPI nem funcionário.
--
-- A entrega já era idempotente (`on conflict (empresa_id, origem_ref) do
-- nothing`), mas o EPI e o funcionário eram procurados/criados ANTES do
-- insert. Quando a entrega já existia, o insert não fazia nada e o EPI
-- recém-criado ficava.
--
-- Foi o que aconteceu em 21/12/2026: a reexecução não inseriu nenhuma
-- entrega nova e mesmo assim criou 693 EPIs com estoque zero, que passaram
-- a entrar na lista de alerta de estoque baixo da CG3. Os 683 que não
-- tinham nenhum vínculo foram apagados; 10 ficaram porque entregas reais
-- já apontavam para eles.
--
-- Conserto: sair do item logo no começo quando a referência de origem já
-- existe. O `on conflict` continua como rede de segurança.

create or replace function public.importar_entregas_historico(p_empresa uuid, p_itens jsonb, p_criar_epis boolean default true)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_arvore uuid[];
  it jsonb;
  v_func uuid; v_epi uuid; v_cpf text; v_ca text; v_n int;
  n_ok int := 0; n_hist int := 0; n_dup int := 0; n_func int := 0; n_epi int := 0;
begin
  if not public._pode_importar(p_empresa) then
    raise exception 'Só o administrador da empresa pode importar histórico';
  end if;
  v_arvore := public._arvore_da_empresa(p_empresa);

  for it in select * from jsonb_array_elements(p_itens) loop
    -- Já importada: não mexe em mais nada (nem EPI, nem funcionário).
    if exists (select 1 from public.entregas_importadas e
                where e.empresa_id = p_empresa and e.origem_ref = it->>'ref') then
      n_dup := n_dup + 1;
      continue;
    end if;

    v_cpf := nullif(regexp_replace(coalesce(it->>'cpf', ''), '\D', '', 'g'), '');
    v_func := null;
    if v_cpf is not null then
      select f.id into v_func from public.funcionarios f
       where f.empresa_id = any(v_arvore) and regexp_replace(coalesce(f.cpf, ''), '\D', '', 'g') = v_cpf
       limit 1;
    end if;
    if v_func is null then
      select f.id into v_func from public.funcionarios f
       where f.empresa_id = any(v_arvore) and public.nome_comparavel(f.nome) = public.nome_comparavel(it->>'nome')
       order by (f.cpf is null) limit 1;
    end if;
    if v_func is null and coalesce(it->>'nome', '') <> '' then
      insert into public.funcionarios (nome, cpf, matricula, empresa_id, created_by)
      values (it->>'nome',
              case when length(v_cpf) = 11 then substr(v_cpf,1,3)||'.'||substr(v_cpf,4,3)||'.'||substr(v_cpf,7,3)||'-'||substr(v_cpf,10,2) end,
              nullif(it->>'matricula', ''), p_empresa, auth.uid())
      returning id into v_func;
      n_func := n_func + 1;
    end if;

    v_ca := nullif(btrim(coalesce(it->>'ca', '')), '');
    v_epi := null;
    if v_ca is not null then
      select e.id into v_epi from public.epis e
       where e.empresa_id = any(v_arvore) and e.ca = v_ca
       order by (public.nome_comparavel(e.nome) = public.nome_comparavel(it->>'epi_nome')) desc
       limit 1;
      if v_epi is null and p_criar_epis then
        insert into public.epis (nome, ca, validade, estoque, estoque_minimo, empresa_id, created_by, descricao)
        values (coalesce(nullif(it->>'epi_nome', ''), 'EPI CA ' || v_ca), v_ca, nullif(it->>'validade_ca', '')::date,
                0, 0, p_empresa, auth.uid(), null)
        returning id into v_epi;
        n_epi := n_epi + 1;
      end if;
    end if;

    insert into public.entregas_importadas (
      empresa_id, funcionario_id, epi_id, origem_ref, data_entrega, quantidade, tipo, motivo,
      epi_nome, ca, validade_ca, previsao_devolucao, data_devolucao, excluido_em,
      responsavel, projeto, funcionario_nome, cpf, matricula, assinatura_origem_url, importado_por)
    values (
      p_empresa, v_func, v_epi, it->>'ref', (it->>'data_entrega')::timestamptz,
      greatest(coalesce((it->>'quantidade')::int, 1), 1),
      case public.nome_comparavel(it->>'motivo')
        when 'SUBSTITUICAO' then 'substituicao' when 'PERDA' then 'perda' when 'DANO' then 'dano' else 'entrega' end,
      nullif(it->>'motivo', ''), nullif(it->>'epi_nome', ''), v_ca, nullif(it->>'validade_ca', '')::date,
      nullif(it->>'previsao_devolucao', '')::timestamptz, nullif(it->>'data_devolucao', '')::timestamptz,
      nullif(it->>'excluido_em', '')::timestamptz, nullif(it->>'responsavel', ''), nullif(it->>'projeto', ''),
      nullif(it->>'nome', ''), v_cpf, nullif(it->>'matricula', ''), nullif(it->>'assinatura_url', ''), auth.uid())
    on conflict (empresa_id, origem_ref) do nothing;
    get diagnostics v_n = row_count;
    if v_n = 0 then n_dup := n_dup + 1;
    elsif nullif(it->>'excluido_em', '') is not null then n_hist := n_hist + 1;
    else n_ok := n_ok + 1;
    end if;
  end loop;

  insert into public.audit_log (user_id, action, entity_type, empresa_id, new_data)
  values (auth.uid(), 'IMPORT', 'entregas_importadas', p_empresa,
          jsonb_build_object('entregas', n_ok, 'excluidas_historico', n_hist, 'ja_existiam', n_dup,
                             'funcionarios_criados', n_func, 'epis_criados', n_epi));

  return jsonb_build_object('entregas', n_ok, 'historico', n_hist, 'ja_existiam', n_dup,
                            'funcionarios_criados', n_func, 'epis_criados', n_epi);
end $$;
revoke all on function public.importar_entregas_historico(uuid, jsonb, boolean) from public, anon;
grant execute on function public.importar_entregas_historico(uuid, jsonb, boolean) to authenticated;
