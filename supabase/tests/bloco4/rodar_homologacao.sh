#!/bin/bash
# Homologação descartável do Bloco 4. Requer Postgres 16 local e usuário postgres.
# Uso (como root): D=/caminho/vazio bash supabase/tests/bloco4/rodar_homologacao.sh
D=${D:-/tmp/homolog_bloco4}; mkdir -p $D && chown postgres $D && su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/initdb -D $D/data -A trust -U postgres >/dev/null && /usr/lib/postgresql/16/bin/pg_ctl -D $D/data -o '-p 55435 -k $D -c listen_addresses=' -l $D/log start >/dev/null" && sleep 2
cd /home/user/episafety
P="psql -h $D -p 55435 -U postgres -X -q"
LOG=supabase/tests/resultados/2026-12-09_bloco4_homologacao_log.txt
$P -c "select 1" >/dev/null 2>&1 || { echo "Postgres descartável não subiu em $D; nada foi testado." >&2; exit 1; }
grp(){ $P -tA -c "with g as (select tablename t, case when tablename ~ '^pgr_' or tablename='sst_matriz_metodos' then '4A' when tablename ~ '^(ghe_|pcmso)' then '4B' when tablename ~ '^(ppp_|ordens_servico_sst)' then '4C' when tablename ~ '^(esocial_|cat_)' then '4D' when tablename in ('conferencia_itens','conferencias_estoque','historico_inventario','cursos_documentos') then '4E' end grp, policyname, cmd, roles, qual, with_check from pg_policies where schemaname='public') select string_agg(grp||'='||n||'/'||h, ' ' order by grp) from (select grp, count(*) n, md5(string_agg(t||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by t, policyname)) h from g where grp is not null group by grp) x"; }
snap(){ $P -tA -c "select 'grupos: '||'$(grp)'
 ||' | principal_sem_limite='||(select count(*) from pg_policies where schemaname='public' and regexp_replace(coalesce(qual,'')||' '||coalesce(with_check,''),'is_principal\(auth\.uid\(\)\) AND is_in_user_company_tree\(auth\.uid\(\), empresa_id\)','','g') ~ 'is_principal')
 ||' | grants='||(select md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type,E'\n' order by table_schema,table_name,grantee,privilege_type)) from information_schema.role_table_grants where table_schema in ('public','storage'))
 ||' | funcoes='||(select md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc),E'\n' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='public'::regnamespace)
 ||' | opcoes='||(select md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,E'\n' order by c.oid::regclass::text)) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','v','m','p'))
 ||' | linhas='||(select sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', c.relname), false, true, '')))[1]::text::int) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r')"; }
run(){ $P -f "$1" 2>&1 | sed 's/^psql:[^:]*:[0-9]*: //' | grep -v "^CONTEXT\|^PL/pgSQL\|^SQL statement"; }
apl(){ $P -v ON_ERROR_STOP=1 -f "$1" > $D/apl.out 2>&1; local st=$?; sed 's/^psql:[^:]*:[0-9]*: //' $D/apl.out | grep -v "^CONTEXT\|^PL/pgSQL"; return $st; }
# A 4A já foi aplicada em produção (10/12/2026) e seus arquivos saíram de pendentes/.
f_ap(){ case $1 in 4A*) echo supabase/migrations/20261210001915_bloco4a_pgr_sst.sql;; *) echo supabase/pendentes/BLOCO$1.sql;; esac; }
f_rb(){ case $1 in 4A*) echo supabase/rollback/20261210001915_bloco4a_pgr_sst.sql;; *) echo supabase/pendentes/BLOCO${1}_ROLLBACK.sql;; esac; }
{
echo "HOMOLOGAÇÃO LOCAL DO BLOCO 4 (A3) — $(date -u '+%d/%m/%Y %H:%M UTC')"
echo "Postgres $($P -tA -c 'show server_version') descartável, sem ligação com o Supabase. Só dados fictícios."
echo "Assinaturas de produção dos grupos (lidas em 09/12/2026): 4A=57/d00e2fedb3805e5eaadf434019a17a8d 4B=28/89526d4e4aae5e9eb6c127484b4103f3 4C=20/49221cb36787201c5ae2979920ccfe69 4D=39/bea8a452a8074450bd136bfe9b4eb372 4E=19/6dfaaa695f565fdf3508727c4d8185bf"
echo; echo "### 0. Monta o ambiente"; $P -v ON_ERROR_STOP=1 -f supabase/tests/homologacao/bloco4_ambiente.sql 2>&1 && echo ok
echo; echo "### 1. Estado inicial (deve ter as mesmas assinaturas de grupo de produção)"; echo "ANTES: $(snap)"
echo; echo "### 2. Testes ANTES"; run supabase/tests/homologacao/bloco4_testes.sql
for e in 4A_PGR_SST 4B_GHE_PCMSO 4C_PPP_OS_SST 4D_ESOCIAL_CAT 4E_ESTOQUE_CURSOS; do
  echo; echo "### 3. Aplica BLOCO$e"; apl $(f_ap $e) && echo "aplicado sem erro"; echo "DEPOIS DE $e: $(snap)"
done
echo; echo "### 4. Testes DEPOIS das 5 etapas"; run supabase/tests/homologacao/bloco4_testes.sql
echo; echo "### 5. Segunda aplicação da 4A (a trava deve barrar)"; apl supabase/migrations/20261210001915_bloco4a_pgr_sst.sql || echo "(barrada, como esperado)"
for e in 4E 4D 4C 4B 4A; do
  echo; echo "### 6. Rollback $e"; apl $(f_rb $e) && echo "rollback sem erro"
done
echo "APÓS ROLLBACK: $(snap)"
echo; echo "### 7. Testes APÓS o rollback (devem repetir o passo 2)"; run supabase/tests/homologacao/bloco4_testes.sql
echo; echo "### 8. Rollback sem a etapa aplicada (a trava deve barrar)"; apl supabase/rollback/20261210001915_bloco4a_pgr_sst.sql || echo "(barrado, como esperado)"
echo; echo "### 9. Falha no meio da etapa 4B (não pode sobrar nada)"
sed 's/^-- 3. Confere tudo/SELECT 1\/0;\n-- 3. Confere tudo/' supabase/pendentes/BLOCO4B_GHE_PCMSO.sql > $D/falha.sql; apl $D/falha.sql; echo "DEPOIS DA FALHA: $(snap)"
} > $LOG 2>&1
cat $LOG
