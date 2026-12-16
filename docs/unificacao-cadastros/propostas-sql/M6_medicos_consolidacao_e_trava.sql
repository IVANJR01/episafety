-- M6 — Consolidação do CRM 10790/CE e trava contra cadastro repetido.
-- EXECUTADO em produção em 16/12/2026 (autorizado), DEPOIS da migration
-- 20261216120000_pcmso_profissionais.sql.
--
-- Parte 1: consolidação (não apaga nada).
--   Mantém o cadastro que o PCMSO usa como coordenador, padroniza o nome
--   dele e DESATIVA os outros cadastros do mesmo registro que não têm
--   nenhum vínculo (ASO, CAT, PCMSO). Se algum tiver vínculo, para tudo.

-- Backup antes (tabela sem acesso pela API: RLS ligada e sem política).
create table if not exists public.backup_m6_aso_medicos as
  select * from public.aso_medicos where regexp_replace(crm, '\D', '', 'g') = '10790';
alter table public.backup_m6_aso_medicos enable row level security;

do $$
declare
  v_manter uuid;
  v_vinculos int;
  v_desativados int;
begin
  select m.id into strict v_manter
  from public.aso_medicos m
  where regexp_replace(m.crm, '\D', '', 'g') = '10790'
    and exists (select 1 from public.pcmso_documentos p where p.medico_coordenador_id = m.id);

  select count(*) into v_vinculos
  from public.aso_medicos m
  where regexp_replace(m.crm, '\D', '', 'g') = '10790' and m.id <> v_manter
    and (exists (select 1 from public.asos a where a.medico_id = m.id)
      or exists (select 1 from public.cat_comunicacoes c where c.medico_id = m.id)
      or exists (select 1 from public.pcmso p where p.medico_responsavel_id = m.id)
      or exists (select 1 from public.pcmso_documentos p where p.medico_coordenador_id = m.id));
  if v_vinculos > 0 then
    raise exception 'Há cadastro repetido com vínculo (%). Nada foi alterado.', v_vinculos;
  end if;

  update public.aso_medicos
     set nome = 'Carlos Virgílio de Andrade Chaves', updated_at = now()
   where id = v_manter;

  update public.aso_medicos
     set ativo = false, updated_at = now()
   where regexp_replace(crm, '\D', '', 'g') = '10790' and id <> v_manter and ativo;
  get diagnostics v_desativados = row_count;
  if v_desativados <> 2 then
    raise exception 'Esperava desativar 2 cadastros, desativaria %. Nada foi alterado.', v_desativados;
  end if;
end $$;

-- Parte 2: trava no banco (só depois da Parte 1).
--   Impede dois cadastros ATIVOS com o mesmo número + UF na mesma empresa.
--   Cadastros desativados não contam (o histórico fica).
create unique index if not exists aso_medicos_registro_unico_ativo
  on public.aso_medicos (
    coalesce(empresa_id, '00000000-0000-0000-0000-000000000000'::uuid),
    regexp_replace(regexp_replace(upper(crm), '\D', '', 'g'), '^0+', ''),
    upper(regexp_replace(coalesce(uf_crm, ''), '[^A-Za-z0-9]', '', 'g'))
  )
  where ativo;

-- Reversão:
--   drop index if exists public.aso_medicos_registro_unico_ativo;
--   update public.aso_medicos m set nome = b.nome, ativo = b.ativo, updated_at = now()
--     from public.backup_m6_aso_medicos b where b.id = m.id;
--   drop table public.backup_m6_aso_medicos;   -- só depois de conferir
