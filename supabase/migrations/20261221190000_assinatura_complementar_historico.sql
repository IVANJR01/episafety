-- Ciência complementar das entregas importadas que chegaram sem assinatura.
--
-- Não é assinatura do sistema anterior. A data da entrega não muda. A hora
-- gravada é a da coleta neste sistema, e o código de 40 caracteres nasce
-- dessa hora, do id da entrega importada e da imagem guardada.
--
-- Escrita só pela função abaixo. Não há policy de UPDATE em entregas_importadas.
-- Esta migration não deve ser aplicada por este PR: o SQL vai para revisão
-- e execução manual no editor do Supabase.

alter table public.entregas_importadas
  add column if not exists assinado_em_complementar timestamptz,
  add column if not exists assinatura_codigo text;

alter table public.entregas_importadas
  drop constraint if exists entregas_importadas_assinatura_codigo_tam;
alter table public.entregas_importadas
  add constraint entregas_importadas_assinatura_codigo_tam
  check (assinatura_codigo is null or assinatura_codigo ~ '^[0-9a-f]{40}$');

create unique index if not exists entregas_importadas_assinatura_codigo_uidx
  on public.entregas_importadas (assinatura_codigo)
  where assinatura_codigo is not null;

comment on column public.entregas_importadas.assinado_em_complementar is
  'Hora real da ciência complementar colhida no SafetySoluções. Não é a data da entrega.';
comment on column public.entregas_importadas.assinatura_codigo is
  'Código de 40 caracteres da ciência complementar. Entra na conferência pública da ficha.';

-- Quem pode editar entregas daquela empresa. Espelha o canEdit da tela:
-- super admin e principal passam em has_permission; os demais precisam do
-- módulo entregas ou de entregas:edit. O escopo de empresa é o mesmo da
-- leitura do histórico.
create or replace function public._pode_editar_entregas(p_empresa uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select public.has_permission(auth.uid(), 'entregas:edit')
     and (
       public.is_super_admin(auth.uid())
       or (public.is_principal(auth.uid()) and public.is_in_user_company_tree(auth.uid(), p_empresa))
       or p_empresa = public.get_user_empresa_id(auth.uid())
       or p_empresa in (select id from public.empresa_config where empresa_pai_id = public.get_user_empresa_id(auth.uid()))
       or p_empresa in (select empresa_pai_id from public.empresa_config where id = public.get_user_empresa_id(auth.uid()))
     );
$$;
revoke all on function public._pode_editar_entregas(uuid) from public, anon;
grant execute on function public._pode_editar_entregas(uuid) to authenticated;

-- Código da ciência complementar. Mesma conta da ficha atual: SHA-256 de
-- id|hora|imagem, cortado em 40. A hora entra com segundos, em UTC.
create or replace function public.calcular_codigo_complementar(
  p_id uuid,
  p_assinado_em timestamptz,
  p_arquivo text
)
returns text
language sql
stable
set "TimeZone" to 'UTC'
set search_path to ''
as $$
  select case
    when p_id is null or p_assinado_em is null or coalesce(p_arquivo, '') = '' then null
    else left(
      encode(
        extensions.digest(
          p_id::text || '|' || (to_jsonb(p_assinado_em) #>> '{}') || '|' || p_arquivo,
          'sha256'
        ),
        'hex'
      ),
      40
    )
  end;
$$;
revoke all on function public.calcular_codigo_complementar(uuid, timestamptz, text) from public, anon;

-- p_ids: entregas importadas do mesmo colaborador, ainda sem assinatura.
-- p_arquivo: arquivo:assinaturas-entregas/<empresa>/complementar-<40 hex>.jpg
create or replace function public.registrar_assinatura_complementar(
  p_empresa uuid,
  p_ids uuid[],
  p_arquivo text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid;
  v_empresa uuid;
  v_func uuid;
  v_func_lote uuid;
  v_nome text;
  v_nome_lote text;
  v_primeiro boolean := true;
  v_agora timestamptz := date_trunc('second', now());
  v_codigo text;
  n_ok int := 0;
  n_recusa int := 0;
begin
  if auth.uid() is null then
    raise exception 'É preciso estar autenticado';
  end if;
  if p_empresa is null or not public._pode_editar_entregas(p_empresa) then
    raise exception 'Sem permissão para assinar entregas desta empresa';
  end if;
  if p_arquivo is null or p_arquivo !~ ('^arquivo:assinaturas-entregas/' || p_empresa::text || '/complementar-[0-9a-f]{40}\.jpg$') then
    raise exception 'Arquivo de assinatura inválido';
  end if;
  if p_ids is null or array_length(p_ids, 1) is null then
    raise exception 'Nenhuma entrega selecionada';
  end if;

  foreach v_id in array p_ids loop
    v_empresa := null;
    v_func := null;
    v_nome := null;
    select i.empresa_id, i.funcionario_id, i.funcionario_nome into v_empresa, v_func, v_nome
      from public.entregas_importadas i
     where i.id = v_id
       and i.empresa_id = p_empresa
       and i.excluido_em is null
       and i.assinatura is null
       and i.assinatura_origem_url is null
       and i.assinatura_codigo is null
     for update;

    if v_empresa is null or not public._pode_editar_entregas(v_empresa) then
      n_recusa := n_recusa + 1;
      continue;
    end if;

    if v_primeiro then
      v_func_lote := v_func;
      v_nome_lote := v_nome;
      v_primeiro := false;
    elsif v_func is distinct from v_func_lote
       or (v_func is null and public.nome_comparavel(v_nome) is distinct from public.nome_comparavel(v_nome_lote)) then
      raise exception 'As entregas selecionadas precisam ser do mesmo colaborador';
    end if;

    v_codigo := public.calcular_codigo_complementar(v_id, v_agora, p_arquivo);

    update public.entregas_importadas
       set assinatura = p_arquivo,
           assinatura_fonte = 'complementar',
           assinado_em_complementar = v_agora,
           assinatura_codigo = v_codigo
     where id = v_id
       and empresa_id = p_empresa
       and excluido_em is null
       and assinatura is null
       and assinatura_origem_url is null
       and assinatura_codigo is null;

    if found then
      n_ok := n_ok + 1;
    else
      n_recusa := n_recusa + 1;
    end if;
  end loop;

  insert into public.audit_log (user_id, action, entity_type, empresa_id, new_data)
  values (
    auth.uid(), 'SIGN', 'assinatura_complementar', p_empresa,
    jsonb_build_object('gravadas', n_ok, 'recusadas', n_recusa, 'assinado_em', v_agora)
  );

  return jsonb_build_object('gravadas', n_ok, 'recusadas', n_recusa, 'assinado_em', v_agora);
end;
$$;
revoke all on function public.registrar_assinatura_complementar(uuid, uuid[], text) from public, anon;
grant execute on function public.registrar_assinatura_complementar(uuid, uuid[], text) to authenticated;

-- Upload da coleta complementar: quem edita entregas, só na pasta de uma
-- empresa do próprio escopo e só no arquivo complementar. Principal e super
-- admin continuam com a escrita anterior no restante do bucket.
drop policy if exists "Assinaturas entregas: insert" on storage.objects;
create policy "Assinaturas entregas: insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'assinaturas-entregas' and (
    public.is_super_admin(auth.uid())
    or (public.is_principal(auth.uid()) and public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid))
    or (
      public.has_permission(auth.uid(), 'entregas:edit')
      and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/complementar-[0-9a-f]{40}\.jpg$'
      and public._pode_editar_entregas(((storage.foldername(name))[1])::uuid)
    )
  )
);

-- Imagem complementar não se regrava. A policy antiga de UPDATE do bucket
-- continua para o restante dos arquivos, mas não alcança esse caminho.
drop policy if exists "Assinaturas entregas: update complementar" on storage.objects;
drop policy if exists "Assinaturas entregas: update" on storage.objects;
create policy "Assinaturas entregas: update" on storage.objects for update to authenticated
using (
  bucket_id = 'assinaturas-entregas'
  and name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/complementar-[0-9a-f]{40}\.jpg$'
  and (
    public.is_super_admin(auth.uid())
    or (public.is_principal(auth.uid()) and public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid))
  )
)
with check (
  bucket_id = 'assinaturas-entregas'
  and name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/complementar-[0-9a-f]{40}\.jpg$'
  and (
    public.is_super_admin(auth.uid())
    or (public.is_principal(auth.uid()) and public.is_in_user_company_tree(auth.uid(), ((storage.foldername(name))[1])::uuid))
  )
);

-- Conferência pública: entregas nativas continuam iguais. A ciência
-- complementar entra pelo assinatura_codigo, com a data original da entrega
-- e a hora da coleta.
drop function if exists public.verificar_ficha(text);
create function public.verificar_ficha(p_codigo text)
returns table (
  encontrado boolean,
  empresa text,
  funcionario text,
  cargo text,
  data_entrega date,
  assinado_em timestamptz,
  epi text,
  ca text,
  tipo text,
  quantidade integer,
  ciencia text
)
language sql
stable
security definer
set search_path to ''
as $$
  select * from (
    select
      true as encontrado,
      emp.nome as empresa,
      public.abreviar_nome(f.nome) as funcionario,
      f.cargo,
      e.data as data_entrega,
      e.created_at as assinado_em,
      epi.nome as epi,
      epi.ca,
      e.tipo::text as tipo,
      e.quantidade,
      null::text as ciencia
    from public.entregas e
    left join public.funcionarios f on f.id = e.funcionario_id
    left join public.empresa_config emp on emp.id = e.empresa_id
    left join public.epis epi on epi.id = e.epi_id
    where e.codigo_verificacao = lower(btrim(p_codigo))

    union all

    select
      true,
      emp.nome,
      public.abreviar_nome(coalesce(f.nome, i.funcionario_nome)),
      f.cargo,
      (i.data_entrega at time zone 'America/Sao_Paulo')::date,
      i.assinado_em_complementar,
      coalesce(i.epi_nome, epi.nome),
      coalesce(i.ca, epi.ca),
      i.tipo,
      i.quantidade,
      'Ciência complementar no SafetySoluções'::text
    from public.entregas_importadas i
    left join public.funcionarios f on f.id = i.funcionario_id
    left join public.empresa_config emp on emp.id = i.empresa_id
    left join public.epis epi on epi.id = i.epi_id
    where i.assinatura_fonte = 'complementar'
      and i.assinatura_codigo = lower(btrim(p_codigo))
      and i.excluido_em is null
  ) achados
  limit 1;
$$;

comment on function public.verificar_ficha is
  'Consulta pública pelo código impresso na Ficha de EPI. Devolve zero linhas quando o código não existe. A ciência complementar usa a data da coleta.';

revoke all on function public.verificar_ficha(text) from public;
grant execute on function public.verificar_ficha(text) to anon, authenticated;
