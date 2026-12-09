# Bloco 3 (A1 — Extintores): aplicação em produção

- **Quando:** 09/12/2026. Leitura "antes" às 23:39:07 UTC; aplicação logo em seguida; leitura "depois" às 23:41:27 UTC.
- **Autorização:** aprovação expressa do responsável. Ela cobre só as 4 políticas `*_all_auth`, as 3 `*_anon_read` e a opção `security_invoker` da view.
- **Migration:** `supabase/migrations/20261209233956_bloco3_extintores_politicas.sql`, registrada no banco como `20261209233956 bloco3_extintores_politicas`.
- **Rollback:** `supabase/rollback/20261209233956_bloco3_extintores_politicas.sql`. **Não executado.**
- **Resultado:** aplicada sem erro. As travas iniciais e a conferência final passaram. Nenhum teste de gravação foi feito em produção.

## Políticas das 4 tabelas

| Política | Antes | Depois |
|---|---|---|
| `extintores_all_auth` (ALL, authenticated) | `USING true` / `CHECK true` | `USING is_active_empresa(auth.uid(), empresa_id)` / `CHECK is_active_empresa(auth.uid(), empresa_id)` |
| `ext_inspecoes_all_auth` (ALL, authenticated) | `USING true` / `CHECK true` | `USING is_active_empresa(...)` / `CHECK is_active_empresa(...) AND EXISTS (extintor da mesma empresa)` |
| `ext_manutencoes_all_auth` (ALL, authenticated) | `USING true` / `CHECK true` | `USING is_active_empresa(...)` / `CHECK is_active_empresa(...) AND EXISTS (extintor da mesma empresa)` |
| `ext_apoio_all_auth` (ALL, authenticated) | `USING true` / `CHECK true` | `USING is_active_empresa(...)` / `CHECK is_active_empresa(...)` |
| `extintores_anon_read` (SELECT, anon) | `USING true` | `USING false` |
| `ext_inspecoes_anon_read` (SELECT, anon) | `USING true` | `USING false` |
| `ext_manutencoes_anon_read` (SELECT, anon) | `USING true` | `USING false` |
| View `vw_extintores_situacao` | sem opções | `{security_invoker=on}` |

## Assinaturas (leitura, `prova_leitura = NULL` nas duas)

| Assinatura | Antes | Depois | Resultado |
|---|---|---|---|
| Total de políticas (public e storage) | 699 | 699 | igual |
| Outras políticas (fora das 4 tabelas) | `1ab43a6b4c284e422ff1326ced1bf6bf` | `1ab43a6b4c284e422ff1326ced1bf6bf` | igual |
| GRANTs (public e storage) | `034a40cdf2119285735a9b2eae116119` | `034a40cdf2119285735a9b2eae116119` | igual |
| ACL das funções (public) | `8aab8a638140cfb68ef3d5e8f258677b` | `8aab8a638140cfb68ef3d5e8f258677b` | igual |
| Opções e RLS das demais tabelas e views | `c80cee6a63d55121469ae1b6469cfeef` | `c80cee6a63d55121469ae1b6469cfeef` | igual |
| Todas as políticas | `cab96f3baef7bb2802778fed167296e7` | `b9b975ff809c5bd53a1ea53e8ef6df5f` | mudou: são as 7 previstas |
| Linhas (extintores / inspeções / manutenções / apoio) | 1 / 0 / 0 / 0 | 1 / 0 / 0 / 0 | igual |

## Verificações de acesso depois (somente leitura)

A verificação simulou cada perfil só com SELECT. No fim ela se cancela de propósito e mostrou `prova_leitura = NULL`, ou seja, nada foi gravado. Os usuários aparecem anonimizados (U1 a U6 = os 6 usuários ativos com login).

```
visitante: extintores=0 view=0 insp+manut=0 | QR pela função: retorno=object, chaves=5, encontrado=true
logado sem empresa: extintores=0 view=0
usuário U1: empresa ativa é a do extintor=não | vê extintores=0 view=0 (esperado 0) | OK
usuário U2: empresa ativa é a do extintor=não | vê extintores=0 view=0 (esperado 0) | OK
usuário U3: empresa ativa é a do extintor=não | vê extintores=0 view=0 (esperado 0) | OK
usuário U4: empresa ativa é a do extintor=não | vê extintores=0 view=0 (esperado 0) | OK
usuário U5: empresa ativa é a do extintor=sim | vê extintores=1 view=1 (esperado 1) | OK
usuário U6: empresa ativa é a do extintor=não | vê extintores=0 view=0 (esperado 0) | OK
service_role: extintores=1 view=1 (total real=1)
prova_leitura=NULL (nada gravado)
```

- **QR Code:** a função `extintor_consultar_qr`, chamada como visitante com o código da etiqueta, continua respondendo `encontrado=true`.
- **Visitante:** não lê nenhuma das tabelas nem a view.
- **Isolamento:** cada usuário vê exatamente o que `is_active_empresa` permite. Quem está com outra empresa ativa não vê o extintor; ele volta a aparecer quando a pessoa troca a empresa ativa para a empresa do extintor, se for autorizada nela.
- **service_role:** continua vendo tudo.
- **Fora deste bloco:** usuário inativo (M1), `profiles` (A2), A3 e buckets/arquivos continuam pendentes.
