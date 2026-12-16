-- Atribuições dos profissionais de saúde em cada PCMSO.
--
-- Antes: o PDF listava como "habilitados" TODOS os médicos ativos da empresa,
-- e o mesmo médico cadastrado 3 vezes saía 3 vezes. Agora cada PCMSO diz
-- quem atua nele e em qual papel; o cadastro do profissional continua único
-- em aso_medicos. O coordenador continua em pcmso_documentos.medico_coordenador_id
-- (não é repetido aqui).
--
-- Só acrescenta: nenhuma tabela existente é alterada e nenhum dado é apagado.
--
-- Reversão:
--   drop table if exists public.pcmso_profissionais;

create table if not exists public.pcmso_profissionais (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresa_config(id) on delete cascade,
  pcmso_id uuid not null references public.pcmso_documentos(id) on delete cascade,
  -- Sem cascata: profissional com atribuição não pode ser apagado em silêncio.
  profissional_id uuid not null references public.aso_medicos(id),
  atribuicao text not null
    check (atribuicao in ('examinador', 'exame_clinico', 'fonoaudiologo', 'outro')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (pcmso_id, profissional_id, atribuicao)
);

create index if not exists pcmso_profissionais_pcmso_idx on public.pcmso_profissionais (pcmso_id);
create index if not exists pcmso_profissionais_prof_idx on public.pcmso_profissionais (profissional_id);

alter table public.pcmso_profissionais enable row level security;

-- Acesso restrito à árvore da própria empresa (ou super administrador).
-- De propósito NÃO usa is_principal(): essa função não é amarrada a empresa.
create policy "pcmso_profissionais_select" on public.pcmso_profissionais
  for select to authenticated
  using (public.is_super_admin(auth.uid()) or public.is_in_user_company_tree(auth.uid(), empresa_id));

create policy "pcmso_profissionais_insert" on public.pcmso_profissionais
  for insert to authenticated
  with check (
    (public.is_super_admin(auth.uid()) or public.is_in_user_company_tree(auth.uid(), empresa_id))
    and exists (select 1 from public.pcmso_documentos d where d.id = pcmso_id and d.empresa_id = pcmso_profissionais.empresa_id)
  );

create policy "pcmso_profissionais_delete" on public.pcmso_profissionais
  for delete to authenticated
  using (public.is_super_admin(auth.uid()) or public.is_in_user_company_tree(auth.uid(), empresa_id));
