-- Todo GES do Núcleo Mestre (sst_ges) passa a existir também em ghe_ges, com
-- o MESMO id, garantido pelo banco.
--
-- As funções e setores do grupo (ghe_funcoes, ghe_setores), o ASO
-- (funcionarios.ghe_id), o PGR e a ordem de serviço apontam para ghe_ges.
-- O espelho era feito só pela tela, e falhava calado: ela mandava a coluna
-- `quantidade_trabalhadores`, que ghe_ges não tem. Resultado: "Erro ao
-- atualizar funções do grupo ... violates foreign key constraint
-- ghe_funcoes_ghe_id_fkey" ao marcar as funções de qualquer GES novo.
create or replace function public.espelhar_sst_ges_em_ghe_ges()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  insert into public.ghe_ges (id, empresa_id, codigo, nome, descricao, trabalhadores_expostos, status)
  values (
    new.id, new.empresa_id,
    coalesce(nullif(trim(new.codigo), ''), 'GES'),
    coalesce(nullif(trim(new.nome), ''), 'GES'),
    coalesce(new.criterio_agrupamento, new.descricao),
    coalesce(new.trabalhadores, new.qtd_trabalhadores),
    'ativo'
  )
  on conflict (id) do update set
    empresa_id = excluded.empresa_id,
    codigo = excluded.codigo,
    nome = excluded.nome,
    descricao = coalesce(excluded.descricao, public.ghe_ges.descricao),
    trabalhadores_expostos = coalesce(excluded.trabalhadores_expostos, public.ghe_ges.trabalhadores_expostos);
  return new;
end;
$$;

drop trigger if exists trg_espelhar_sst_ges on public.sst_ges;
create trigger trg_espelhar_sst_ges
  after insert or update on public.sst_ges
  for each row execute function public.espelhar_sst_ges_em_ghe_ges();

-- GES que já ficaram sem espelho.
insert into public.ghe_ges (id, empresa_id, codigo, nome, descricao, trabalhadores_expostos, status)
select s.id, s.empresa_id,
       coalesce(nullif(trim(s.codigo), ''), 'GES'),
       coalesce(nullif(trim(s.nome), ''), 'GES'),
       coalesce(s.criterio_agrupamento, s.descricao),
       coalesce(s.trabalhadores, s.qtd_trabalhadores),
       'ativo'
  from public.sst_ges s
 where not exists (select 1 from public.ghe_ges g where g.id = s.id);
