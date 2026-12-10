#!/bin/bash
# Homologação descartável da MOVIMENTAÇÃO DE EPI (migration pendente).
# Postgres 16 local, sem ligação com o Supabase, só dados fictícios.
# Uso (como root, na raiz do repositório):
#   D=/caminho/vazio bash supabase/tests/movimentacao_epi/rodar_homologacao.sh
D=${D:-/tmp/homolog_movimentacao_epi}
chmod 711 /tmp/claude-0 2>/dev/null
mkdir -p $D && chown postgres $D && su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/initdb -D $D/data -A trust -U postgres >/dev/null && /usr/lib/postgresql/16/bin/pg_ctl -D $D/data -o '-p 55441 -k $D -c listen_addresses=' -l $D/log start >/dev/null" && sleep 2
cd "$(dirname "$0")/../../.."
P="psql -h $D -p 55441 -U postgres -X -q"
LOG=supabase/tests/resultados/$(date -u +%Y-%m-%d)_movimentacao_epi_homologacao_log.txt
$P -c "select 1" >/dev/null 2>&1 || { echo "Postgres descartável não subiu em $D; nada foi testado." >&2; exit 1; }
limpa(){ sed 's/^psql:[^:]*:[0-9]*: //' | grep -v "^CONTEXT\|^PL/pgSQL\|^SQL statement\|^$"; }
apl(){ $P -v ON_ERROR_STOP=1 -f "$1" 2>&1 | limpa; return ${PIPESTATUS[0]}; }
snap(){ $P -tA -c "select 'politicas='||(select count(*)||'/'||md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by tablename,policyname)) from pg_policies where schemaname='public')
 ||' | grants='||(select md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type,E'\n' order by table_name,grantee,privilege_type)) from information_schema.role_table_grants where table_schema='public')
 ||' | funcoes='||(select md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc),E'\n' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='public'::regnamespace)
 ||' | colunas='||(select md5(string_agg(table_name||'.'||column_name||':'||data_type,',' order by table_name,column_name)) from information_schema.columns where table_schema='public')
 ||' | estoque='||(select string_agg(nome||'='||estoque,', ' order by nome) from epis)||' / contrato='||(select string_agg(estoque::text,',') from contrato_epis)
 ||' | entregas='||(select count(*) from entregas)"; }
{
echo "HOMOLOGAÇÃO LOCAL — MOVIMENTAÇÃO DE EPI — $(date -u '+%d/%m/%Y %H:%M UTC')"
echo "Postgres $($P -tA -c 'show server_version') descartável. Só dados fictícios."
echo; echo "### 0. Monta o ambiente (cópia fiel das tabelas, gatilhos e políticas de produção)"
apl supabase/tests/homologacao/movimentacao_epi_ambiente.sql && echo ok
echo "Fidelidade com produção (lida em 10/12/2026):"
$P -tA -c "select 'políticas das 5 tabelas: '||count(*)||'/'||md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by tablename,policyname))||'  (produção: 64/693d14cf8e071be3da4b2c623a757a05)' from pg_policies where schemaname='public' and tablename in ('entregas','epis','contrato_epis','contrato_epis_movimentacoes','contratos')"
$P -tA -c "select '12 funções de gatilho/empresa: '||md5(string_agg(proname||'|'||md5(prosrc),',' order by proname))||'  (produção: 3173fb2786ed22d3d465c2678687391d)' from pg_proc where pronamespace='public'::regnamespace and proname in ('adjust_epi_stock','restore_epi_stock','auto_substituicao_epi','sync_contrato_stock_on_entrega','reverse_contrato_stock_on_entrega_delete','resolve_contrato_target_for_entrega','entregas_preencher_codigo','calcular_codigo_verificacao','is_super_admin','is_principal','get_user_empresa_id','is_in_user_company_tree')"
echo; echo "### 1. ANTES"; S0=$(snap); echo "$S0"
echo; echo "### 2. Aplica a migration pendente"; apl supabase/pendentes/MOVIMENTACAO_EPI.sql && echo "aplicada sem erro"
S1=$(snap); echo "$S1"
P0=$(echo "$S0" | grep -o 'politicas=[^|]*| grants=[^|]*'); P1=$(echo "$S1" | grep -o 'politicas=[^|]*| grants=[^|]*')
[ "$P0" = "$P1" ] && echo "Políticas RLS e GRANTs de tabela: IGUAIS" || echo "Políticas ou GRANTs: MUDARAM"
echo; echo "### 3. Testes das quatro modalidades, estoque, assinatura, histórico e isolamento"
$P -f supabase/tests/movimentacao_epi/testes.sql 2>&1 | limpa
echo; echo "### 4. Rollback logo em seguida (com movimentação gravada: deve BARRAR)"
apl supabase/pendentes/MOVIMENTACAO_EPI_ROLLBACK.sql || echo "(barrado, como esperado)"
echo; echo "### 5. Ambiente limpo: aplica e desfaz sem movimentação"
$P -c "drop schema public cascade; drop schema auth cascade; drop schema extensions cascade; create schema public;" >/dev/null 2>&1
apl supabase/tests/homologacao/movimentacao_epi_ambiente.sql >/dev/null; S0=$(snap)
apl supabase/pendentes/MOVIMENTACAO_EPI.sql && echo "aplicada"
apl supabase/pendentes/MOVIMENTACAO_EPI.sql || echo "(2ª aplicação barrada, como esperado)"
apl supabase/pendentes/MOVIMENTACAO_EPI_ROLLBACK.sql && echo "rollback sem erro"
S2=$(snap); [ "$S0" = "$S2" ] && echo "Depois do rollback = ANTES: IGUAL" || { echo "Depois do rollback DIFERENTE:"; echo "$S0"; echo "$S2"; }
apl supabase/pendentes/MOVIMENTACAO_EPI_ROLLBACK.sql || echo "(rollback sem a etapa aplicada: barrado, como esperado)"
echo; echo "### 6. Falha forçada no meio da migration (não pode sobrar nada)"
sed 's/^-- 5. Confere antes de gravar./SELECT 1\/0;/' supabase/pendentes/MOVIMENTACAO_EPI.sql > $D/falha.sql; apl $D/falha.sql
S3=$(snap); [ "$S0" = "$S3" ] && echo "Depois da falha = ANTES: IGUAL" || echo "Depois da falha: DIFERENTE"
} > $LOG 2>&1
su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/pg_ctl -D $D/data stop >/dev/null"
cat $LOG
