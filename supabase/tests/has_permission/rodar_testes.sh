#!/bin/bash
# Testes locais da PROPOSTA 8.2 — REVISÃO 2 (has_permission + políticas de ASO).
# Postgres 16 local, descartável, sem ligação com o Supabase, só dados fictícios.
# Uso (como root, na raiz do repositório):
#   D=/caminho/vazio_com_homolog_no_nome bash supabase/tests/has_permission/rodar_testes.sh
# Outra versão do Postgres (ex.: 17.6, a de produção): PGBIN=/caminho/bin
#   (precisa de initdb, pg_ctl e postgres; o cliente psql do sistema é usado).
# Sai com código 0 só se TODOS os casos passarem.
export D=${D:-/tmp/homolog_has_permission}
case "$D" in *homolog*) ;; *) echo "D precisa conter 'homolog' no nome (é apagado a cada execução)." >&2; exit 2;; esac
PORTA=${PORTA:-55443}
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
chmod 711 /tmp/claude-0 2>/dev/null
[ -f $D/data/postmaster.pid ] && su postgres -s /bin/bash -c "$PGBIN/pg_ctl -D $D/data stop -m fast >/dev/null"
rm -rf "$D"; mkdir -p $D && chown postgres $D
su postgres -s /bin/bash -c "$PGBIN/initdb -D $D/data -A trust -U postgres >/dev/null && $PGBIN/pg_ctl -D $D/data -o '-p $PORTA -k $D -c listen_addresses=' -l $D/log start >/dev/null" && sleep 2
cd "$(dirname "$0")/../../.."
PB="psql -h $D -p $PORTA -U postgres -X -q"
$PB -d postgres -c "select 1" >/dev/null 2>&1 || { echo "Postgres descartável não subiu em $D; nada foi testado." >&2; exit 1; }
VMAIOR=$($PB -d postgres -tA -c "show server_version_num" | cut -c1-2)
# Um log por versão (o de 11/12/2026 sem sufixo é o da primeira execução, em PG 16).
LOG=supabase/tests/resultados/$(date -u +%Y-%m-%d)_has_permission_revisao2_testes_log_pg$VMAIOR.txt
CORR=supabase/pendentes/HAS_PERMISSION_CORRECAO.sql
REV=supabase/pendentes/HAS_PERMISSION_REVERSAO.sql
# Revisão 1 da 8.2 (commit ae90c94), só para demonstrar o problema que a revisão 2 resolve.
git show ae90c94:supabase/pendentes/HAS_PERMISSION_AVALIACAO.md \
  | awk '/^### 8.2 Correção/{f=1} f&&/^```sql/{g=1;next} g&&/^```/{exit} g{print}' > $D/correcao_revisao1.sql

# Banco "modelo" com o ambiente; cada cenário roda numa cópia nova ("t").
$PB -d postgres -c "create database modelo" >/dev/null
P="$PB -d t"
novo(){ $PB -d postgres -c "drop database if exists t" -c "create database t template modelo" >/dev/null; }
limpa(){ sed 's/^psql:[^:]*:[0-9]*: //' | grep -v "^CONTEXT\|^PL/pgSQL\|^SQL statement\|^$"; }
apl(){ $P -v ON_ERROR_STOP=1 -f "$1" 2>&1 | limpa; return ${PIPESTATUS[0]}; }
FALHAS=0
confere(){ if [ "$2" = "$3" ]; then echo "PASSOU  $1  ($2)"; else echo "FALHOU  $1  (obtido: $2; esperado: $3)"; FALHAS=$((FALHAS+1)); fi; }
# Expectativa por versão. Só onde o PostgreSQL 16 e o 17 se comportam diferente
# (diagnóstico: supabase/tests/resultados/2026-12-11_has_permission_diagnostico_pg16_pg17.txt).
# Três resultados diferentes, que NÃO podem ser confundidos:
#   [VAZIO-RLS]          0 linhas, sem erro: a RLS não deixou ver nada;
#   [ERRO-EXECUTE]       "permission denied for function …": falta EXECUTE numa função da regra;
#   [BLOQUEIO-GRAVACAO]  "new row violates row-level security policy": a regra de gravação barrou.
# O [VAZIO-RLS] do PG 17 nesses casos vem de uma otimização do planejador: com a regra
# de asos falsa para anon, ele troca a subconsulta por "One-Time Filter: false" e tira as
# funções do plano. Vale só nesse contexto (parte 11 mostra onde deixa de valer).
# Versão sem expectativa registrada: o teste falha de propósito.
por_versao(){ case "$VMAIOR" in 16) echo "$1";; 17) echo "$2";; *) echo "SEM-EXPECTATIVA-PARA-PG$VMAIOR";; esac; }
# Roda uma consulta como um papel; devolve o resultado ou "ERRO: <mensagem>".
# $1 = anon | service_role | papel_novo | <uuid de usuário fictício>; $2 = SQL
como(){
  local pre
  case "$1" in
    anon|service_role|papel_novo) pre="set local role $1;";;
    *) pre="select set_config('request.jwt.claims', '{\"sub\":\"$1\"}', true); set local role authenticated;";;
  esac
  local saida
  saida=$(printf '%s\n' "\\o /dev/null" "begin;" "$pre" "\\o" "$2" "rollback;" | $P -tA -v ON_ERROR_STOP=1 2>&1)
  if echo "$saida" | grep -q "ERROR"; then echo "ERRO: $(echo "$saida" | grep -o 'ERROR: .*' | head -1 | sed 's/^ERROR:  *//')"; else echo "$saida" | tail -1; fi
}
RH=11111111-0000-0000-0000-000000000008; PM=11111111-0000-0000-0000-000000000006; ASO=11111111-0000-0000-0000-000000000011
TM=11111111-0000-0000-0000-000000000001; PY=11111111-0000-0000-0000-000000000007; RI=11111111-0000-0000-0000-000000000009
SU=11111111-0000-0000-0000-000000000003
QUEM="anon:anon rh.m:$RH principal.m:$PM aso.m:$ASO tecnico.m:$TM principal.y:$PY rh.inativo:$RI super:$SU service_role:service_role"
TABELAS="aso_exames aso_riscos asos aso_assinaturas aso_medicos locais_emissao_aso funcionarios"
# Matriz: quantas linhas cada pessoa lê em cada tabela (ou o erro).
matriz(){ for q in $QUEM; do n=${q%%:*}; id=${q#*:}; for t in $TABELAS; do echo "$n $t = $(como $id "select count(*) from public.$t;")"; done; done; }
# Plano de execução (EXPLAIN) da leitura de aso_exames por um papel; erro vira "ERRO: …".
como_plano(){
  local pre; case "$1" in anon) pre="set local role anon;";; *) pre="select set_config('request.jwt.claims', '{\"sub\":\"$1\"}', true); set local role authenticated;";; esac
  local saida; saida=$(printf '%s\n' "\\o /dev/null" "begin;" "$pre" "\\o" "explain (costs off) select count(*) from public.aso_exames;" "rollback;" | $P -tA 2>&1)
  if echo "$saida" | grep -q ERROR; then echo "ERRO: $(echo "$saida" | grep -o 'ERROR: .*' | head -1 | sed 's/^ERROR:  *//')"; else echo "$saida"; fi; }
chama(){ como "$1" "select public.has_permission('$RH','portal_rh:aso:visualizar');"; }
# Retrato do que a correção NÃO pode mexer e do que ela muda.
pol_todas(){ $P -tA -c "select md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by tablename,policyname)) from pg_policies"; }
pol_outras(){ $P -tA -c "select count(*)||'/'||md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by tablename,policyname)) from pg_policies where policyname not in ('aso_exames_select_v4','aso_riscos_select_v4')"; }
pol_duas(){ $P -tA -c "select string_agg(policyname||':'||array_to_string(roles,',')||':'||cmd||':'||permissive||':'||md5(qual)||':'||coalesce(with_check,'-'),' ' order by policyname) from pg_policies where policyname in ('aso_exames_select_v4','aso_riscos_select_v4')"; }
acl_hp(){ $P -tA -c "select array_agg(a::text order by a::text collate \"C\") from pg_proc p, unnest(p.proacl) a where p.oid='public.has_permission(uuid,text)'::regprocedure"; }
acl_outras(){ $P -tA -c "select md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc),E'\n' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname<>'has_permission'"; }
md5_hp(){ $P -tA -c "select md5(prosrc)||'/'||prosecdef||'/'||array_to_string(proconfig,',') from pg_proc where oid='public.has_permission(uuid,text)'::regprocedure"; }
grants(){ $P -tA -c "select md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type,E'\n' order by table_schema,table_name,grantee,privilege_type)) from information_schema.role_table_grants"; }
dados(){ $P -tA -c "select md5((select string_agg(id::text||aso_id||nome_exame,',' order by id) from aso_exames)||(select string_agg(id::text||aso_id||descricao,',' order by id) from aso_riscos)||(select string_agg(id::text||liberado_portal_rh,',' order by id) from asos)||(select string_agg(id::text||nome,',' order by id) from funcionarios))"; }
retrato(){ echo "pol=$(pol_todas) acl=$(acl_hp) outras_funcoes=$(acl_outras) grants=$(grants) dados=$(dados) hp=$(md5_hp)"; }
priv(){ $P -tA -c "select 'anon='||has_function_privilege('anon','public.has_permission(uuid,text)','EXECUTE')||' authenticated='||has_function_privilege('authenticated','public.has_permission(uuid,text)','EXECUTE')||' service_role='||has_function_privilege('service_role','public.has_permission(uuid,text)','EXECUTE')||' papel_novo='||has_function_privilege('papel_novo','public.has_permission(uuid,text)','EXECUTE')"; }

{
echo "TESTES LOCAIS — PROPOSTA 8.2 REVISÃO 2 (has_permission + políticas de ASO) — $(date -u '+%d/%m/%Y %H:%M UTC')"
echo "Postgres $($PB -d postgres -tA -c 'show server_version') descartável (binários: $PGBIN; cliente: $(psql --version)). Só dados fictícios. Nenhuma ligação com produção."
echo "Arquivos: $CORR sha256 $(sha256sum $CORR | cut -c1-64)"
echo "          $REV sha256 $(sha256sum $REV | cut -c1-64)"
echo "          revisão 1 (extraída de ae90c94, só para demonstração) sha256 $(sha256sum $D/correcao_revisao1.sql | cut -c1-64)"
echo
echo "### 0. Ambiente"
$PB -d modelo -v ON_ERROR_STOP=1 -f supabase/tests/homologacao/movimentacao_epi_ambiente.sql 2>&1 | limpa >/dev/null; echo "movimentacao_epi_ambiente.sql: código ${PIPESTATUS[0]}"
$PB -d modelo -v ON_ERROR_STOP=1 -f supabase/tests/has_permission/ambiente_aso.sql 2>&1 | limpa; echo "ambiente_aso.sql: código ${PIPESTATUS[0]}"
# Papel criado depois, sem nenhum GRANT: só enxerga o que for de PUBLIC.
$PB -d modelo -c "do \$\$ begin create role papel_novo nologin; exception when duplicate_object then null; end \$\$" >/dev/null
novo
confere "leitura 8.1 local = resultado de produção de 11/12/2026 (blocos A e B; C e D vazios)" \
  "$($P -tA -f supabase/tests/has_permission/leitura_8_1.sql | md5sum | cut -c1-32)" \
  "$(grep -E '^(A_assinatura|B_politica)\|' supabase/tests/has_permission/leitura_8_1_producao_esperada.txt | md5sum | cut -c1-32)"
confere "has_permission = texto de produção" "$(md5_hp)" "fff5dd1e80db2cac04688067d285e2a2/true/search_path=public"

echo; echo "### 1. ANTES da correção"
R0=$(retrato); echo "$R0"
M0=$(matriz); echo "$M0" > $D/matriz_antes.txt; echo "$M0"
confere "ANTES: anon chama has_permission (o vazamento)" "$(chama anon)" "t"
confere "ANTES: papel novo, sem GRANT, chama has_permission (via PUBLIC)" "$(chama papel_novo)" "t"
confere "ANTES: privilégios" "$(priv)" "anon=true authenticated=true service_role=true papel_novo=true"
confere "ANTES: anon lê aso_exames (0 linhas, sem erro)" "$(echo "$M0" | grep '^anon aso_exames ')" "anon aso_exames = 0"
confere "ANTES: anon lê aso_riscos (0 linhas, sem erro)" "$(echo "$M0" | grep '^anon aso_riscos ')" "anon aso_riscos = 0"
confere "ANTES: rh.m (Portal RH) lê só os exames do ASO liberado" "$(echo "$M0" | grep '^rh.m aso_exames ')" "rh.m aso_exames = 2"
confere "ANTES: principal.m lê os exames da empresa M" "$(echo "$M0" | grep '^principal.m aso_exames ')" "principal.m aso_exames = 4"
confere "ANTES: principal.y não lê exames da empresa M" "$(echo "$M0" | grep '^principal.y aso_exames ')" "principal.y aso_exames = 2"
confere "ANTES: service_role lê tudo" "$(echo "$M0" | grep '^service_role aso_exames ')" "service_role aso_exames = 6"

echo; echo "### 2. Demonstração: a REVISÃO 1 (ae90c94) quebraria a leitura sem login"
apl $D/correcao_revisao1.sql; echo "revisão 1: código $?"
confere "REV1: anon lê aso_exames — PG16 [ERRO-EXECUTE] has_permission; PG17 [VAZIO-RLS] por otimização" "$(como anon 'select count(*) from public.aso_exames;')" \
  "$(por_versao "ERRO: permission denied for function has_permission" "0")"
confere "REV1: anon lê aso_riscos — PG16 [ERRO-EXECUTE] has_permission; PG17 [VAZIO-RLS] por otimização" "$(como anon 'select count(*) from public.aso_riscos;')" \
  "$(por_versao "ERRO: permission denied for function has_permission" "0")"
novo

echo; echo "### 3. Aplica a REVISÃO 2"
apl $CORR; C=$?; confere "correção aplicada sem erro" "$C" "0"
R1=$(retrato); echo "$R1"
confere "has_permission: permissões novas" "$(acl_hp)" "{authenticated=X/postgres,postgres=X/postgres,service_role=X/postgres}"
confere "has_permission: privilégios" "$(priv)" "anon=false authenticated=true service_role=true papel_novo=false"
confere "has_permission: texto igual" "$(md5_hp)" "fff5dd1e80db2cac04688067d285e2a2/true/search_path=public"
confere "as duas políticas: só o papel mudou (texto igual)" "$(pol_duas)" \
  "aso_exames_select_v4:authenticated:SELECT:PERMISSIVE:b2eb654e75ccf788f25fcf635a6b27cb:- aso_riscos_select_v4:authenticated:SELECT:PERMISSIVE:f38d7ec5b198938fcbecd05982e458e4:-"
confere "outras políticas iguais (inclusive as de escrita de aso_exames/aso_riscos)" "$($PB -d modelo -tA -c "select count(*)||'/'||md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by tablename,policyname)) from pg_policies where policyname not in ('aso_exames_select_v4','aso_riscos_select_v4')")" "$(pol_outras)"
confere "permissões e texto das outras funções iguais" "$(echo "$R1" | grep -o 'outras_funcoes=[^ ]*')" "$(echo "$R0" | grep -o 'outras_funcoes=[^ ]*')"
confere "GRANTs de tabela iguais" "$(echo "$R1" | grep -o 'grants=[^ ]*')" "$(echo "$R0" | grep -o 'grants=[^ ]*')"
confere "dados iguais" "$(echo "$R1" | grep -o 'dados=[^ ]*')" "$(echo "$R0" | grep -o 'dados=[^ ]*')"

echo; echo "### 4. DEPOIS da correção"
M1=$(matriz); echo "$M1" > $D/matriz_depois.txt; echo "$M1"
confere "DEPOIS: anon chama has_permission" "$(chama anon)" "ERRO: permission denied for function has_permission"
confere "DEPOIS: papel novo chama has_permission (PUBLIC retirado)" "$(chama papel_novo)" "ERRO: permission denied for function has_permission"
confere "DEPOIS: usuário logado (rh.m) chama has_permission" "$(chama $RH)" "t"
confere "DEPOIS: service_role chama has_permission" "$(chama service_role)" "t"
for t in $TABELAS; do confere "DEPOIS: anon lê $t (0 linhas, sem erro)" "$(echo "$M1" | grep "^anon $t ")" "anon $t = 0"; done
confere "DEPOIS: toda pessoa logada e service_role leem o MESMO número de linhas que antes, nas 7 tabelas" \
  "$(echo "$M1" | grep -v '^anon ' | md5sum | cut -c1-32)" "$(echo "$M0" | grep -v '^anon ' | md5sum | cut -c1-32)"
confere "DEPOIS: nenhuma leitura de pessoa logada deu erro" "$(echo "$M1" | grep -v '^anon ' | grep -c 'ERRO')" "0"
confere "DEPOIS: rh.m continua lendo só o ASO liberado" "$(echo "$M1" | grep -E '^rh.m (aso_exames|aso_riscos) ' | tr '\n' ' ')" "rh.m aso_exames = 2 rh.m aso_riscos = 1 "
confere "DEPOIS: escrita de anon em aso_exames continua barrada [BLOQUEIO-GRAVACAO] (pior caso, as 2 versões)" "$(como anon "insert into public.aso_exames (aso_id, nome_exame) values ('44444444-0000-0000-0000-0000000000a1','x');")" \
  "ERRO: new row violates row-level security policy for table \"aso_exames\""

echo; echo "### 5. Aplicar de novo e reverter"
apl $CORR; confere "correção de novo: recusada" "$?" "3"
confere "correção de novo: nada mudou" "$(retrato)" "$R1"
apl $REV; confere "reversão aplicada sem erro" "$?" "0"
confere "reversão: tudo igual ao ANTES (políticas, permissões, outras funções, GRANTs, dados)" "$(retrato)" "$R0"
confere "reversão: privilégios como antes" "$(priv)" "anon=true authenticated=true service_role=true papel_novo=true"
confere "reversão: anon volta a chamar has_permission" "$(chama anon)" "t"
confere "reversão: matriz de leitura igual à de ANTES" "$(matriz | md5sum | cut -c1-32)" "$(echo "$M0" | md5sum | cut -c1-32)"
apl $REV; confere "reversão de novo: recusada" "$?" "3"
confere "reversão de novo: nada mudou" "$(retrato)" "$R0"
apl $CORR; confere "ciclo completo: correção depois da reversão funciona" "$?" "0"

echo; echo "### 6. Travas de entrada (cada uma numa cópia nova; deve recusar e não mudar nada)"
trava(){ # $1 = nome, $2 = SQL que muda o estado, $3 = arquivo (correção ou reversão)
  novo; [ "$3" = "$REV" ] && apl $CORR >/dev/null
  $P -c "$2" >/dev/null 2>&1; local antes; antes=$(retrato)
  local msg; msg=$(apl $3); local c=$?
  confere "$1: recusada" "$c" "3"; echo "        mensagem: $(echo "$msg" | grep -o 'ERROR: .*' | head -1)"
  confere "$1: nada mudou" "$(retrato)" "$antes"; }
trava "correção com texto de has_permission diferente" \
  "create or replace function public.has_permission(_user_id uuid, _permission text) returns boolean language sql stable security definer set search_path to 'public' as \$f\$ select false \$f\$" $CORR
trava "correção com aso_exames_select_v4 já em authenticated (estado parcial)" \
  "alter policy aso_exames_select_v4 on public.aso_exames to authenticated" $CORR
trava "correção com has_permission já sem anon, mas políticas em public (estado parcial)" \
  "revoke execute on function public.has_permission(uuid,text) from public, anon" $CORR
trava "correção com uma política nova em public que usa has_permission" \
  "create policy extra_publica on public.aso_medicos for select using (public.has_permission(auth.uid(),'x'))" $CORR
trava "correção com o texto de aso_riscos_select_v4 diferente" \
  "drop policy aso_riscos_select_v4 on public.aso_riscos; create policy aso_riscos_select_v4 on public.aso_riscos for select using (true)" $CORR
trava "correção com RLS desligada em aso_exames" \
  "alter table public.aso_exames disable row level security" $CORR
trava "correção com permissão a mais em has_permission" \
  "create role outro_papel nologin; grant execute on function public.has_permission(uuid,text) to outro_papel" $CORR
trava "reversão com aso_riscos_select_v4 já de volta em public (estado parcial)" \
  "alter policy aso_riscos_select_v4 on public.aso_riscos to public" $REV
trava "reversão com anon de volta em has_permission (estado parcial)" \
  "grant execute on function public.has_permission(uuid,text) to anon" $REV
trava "reversão no estado original (correção não aplicada)" \
  "alter policy aso_exames_select_v4 on public.aso_exames to public; alter policy aso_riscos_select_v4 on public.aso_riscos to public; grant execute on function public.has_permission(uuid,text) to public, anon" $REV

echo; echo "### 7. Tabela em uso: a correção espera no máximo 5 s e desiste sem mudar nada"
novo; antes=$(retrato)
( printf '%s\n' "begin;" "lock table public.aso_exames in access share mode;" "select pg_sleep(9);" "commit;" | $P -tA >/dev/null 2>&1 ) &
sleep 1; msg=$(apl $CORR); c=$?; wait
confere "tabela em uso: correção recusada" "$c" "3"; echo "        mensagem: $(echo "$msg" | grep -o 'ERROR: .*' | head -1)"
confere "tabela em uso: nada mudou" "$(retrato)" "$antes"

echo; echo "### 8. Cenário oposto (informativo): funções auxiliares SEM EXECUTE para anon"
echo "    (não se sabe qual dos dois cenários é o de produção; ver a leitura 8.4 proposta)"
novo
$P -c "revoke execute on function public.is_active_empresa(uuid,uuid), public.is_principal(uuid), public.has_aso_full_access(uuid), public.is_super_admin(uuid), public.get_active_empresa_id(uuid), public.is_empresa_authorized(uuid,uuid), public.get_user_empresas(uuid) from public, anon" >/dev/null
confere "auxiliares sem anon, ANTES: anon lê aso_exames — PG16 [ERRO-EXECUTE]; PG17 [VAZIO-RLS] por otimização" "$(como anon 'select count(*) from public.aso_exames;' | cut -c1-38)" \
  "$(por_versao "ERRO: permission denied for function i" "0")"
apl $CORR; confere "auxiliares sem anon: correção aplicada" "$?" "0"
confere "auxiliares sem anon, DEPOIS: anon lê aso_exames (0 linhas, sem erro)" "$(como anon 'select count(*) from public.aso_exames;')" "0"
confere "auxiliares sem anon, DEPOIS: rh.m lê os exames do ASO liberado" "$(como $RH 'select count(*) from public.aso_exames;')" "2"

echo; echo "### 9. Leitura 8.4 (proposta) no ambiente local: roda sem erro e traz o md5 que a correção confere"
novo
L84=$($P -tA -v ON_ERROR_STOP=1 -f supabase/tests/has_permission/leitura_8_4.sql 2>&1); c=$?; echo "$L84"
confere "leitura 8.4 roda sem erro" "$c" "0"
confere "leitura 8.4: md5 das duas políticas = o conferido pela correção" \
  "$(echo "$L84" | grep '^E_politica_alvo' | grep -o 'qual_md5=[0-9a-f]*' | tr '\n' ' ')" \
  "qual_md5=b2eb654e75ccf788f25fcf635a6b27cb qual_md5=f38d7ec5b198938fcbecd05982e458e4 "
confere "leitura 8.4: o md5 não depende do search_path de quem roda" \
  "$(printf '%s\n' 'set search_path = pg_catalog;' "\\i supabase/tests/has_permission/leitura_8_4.sql" | $P -tA | grep '^E_politica_alvo' | md5sum)" \
  "$(echo "$L84" | grep '^E_politica_alvo' | md5sum)"

echo; echo "### 10. CENÁRIO MISTO DE PRODUÇÃO (leitura 8.4): is_principal e is_super_admin sem anon; as outras auxiliares com anon"
novo
apl supabase/tests/has_permission/cenario_misto_producao.sql >/dev/null; echo "cenario_misto_producao.sql: código $?"
L84M=$($P -tA -f supabase/tests/has_permission/leitura_8_4.sql 2>&1)
confere "MISTO: leitura 8.4 local = produção (blocos E, F, G, H; I e J vazios)" \
  "$(echo "$L84M" | grep -v '^K_versao' | md5sum | cut -c1-32)" \
  "$(grep -E '^(E_|F_|G_|H_)' supabase/tests/has_permission/leitura_8_4_producao_esperada.txt | md5sum | cut -c1-32)"
echo "        versão local: $(echo "$L84M" | grep '^K_versao' | cut -d'|' -f3) (produção: 17.6)"
confere "MISTO: leitura 8.1 local = produção" \
  "$($P -tA -f supabase/tests/has_permission/leitura_8_1.sql | md5sum | cut -c1-32)" \
  "$(grep -E '^(A_assinatura|B_politica)\|' supabase/tests/has_permission/leitura_8_1_producao_esperada.txt | md5sum | cut -c1-32)"
RM0=$(retrato); MM0=$(matriz); echo "$MM0" > $D/matriz_misto_antes.txt
echo "-- matriz ANTES (misto):"; echo "$MM0"
confere "MISTO ANTES: anon lê aso_exames — PG16 [ERRO-EXECUTE] is_principal; PG17 [VAZIO-RLS] por otimização" "$(echo "$MM0" | grep '^anon aso_exames ')" \
  "$(por_versao "anon aso_exames = ERRO: permission denied for function is_principal" "anon aso_exames = 0")"
confere "MISTO ANTES: anon lê aso_riscos — PG16 [ERRO-EXECUTE] is_principal; PG17 [VAZIO-RLS] por otimização" "$(echo "$MM0" | grep '^anon aso_riscos ')" \
  "$(por_versao "anon aso_riscos = ERRO: permission denied for function is_principal" "anon aso_riscos = 0")"
for t in asos aso_assinaturas aso_medicos locais_emissao_aso funcionarios; do confere "MISTO ANTES: anon lê $t (0 linhas, sem erro)" "$(echo "$MM0" | grep "^anon $t ")" "anon $t = 0"; done
confere "MISTO ANTES: anon chama has_permission (vazamento)" "$(chama anon)" "t"
confere "MISTO ANTES: pessoas logadas e service_role leem o mesmo que no pior caso (parte 1)" \
  "$(echo "$MM0" | grep -v '^anon ' | md5sum | cut -c1-32)" "$(echo "$M0" | grep -v '^anon ' | md5sum | cut -c1-32)"
confere "MISTO ANTES: nenhuma leitura de pessoa logada deu erro" "$(echo "$MM0" | grep -v '^anon ' | grep -c 'ERRO')" "0"
# Revisão 1, só como demonstração, numa transação desfeita.
R1A=$(printf '%s\n' "begin;" "revoke execute on function public.has_permission(uuid,text) from public, anon;" "set local role anon;" "select count(*) from public.aso_exames;" "rollback;" | $P -tA 2>&1)
R1A=$(echo "$R1A" | grep -q ERROR && echo "ERRO: $(echo "$R1A" | grep -o 'ERROR: .*' | head -1 | sed 's/^ERROR:  *//')" || echo "$R1A" | tail -1)
confere "MISTO com a revisão 1 (demonstração): anon lê aso_exames — PG16 [ERRO-EXECUTE] is_principal; PG17 [VAZIO-RLS] por otimização" "$R1A" \
  "$(por_versao "ERRO: permission denied for function is_principal" "0")"
apl $CORR; confere "MISTO: revisão 2 aplicada sem erro" "$?" "0"
MM1=$(matriz); echo "$MM1" > $D/matriz_misto_depois.txt
echo "-- matriz DEPOIS (misto):"; echo "$MM1"
for t in $TABELAS; do confere "MISTO DEPOIS: anon lê $t (0 linhas, sem erro)" "$(echo "$MM1" | grep "^anon $t ")" "anon $t = 0"; done
confere "MISTO DEPOIS: anon chama has_permission" "$(chama anon)" "ERRO: permission denied for function has_permission"
confere "MISTO DEPOIS: papel novo chama has_permission" "$(chama papel_novo)" "ERRO: permission denied for function has_permission"
confere "MISTO DEPOIS: rh.m chama has_permission" "$(chama $RH)" "t"
confere "MISTO DEPOIS: service_role chama has_permission" "$(chama service_role)" "t"
confere "MISTO DEPOIS: pessoas logadas e service_role leem o MESMO que antes, nas 7 tabelas" \
  "$(echo "$MM1" | grep -v '^anon ' | md5sum | cut -c1-32)" "$(echo "$MM0" | grep -v '^anon ' | md5sum | cut -c1-32)"
confere "MISTO DEPOIS: nenhuma leitura de pessoa logada deu erro" "$(echo "$MM1" | grep -v '^anon ' | grep -c 'ERRO')" "0"
confere "MISTO DEPOIS: permissões das auxiliares não mudaram" "$(echo "$(retrato)" | grep -o 'outras_funcoes=[^ ]*')" "$(echo "$RM0" | grep -o 'outras_funcoes=[^ ]*')"
confere "MISTO DEPOIS: GRANTs de tabela e dados iguais" "$(echo "$(retrato)" | grep -o 'grants=[^ ]* dados=[^ ]*')" "$(echo "$RM0" | grep -o 'grants=[^ ]* dados=[^ ]*')"
confere "MISTO DEPOIS: escrita de anon em aso_exames continua barrada — PG16 [ERRO-EXECUTE] is_principal; PG17 [BLOQUEIO-GRAVACAO] por otimização" "$(como anon "insert into public.aso_exames (aso_id, nome_exame) values ('44444444-0000-0000-0000-0000000000a1','x');")" \
  "$(por_versao "ERRO: permission denied for function is_principal" "ERRO: new row violates row-level security policy for table \"aso_exames\"")"
confere "MISTO DEPOIS: escrita de anon em aso_exames não grava nada (as 2 versões)" "$($P -tA -c "select count(*) from public.aso_exames where nome_exame = 'x'")" "0"
apl $REV; confere "MISTO: reversão aplicada sem erro" "$?" "0"
confere "MISTO: reversão volta tudo ao retrato de antes" "$(retrato)" "$RM0"
confere "MISTO: reversão volta a mesma matriz de antes (inclusive o erro de anon)" "$(matriz | md5sum | cut -c1-32)" "$(echo "$MM0" | md5sum | cut -c1-32)"

echo; echo "### 11. CONTEXTO da otimização do PG 17 (cenário misto, antes da correção; só registro, não é garantia)"
novo; apl supabase/tests/has_permission/cenario_misto_producao.sql >/dev/null
PLANO_ANON=$(como_plano anon)
PLANO_LOG=$(como_plano $RH)
confere "plano de anon para aso_exames — PG16 [ERRO-EXECUTE] já ao preparar; PG17 subconsulta vira 'One-Time Filter: false'" \
  "$(echo "$PLANO_ANON" | grep -o 'ERRO: permission denied for function is_principal\|One-Time Filter: false' | head -1)" \
  "$(por_versao "ERRO: permission denied for function is_principal" "One-Time Filter: false")"
confere "plano de anon: menções a funções da regra — PG16 1 (só na mensagem de erro; não há plano); PG17 0 (nenhuma função no plano)" \
  "$(echo "$PLANO_ANON" | grep -c 'is_principal\|has_permission\|is_active_empresa\|has_aso_full_access')" "$(por_versao "1" "0")"
confere "plano do usuário logado (rh.m): as funções da regra continuam no plano (as 2 versões)" \
  "$(echo "$PLANO_LOG" | grep -c 'is_principal(')" "1"
for q in "select count(*) from public.aso_exames where aso_id = '44444444-0000-0000-0000-0000000000a1';|com filtro" \
         "select count(*) from public.aso_exames e join public.asos a on a.id = e.aso_id;|junção com asos" \
         "select count(*) from public.asos a where exists (select 1 from public.aso_exames e where e.aso_id = a.id);|subconsulta a partir de asos" \
         "select count(*) from public.aso_riscos r where r.descricao is not null;|aso_riscos com filtro"; do
  confere "outro formato de consulta ($(echo "$q" | cut -d'|' -f2)) — PG16 [ERRO-EXECUTE]; PG17 [VAZIO-RLS]" \
    "$(como anon "$(echo "$q" | cut -d'|' -f1)")" "$(por_versao "ERRO: permission denied for function is_principal" "0")"
done
# Onde a otimização deixa de valer: se asos tivesse uma regra de leitura para anon.
# (Política fictícia, só neste banco descartável, criada numa transação desfeita.)
R11=$(printf '%s\n' "begin;" "create policy teste_anon_asos on public.asos for select to anon using (true);" "set local role anon;" "select count(*) from public.aso_exames;" "rollback;" | $P -tA 2>&1)
confere "se asos tivesse regra para anon: anon lê aso_exames — [ERRO-EXECUTE] nas 2 versões (a otimização some)" \
  "$(echo "$R11" | grep -o 'ERROR: .*' | head -1 | sed 's/^ERROR:  */ERRO: /')" "ERRO: permission denied for function is_principal"
apl $CORR >/dev/null; confere "com a revisão 2 aplicada (mesmo banco)" "$?" "0"
R11B=$(printf '%s\n' "begin;" "create policy teste_anon_asos on public.asos for select to anon using (true);" "set local role anon;" "select count(*) from public.aso_exames;" "rollback;" | $P -tA 2>&1)
confere "se asos tivesse regra para anon, DEPOIS da revisão 2: anon lê aso_exames — [VAZIO-RLS] nas 2 versões (não depende do planejador)" \
  "$(echo "$R11B" | grep -c ERROR)/$(echo "$R11B" | tail -1)" "0/0"

echo; echo "RESULTADO: $FALHAS falha(s)."
} 2>&1 | tee "$LOG"
FALHAS_LOG=$(grep -c '^FALHOU' "$LOG")
su postgres -s /bin/bash -c "$PGBIN/pg_ctl -D $D/data stop -m fast >/dev/null"
echo "Log: $LOG"
[ "$FALHAS_LOG" = "0" ] && grep -q '^RESULTADO: 0 falha' "$LOG"
