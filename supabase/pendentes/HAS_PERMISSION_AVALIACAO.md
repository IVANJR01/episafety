# `has_permission` — avaliação das permissões (pendência 4)

**Situação:** só documento, para avaliação. Nenhum `GRANT`, `REVOKE`, função
ou política foi alterado. As três SQLs abaixo **não foram executadas em
produção**. Foram testadas só num Postgres local descartável (seção 9).

Fontes:
- **Produção, lida em 10/12/2026**, com autorização (definição, assinatura e
  permissões): `supabase/tests/resultados/2026-12-10_funcoes_estorno_permissao_producao.txt`.
- **Repositório:** migrations em `supabase/migrations/`, código em `src/` e
  `supabase/functions/`.
- **O que ainda não se sabe de produção** (políticas, funções e visões que
  dependem dela) precisa da leitura da seção 8.1, que só roda com autorização.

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

### 5.1 Políticas RLS (repositório)

Todas as políticas encontradas nas migrations são **`TO authenticated`**:

| Migration | Tabelas e políticas |
|---|---|
| `20260623235300_…` | `asos`, `funcionarios`, `aso_medicos`, `locais_emissao_aso`, `aso_exames`, `aso_assinaturas` ("RH read …") |
| `20260624003057_…` | `*_v3` de `asos`, `aso_exames`, `aso_assinaturas`, `aso_medicos`, `locais_emissao_aso`, `funcionarios` (`funcionarios_rh_select_v3`) |
| `20260705122801_…` | `asos_select_v4`, `aso_medicos_select_v4`, `aso_assinaturas_select_v4`, `locais_emissao_select_v4` |
| `20260705123917_…` | `aso_exames_select_v4`, `aso_riscos_select_v4` |

Todas são de leitura (`SELECT`) e citam `portal_rh:aso:visualizar` ou `portal_rh:funcionarios:visualizar`.

**Produção:** na leitura de 10/12 só foi confirmada a política
`funcionarios_rh_select_v3` (revisão 4). As migrations podem ter sido
substituídas depois, por isso a lista real de produção vem da leitura 8.1 (bloco B).

### 5.2 Funções que a chamam
- **Repositório:** nenhuma função de banco chama `has_permission`.
- **Produção:** a confirmar pela leitura 8.1 (bloco C).
  - Uma função **SECURITY DEFINER** que a chame não é afetada, porque roda como o dono.
  - Uma **SECURITY INVOKER** chamada por `anon` passaria a falhar.

### 5.3 Telas e servidor
- **Tela (`src/`):** nenhuma chamada a `has_permission`. Só aparece no tipo
  gerado (`src/integrations/supabase/types.ts`). As telas do Portal RH
  dependem dela **indiretamente**, pelas políticas RLS, sempre como `authenticated`.
- **Função de servidor:** `supabase/functions/portal-rh-aso-download/index.ts`
  (~l. 79) chama `admin.rpc("has_permission", …)` com o cliente
  **`service_role`**. Não é afetada.

## 6. Impacto de retirar EXECUTE de PUBLIC e anon

**O que fecha:** hoje qualquer pessoa sem login pode chamar
`POST /rest/v1/rpc/has_permission` com o id de um usuário e saber se ele é
super admin, principal ou se tem um módulo liberado. Isso foi confirmado no
teste local (seção 9: `anon` recebeu `t`). É vazamento de informação de
permissão. Não expõe e-mail nem dados, mas ajuda a escolher contas-alvo.

**O que pode quebrar:**
- **Usuário logado:** nada. Ele usa o papel `authenticated`, que continua com
  EXECUTE (teste local: a mesma política devolveu o mesmo número de linhas
  antes e depois).
- **Servidor (`service_role`):** nada.
- **Acesso sem login:** só quebra se houver, em produção, **política RLS
  aplicada a `anon` ou `public`** que chame `has_permission`, ou função
  **SECURITY INVOKER** chamada sem login que a chame. Nesse caso, a consulta
  sem login passaria a dar erro ("permission denied for function
  has_permission") em vez de voltar vazia. As migrations não têm nenhum caso
  assim. **A leitura 8.1 confirma em produção** antes de qualquer decisão.

## 7. Como preservar os usuários e processos legítimos

1. Retirar **só** de `PUBLIC` e `anon`, e reafirmar o `GRANT` para
   `authenticated` e `service_role` na mesma transação.
2. Não mudar o texto da função: md5 igual, sem efeito na migration da
   movimentação de EPI nem na homologação.
3. Condição prévia: a leitura 8.1 sem nenhuma política com papel
   `anon`/`public` e nenhuma função INVOKER que dependa dela. Se aparecer
   alguma, a proposta é revista antes.
4. Trava de entrada: a correção só roda se o texto e as permissões forem
   **exatamente** os lidos em 10/12. Se não forem, para sem mudar nada.

## 8. Propostas de SQL (para análise — NÃO EXECUTAR)

### 8.1 Leitura prévia em produção (somente catálogo)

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

### 8.2 Correção

```sql
-- PROPOSTA (NÃO EXECUTAR SEM AUTORIZAÇÃO): has_permission sem EXECUTE para PUBLIC e anon.
-- Não muda o texto da função, nem dados, nem políticas. Uma transação só.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $$
DECLARE
  _f regprocedure := to_regprocedure('public.has_permission(uuid,text)');
  _acl text[];
BEGIN
  IF _f IS NULL THEN
    RAISE EXCEPTION 'has_permission(uuid,text) não existe. Nada foi alterado.';
  END IF;
  IF (SELECT count(*) FROM pg_proc WHERE proname = 'has_permission') <> 1 THEN
    RAISE EXCEPTION 'Existe mais de uma has_permission. Nada foi alterado.';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = _f) IS DISTINCT FROM 'fff5dd1e80db2cac04688067d285e2a2'
  OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = _f)
  OR (SELECT proconfig FROM pg_proc WHERE oid = _f) IS DISTINCT FROM ARRAY['search_path=public'] THEN
    RAISE EXCEPTION 'has_permission mudou desde a leitura de 10/12/2026. Nada foi alterado.';
  END IF;
  SELECT array_agg(a::text ORDER BY a::text COLLATE "C") INTO _acl FROM pg_proc p, unnest(p.proacl) a WHERE p.oid = _f;
  IF _acl = ARRAY['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres'] THEN
    RAISE EXCEPTION 'Correção já aplicada. Nada foi alterado.';
  END IF;
  IF _acl IS DISTINCT FROM ARRAY['=X/postgres','anon=X/postgres','authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres'] THEN
    RAISE EXCEPTION 'Permissões de has_permission diferentes das lidas em 10/12/2026. Nada foi alterado.';
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION public.has_permission(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.has_permission(uuid, text) TO authenticated, service_role;

DO $$
DECLARE
  _f regprocedure := 'public.has_permission(uuid,text)'::regprocedure;
BEGIN
  IF (SELECT array_agg(a::text ORDER BY a::text COLLATE "C") FROM pg_proc p, unnest(p.proacl) a WHERE p.oid = _f)
       IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres']
  OR has_function_privilege('anon', _f, 'EXECUTE')
  OR NOT has_function_privilege('authenticated', _f, 'EXECUTE')
  OR NOT has_function_privilege('service_role', _f, 'EXECUTE')
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = _f) IS DISTINCT FROM 'fff5dd1e80db2cac04688067d285e2a2' THEN
    RAISE EXCEPTION 'Conferência final falhou. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
```

### 8.3 Reversão

```sql
-- REVERSÃO DA PROPOSTA (NÃO EXECUTAR SEM AUTORIZAÇÃO): devolve EXECUTE a PUBLIC e anon,
-- exatamente como lido em produção em 10/12/2026.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $$
DECLARE
  _f regprocedure := to_regprocedure('public.has_permission(uuid,text)');
BEGIN
  IF _f IS NULL
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = _f) IS DISTINCT FROM 'fff5dd1e80db2cac04688067d285e2a2' THEN
    RAISE EXCEPTION 'has_permission ausente ou com outro texto. Nada foi alterado.';
  END IF;
  IF (SELECT array_agg(a::text ORDER BY a::text COLLATE "C") FROM pg_proc p, unnest(p.proacl) a WHERE p.oid = _f)
       IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres'] THEN
    RAISE EXCEPTION 'A correção não está aplicada (permissões diferentes). Nada foi alterado.';
  END IF;
END $$;

GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text) TO PUBLIC, anon;

DO $$
BEGIN
  IF (SELECT array_agg(a::text ORDER BY a::text COLLATE "C") FROM pg_proc p, unnest(p.proacl) a
       WHERE p.oid = 'public.has_permission(uuid,text)'::regprocedure)
       IS DISTINCT FROM ARRAY['=X/postgres','anon=X/postgres','authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres'] THEN
    RAISE EXCEPTION 'Conferência final falhou. Tudo desfeito.';
  END IF;
END $$;

COMMIT;
```

Ordem das permissões: o texto do `proacl` pode sair em outra ordem depois
de `GRANT`/`REVOKE`. Por isso as conferências comparam a **lista ordenada**
(`ORDER BY … COLLATE "C"`).

## 9. Testes

### 9.1 Já feitos (Postgres 16 local, descartável)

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

### 9.2 Exigidos antes de liberar (com autorização)
1. Leitura 8.1 em produção, com o resultado registrado em `supabase/tests/resultados/`.
2. Testes 9.1 repetidos na homologação, com as políticas que a leitura 8.1
   trouxer (as que forem `TO authenticated` e, se houver, as de `anon`/`public`).
3. Teste do Portal RH como usuário logado: listar funcionários e ASOs
   liberados e baixar um ASO pela função de servidor. Na homologação, sem
   dados reais de empresa em produção.
4. Depois da correção em produção (se autorizada): conferência só de leitura
   do `proacl` e de `has_function_privilege` para `anon` = falso e
   `authenticated` = verdadeiro. **Nenhum teste de escrita em produção.**

## 10. Fora do escopo (para registro)
- Outras funções do esquema `public` provavelmente também têm EXECUTE para
  `anon`, pelo mesmo motivo da seção 2. Avaliar isso é uma leitura de catálogo
  à parte, com autorização própria.
- O endurecimento `search_path = ''` (seção 4).
- A ordem de aplicação em relação à migration da movimentação de EPI.
  - As duas são independentes: a correção não muda o texto, e a migration
    da movimentação não confere o `proacl` de `has_permission`.
  - Ainda assim, recomenda-se aplicá-las em momentos separados, cada uma
    com a sua validação.
