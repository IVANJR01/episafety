# `has_permission` — avaliação das permissões (pendência 4)

**Situação (11/12/2026):** proposta **revisão 2**, só no repositório.
Nenhum `GRANT`, `REVOKE`, função ou política foi alterado em produção. A
correção e a reversão **não foram executadas em produção**. Foram testadas
só num Postgres local descartável (seção 9).

O que já aconteceu:
- **Leitura 8.1 em produção:** feita uma vez, em 11/12/2026, só leitura.
  Evidência: `supabase/tests/resultados/2026-12-11_pendencia4_has_permission_dependencias_producao.txt`.
  Ela trouxe **duas políticas com papel `public`** (inclui `anon`):
  `aso_exames_select_v4` e `aso_riscos_select_v4`.
- **Revisão 1 da 8.2 (commit `ae90c94`): suspensa.** Ela só tirava EXECUTE
  de `anon`. Com aquelas duas políticas, a leitura sem login dessas tabelas
  passaria de "vazia" para "erro" (provado no teste local, seção 9.2).
- **Revisão 2:** na mesma transação, as duas políticas passam para
  `TO authenticated` e só depois `has_permission` perde EXECUTE de `PUBLIC`
  e `anon`. Arquivos: `HAS_PERMISSION_CORRECAO.sql` e
  `HAS_PERMISSION_REVERSAO.sql` (seção 8).
- **Busca no código** de quem lê `aso_exames` e `aso_riscos`:
  `HAS_PERMISSION_BUSCA_ASO.md`. Nenhum fluxo sem login encontrado.

Fontes:
- **Produção, lida em 10/12/2026**, com autorização (definição, assinatura e
  permissões): `supabase/tests/resultados/2026-12-10_funcoes_estorno_permissao_producao.txt`.
- **Produção, leitura 8.1 de 11/12/2026** (quem depende dela): arquivo acima.
- **Repositório:** migrations em `supabase/migrations/`, código em `src/` e
  `supabase/functions/`.
- **O que ainda não se sabe de produção** está na leitura 8.4 (seção 8.4),
  que só roda com autorização.

---

## 1. Definição atual e assinaturas

- **Assinatura:** uma só, `public.has_permission(_user_id uuid, _permission text) RETURNS boolean`.
  - A consulta de 10/12 filtrou só o esquema `public`.
  - A leitura 8.1 procura em **todos** os esquemas.
- **Texto:**
  - md5 do corpo `fff5dd1e80db2cac04688067d285e2a2`;
  - igual ao da migration `20260623235300_6774ac05-…sql`.

```sql
CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _permission text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT public.is_super_admin(_user_id)
      OR public.is_principal(_user_id)
      OR EXISTS (SELECT 1 FROM public.usuarios_liberados u
                  WHERE u.email = (SELECT email FROM auth.users WHERE id = _user_id)
                    AND COALESCE(u.ativo, true) = true
                    AND (_permission = ANY(u.modulos_permitidos)
                         OR split_part(_permission, ':', 1) = ANY(u.modulos_permitidos)))
$function$
```

O que ela responde: se o usuário **informado no parâmetro** (não
necessariamente quem chama) é super admin, principal ou tem o módulo ou
permissão liberado.

## 2. Quem tem EXECUTE (produção, 10/12/2026)

`{=X/postgres, postgres=X/postgres, anon=X/postgres, authenticated=X/postgres, service_role=X/postgres}`

| Papel | EXECUTE | Observação |
|---|---|---|
| `PUBLIC` (`=X`) | **Sim** | Vale para qualquer papel, inclusive os que forem criados depois |
| `anon` | **Sim** | Quem chama a API **sem login** |
| `authenticated` | Sim | Usuários logados; é por este papel que as políticas RLS rodam |
| `service_role` | Sim | Funções de servidor (`portal-rh-aso-download`) |
| `postgres` | Sim | Dono |

Causa provável do `anon`/`PUBLIC`: o padrão do Postgres (EXECUTE para
PUBLIC) somado aos privilégios padrão do Supabase para funções novas. A
migration que criou a função não fez `REVOKE`.

## 3. SECURITY DEFINER ou INVOKER

**SECURITY DEFINER**, dono `postgres`. Roda com os privilégios do dono e
ignora a RLS de `usuarios_liberados` e de `auth.users`. É o que permite
usá-la dentro de políticas RLS, mas é também o que torna o acesso anônimo
um problema (seção 6).

## 4. `search_path`

- **Fixado:** `SET search_path TO 'public'` (`proconfig = {search_path=public}`).
  Não herda o `search_path` de quem chama.
- **Objetos citados com esquema:** `public.is_super_admin`,
  `public.is_principal`, `public.usuarios_liberados`, `auth.users`.
- **Sem esquema:** só funções e operadores de sistema (`COALESCE`,
  `split_part`, `= ANY`). Esses são resolvidos primeiro em `pg_catalog`, que o
  Postgres procura antes de `public` mesmo quando não está listado.
- **Avaliação:** seguro na prática. Um endurecimento opcional seria
  `SET search_path = ''`. **Não proposto agora**: muda o texto da função (e o
  md5 que a homologação da movimentação de EPI confere) e não é necessário
  para fechar o acesso anônimo.

## 5. Quem depende dela

### 5.1 Políticas RLS

**Produção (leitura 8.1, 11/12/2026):** 7 políticas, todas de leitura (`SELECT`):

| Tabela | Política | Papel |
|---|---|---|
| `aso_assinaturas` | `aso_assinaturas_select_v4` | authenticated |
| `aso_exames` | `aso_exames_select_v4` | **public (inclui anon)** |
| `aso_medicos` | `aso_medicos_select_v4` | authenticated |
| `aso_riscos` | `aso_riscos_select_v4` | **public (inclui anon)** |
| `asos` | `asos_select_v4` | authenticated |
| `funcionarios` | `funcionarios_rh_select_v3` | authenticated |
| `locais_emissao_aso` | `locais_emissao_select_v4` | authenticated |

**Repositório:** as duas com papel `public` vêm da migration
`20260705123917_54eaae51-…sql`, que as criou sem `TO authenticated`.
(A versão anterior deste documento dizia que todas eram `TO authenticated`.
Estava errado para essas duas.) As outras cinco vêm de
`20260705122801_9a1ba0f7-…sql` (`asos`, `aso_medicos`, `aso_assinaturas`,
`locais_emissao_aso`) e `20260624003057_08e12cde-…sql` (`funcionarios`).

### 5.2 Funções que a chamam
- **Repositório:** nenhuma função de banco chama `has_permission`.
- **Produção (leitura 8.1, bloco C):** nenhuma encontrada, nem SECURITY
  DEFINER nem INVOKER.

### 5.3 Visões
- **Produção (leitura 8.1, bloco D):** nenhuma.
- A 8.1 não examinava visões materializadas. A leitura 8.4 examina.

### 5.4 Telas e servidor
- **Tela (`src/`):** nenhuma chamada direta a `has_permission`. Só aparece
  no tipo gerado (`src/integrations/supabase/types.ts`). As telas dependem
  dela **indiretamente**, pelas políticas RLS, sempre com usuário logado.
- **Quem lê `aso_exames` e `aso_riscos`:** só telas com login e funções de
  servidor com `service_role`. Nenhuma rota pública, nem `/aprovacao-publica`.
  Detalhes e limites: `HAS_PERMISSION_BUSCA_ASO.md`.
- **Função de servidor:** `supabase/functions/portal-rh-aso-download/index.ts`
  (~l. 79) chama `admin.rpc("has_permission", …)` com o cliente
  **`service_role`**. Não é afetada.

### 5.5 Ressalva sobre a busca no catálogo
A busca por texto em `pg_proc.prosrc` e nas definições das visões é um
levantamento. Ela não prova que todas as dependências foram encontradas.
Chamadas dinâmicas (`EXECUTE format(...)`) ou dependências montadas de forma
indireta podem não aparecer. Blocos vazios são evidência favorável, não
garantia.

## 6. Impacto de retirar EXECUTE de PUBLIC e anon

**O que fecha:** hoje qualquer pessoa sem login pode chamar
`POST /rest/v1/rpc/has_permission` com o id de um usuário. Ela descobre se
ele é super admin, principal ou tem um módulo liberado. Isso foi confirmado
no teste local (`anon` recebeu `t`). É vazamento de informação de permissão.
Não expõe e-mail nem dados, mas ajuda a escolher contas-alvo.

**O que quebraria só com o REVOKE (revisão 1):** a leitura sem login de
`aso_exames` e `aso_riscos`. As duas políticas valem para `anon` e chamam
`has_permission`. Sem EXECUTE, a consulta dá erro
("permission denied for function has_permission") em vez de voltar vazia.
O teste local provou isso (seção 9.2, parte 2).

**Com a revisão 2:**
- **Sem login (`anon`):** as duas políticas deixam de valer para `anon`.
  A leitura dessas tabelas continua voltando **vazia, sem erro**, como hoje.
  Nenhum fluxo legítimo sem login lê essas tabelas (seção 5.4).
- **Usuário logado:** nada muda. As políticas continuam valendo para
  `authenticated`, com o mesmo texto. No teste local, 8 perfis fictícios
  leram o mesmo número de linhas nas 7 tabelas, antes e depois.
- **Servidor (`service_role`):** nada muda.
- **Escrita:** nada muda. As políticas de escrita não são tocadas.

**O que ainda não se sabe de produção (leitura 8.4):**
- **Se `anon` hoje recebe "vazio" ou "erro" nessas duas tabelas.**
  Depende de `anon` ter EXECUTE nas funções auxiliares (`is_active_empresa`,
  `is_principal`, `has_aso_full_access`…) e SELECT nas tabelas. O
  repositório tira `has_aso_full_access` de `PUBLIC`, mas o padrão do
  Supabase costuma dar EXECUTE a `anon` diretamente. Nos dois casos, a
  revisão 2 deixa a leitura sem login vazia e sem erro (seção 9.2, partes 4 e 8).
- **Se o texto das duas políticas em produção é o das migrations.** A
  correção confere isso e para se for diferente.

## 7. Como preservar os usuários e processos legítimos

1. **Mudar só os papéis** das duas políticas (`ALTER POLICY … TO
   authenticated`). O texto da regra (`USING`) não muda, e a correção confere isso.
2. **Só depois**, retirar EXECUTE de `PUBLIC` e `anon` e reafirmar o `GRANT`
   para `authenticated` e `service_role`. Tudo na mesma transação.
3. **Não mudar o texto da função.** O md5 fica igual, sem efeito na
   migration da movimentação de EPI nem na homologação.
4. **Trava de entrada:** a correção só roda se encontrar exatamente o estado
   lido em produção. Isso inclui o texto e as permissões de `has_permission`,
   as 7 políticas com os mesmos papéis e o texto das duas políticas. Se algo
   for diferente, ela para sem mudar nada.
5. **Antes de aplicar**, a leitura 8.4 precisa confirmar o md5 do texto das
   duas políticas em produção.
6. **Separada** da migration da movimentação de EPI, em outro momento, com
   validação própria.

## 8. Propostas de SQL (para análise — NÃO EXECUTAR)

### 8.1 Leitura prévia em produção (somente catálogo) — EXECUTADA em 11/12/2026

Executada uma vez, com autorização, sem alterações no SQL abaixo.
Resultado: `supabase/tests/resultados/2026-12-11_pendencia4_has_permission_dependencias_producao.txt`.

Lê só o catálogo do banco (`pg_proc`, `pg_policies`, `pg_views`): nomes de
objetos, papéis e propriedades. Não lê nenhuma tabela de dados. Execução só
com autorização expressa.

```sql
-- PENDÊNCIA 4 — QUEM USA has_permission. SOMENTE LEITURA, SÓ CATÁLOGO.
-- Não lê nenhuma tabela de dados. Devolve nomes de objetos, papéis e propriedades.
SELECT 'A_assinatura' AS bloco,
       p.oid::regprocedure::text AS objeto,
       'security_definer=' || p.prosecdef || '; volatilidade=' || p.provolatile::text ||
       '; config=' || coalesce(array_to_string(p.proconfig, ','), '-') ||
       '; dono=' || pg_get_userbyid(p.proowner) ||
       '; acl=' || coalesce(p.proacl::text, '(padrão: PUBLIC)') ||
       '; md5=' || md5(p.prosrc) AS detalhe
  FROM pg_proc p
 WHERE p.proname = 'has_permission'
UNION ALL
SELECT 'B_politica',
       pol.schemaname || '.' || pol.tablename || ' / ' || pol.policyname,
       'cmd=' || pol.cmd || '; papeis=' || array_to_string(pol.roles, ',') ||
       '; permissiva=' || pol.permissive
  FROM pg_policies pol
 WHERE coalesce(pol.qual, '') ILIKE '%has_permission%'
    OR coalesce(pol.with_check, '') ILIKE '%has_permission%'
UNION ALL
SELECT 'C_funcao_que_chama',
       p.oid::regprocedure::text,
       'security_definer=' || p.prosecdef ||
       '; acl=' || coalesce(p.proacl::text, '(padrão: PUBLIC)')
  FROM pg_proc p
 WHERE p.prosrc ILIKE '%has_permission%'
   AND p.proname <> 'has_permission'
UNION ALL
SELECT 'D_visao',
       v.schemaname || '.' || v.viewname,
       'dono=' || v.viewowner
  FROM pg_views v
 WHERE v.definition ILIKE '%has_permission%'
ORDER BY 1, 2;
```

Resultado esperado:
- bloco A: 1 linha, igual à de 10/12;
- bloco B: só políticas com `papeis=authenticated`;
- blocos C e D: vazios, ou só SECURITY DEFINER.

Qualquer `anon`, `public` ou INVOKER no B ou no C muda a proposta.

**Resultado real:** o bloco B trouxe duas políticas com `papeis=public`.
Por isso existe a revisão 2.

### 8.2 Correção — revisão 2

**Arquivo:** `supabase/pendentes/HAS_PERMISSION_CORRECAO.sql`. Ele é a
proposta, não uma decisão de aplicação.

A **revisão 1** (texto que estava aqui no commit `ae90c94`) fica
**suspensa**. Ela quebraria a leitura sem login de `aso_exames` e `aso_riscos`.

O que a revisão 2 faz, numa transação só (`lock_timeout` 5 s,
`statement_timeout` 30 s):

**1. Conferências de entrada** (qualquer diferença: para e não muda nada)
- `has_permission`: uma só, md5 `fff5dd1e…`, SECURITY DEFINER,
  `search_path=public`.
- As políticas que citam `has_permission`, em qualquer tabela, são
  **exatamente as 7** lidas em produção, com os mesmos papéis.
- O texto das duas políticas confere: md5 sem o prefixo `public.`, para não
  depender do `search_path` de quem roda. O RLS das duas tabelas está ligado.
- **Estado:**
  - original: segue;
  - já aplicado: "Correção já aplicada. Nada foi alterado.";
  - parcial ou diferente: para.

**2. Mudanças**
```sql
ALTER POLICY aso_exames_select_v4 ON public.aso_exames TO authenticated;
ALTER POLICY aso_riscos_select_v4 ON public.aso_riscos TO authenticated;
REVOKE EXECUTE ON FUNCTION public.has_permission(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.has_permission(uuid, text) TO authenticated, service_role;
```

**3. Conferência final** (qualquer diferença: desfaz tudo)
- Permissões de `has_permission` = `{authenticated, postgres, service_role}`.
- `anon` sem EXECUTE; `authenticated` e `service_role` com EXECUTE.
- As 7 políticas com papel `authenticated`.
- Texto das duas políticas igual ao de antes.
- Texto da função igual.

**md5 esperados do texto das duas políticas:**
- `aso_exames_select_v4`: `b2eb654e75ccf788f25fcf635a6b27cb`
- `aso_riscos_select_v4`: `f38d7ec5b198938fcbecd05982e458e4`

Eles vêm do texto das migrations no Postgres 16 local. **Precisam ser
confirmados em produção pela leitura 8.4.** Se forem diferentes, a correção
recusa. Aí é preciso entender a diferença antes de qualquer ajuste.

**Bloqueio rápido da tabela:** `ALTER POLICY` precisa de bloqueio exclusivo
de `aso_exames` e `aso_riscos` por um instante.
- Se a tabela estiver em uso, a correção espera no máximo 5 s e desiste
  sem mudar nada (testado).
- Enquanto ela espera, leituras novas dessas duas tabelas também esperam.
  Por isso, aplicar fora do horário de uso.

### 8.3 Reversão — revisão 2

**Arquivo:** `supabase/pendentes/HAS_PERMISSION_REVERSAO.sql`.

- Só roda se a correção estiver aplicada **por inteiro**: permissões novas,
  as 7 políticas em `authenticated` e o texto das duas igual.
- **Ordem inversa:**
  ```sql
  GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text) TO PUBLIC, anon;
  ALTER POLICY aso_exames_select_v4 ON public.aso_exames TO public;
  ALTER POLICY aso_riscos_select_v4 ON public.aso_riscos TO public;
  ```
- **Conferência final:** permissões, papéis e texto exatamente como lidos em
  produção.

Ordem das permissões: o texto do `proacl` pode sair em outra ordem depois de
`GRANT`/`REVOKE`. Por isso as conferências comparam a **lista ordenada**
(`ORDER BY … COLLATE "C"`).

### 8.4 Leitura prévia em produção — proposta (só catálogo; NÃO EXECUTADA)

**Arquivo:** `supabase/tests/has_permission/leitura_8_4.sql`. Testada só no
ambiente local (seção 9.2, parte 9). Um único `SELECT` no catálogo:
- não lê tabelas de dados;
- não chama `has_permission` nem outra função de negócio;
- usa só funções de catálogo do Postgres (`pg_get_expr`, `has_table_privilege`).

| Bloco | O que traz | Para quê |
|---|---|---|
| E | Papéis e md5 do texto das duas políticas, RLS ligado | Confirmar os valores que a correção confere |
| F | Todas as políticas de `aso_exames` e `aso_riscos` | Ver as de escrita, que também estão sem `TO` no repositório |
| G | Permissões das funções auxiliares das políticas | Saber se `anon` hoje recebe "vazio" ou "erro" |
| H | SELECT de `anon` e `authenticated` em `aso_exames`, `aso_riscos`, `asos` | Idem |
| I | Funções de banco que citam `aso_exames`/`aso_riscos` | Achar alguma INVOKER que `anon` chame |
| J | Visões **e visões materializadas** que citam as tabelas ou `has_permission` | Fechar a lacuna da 8.1 |
| K | Versão do Postgres | O texto das políticas é gerado por ela |

Mesma ressalva da 5.5: blocos I e J vazios são evidência favorável, não garantia.


## 9. Testes

### 9.1 Revisão 1 (Postgres 16 local, descartável — 10/12/2026)

Esses testes não tinham as tabelas de ASO. Por isso não pegaram o problema
que a leitura 8.1 de produção mostrou.

Ambiente: `supabase/tests/homologacao/movimentacao_epi_ambiente.sql`, que
instala o texto e as permissões de produção de `has_permission`. Usuário
fictício do Portal RH: `rh.m`.

| Teste | Resultado |
|---|---|
| Leitura 8.1 no ambiente local | Bloco A igual à produção de 10/12; bloco B: `funcionarios_rh_select_v3`, papel `authenticated` |
| Antes: `anon` chama `has_permission` | Devolve `t` (o vazamento) |
| Correção 8.2 | Aplicada; `proacl` = `{postgres, authenticated, service_role}` |
| Depois: `anon` chama | `permission denied for function has_permission` |
| Depois: `anon` lê `funcionarios` | 0 linhas, **sem erro** (política só para `authenticated`) |
| Depois: `rh.m` (authenticated) lê `funcionarios` | 3 linhas, igual a antes |
| Depois: `authenticated` e `service_role` chamam | `t` |
| Correção aplicada de novo | Recusada: "Correção já aplicada. Nada foi alterado." |
| Reversão 8.3 | `proacl` volta à lista original (mesmos 5 itens) |
| Reversão de novo | Recusada: "A correção não está aplicada…" |
| Correção com texto da função diferente | Recusada: "has_permission mudou desde a leitura…" |

Na primeira tentativa, a leitura 8.1 deu erro de tipo
(`text || "char"`, na coluna de volatilidade). Ela foi corrigida com
`::text` antes de ser incluída aqui. Essa é a versão testada.

### 9.2 Revisão 2 (Postgres 16 local, descartável — 11/12/2026)

**Roteiro:** `supabase/tests/has_permission/rodar_testes.sh`.

**Log:** `supabase/tests/resultados/2026-12-11_has_permission_revisao2_testes_log.txt`.
Resultado: **76 casos, 0 falhas.**

**Ambiente:**
- `movimentacao_epi_ambiente.sql` mais `supabase/tests/has_permission/ambiente_aso.sql`;
- tabelas e políticas de ASO com o texto das migrations e os papéis de produção;
- só dados fictícios;
- a leitura 8.1 local dá **o mesmo resultado** que a de produção (blocos A e B).

**Suposições do ambiente (o pior caso):** `anon` tem SELECT nas tabelas e
EXECUTE nas funções auxiliares, como no padrão do Supabase. O cenário
oposto é a parte 8.

| Parte | O que prova | Resultado |
|---|---|---|
| 1. Antes | `anon` e um papel novo sem GRANT (via `PUBLIC`) chamam `has_permission` e recebem `t`; `anon` lê `aso_exames`/`aso_riscos` = 0 linhas, sem erro | passou |
| 2. Revisão 1 (`ae90c94`) | `anon` lendo `aso_exames` e `aso_riscos` passa a dar **"permission denied for function has_permission"** | passou (o problema é real) |
| 3. Aplica a revisão 2 | Permissões novas; só o papel das duas políticas mudou (texto igual); outras 83 políticas do ambiente, outras funções, GRANTs de tabela e dados iguais | passou |
| 4. Depois | `anon` e o papel novo **sem** EXECUTE; `authenticated` e `service_role` com; `anon` lê as 7 tabelas = 0 linhas, **sem erro**; 8 perfis logados e `service_role` leem **o mesmo número de linhas** que antes, sem erro; Portal RH continua vendo só o ASO liberado; `anon` continua sem gravar | passou |
| 5. De novo e reversão | Reaplicar: recusada sem mudar nada. Reversão: volta **tudo** ao retrato de antes. Reverter de novo: recusada. Corrigir de novo depois da reversão: funciona | passou |
| 6. Travas (10 casos) | Recusa sem mudar nada com: texto da função diferente; política já em `authenticated` (parcial); função já sem `anon` (parcial); política nova `public` com `has_permission`; texto de política diferente; RLS desligada; permissão a mais na função; reversão com estado parcial (2 casos); reversão sem correção | passou |
| 7. Tabela em uso | Com `aso_exames` em uso por outra sessão, a correção desiste em 5 s ("lock timeout") sem mudar nada | passou |
| 8. Cenário oposto | Auxiliares **sem** EXECUTE para `anon`: hoje `anon` já recebe erro ("permission denied for function is_active_empresa"); depois da revisão 2, recebe vazio, sem erro; Portal RH igual | passou (informativo) |
| 9. Leitura 8.4 | Roda sem erro; o md5 das duas políticas é o que a correção confere e não depende do `search_path` | passou |

**Não testado** (pendente):
- falha na conferência final no meio da transação (as travas de entrada e a
  idempotência foram testadas);
- comportamento pela API REST real do Supabase (o teste usa os papéis
  direto no Postgres);
- versão do Postgres de produção diferente da 16.

### 9.3 Exigidos antes de liberar (cada um com autorização própria)
1. ~~Leitura 8.1 em produção~~ — feita em 11/12/2026.
2. Leitura 8.4 em produção, com o resultado registrado em
   `supabase/tests/resultados/`. Ela precisa confirmar o md5 das duas políticas.
   Se G/H/I/J trouxerem algo novo, a proposta é revista.
3. Teste do Portal RH como usuário logado: listar funcionários, ASOs
   liberados, exames e riscos, e baixar um ASO pela função de servidor.
   Em homologação, sem dados reais de empresa em produção.
4. Se possível, os testes da 9.2 também pela API REST de um projeto
   Supabase de homologação (não produção).
5. Depois da correção em produção (se autorizada): conferência só de leitura
   - do `proacl` de `has_permission`;
   - dos papéis das 7 políticas;
   - de `has_function_privilege` para `anon` = falso e `authenticated` = verdadeiro.
   **Nenhum teste de escrita em produção.**

## 10. Fora do escopo (para registro)
- Outras funções do esquema `public` provavelmente também têm EXECUTE para
  `anon`, pelo mesmo motivo da seção 2. Avaliar isso é uma leitura de catálogo
  à parte, com autorização própria.
- O endurecimento `search_path = ''` (seção 4).
- `/verificar-aso/:hash` lê `asos` sem login, mas a política de `asos` é só
  para `authenticated` (`HAS_PERMISSION_BUSCA_ASO.md`, 6.1).
- Políticas de escrita de `aso_exames` e `aso_riscos` sem `TO`
  (`HAS_PERMISSION_BUSCA_ASO.md`, 6.2; leitura 8.4, bloco F).
- A ordem de aplicação em relação à migration da movimentação de EPI.
  - As duas são independentes: a correção não muda o texto, e a migration
    da movimentação não confere o `proacl` de `has_permission`.
  - Ainda assim, recomenda-se aplicá-las em momentos separados, cada uma
    com a sua validação.
