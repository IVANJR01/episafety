-- Quem ainda tem entrega do histórico importado sem assinatura.
--
-- O arquivo de controle de EPI do sistema anterior não traz a assinatura das
-- entregas depois de 07/08/2024; elas só existem na Ficha de EPI em PDF de lá.
-- Esta lista diz de quais colaboradores baixar a ficha em PDF, para a tela
-- "Fichas assinadas (PDF)" mostrar o que falta e oferecer a lista em CSV.
-- Entregas excluídas no sistema anterior ficam fora (são só auditoria).
create or replace function public.fichas_pdf_pendentes(p_empresa uuid)
returns table (nome text, matricula text, cpf text, entregas bigint, primeira timestamptz, ultima timestamptz)
language sql stable security definer set search_path to '' as $$
  select coalesce(f.nome, i.funcionario_nome), coalesce(f.matricula, i.matricula), coalesce(f.cpf, i.cpf),
         count(*), min(i.data_entrega), max(i.data_entrega)
    from public.entregas_importadas i
    left join public.funcionarios f on f.id = i.funcionario_id
   where public._pode_importar(p_empresa)
     and i.empresa_id = any(public._arvore_da_empresa(p_empresa))
     and i.excluido_em is null
     and i.assinatura is null
     and i.assinatura_origem_url is null
   group by i.funcionario_id, coalesce(f.nome, i.funcionario_nome), coalesce(f.matricula, i.matricula), coalesce(f.cpf, i.cpf)
   order by 1;
$$;

revoke all on function public.fichas_pdf_pendentes(uuid) from public, anon;
grant execute on function public.fichas_pdf_pendentes(uuid) to authenticated;
