#!/bin/bash
# Homologação descartável SÓ da etapa 4A (aplica 4A sozinha, mede, desfaz 4A).
# Requer Postgres 16 local e usuário postgres.
# Uso (como root): D=/caminho/vazio bash supabase/tests/bloco4/rodar_homologacao_4a.sh
D=${D:-/tmp/homolog_bloco4a}; mkdir -p $D && chown postgres $D && su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/initdb -D $D/data -A trust -U postgres >/dev/null && /usr/lib/postgresql/16/bin/pg_ctl -D $D/data -o '-p 55436 -k $D -c listen_addresses=' -l $D/log start >/dev/null" && sleep 2
cd /home/user/episafety
P="psql -h $D -p 55436 -U postgres -X -q"
LOG=supabase/tests/resultados/2026-12-10_bloco4a_homologacao_log.txt
$P -c "select 1" >/dev/null 2>&1 || { echo "Postgres descartável não subiu em $D; nada foi testado." >&2; exit 1; }
snap(){ $P -tA -c "select 'grupo4A='||(select count(*)||'/'||md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by tablename,policyname)) from pg_policies where schemaname='public' and (tablename ~ '^pgr_' or tablename='sst_matriz_metodos'))
 ||' | fora_do_grupo='||(select md5(string_agg(schemaname||'.'||tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by schemaname,tablename,policyname)) from pg_policies where schemaname in ('public','storage') and not (schemaname='public' and (tablename ~ '^pgr_' or tablename='sst_matriz_metodos')))
 ||' | permissivas='||(select count(*) filter (where permissive='PERMISSIVE')||'/'||count(*) from pg_policies where schemaname='public')
 ||' | grants='||(select md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type,E'\n' order by table_schema,table_name,grantee,privilege_type)) from information_schema.role_table_grants where table_schema in ('public','storage'))
 ||' | funcoes='||(select md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc),E'\n' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='public'::regnamespace)
 ||' | opcoes='||(select md5(string_agg(c.oid::regclass::text||'|'||coalesce(c.reloptions::text,'')||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity,E'\n' order by c.oid::regclass::text)) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','v','m','p'))
 ||' | linhas='||(select sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', c.relname), false, true, '')))[1]::text::int) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r')"; }
mat(){ $P -f supabase/tests/homologacao/bloco4a_matriz.sql 2>&1 | sed 's/^psql:[^:]*:[0-9]*: //' | grep -v "^CONTEXT\|^PL/pgSQL\|^SQL statement\|^ERROR\|^$"; }
apl(){ $P -v ON_ERROR_STOP=1 -f "$1" > $D/apl.out 2>&1; local st=$?; sed 's/^psql:[^:]*:[0-9]*: //' $D/apl.out | grep -v "^CONTEXT\|^PL/pgSQL"; return $st; }
{
echo "HOMOLOGAÇÃO LOCAL SÓ DA ETAPA 4A — $(date -u '+%d/%m/%Y %H:%M UTC')"
echo "Postgres $($P -tA -c 'show server_version') descartável, sem ligação com o Supabase. Só dados fictícios."
echo "Assinatura de produção do grupo 4A (09/12/2026): 57/d00e2fedb3805e5eaadf434019a17a8d"
echo; echo "### 0. Monta o ambiente"; $P -v ON_ERROR_STOP=1 -f supabase/tests/homologacao/bloco4_ambiente.sql 2>&1 && echo ok
echo; echo "### 1. ANTES"; S0=$(snap); echo "$S0"; mat > $D/m0.txt; cat $D/m0.txt
echo; echo "### 2. Aplica SÓ a 4A"; apl supabase/migrations/20261210001915_bloco4a_pgr_sst.sql && echo "aplicado sem erro"
S1=$(snap); echo "$S1"
echo; echo "### 3. DEPOIS da 4A (matriz completa)"; mat > $D/m1.txt; cat $D/m1.txt
echo; echo "### 4. Linhas da matriz que MUDARAM (antes < / depois >)"; diff $D/m0.txt $D/m1.txt
echo; echo "### 5. Rollback SÓ da 4A, logo em seguida"; apl supabase/rollback/20261210001915_bloco4a_pgr_sst.sql && echo "rollback sem erro"
S2=$(snap); echo "$S2"
echo; echo "### 6. Comparações"
[ "$S0" = "$S2" ] && echo "Assinaturas após rollback = ANTES: IGUAIS" || echo "Assinaturas após rollback = ANTES: DIFERENTES"
mat > $D/m2.txt; diff -q $D/m0.txt $D/m2.txt >/dev/null && echo "Matriz após rollback = ANTES: IGUAL (132 linhas)" || { echo "Matriz após rollback DIFERENTE:"; diff $D/m0.txt $D/m2.txt; }
F0=$(echo "$S0" | sed 's/grupo4A=[^|]*| //'); F1=$(echo "$S1" | sed 's/grupo4A=[^|]*| //')
[ "$F0" = "$F1" ] && echo "Depois da 4A, tudo fora do grupo (políticas, grants, funções, opções, linhas): IGUAL" || echo "Depois da 4A, algo fora do grupo MUDOU"
echo; echo "### 7. Rollback com a 4A já desfeita (a trava deve barrar)"; apl supabase/rollback/20261210001915_bloco4a_pgr_sst.sql || echo "(barrado, como esperado)"
echo; echo "### 8. Falha forçada no meio da 4A (não pode sobrar nada)"
sed 's/^-- 3. Confere tudo/SELECT 1\/0;\n-- 3. Confere tudo/' supabase/migrations/20261210001915_bloco4a_pgr_sst.sql > $D/falha.sql; apl $D/falha.sql; S3=$(snap)
[ "$S0" = "$S3" ] && echo "Depois da falha = ANTES: IGUAIS" || echo "Depois da falha: DIFERENTE ($S3)"
} > $LOG 2>&1
su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/pg_ctl -D $D/data stop >/dev/null"
cat $LOG
