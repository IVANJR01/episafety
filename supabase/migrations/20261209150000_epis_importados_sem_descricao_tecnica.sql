-- A nota "Cadastrado na importação do histórico do sistema anterior" saía na
-- Ficha de EPI como descrição do equipamento. A função de importação deixa
-- de gravá-la (já corrigida em 20261209120000) e os EPIs criados perdem a nota.
do $$
declare d text;
begin
  select pg_get_functiondef('public.importar_entregas_historico(uuid,jsonb,boolean)'::regprocedure) into d;
  d := replace(d, '''Cadastrado na importação do histórico do sistema anterior''', 'null');
  execute d;
end $$;
update public.epis set descricao = null where descricao = 'Cadastrado na importação do histórico do sistema anterior';
