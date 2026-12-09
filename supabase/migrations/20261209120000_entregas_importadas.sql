-- Histórico de entregas de EPI importado do sistema anterior.
--
-- Por que uma tabela à parte (e não `entregas`):
--   · `entregas` tem gatilhos de estoque (baixa do EPI, estoque do contrato)
--     e de substituição automática. 19 mil entregas antigas, inseridas ali,
--     zerariam o estoque atual e marcariam entregas de hoje como
--     "substituídas" por registros de 2022.
--   · A tela de Entregas, o Dashboard e a cópia offline carregam `entregas`
--     inteira. Com +19 mil linhas a lista ficaria lenta e a cópia offline
--     (limite de ~5 MB do navegador) deixaria de caber.
-- O histórico entra AQUI e aparece onde importa: na Ficha de EPI de cada
-- colaborador, junto com as entregas feitas no SafetySoluções.
--
-- Entregas excluídas no sistema anterior vêm com `excluido_em` preenchido:
-- ficam guardadas como trilha de auditoria e NÃO saem na ficha.
--
-- Assinaturas: o arquivo do sistema anterior traz só o link de cada imagem
-- (armazenamento do sistema anterior). A importação baixa cada uma e grava
-- no bucket privado `assinaturas-entregas`; `assinatura` passa a ser
-- "arquivo:assinaturas-entregas/<empresa>/<id>.jpg". O link original fica
-- em `assinatura_origem_url` como prova de procedência.

create table if not exists public.entregas_importadas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresa_config(id) on delete cascade,
  funcionario_id uuid references public.funcionarios(id) on delete set null,
  epi_id uuid references public.epis(id) on delete set null,
  origem_ref text not null,                 -- impressão digital da linha de origem (reimportar não duplica)
  data_entrega timestamptz not null,
  quantidade integer not null default 1,
  tipo text not null default 'entrega',      -- entrega | substituicao | perda | dano
  motivo text,
  epi_nome text,
  ca text,
  validade_ca date,
  previsao_devolucao timestamptz,
  data_devolucao timestamptz,
  excluido_em timestamptz,                   -- excluída no sistema anterior: só auditoria
  responsavel text,
  projeto text,
  funcionario_nome text,
  cpf text,
  matricula text,
  assinatura_origem_url text,
  assinatura text,                           -- "arquivo:assinaturas-entregas/..." depois de baixada
  assinatura_migrada_em timestamptz,
  importado_em timestamptz not null default now(),
  importado_por uuid,
  unique (empresa_id, origem_ref)
);
create index if not exists entregas_importadas_func_idx on public.entregas_importadas (funcionario_id, data_entrega);
create index if not exists entregas_importadas_assin_pend_idx on public.entregas_importadas (empresa_id, assinatura_origem_url)
  where assinatura is null and assinatura_origem_url is not null;

alter table public.entregas_importadas enable row level security;

-- Leitura: as mesmas pessoas que leem as entregas da empresa.
drop policy if exists "ler historico importado" on public.entregas_importadas;
create policy "ler historico importado" on public.entregas_importadas for select to authenticated using (
  public.is_super_admin(auth.uid())
  or (public.is_principal(auth.uid()) and public.is_in_user_company_tree(auth.uid(), empresa_id))
  or empresa_id = public.get_user_empresa_id(auth.uid())
  or empresa_id in (select id from public.empresa_config where empresa_pai_id = public.get_user_empresa_id(auth.uid()))
  or empresa_id in (select empresa_pai_id from public.empresa_config where id = public.get_user_empresa_id(auth.uid()))
);
-- Escrita só pelas funções abaixo (security definer).

-- ── Bucket privado das assinaturas importadas ────────────────────────
insert into storage.buckets (id, name, public)
values ('assinaturas-entregas', 'assinaturas-entregas', false)
on conflict (id) do nothing;

do $$
declare acao text;
begin
  foreach acao in array array['select','insert','update','delete'] loop
    execute format('drop policy if exists %I on storage.objects', 'Assinaturas entregas: ' || acao);
  end loop;
end $$;

create policy "Assinaturas entregas: select" on storage.objects for select to authenticated using (
  bucket_id = 'assinaturas-entregas' and (
    public.is_super_admin(auth.uid())
    or ((storage.foldername(name))[1])::uuid = public.get_user_empresa_id(auth.uid())
    or (public.is_principal(auth.uid()) and public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid))
    or ((storage.foldername(name))[1])::uuid in (select empresa_pai_id from public.empresa_config where id = public.get_user_empresa_id(auth.uid()))
  ));
create policy "Assinaturas entregas: insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'assinaturas-entregas' and (
    public.is_super_admin(auth.uid())
    or (public.is_principal(auth.uid()) and public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid))
  ));
create policy "Assinaturas entregas: update" on storage.objects for update to authenticated using (
  bucket_id = 'assinaturas-entregas' and (
    public.is_super_admin(auth.uid())
    or (public.is_principal(auth.uid()) and public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid))
  ));
create policy "Assinaturas entregas: delete" on storage.objects for delete to authenticated using (
  bucket_id = 'assinaturas-entregas' and public.is_super_admin(auth.uid()));

-- ── Nome para comparar (sem acento, maiúsculo, espaços únicos) ───────
create or replace function public.nome_comparavel(t text)
returns text language sql immutable set search_path to '' as $$
  select btrim(regexp_replace(upper(translate(lower(coalesce(t, '')),
    'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')), '\s+', ' ', 'g'))
$$;

-- Quem pode importar: super admin, ou usuário principal na árvore da empresa.
create or replace function public._pode_importar(p_empresa uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select public.is_super_admin(auth.uid())
      or (public.is_principal(auth.uid()) and public.is_in_user_company_tree(auth.uid(), p_empresa))
$$;

-- Matriz + filiais da empresa (o mesmo escopo que a tela usa).
create or replace function public._arvore_da_empresa(p_empresa uuid)
returns uuid[] language sql stable security definer set search_path to '' as $$
  with raiz as (select coalesce(empresa_pai_id, id) as id from public.empresa_config where id = p_empresa)
  select array_agg(e.id) from public.empresa_config e, raiz
  where e.id = raiz.id or e.empresa_pai_id = raiz.id
$$;

-- ── Importa um lote de entregas ──────────────────────────────────────
-- p_itens: [{ref, data_entrega, nome, cpf, matricula, ca, epi_nome, validade_ca,
--            quantidade, motivo, previsao_devolucao, data_devolucao, excluido_em,
--            responsavel, projeto, assinatura_url}]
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
                0, 0, p_empresa, auth.uid(), 'Cadastrado na importação do histórico do sistema anterior')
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

-- Links de assinatura que ainda não foram baixados para o SafetySoluções.
create or replace function public.assinaturas_importadas_pendentes(p_empresa uuid, p_limite int default 500)
returns setof text language sql stable security definer set search_path to '' as $$
  select distinct assinatura_origem_url from public.entregas_importadas
   where public._pode_importar(p_empresa)
     and empresa_id = any(public._arvore_da_empresa(p_empresa))
     and assinatura is null and assinatura_origem_url is not null
   limit p_limite
$$;
grant execute on function public.assinaturas_importadas_pendentes(uuid, int) to authenticated;

-- Liga a imagem já guardada às entregas que usavam aquele link.
create or replace function public.vincular_assinatura_importada(p_empresa uuid, p_url text, p_arquivo text)
returns int language plpgsql security definer set search_path to '' as $$
declare v_n int;
begin
  if not public._pode_importar(p_empresa) then raise exception 'Sem permissão'; end if;
  if p_arquivo !~ '^arquivo:assinaturas-entregas/' then raise exception 'Arquivo inválido'; end if;
  update public.entregas_importadas
     set assinatura = p_arquivo, assinatura_migrada_em = now()
   where empresa_id = any(public._arvore_da_empresa(p_empresa))
     and assinatura_origem_url = p_url and assinatura is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
grant execute on function public.vincular_assinatura_importada(uuid, text, text) to authenticated;

-- Resumo para a tela.
create or replace function public.resumo_historico_importado(p_empresa uuid)
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'entregas', count(*) filter (where excluido_em is null),
    'excluidas', count(*) filter (where excluido_em is not null),
    'com_assinatura', count(*) filter (where assinatura is not null),
    'assinatura_pendente', count(*) filter (where assinatura is null and assinatura_origem_url is not null),
    'links_pendentes', count(distinct assinatura_origem_url) filter (where assinatura is null and assinatura_origem_url is not null),
    'sem_assinatura_na_origem', count(*) filter (where assinatura_origem_url is null and excluido_em is null)
  )
  from public.entregas_importadas
  where public._pode_importar(p_empresa) and empresa_id = any(public._arvore_da_empresa(p_empresa))
$$;
grant execute on function public.resumo_historico_importado(uuid) to authenticated;
