#!/bin/bash
# Homologação descartável da MOVIMENTAÇÃO DE EPI (migration pendente, revisão 4).
# Postgres 16 local, sem ligação com o Supabase, só dados fictícios.
# Uso (como root, na raiz do repositório):
#   D=/caminho/vazio bash supabase/tests/movimentacao_epi/rodar_homologacao.sh
# Sai com código 0 só se TODOS os casos passarem.
export D=${D:-/tmp/homolog_movimentacao_epi}
case "$D" in *homolog*) ;; *) echo "D precisa conter 'homolog' no nome (é apagado a cada execução)." >&2; exit 2;; esac
chmod 711 /tmp/claude-0 2>/dev/null
[ -f $D/data/postmaster.pid ] && su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/pg_ctl -D $D/data stop -m fast >/dev/null"
rm -rf "$D"; mkdir -p $D && chown postgres $D
su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/initdb -D $D/data -A trust -U postgres >/dev/null && /usr/lib/postgresql/16/bin/pg_ctl -D $D/data -o '-p 55441 -k $D -c listen_addresses=' -l $D/log start >/dev/null" && sleep 2
cd "$(dirname "$0")/../../.."
P="psql -h $D -p 55441 -U postgres -X -q"
LOG=supabase/tests/resultados/$(date -u +%Y-%m-%d)_movimentacao_epi_homologacao_log.txt
$P -c "select 1" >/dev/null 2>&1 || { echo "Postgres descartável não subiu em $D; nada foi testado." >&2; exit 1; }
# Assinaturas de verdade: um traço desenhado, salvo em PNG e em JPEG (como o quadro faz).
python3 -I - "$D" <<'PY'
import sys, io, base64
from PIL import Image, ImageDraw
d = sys.argv[1]
img = Image.new("RGB", (400, 140), "white"); g = ImageDraw.Draw(img)
g.line([(20, 100), (80, 30), (140, 110), (220, 40), (300, 105), (380, 50)], fill="black", width=4)
for fmt, nome in (("PNG", "png"), ("JPEG", "jpeg")):
    b = io.BytesIO(); img.save(b, fmt, quality=80)
    open(f"{d}/assinatura_{nome}.txt", "w").write(f"data:image/{nome};base64," + base64.b64encode(b.getvalue()).decode())
PY
chmod 644 $D/assinatura_*.txt
limpa(){ sed 's/^psql:[^:]*:[0-9]*: //' | grep -v "^CONTEXT\|^PL/pgSQL\|^SQL statement\|^$"; }
apl(){ $P -v ON_ERROR_STOP=1 -f "$1" 2>&1 | limpa; return ${PIPESTATUS[0]}; }
snap(){ $P -tA -c "select 'politicas='||(select count(*)||'/'||md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by tablename,policyname)) from pg_policies where schemaname='public')
 ||' | grants='||(select md5(string_agg(table_schema||'.'||table_name||'|'||grantee||'|'||privilege_type,E'\n' order by table_name,grantee,privilege_type)) from information_schema.role_table_grants where table_schema='public')
 ||' | funcoes='||(select md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,'')||'|'||md5(p.prosrc),E'\n' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='public'::regnamespace)
 ||' | colunas='||(select md5(string_agg(table_name||'.'||column_name||':'||data_type,',' order by table_name,column_name)) from information_schema.columns where table_schema='public')
 ||' | dados='||md5(coalesce((select string_agg(id||'|'||tipo||'|'||status||'|'||quantidade,',' order by id) from entregas),'')||(select string_agg(id||'='||estoque,',' order by id) from epis)||(select string_agg(id||'='||estoque,',' order by id) from contrato_epis))
 ||' | entregas='||(select count(*) from entregas)"; }
# Permissões legíveis: quem pode executar cada função da etapa (antes e depois).
acl_legivel(){ $P -tA -c "select p.oid::regprocedure::text||'  EXECUTE: '||coalesce((select string_agg(r, ', ' order by r) from (select case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end r from aclexplode(p.proacl) a where a.privilege_type='EXECUTE') x), '(padrão do Postgres: PUBLIC)')||'  | SECURITY '||case when p.prosecdef then 'DEFINER' else 'INVOKER' end from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('registrar_movimentacao_epi','empresas_do_mesmo_grupo','quantidade_baixada_da_entrega','travar_estoque_da_movimentacao','baixar_epis_desligamento','devolver_entrega_epi','substituir_entrega_epi') order by 1"; }
grants_legivel(){ $P -tA -c "select table_name||': '||string_agg(grantee||'='||privs, '; ' order by grantee) from (select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) privs from information_schema.role_table_grants where table_schema='public' and table_name in ('entregas','epis','contrato_epis','funcionarios','empresa_config') group by 1,2) x group by table_name order by 1"; }
pol_legivel(){ $P -tA -c "select tablename||': '||count(*)||' políticas, md5 '||md5(string_agg(policyname||'|'||cmd||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by policyname)) from pg_policies where schemaname='public' group by tablename order by 1"; }
acl_existentes(){ $P -tA -c "select md5(string_agg(p.oid::regprocedure::text||'|'||coalesce(p.proacl::text,''),E'\n' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in ('registrar_movimentacao_epi','empresas_do_mesmo_grupo','quantidade_baixada_da_entrega','travar_estoque_da_movimentacao','baixar_epis_desligamento')"; }
FALHAS=0
confere(){ if [ "$2" = "$3" ]; then echo "PASSOU  $1  ($2)"; else echo "FALHOU  $1  (obtido: $2; esperado: $3)"; FALHAS=$((FALHAS+1)); fi; }
como_tm="select set_config('request.jwt.claims', '{\"sub\":\"11111111-0000-0000-0000-000000000001\",\"email\":\"tecnico.m@ficticio.test\"}', true); set local role authenticated;"
como_cz="select set_config('request.jwt.claims', '{\"sub\":\"11111111-0000-0000-0000-000000000004\",\"email\":\"contrato.z@ficticio.test\"}', true); set local role authenticated;"
reg(){ echo "select registrar_movimentacao_epi('$1','$2','22222222-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000a','$3',$4,$5,current_date,$6,null,:'jpeg','x');"; }
sessao(){ # $1 = arquivo de saída, $2 = SQL dentro da transação, $3 = segundos segurando a transação, $4 = quem (padrão: técnico M)
  printf '%s\n' "\\set jpeg \`cat \"$D/assinatura_jpeg.txt\"\`" "\\o /dev/null" "begin;" "${4:-$como_tm}" "\\o" "$2" "\\o /dev/null" "select pg_sleep($3);" "commit;" > $1.sql
  $P -tA -f $1.sql > $1.out 2>&1; }
{
echo "HOMOLOGAÇÃO LOCAL — MOVIMENTAÇÃO DE EPI (revisão 4) — $(date -u '+%d/%m/%Y %H:%M UTC')"
echo "Postgres $($P -tA -c 'show server_version') descartável. Só dados fictícios. Nenhuma ligação com produção."
echo "Arquivos: MOVIMENTACAO_EPI.sql sha256 $(sha256sum supabase/pendentes/MOVIMENTACAO_EPI.sql | cut -c1-64)"
echo "          MOVIMENTACAO_EPI_ROLLBACK.sql sha256 $(sha256sum supabase/pendentes/MOVIMENTACAO_EPI_ROLLBACK.sql | cut -c1-64)"
echo; echo "### 0. Monta o ambiente (cópia fiel das tabelas, gatilhos e políticas de produção)"
apl supabase/tests/homologacao/movimentacao_epi_ambiente.sql && echo ok
echo "Fidelidade com produção (lida em 10/12/2026):"
F1=$($P -tA -c "select count(*)||'/'||md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by tablename,policyname)) from pg_policies where schemaname='public' and tablename in ('entregas','epis','contrato_epis','contrato_epis_movimentacoes','contratos')")
confere "políticas das 5 tabelas = produção" "$F1" "64/693d14cf8e071be3da4b2c623a757a05"
F2=$($P -tA -c "select md5(string_agg(proname||'|'||md5(prosrc),',' order by proname)) from pg_proc where pronamespace='public'::regnamespace and proname in ('adjust_epi_stock','restore_epi_stock','auto_substituicao_epi','sync_contrato_stock_on_entrega','reverse_contrato_stock_on_entrega_delete','resolve_contrato_target_for_entrega','entregas_preencher_codigo','calcular_codigo_verificacao','is_super_admin','is_principal','get_user_empresa_id','is_in_user_company_tree')")
confere "12 funções de gatilho/empresa = produção" "$F2" "3173fb2786ed22d3d465c2678687391d"
F3=$($P -tA -c "select count(*)||'/'||md5(string_agg(tablename||'.'||policyname||'|'||cmd||'|'||array_to_string(roles,',')||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''),E'\n' order by tablename,policyname)) from pg_policies where schemaname='public' and tablename = 'funcionarios'")
confere "políticas de funcionarios = produção (9, lidas em 10/12/2026; revisão 4)" "$F3" "9/8f825041e5b5e4d0c877f196494c01d6"
echo; echo "### 1. ANTES"; S0=$(snap); echo "$S0"; A0=$(acl_existentes)
echo "-- permissões das funções da etapa, ANTES:"; acl_legivel | tee $D/acl0
echo "-- GRANTs das tabelas envolvidas, ANTES:"; grants_legivel | tee $D/gr0
echo "-- políticas RLS por tabela, ANTES:"; pol_legivel | tee $D/pol0
echo; echo "### 2. Aplica a migration pendente"; apl supabase/pendentes/MOVIMENTACAO_EPI.sql && echo "aplicada sem erro"
S1=$(snap); echo "$S1"
confere "políticas RLS e GRANTs de tabela iguais" "$(echo "$S1" | grep -o 'politicas=[^|]*| grants=[^|]*')" "$(echo "$S0" | grep -o 'politicas=[^|]*| grants=[^|]*')"
confere "permissões das funções que já existiam iguais" "$(acl_existentes)" "$A0"
confere "dados (entregas e estoques) iguais" "$(echo "$S1" | grep -o 'dados=[^|]*')" "$(echo "$S0" | grep -o 'dados=[^|]*')"
echo "-- permissões das funções da etapa, DEPOIS:"; acl_legivel | tee $D/acl1
echo "-- GRANTs das tabelas envolvidas, DEPOIS:"; grants_legivel | tee $D/gr1
echo "-- políticas RLS por tabela, DEPOIS:"; pol_legivel | tee $D/pol1
confere "GRANTs das tabelas (lista legível) iguais" "$(md5sum < $D/gr1)" "$(md5sum < $D/gr0)"
confere "políticas RLS por tabela (lista legível) iguais" "$(md5sum < $D/pol1)" "$(md5sum < $D/pol0)"
confere "devolver_entrega_epi e substituir_entrega_epi com as MESMAS permissões (quem pode executar)" "$(grep -E 'devolver|substituir' $D/acl1 | md5sum)" "$(grep -E 'devolver|substituir' $D/acl0 | md5sum)"
echo; echo "### 3. Casos: empresa, assinatura, substituição, sequências, idempotência, permissão"
$P -f supabase/tests/movimentacao_epi/testes.sql 2>&1 | limpa | tee $D/casos.out
N=$(grep -c "| FALHOU " $D/casos.out); FALHAS=$((FALHAS+N))
echo; echo "### 4. Concorrência (duas sessões ao mesmo tempo)"
B='33333333-0000-0000-0000-0000000000a4'; K='33333333-0000-0000-0000-0000000000a5'
sessao $D/k1o "$(reg aaaa0000-0000-0000-0000-000000000901 entrega $B null 1 null)" 0
echo "   (entrega de 1 botina ao trabalhador M; as duas sessões disputam essa única unidade)"
O=$($P -tA -c "select id from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000901'")
echo "K1: duas ocorrências ao mesmo tempo sobre a ÚLTIMA unidade de uma entrega (perda × dano)"
sessao $D/k1a "$(reg aaaa0000-0000-0000-0000-000000000902 perda $B "'$O'" 1 "'Perdida'")" 2 &
sleep 0.7; sessao $D/k1b "$(reg aaaa0000-0000-0000-0000-000000000903 dano $B "'$O'" 1 "'Rasgada'")" 0; wait
echo "   sessão A: $(grep -v '^$' $D/k1a.out | head -1) (gravou)"; echo "   sessão B: $(grep -o 'ERROR.*' $D/k1b.out | head -1)"
confere "K1 só uma ocorrência gravada" "$($P -tA -c "select count(*) from entregas where entrega_origem_id='$O'")" "1"
confere "K1 a outra esperou e foi recusada (a entrega já estava encerrada)" "$(grep -cE 'não está mais com o trabalhador|tem 0 unidade' $D/k1b.out)" "1"
echo "K2: duas entregas ao mesmo tempo do último óculos do estoque"
sessao $D/k2a "$(reg aaaa0000-0000-0000-0000-000000000911 entrega $K null 1 null)" 2 &
sleep 0.7; sessao $D/k2b "$(reg aaaa0000-0000-0000-0000-000000000912 entrega $K null 1 null)" 0; wait
echo "   sessão B: $(grep -o 'ERROR.*' $D/k2b.out | head -1)"
confere "K2 estoque final 0 (nunca negativo)" "$($P -tA -c "select estoque from epis where id='$K'")" "0"
confere "K2 só uma entrega gravada" "$($P -tA -c "select count(*) from entregas where epi_id='$K'")" "1"
echo "K3: o mesmo envio duas vezes ao mesmo tempo (mesma chave, mesmos dados)"
sessao $D/k3a "$(reg aaaa0000-0000-0000-0000-000000000921 entrega $B null 1 null)" 2 &
sleep 0.7; sessao $D/k3b "$(reg aaaa0000-0000-0000-0000-000000000921 entrega $B null 1 null)" 0; wait
confere "K3 uma linha só" "$($P -tA -c "select count(*) from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000921'")" "1"
ID3=$($P -tA -c "select id from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000921'")
confere "K3 a 1ª sessão recebeu o id gravado" "$(grep -v '^$' $D/k3a.out | head -1)" "$ID3"
confere "K3 a 2ª sessão (que esperou) recebeu o MESMO id" "$(grep -v '^$' $D/k3b.out | head -1)" "$ID3"
echo "K4: mesma chave ao mesmo tempo com quantidade diferente"
sessao $D/k4a "$(reg aaaa0000-0000-0000-0000-000000000931 entrega $B null 1 null)" 2 &
sleep 0.7; sessao $D/k4b "$(reg aaaa0000-0000-0000-0000-000000000931 entrega $B null 3 null)" 0; wait
confere "K4 a segunda foi recusada" "$(grep -c 'dados diferentes' $D/k4b.out)" "1"
confere "K4 ficou só a primeira (quantidade 1)" "$($P -tA -c "select count(*)||'/'||max(quantidade) from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000931'")" "1/1"
echo "K5: devolução × perda ao mesmo tempo sobre a mesma entrega (2 unidades)"
sessao $D/k5o "$(reg aaaa0000-0000-0000-0000-000000000941 entrega $B null 2 null)" 0
O5=$($P -tA -c "select id from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000941'")
sessao $D/k5a "$(reg aaaa0000-0000-0000-0000-000000000942 perda $B "'$O5'" 1 "'Perdida'")" 2 &
sleep 0.7; sessao $D/k5b "select devolver_entrega_epi('$O5', 2, current_date, 'Devolução concorrente', null);" 0; wait
echo "   sessão A (perda 1): $(grep -v '^$' $D/k5a.out | head -1)"; echo "   sessão B (devolver 2): $(grep -o 'ERROR.*' $D/k5b.out | head -1)"
confere "K5 a devolução esperou a perda e foi recusada (só resta 1)" "$(grep -c 'tem 1 unidade' $D/k5b.out)" "1"
confere "K5 nenhuma devolução gravada; entrega segue ativa com a perda" "$($P -tA -c "select (select count(*) from entregas where observacao='Devolução concorrente')||'/'||(select status from entregas where id='$O5')||'/'||(select count(*) from entregas where entrega_origem_id='$O5')")" "0/ativo/1"
echo "K6: perda × devolução ao mesmo tempo (a devolução chega primeiro)"
sessao $D/k6o "$(reg aaaa0000-0000-0000-0000-000000000951 entrega $B null 1 null)" 0
O6=$($P -tA -c "select id from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000951'")
sessao $D/k6a "select devolver_entrega_epi('$O6', 1, current_date, 'Devolução concorrente 2', null);" 2 &
sleep 0.7; sessao $D/k6b "$(reg aaaa0000-0000-0000-0000-000000000952 perda $B "'$O6'" 1 "'Perdida'")" 0; wait
echo "   sessão B (perda 1): $(grep -o 'ERROR.*' $D/k6b.out | head -1)"
confere "K6 a perda esperou a devolução e foi recusada (entrega já devolvida)" "$(grep -c 'não está mais com o trabalhador' $D/k6b.out)" "1"
confere "K6 só a devolução ficou (1 linha, entrega devolvida, nenhuma ocorrência)" "$($P -tA -c "select (select count(*) from entregas where observacao='Devolução concorrente 2')||'/'||(select status from entregas where id='$O6')||'/'||(select count(*) from entregas where entrega_origem_id='$O6' and tipo <> 'devolucao')")" "1/devolvido/0"
echo "K7: duas devoluções ao mesmo tempo da mesma entrega"
sessao $D/k7o "$(reg aaaa0000-0000-0000-0000-000000000961 entrega $B null 1 null)" 0
O7=$($P -tA -c "select id from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000961'")
sessao $D/k7a "select devolver_entrega_epi('$O7', 1, current_date, 'Devolução dupla', null);" 2 &
sleep 0.7; sessao $D/k7b "select devolver_entrega_epi('$O7', 1, current_date, 'Devolução dupla', null);" 0; wait
confere "K7 só uma devolução gravada (a outra esperou e foi recusada)" "$($P -tA -c "select count(*) from entregas where observacao='Devolução dupla'")/$(grep -c 'já foi devolvida' $D/k7b.out)" "1/1"
echo "K8: gravação ANTIGA e movimentação nova ao mesmo tempo, último EPI do estoque da empresa (a antiga chega primeiro)"
$P -c "insert into epis (id, nome, ca, validade, estoque, empresa_id) values ('33333333-0000-0000-0000-0000000000a8','Óculos K8 (fictício)','10008','2030-01-01',1,'00000000-0000-0000-0000-00000000000a')"
K8='33333333-0000-0000-0000-0000000000a8'
sessao $D/k8a "insert into entregas (funcionario_id, epi_id, quantidade, tipo, status, empresa_id, created_by, assinatura_colaborador) values ('22222222-0000-0000-0000-00000000000a','$K8',1,'entrega','ativo','00000000-0000-0000-0000-00000000000a','11111111-0000-0000-0000-000000000001','legado') returning 'gravou';" 2 &
sleep 0.7; sessao $D/k8b "$(reg aaaa0000-0000-0000-0000-000000000971 entrega $K8 null 1 null)" 0; wait
echo "   sessão A (tela antiga): $(grep -v '^$' $D/k8a.out | head -1)"; echo "   sessão B (movimentação nova): $(grep -o 'ERROR.*' $D/k8b.out | head -1)"
confere "K8 a nova esperou a antiga e recusou por estoque (revisão 3 gravava e deixava -1)" "$(grep -c 'Estoque insuficiente: há 0' $D/k8b.out)" "1"
confere "K8 estoque final 0 e uma entrega só" "$($P -tA -c "select (select estoque from epis where id='$K8')||'/'||(select count(*) from entregas where epi_id='$K8')")" "0/1"
echo "K9: o mesmo no estoque do CONTRATO (a antiga chega primeiro)"
$P -c "update contrato_epis set estoque = 1 where id = '44444444-0000-0000-0000-0000000000c1'"
sessao $D/k9a "insert into entregas (funcionario_id, epi_id, quantidade, tipo, status, empresa_id, created_by, assinatura_colaborador) values ('22222222-0000-0000-0000-00000000000c','33333333-0000-0000-0000-0000000000c1',1,'entrega','ativo','00000000-0000-0000-0000-00000000000c','11111111-0000-0000-0000-000000000004','legado') returning 'gravou';" 2 "$como_cz" &
sleep 0.7; sessao $D/k9b "select registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000981','entrega','22222222-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000c','33333333-0000-0000-0000-0000000000c1',null,1,current_date,null,null,:'jpeg','x');" 0 "$como_cz"; wait
echo "   sessão A (tela antiga): $(grep -v '^$' $D/k9a.out | head -1)"; echo "   sessão B (movimentação nova): $(grep -o 'ERROR.*' $D/k9b.out | head -1)"
confere "K9 a nova esperou a antiga e recusou por estoque do contrato" "$(grep -c 'Estoque insuficiente: há 0' $D/k9b.out)" "1"
confere "K9 estoque do contrato 0 e nenhuma linha da movimentação nova" "$($P -tA -c "select (select estoque from contrato_epis where id='44444444-0000-0000-0000-0000000000c1')||'/'||(select count(*) from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000981')")" "0/0"
echo "K10: substituição ANTIGA × substituição nova da MESMA entrega ao mesmo tempo (a antiga primeiro; sem impasse)"
$P -c "insert into funcionarios (id, nome, empresa_id) values ('22222222-0000-0000-0000-0000000001b1','W10 (fictício)','00000000-0000-0000-0000-00000000000a')"
W10='22222222-0000-0000-0000-0000000001b1'
sessao $D/k10o "select registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000991','entrega','$W10','00000000-0000-0000-0000-00000000000a','$B',null,1,current_date,null,null,:'jpeg','x');" 0
O10=$($P -tA -c "select id from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000991'")
sessao $D/k10a "insert into entregas (funcionario_id, epi_id, quantidade, tipo, status, empresa_id, created_by, assinatura_colaborador) values ('$W10','$B',1,'substituicao','ativo','00000000-0000-0000-0000-00000000000a','11111111-0000-0000-0000-000000000001','legado') returning 'gravou';" 2 &
sleep 0.7; sessao $D/k10b "select registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000992','substituicao','$W10','00000000-0000-0000-0000-00000000000a','$B','$O10',1,current_date,'Desgaste',null,:'jpeg','x');" 0; wait
echo "   sessão B (movimentação nova): $(grep -o 'ERROR.*' $D/k10b.out | head -1)"
confere "K10 nenhum impasse (deadlock)" "$(cat $D/k10a.out $D/k10b.out | grep -ci deadlock)" "0"
confere "K10 a nova esperou e recusou (a antiga já tinha encerrado a entrega)" "$(grep -c 'não está mais com o trabalhador' $D/k10b.out)" "1"
confere "K10 a entrega anterior foi encerrada uma vez só, ligada à substituição antiga" "$($P -tA -c "select (select status from entregas where id='$O10')||'/'||(select count(*) from entregas where entrega_origem_id='$O10')")" "substituido/1"
echo "K11: as mesmas duas na ordem inversa (a nova primeiro; sem impasse)"
sessao $D/k11o "select registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000993','entrega','$W10','00000000-0000-0000-0000-00000000000a','$B',null,1,current_date,null,null,:'jpeg','x');" 0
O11=$($P -tA -c "select id from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000993'")
sessao $D/k11a "select registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000994','substituicao','$W10','00000000-0000-0000-0000-00000000000a','$B','$O11',1,current_date,'Desgaste',null,:'jpeg','x');" 2 &
sleep 0.7; sessao $D/k11b "insert into entregas (funcionario_id, epi_id, quantidade, tipo, status, empresa_id, created_by, assinatura_colaborador) values ('$W10','$B',1,'substituicao','ativo','00000000-0000-0000-0000-00000000000a','11111111-0000-0000-0000-000000000001','legado') returning 'gravou';" 0; wait
confere "K11 nenhum impasse (deadlock)" "$(cat $D/k11a.out $D/k11b.out | grep -ci deadlock)" "0"
confere "K11 a entrega anterior foi encerrada pela nova, uma vez só" "$($P -tA -c "select (select status from entregas where id='$O11')||'/'||(select count(*) from entregas where entrega_origem_id='$O11')")" "substituido/1"
echo "K12: duas baixas por desligamento ao mesmo tempo do mesmo trabalhador"
$P -c "insert into funcionarios (id, nome, empresa_id) values ('22222222-0000-0000-0000-0000000001b2','W12 (fictício)','00000000-0000-0000-0000-00000000000a')"
W12='22222222-0000-0000-0000-0000000001b2'
sessao $D/k12o "select registrar_movimentacao_epi('aaaa0000-0000-0000-0000-000000000995','entrega','$W12','00000000-0000-0000-0000-00000000000a','$B',null,2,current_date,null,null,:'jpeg','x');" 0
O12=$($P -tA -c "select id from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000995'")
sessao $D/k12a "select baixar_epis_desligamento('$W12', current_date, '[{\"entrega_id\":\"$O12\",\"acao\":\"retorno\"}]');" 2 &
sleep 0.7; sessao $D/k12b "select baixar_epis_desligamento('$W12', current_date, '[{\"entrega_id\":\"$O12\",\"acao\":\"retorno\"}]');" 0; wait
echo "   sessão B: $(grep -o 'ERROR.*' $D/k12b.out | head -1)"
confere "K12 a segunda esperou e foi recusada" "$(grep -c 'não está mais com o trabalhador' $D/k12b.out)" "1"
confere "K12 uma devolução só, com o saldo (2)" "$($P -tA -c "select count(*)||'/'||sum(quantidade) from entregas where entrega_origem_id='$O12' and tipo='devolucao'")" "1/2"
echo "K13: devolução PARCIAL × perda ao mesmo tempo (entrega de 2; devolver 1 e perder 2)"
sessao $D/k13o "$(reg aaaa0000-0000-0000-0000-000000000996 entrega $B null 2 null)" 0
O13=$($P -tA -c "select id from entregas where chave_movimentacao='aaaa0000-0000-0000-0000-000000000996'")
sessao $D/k13a "select devolver_entrega_epi('$O13', 1, current_date, 'Devolução parcial concorrente', null);" 2 &
sleep 0.7; sessao $D/k13b "$(reg aaaa0000-0000-0000-0000-000000000997 perda $B "'$O13'" 2 "'Perdida'")" 0; wait
echo "   sessão B (perda 2): $(grep -o 'ERROR.*' $D/k13b.out | head -1)"
confere "K13 a perda esperou a devolução parcial e foi recusada (só resta 1)" "$(grep -c 'tem 1 unidade' $D/k13b.out)" "1"
confere "K13 entrega segue ativa com 1; só a devolução gravada" "$($P -tA -c "select (select status from entregas where id='$O13')||'/'||(select count(*) from entregas where entrega_origem_id='$O13')")" "ativo/1"
echo; echo "### 5. Rollback com movimentações gravadas (deve BARRAR sem mudar nada)"
S4=$(snap); apl supabase/pendentes/MOVIMENTACAO_EPI_ROLLBACK.sql; R=$?
confere "rollback barrado" "$R" "3"
confere "nada mudou com a tentativa" "$(snap)" "$S4"
echo; echo "### 6. Banco limpo: aplica, reaplica (barra), desfaz, desfaz de novo (barra)"
$P -c "drop schema public cascade; drop schema auth cascade; drop schema extensions cascade; create schema public;" >/dev/null 2>&1
apl supabase/tests/homologacao/movimentacao_epi_ambiente.sql >/dev/null; S0=$(snap)
apl supabase/pendentes/MOVIMENTACAO_EPI.sql && echo "aplicada"
apl supabase/pendentes/MOVIMENTACAO_EPI.sql; confere "2ª aplicação barrada" "$?" "3"
apl supabase/pendentes/MOVIMENTACAO_EPI_ROLLBACK.sql; confere "rollback no banco limpo sem erro" "$?" "0"
confere "depois do rollback = ANTES (estrutura, funções, permissões, dados)" "$(snap)" "$S0"
apl supabase/pendentes/MOVIMENTACAO_EPI_ROLLBACK.sql; confere "rollback sem a etapa aplicada: barrado" "$?" "3"
echo; echo "### 7. Falha forçada no fim da migration (não pode sobrar nada)"
sed 's/^-- 7. Confere antes de gravar./SELECT 1\/0;/' supabase/pendentes/MOVIMENTACAO_EPI.sql > $D/falha.sql
grep -q '^SELECT 1/0;' $D/falha.sql || { echo "FALHOU  marcador da falha forçada não encontrado"; FALHAS=$((FALHAS+1)); }
apl $D/falha.sql
confere "depois da falha = ANTES" "$(snap)" "$S0"
echo; echo "=== PLACAR FINAL: $FALHAS falha(s) ==="
echo $FALHAS > $D/falhas
} > $LOG 2>&1
su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/pg_ctl -D $D/data stop >/dev/null"
cat $LOG
exit $(cat $D/falhas)
