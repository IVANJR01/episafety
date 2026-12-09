-- Assinaturas tiradas da Ficha de EPI em PDF do sistema anterior.
--
-- O CSV de controle de EPI do sistema anterior não traz o link da
-- assinatura em nenhuma entrega depois de 07/08/2024, mas a Ficha de EPI em
-- PDF que ele emite traz a assinatura, a data/hora em que foi colhida e o
-- código de conferência de lá. A tela "Importar fichas assinadas (PDF)" lê
-- cada linha da ficha, guarda a imagem no bucket `assinaturas-entregas` e
-- chama esta função para ligar à entrega importada certa: mesmo
-- trabalhador, mesma data de entrega, mesmo CA (e mesma quantidade, quando
-- houver mais de uma candidata).

alter table public.entregas_importadas
  add column if not exists assinado_em_origem timestamptz,       -- data/hora da assinatura impressa na ficha de lá
  add column if not exists assinatura_codigo_origem text,        -- código de conferência de lá
  add column if not exists assinatura_fonte text;                -- 'controle-epi' (CSV) | 'ficha-pdf'

update public.entregas_importadas set assinatura_fonte = 'controle-epi'
 where assinatura_origem_url is not null and assinatura_fonte is null;

-- p_itens: [{nome, matricula, entrega (AAAA-MM-DD), ca, qtd, assinado_em, codigo, arquivo}]
create or replace function public.vincular_assinaturas_ficha_pdf(p_empresa uuid, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_arvore uuid[];
  it jsonb;
  v_func uuid; v_alvo uuid;
  n_ok int := 0; n_ja int := 0; n_sem_func int := 0; n_sem_entrega int := 0;
  nao_achadas jsonb := '[]'::jsonb;
begin
  if not public._pode_importar(p_empresa) then raise exception 'Só o administrador da empresa pode importar'; end if;
  v_arvore := public._arvore_da_empresa(p_empresa);

  for it in select * from jsonb_array_elements(p_itens) loop
    if coalesce(it->>'arquivo', '') !~ '^arquivo:assinaturas-entregas/' then continue; end if;
    v_func := null;
    -- Trabalhador: nome + matrícula; só o nome se a matrícula não bater.
    select f.id into v_func from public.funcionarios f
     where f.empresa_id = any(v_arvore)
       and public.nome_comparavel(f.nome) = public.nome_comparavel(it->>'nome')
     order by (coalesce(f.matricula, '') = coalesce(it->>'matricula', '')) desc, (f.data_demissao is null) desc
     limit 1;
    if v_func is null then
      n_sem_func := n_sem_func + 1;
      nao_achadas := nao_achadas || jsonb_build_object('nome', it->>'nome', 'entrega', it->>'entrega', 'ca', it->>'ca', 'motivo', 'colaborador não encontrado');
      continue;
    end if;

    -- Já tem assinatura? (veio do CSV ou de outra ficha)
    if exists (
      select 1 from public.entregas_importadas i
       where i.funcionario_id = v_func and i.excluido_em is null and i.assinatura is not null
         and (i.data_entrega at time zone 'America/Sao_Paulo')::date = (it->>'entrega')::date
         and coalesce(i.ca, '') = coalesce(it->>'ca', '')
         and not exists (
           select 1 from public.entregas_importadas j
            where j.funcionario_id = v_func and j.excluido_em is null and j.assinatura is null
              and (j.data_entrega at time zone 'America/Sao_Paulo')::date = (it->>'entrega')::date
              and coalesce(j.ca, '') = coalesce(it->>'ca', ''))
    ) then
      n_ja := n_ja + 1;
      continue;
    end if;

    select i.id into v_alvo from public.entregas_importadas i
     where i.funcionario_id = v_func and i.excluido_em is null and i.assinatura is null
       and (i.data_entrega at time zone 'America/Sao_Paulo')::date = (it->>'entrega')::date
       and coalesce(i.ca, '') = coalesce(it->>'ca', '')
     order by (i.quantidade = coalesce((it->>'qtd')::int, i.quantidade)) desc,
              abs(extract(epoch from (i.data_entrega - coalesce(nullif(it->>'assinado_em', '')::timestamptz, i.data_entrega)))),
              i.data_entrega
     limit 1;
    if v_alvo is null then
      n_sem_entrega := n_sem_entrega + 1;
      nao_achadas := nao_achadas || jsonb_build_object('nome', it->>'nome', 'entrega', it->>'entrega', 'ca', it->>'ca', 'motivo', 'entrega não está no histórico importado');
      continue;
    end if;

    update public.entregas_importadas
       set assinatura = it->>'arquivo',
           assinatura_migrada_em = now(),
           assinatura_fonte = 'ficha-pdf',
           assinado_em_origem = nullif(it->>'assinado_em', '')::timestamptz,
           assinatura_codigo_origem = nullif(it->>'codigo', '')
     where id = v_alvo;
    n_ok := n_ok + 1;
  end loop;

  insert into public.audit_log (user_id, action, entity_type, empresa_id, new_data)
  values (auth.uid(), 'IMPORT', 'assinaturas_ficha_pdf', p_empresa,
          jsonb_build_object('ligadas', n_ok, 'ja_assinadas', n_ja, 'sem_colaborador', n_sem_func, 'sem_entrega', n_sem_entrega));

  return jsonb_build_object('ligadas', n_ok, 'ja_assinadas', n_ja, 'sem_colaborador', n_sem_func,
                            'sem_entrega', n_sem_entrega, 'nao_achadas', nao_achadas);
end $$;
revoke all on function public.vincular_assinaturas_ficha_pdf(uuid, jsonb) from public, anon;
grant execute on function public.vincular_assinaturas_ficha_pdf(uuid, jsonb) to authenticated;
