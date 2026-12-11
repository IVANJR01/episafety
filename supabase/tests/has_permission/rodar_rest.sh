#!/bin/bash
# Homologação LOCAL pela API REST (PostgREST 12.2.3) — pendência 4, revisão 2 da correção 8.2.
# Evidência de 11/12/2026: supabase/tests/resultados/2026-12-11_has_permission_revisao2_homologacao_rest_pg17.txt
#
# O que faz: sobe um PostgreSQL DESCARTÁVEL, carrega só dados fictícios, liga um PostgREST
# local a ele e compara as respostas da API antes da correção, depois dela e após a reversão.
# Nenhum projeto Supabase é acessado. O repositório é só LIDO.
#
# Sem segredos neste arquivo: a chave de assinatura dos tokens (JWT) é gerada aleatoriamente
# a cada execução, fica só na memória e no arquivo de configuração temporário (apagado no fim).
#
# Uso (como root, porque o banco roda com o usuário de sistema "postgres"):
#   PGBIN=/caminho/bin-do-postgres-17 POSTGREST=/caminho/postgrest \
#     bash supabase/tests/has_permission/rodar_rest.sh
# Variáveis opcionais: TRABALHO (pasta temporária; padrão: uma nova em /tmp),
#   POSTGREST_TAR (arquivo .tar.xz baixado, só para registrar o sha256), PORTA (55450), API (3010).
# Usado em 11/12/2026: PostgreSQL 17.6 (npm @embedded-postgres/linux-x64@17.6.0-beta.15)
#   e PostgREST 12.2.3 (GitHub, postgrest-v12.2.3-linux-static-x64.tar.xz,
#   sha256 9f71269e61ac3a940281e93ff415760f5957e430e475ba4c3889f3ede7d5527c).
R=$(cd "$(dirname "$0")/../../.." && pwd)
: "${PGBIN:?informe PGBIN (pasta bin do PostgreSQL 17)}"
: "${POSTGREST:?informe POSTGREST (caminho do executável do PostgREST)}"
T=${TRABALHO:-$(mktemp -d /tmp/homolog_rest.XXXXXX)}; mkdir -p "$T"; chmod 711 "$T"
D=$T/banco
PORTA=${PORTA:-55450}; API=${API:-3010}
pkill -f "postgrest $T/pgrst.conf" 2>/dev/null
[ -f $D/data/postmaster.pid ] && su postgres -s /bin/bash -c "$PGBIN/pg_ctl -D $D/data stop -m fast >/dev/null"
rm -rf $D; mkdir -p $D; chown postgres $D
su postgres -s /bin/bash -c "$PGBIN/initdb -D $D/data -A trust -U postgres >/dev/null && $PGBIN/pg_ctl -D $D/data -o '-p $PORTA -k $D -c listen_addresses=' -l $D/log start >/dev/null"; sleep 2
P="psql -h $D -p $PORTA -U postgres -X -q -d postgres"
cd $R
for f in supabase/tests/homologacao/movimentacao_epi_ambiente.sql supabase/tests/has_permission/ambiente_aso.sql supabase/tests/has_permission/cenario_misto_producao.sql; do
  $P -v ON_ERROR_STOP=1 -f $f >/dev/null 2>$T/erro_ambiente.txt || { echo "FALHA ao montar o ambiente ($f)"; cat $T/erro_ambiente.txt; exit 1; }
done
# Papel de conexão do PostgREST (como no Supabase): entra e troca para anon/authenticated/service_role.
$P -c "create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;" >/dev/null
SEGREDO=$(python3 -I -c "import secrets; print(secrets.token_hex(32))")
cat > $T/pgrst.conf <<EOF
db-uri = "postgres://authenticator@/postgres?host=$D&port=$PORTA"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SEGREDO"
server-host = "127.0.0.1"
server-port = $API
log-level = "error"
EOF
"$POSTGREST" $T/pgrst.conf > $T/postgrest.log 2>&1 &
for i in $(seq 1 30); do [ "$(curl -s --noproxy "*" -o /dev/null -w '%{http_code}' http://127.0.0.1:$API/)" = 200 ] && break; sleep 1; done
curl -s --noproxy "*" -o /dev/null -w '%{http_code}' http://127.0.0.1:$API/ | grep -q 200 || { echo "PostgREST não respondeu"; cat $T/postgrest.log; exit 1; }

RH=11111111-0000-0000-0000-000000000008; PM=11111111-0000-0000-0000-000000000006; ASO=11111111-0000-0000-0000-000000000011
TM=11111111-0000-0000-0000-000000000001; PY=11111111-0000-0000-0000-000000000007; RI=11111111-0000-0000-0000-000000000009
SU=11111111-0000-0000-0000-000000000003
# Gera um JWT HS256 local, válido por 1 hora, assinado com o segredo desta execução.
jwt(){ python3 -I -c '
import sys, json, hmac, hashlib, base64, time
def b64(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
seg, papel = sys.argv[1], sys.argv[2]
corpo = {"role": papel, "exp": int(time.time()) + 3600}
if len(sys.argv) > 3: corpo["sub"] = sys.argv[3]
h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()); c = b64(json.dumps(corpo).encode())
print(h + "." + c + "." + b64(hmac.new(seg.encode(), (h + "." + c).encode(), hashlib.sha256).digest()))
' "$@"; }
declare -A TOK
for q in rh.m:$RH principal.m:$PM aso.m:$ASO tecnico.m:$TM principal.y:$PY rh.inativo:$RI super:$SU; do
  TOK[${q%%:*}]=$(jwt "$SEGREDO" authenticated ${q#*:}); done
TOK[service_role]=$(jwt "$SEGREDO" service_role)
QUEM="anon rh.m principal.m aso.m tecnico.m principal.y rh.inativo super service_role"
# Resumo de uma resposta: "HTTP 200 | 3 linhas" ou "HTTP 401 | 42501 permission denied …".
# Para consultas com tabelas embutidas, soma as linhas de aso_exames e aso_riscos embutidas.
resumo(){ python3 -I -c '
import sys, json
cod, corpo = sys.argv[1], sys.stdin.read()
try: d = json.loads(corpo)
except Exception: print("HTTP %s | (corpo não é JSON) %s" % (cod, corpo[:80])); sys.exit()
if isinstance(d, list):
    emb = sum(len(x.get("aso_exames") or []) + len(x.get("aso_riscos") or []) for x in d if isinstance(x, dict))
    print("HTTP %s | %d linhas%s" % (cod, len(d), (" (+%d embutidas)" % emb) if any(isinstance(x, dict) and ("aso_exames" in x or "aso_riscos" in x) for x in d) else ""))
elif isinstance(d, dict) and "message" in d: print("HTTP %s | %s %s" % (cod, d.get("code"), d.get("message")))
else: print("HTTP %s | %s" % (cod, json.dumps(d)))
' "$1"; }
chamar(){ # $1 quem, $2 método, $3 caminho, $4 corpo (opcional)
  local h=(); [ "$1" != anon ] && h=(-H "Authorization: Bearer ${TOK[$1]}")
  local saida; saida=$(curl -s --noproxy "*" -X "$2" "${h[@]}" -H "Content-Type: application/json" ${4:+-d "$4"} -w '\n%{http_code}' "http://127.0.0.1:$API$3")
  echo "$saida" | sed '$d' | resumo "$(echo "$saida" | tail -1)"; }
CONSULTAS=(
 "GET|/aso_exames?select=id,aso_id,nome_exame|aso_exames"
 "GET|/aso_riscos?select=*&aso_id=eq.44444444-0000-0000-0000-0000000000a1|aso_riscos do ASO M1 (como o PDF do ASO)"
 "GET|/asos?select=id,numero_aso,liberado_portal_rh|asos"
 "GET|/asos?select=id,numero_aso,aso_exames(id,nome_exame)|asos com aso_exames embutido (como o relatório do PCMSO)"
 "GET|/asos?select=*,aso_exames(*),aso_riscos(*)|asos com exames e riscos embutidos"
 "GET|/aso_exames?select=id,asos(numero_aso)|aso_exames com asos embutido"
 "GET|/funcionarios?select=id|funcionarios"
 "POST|/rpc/has_permission|rpc has_permission (pergunta sobre rh.m)|{\"_user_id\":\"$RH\",\"_permission\":\"portal_rh:aso:visualizar\"}"
)
matriz(){ for q in $QUEM; do for c in "${CONSULTAS[@]}"; do IFS='|' read -r m cam nome corpo <<<"$c"
  echo "$q | $nome = $(chamar $q $m "$cam" "$corpo")"; done; done; }
gravar_anon(){ echo "anon | insert em aso_exames = $(chamar anon POST /aso_exames '{"aso_id":"44444444-0000-0000-0000-0000000000a1","nome_exame":"x"}')"
  echo "      linhas 'x' gravadas = $($P -tA -c "select count(*) from public.aso_exames where nome_exame='x'")"; }
FALHAS=0
confere(){ if [ "$2" = "$3" ]; then echo "PASSOU  $1  ($2)"; else echo "FALHOU  $1  (obtido: $2; esperado: $3)"; FALHAS=$((FALHAS+1)); fi; }
linha(){ echo "$1" | grep -F "$2 = " | head -1 | sed 's/.* = //'; }
{
echo "HOMOLOGAÇÃO LOCAL PELA API REST — pendência 4, revisão 2 — $(date -u '+%d/%m/%Y %H:%M UTC')"
echo "PostgREST: $("$POSTGREST" --version) (binário oficial do GitHub, v12.2.3 linux-static-x64, tar.xz sha256 $([ -n "$POSTGREST_TAR" ] && sha256sum "$POSTGREST_TAR" | cut -c1-64 || echo "não informado"))"
echo "Postgres: $($P -tA -c 'show server_version') (binário em PGBIN), descartável, só dados fictícios."
echo "Ambiente: movimentacao_epi_ambiente.sql + ambiente_aso.sql + cenario_misto_producao.sql (permissões da leitura 8.4)."
echo "Credenciais: segredo JWT aleatório gerado nesta execução; nenhum projeto Supabase acessado."
echo "Correção: $(sha256sum supabase/pendentes/HAS_PERMISSION_CORRECAO.sql | cut -c1-64)  Reversão: $(sha256sum supabase/pendentes/HAS_PERMISSION_REVERSAO.sql | cut -c1-64)"
echo
echo "### 1. ANTES (estado de produção)"; M0=$(matriz); echo "$M0"; gravar_anon
echo
echo "### 2. Aplica a revisão 2 (psql local, como postgres)"
$P -v ON_ERROR_STOP=1 -f supabase/pendentes/HAS_PERMISSION_CORRECAO.sql 2>&1; echo "código $?"
echo; echo "### 3. DEPOIS"; M1=$(matriz); echo "$M1"; gravar_anon
echo
echo "### 4. Conferências"
for t in "aso_exames" "aso_riscos do ASO M1 (como o PDF do ASO)" "asos" "asos com aso_exames embutido (como o relatório do PCMSO)" "asos com exames e riscos embutidos" "aso_exames com asos embutido" "funcionarios"; do
  confere "DEPOIS: anon | $t" "$(linha "$M1" "anon | $t")" "HTTP 200 | 0 linhas"; done
confere "DEPOIS: anon | rpc has_permission" "$(linha "$M1" "anon | rpc has_permission (pergunta sobre rh.m)")" "HTTP 401 | 42501 permission denied for function has_permission"
confere "DEPOIS: rh.m | rpc has_permission" "$(linha "$M1" "rh.m | rpc has_permission (pergunta sobre rh.m)")" "HTTP 200 | true"
confere "DEPOIS: service_role | rpc has_permission" "$(linha "$M1" "service_role | rpc has_permission (pergunta sobre rh.m)")" "HTTP 200 | true"
confere "DEPOIS: logados e service_role recebem exatamente o mesmo que ANTES (todas as consultas)" \
  "$(echo "$M1" | grep -v '^anon ' | md5sum | cut -c1-32)" "$(echo "$M0" | grep -v '^anon ' | md5sum | cut -c1-32)"
confere "DEPOIS: nenhuma resposta de erro para logados e service_role" "$(echo "$M1" | grep -v '^anon ' | grep -vc 'HTTP 200')" "0"
echo
echo "### 5. Reversão"
$P -v ON_ERROR_STOP=1 -f supabase/pendentes/HAS_PERMISSION_REVERSAO.sql 2>&1; echo "código $?"
M2=$(matriz); echo "$M2"; gravar_anon
confere "REVERSÃO: todas as respostas iguais às de ANTES (inclusive anon)" "$(echo "$M2" | md5sum | cut -c1-32)" "$(echo "$M0" | md5sum | cut -c1-32)"
echo
echo "### 6. Demonstração: revisão 1 (só REVOKE, ae90c94), numa transação que é desfeita pela reversão manual"
git show ae90c94:supabase/pendentes/HAS_PERMISSION_AVALIACAO.md | awk '/^### 8.2 Correção/{f=1} f&&/^```sql/{g=1;next} g&&/^```/{exit} g{print}' > $T/rev1.sql
$P -v ON_ERROR_STOP=1 -f $T/rev1.sql 2>&1; echo "código $?"
for c in "GET|/aso_exames?select=id|aso_exames" "GET|/aso_riscos?select=id|aso_riscos" "GET|/asos?select=id,aso_exames(id)|asos com aso_exames embutido"; do IFS='|' read -r m cam nome <<<"$c"
  echo "anon | $nome (revisão 1) = $(chamar anon $m "$cam")"; done
echo
echo "RESULTADO: $FALHAS falha(s) nas conferências."
} 2>&1 | tee $T/resultado_rest.txt
pkill -f "postgrest $T/pgrst.conf"; rm -f $T/pgrst.conf; su postgres -s /bin/bash -c "$PGBIN/pg_ctl -D $D/data stop -m fast >/dev/null"
