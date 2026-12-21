-- Conta só RH emite ASO no Portal RH sem ganhar aso:* nem portal_rh:*.
--
-- A leitura de locais de emissão e de médicos exigia portal_rh:aso:visualizar
-- ou acesso completo de ASO. A conta com apenas rh:* recebia lista vazia e
-- não conseguia gerar o PDF. O insert do ASO também exigia acesso completo.
--
-- Esta migration só acrescenta políticas. As políticas v4 continuam valendo
-- para o técnico. O histórico dos ASOs que a conta RH não criou permanece
-- fechado: ela lê apenas o ASO cujo created_by é o próprio usuário.
--
-- created_by não tem DEFAULT nem gatilho. O Portal RH já envia o id da
-- sessão. Se o insert vier sem created_by, o gatilho abaixo grava auth.uid()
-- antes da política, para a leitura imediata do PDF encontrar a linha.
--
-- Reversão:
--   drop trigger if exists trg_asos_created_by on public.asos;
--   drop function if exists public.asos_preencher_created_by();
--   drop policy if exists locais_emissao_select_rh_v5 on public.locais_emissao_aso;
--   drop policy if exists aso_medicos_select_rh_v5 on public.aso_medicos;
--   drop policy if exists asos_insert_rh_v5 on public.asos;
--   drop policy if exists asos_select_rh_proprio_v5 on public.asos;
--   drop policy if exists aso_riscos_insert_rh_v5 on public.aso_riscos;
--   drop policy if exists aso_riscos_select_rh_v5 on public.aso_riscos;
--   drop policy if exists aso_exames_insert_rh_v5 on public.aso_exames;
--   drop policy if exists aso_exames_select_rh_v5 on public.aso_exames;
--   drop index if exists public.idx_asos_created_by;

create index if not exists idx_asos_created_by on public.asos (created_by);

create or replace function public.asos_preencher_created_by()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Só completa o que veio vazio. Não troca um created_by já informado.
  if new.created_by is null then
    new.created_by := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_asos_created_by on public.asos;
create trigger trg_asos_created_by
before insert on public.asos
for each row
execute function public.asos_preencher_created_by();

drop policy if exists locais_emissao_select_rh_v5 on public.locais_emissao_aso;
create policy locais_emissao_select_rh_v5
on public.locais_emissao_aso
for select
to authenticated
using (
  public.is_active_empresa((select auth.uid()), empresa_id)
  and public.has_permission((select auth.uid()), 'rh:view')
);

drop policy if exists aso_medicos_select_rh_v5 on public.aso_medicos;
create policy aso_medicos_select_rh_v5
on public.aso_medicos
for select
to authenticated
using (
  public.is_active_empresa((select auth.uid()), empresa_id)
  and public.has_permission((select auth.uid()), 'rh:view')
);

drop policy if exists asos_insert_rh_v5 on public.asos;
create policy asos_insert_rh_v5
on public.asos
for insert
to authenticated
with check (
  public.is_active_empresa((select auth.uid()), empresa_id)
  and public.has_permission((select auth.uid()), 'rh:create')
  and created_by = (select auth.uid())
);

drop policy if exists asos_select_rh_proprio_v5 on public.asos;
create policy asos_select_rh_proprio_v5
on public.asos
for select
to authenticated
using (
  public.is_active_empresa((select auth.uid()), empresa_id)
  and public.has_permission((select auth.uid()), 'rh:view')
  and created_by = (select auth.uid())
);

drop policy if exists aso_riscos_insert_rh_v5 on public.aso_riscos;
create policy aso_riscos_insert_rh_v5
on public.aso_riscos
for insert
to authenticated
with check (
  exists (
    select 1
    from public.asos a
    where a.id = aso_riscos.aso_id
      and public.is_active_empresa((select auth.uid()), a.empresa_id)
      and a.created_by = (select auth.uid())
      and public.has_permission((select auth.uid()), 'rh:create')
  )
);

drop policy if exists aso_riscos_select_rh_v5 on public.aso_riscos;
create policy aso_riscos_select_rh_v5
on public.aso_riscos
for select
to authenticated
using (
  exists (
    select 1
    from public.asos a
    where a.id = aso_riscos.aso_id
      and public.is_active_empresa((select auth.uid()), a.empresa_id)
      and a.created_by = (select auth.uid())
      and public.has_permission((select auth.uid()), 'rh:view')
  )
);

drop policy if exists aso_exames_insert_rh_v5 on public.aso_exames;
create policy aso_exames_insert_rh_v5
on public.aso_exames
for insert
to authenticated
with check (
  exists (
    select 1
    from public.asos a
    where a.id = aso_exames.aso_id
      and public.is_active_empresa((select auth.uid()), a.empresa_id)
      and a.created_by = (select auth.uid())
      and public.has_permission((select auth.uid()), 'rh:create')
  )
);

drop policy if exists aso_exames_select_rh_v5 on public.aso_exames;
create policy aso_exames_select_rh_v5
on public.aso_exames
for select
to authenticated
using (
  exists (
    select 1
    from public.asos a
    where a.id = aso_exames.aso_id
      and public.is_active_empresa((select auth.uid()), a.empresa_id)
      and a.created_by = (select auth.uid())
      and public.has_permission((select auth.uid()), 'rh:view')
  )
);
