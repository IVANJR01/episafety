-- Vida útil e previsão de substituição, por EPI entregue.
--
-- Na tela de nova entrega cada EPI recebe motivo, vida útil (dias) e a
-- previsão de substituição (data da entrega + vida útil, editável). O EPI do
-- catálogo guarda a vida útil padrão, que já vem preenchida da próxima vez.
alter table public.epis
  add column if not exists vida_util_dias integer
  check (vida_util_dias is null or vida_util_dias between 1 and 3650);

alter table public.entregas
  add column if not exists vida_util_dias integer
  check (vida_util_dias is null or vida_util_dias between 1 and 3650);

alter table public.entregas
  add column if not exists previsao_substituicao date;
