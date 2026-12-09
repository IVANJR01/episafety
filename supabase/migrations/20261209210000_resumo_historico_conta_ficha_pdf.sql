-- "Sem assinatura no sistema anterior" deixa de contar as entregas que
-- ganharam assinatura depois, pela Ficha de EPI em PDF (assinatura_fonte
-- 'ficha-pdf'): elas não têm link no CSV, mas já estão assinadas.
create or replace function public.resumo_historico_importado(p_empresa uuid)
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'entregas', count(*) filter (where excluido_em is null),
    'excluidas', count(*) filter (where excluido_em is not null),
    'com_assinatura', count(*) filter (where assinatura is not null),
    'assinatura_pendente', count(*) filter (where assinatura is null and assinatura_origem_url is not null),
    'links_pendentes', count(distinct assinatura_origem_url) filter (where assinatura is null and assinatura_origem_url is not null),
    'sem_assinatura_na_origem', count(*) filter (where assinatura_origem_url is null and assinatura is null and excluido_em is null)
  )
  from public.entregas_importadas
  where public._pode_importar(p_empresa) and empresa_id = any(public._arvore_da_empresa(p_empresa))
$$;
grant execute on function public.resumo_historico_importado(uuid) to authenticated;
