-- Dados que vêm de outros sistemas (OneSafety) e não tinham onde ficar.
--
-- A importação do OneSafety traz data de nascimento, PIS/NIS e CBO de cada
-- trabalhador. Sem estas colunas eles se perderiam na migração. Todas
-- opcionais: o cadastro manual continua igual.
alter table public.funcionarios
  add column if not exists data_nascimento date,
  add column if not exists pis text,
  add column if not exists cbo text;

comment on column public.funcionarios.pis is 'PIS/NIS/NIT do trabalhador (só dígitos).';
comment on column public.funcionarios.cbo is 'Código CBO da ocupação (6 dígitos).';
