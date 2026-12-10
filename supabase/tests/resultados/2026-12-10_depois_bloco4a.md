# Bloco 4 — Etapa 4A aplicada em produção (10/12/2026)

- Migration: `supabase/migrations/20261210001915_bloco4a_pgr_sst.sql`
  (versão `20261210001915`, nome `bloco4a_pgr_sst`).
- SHA-256 autorizado e do arquivo: `820859dd08ec8a77749988483aa89afbb8e9f1be72d848b64665018201ff9596`.
  O texto gravado no histórico do Supabase (`supabase_migrations.schema_migrations`)
  tem o mesmo SHA-256, portanto foi aplicado exatamente o arquivo autorizado.
- Desfazer (não executado): `supabase/rollback/20261210001915_bloco4a_pgr_sst.sql`
  (SHA-256 `a9ad74951ec2e685d8620e3a80cd33fcb5b903aa11dc6c9b361b24eb57efa08a`).
- Escopo: só as 57 políticas das 22 tabelas de PGR e matriz de risco. Etapas
  4B a 4E não aplicadas. Nenhuma função, permissão, dado, Storage ou código alterado.
- Todas as verificações abaixo foram consultas de leitura
  (`pg_current_xact_id_if_assigned()` = NULL em todas).

## Assinaturas antes e depois

| Verificação | Antes | Depois | Esperado | OK |
|---|---|---|---|---|
| Total de políticas (public + storage) | 699 | 699 | 699 | sim |
| Políticas do grupo 4A | 57 / `d00e2fedb3805e5eaadf434019a17a8d` | 57 / `b2516f5cb1c8f1b8fff3d4109335338f` | diferente (igual à homologação) | sim |
| Demais políticas (fora do grupo) | `b9b4938cb7a8d13d7b76dfda5ba10a87` | `b9b4938cb7a8d13d7b76dfda5ba10a87` | inalterada | sim |
| Todas as políticas | `b9b975ff809c5bd53a1ea53e8ef6df5f` | `505b2bdb4a0f0695312a5f3d999e3c80` | muda só pelo grupo | sim |
| GRANTs | `034a40cdf2119285735a9b2eae116119` | `034a40cdf2119285735a9b2eae116119` | igual | sim |
| Funções e permissões | `fc958e1074c1b34c8b19dec40e3e1f87` | `fc958e1074c1b34c8b19dec40e3e1f87` | igual | sim |
| Opções das tabelas | `668be03c005c21f1ea3811ab8353723b` | `668be03c005c21f1ea3811ab8353723b` | igual | sim |
| Políticas permissivas (public) | 659/659 | 659/659 | igual | sim |
| Principal sem limite nas tabelas da 4A | 57 | 0 | 0 | sim |
| Principal sem limite em todo o public (regex amplo) | 169 | 112 | 169 − 57 | sim |

## Dados

ALTER POLICY não lê nem grava linhas. Comparação das 22 tabelas (quantidade e
hash do conteúdo), antes (≈00:1x UTC) e depois (≈00:27 UTC):

- 20 tabelas idênticas em quantidade e conteúdo.
- `pgr_documentos`: 7 → 7 linhas, conteúdo diferente — `updated_at` mais recente
  = 00:22:21 UTC, **depois** da aplicação (00:19:15).
- `pgr_responsaveis`: 1 → 2 linhas — criada às 00:18:13 e alterada às 00:22:22.
- Total de linhas do public: 28.774 → 28.780.

Essas diferenças são uso normal do sistema por usuários (gravações feitas pela
tela), não efeito da migration. A gravação às 00:22, depois da 4A, mostra que o
módulo PGR continuou funcionando para quem já tinha acesso.

## Acesso, simulando cada um dos 269 logins (leitura, transação desfeita)

| Perfil | Antes | Depois |
|---|---|---|
| Super admin (160f476b…, perfil na 2c3a2a68…) | vê 322 linhas das 22 tabelas, inclusive 236 de outras empresas; docs 7, inventário 96, textos 107 | vê 323 (a linha nova de responsáveis), 236 de outras empresas; docs 7, inventário 96, textos 107. Vê 100% das linhas de cada tabela |
| Demais 268 usuários | 0 com dado fora da árvore | 0 com dado fora da árvore |
| Usuários que veem doc/inventário/texto de PGR | 4: 03438ac2…, 481ad8b1…, d63ccd9a… (docs 1, inv 30, textos 17); fbb3a81c… (docs 1, inv 66, textos 15) | os mesmos 4, mesmos números |
| Acesso de cada usuário comparado ao esperado (árvore + linhas globais dos catálogos) | — | 0 diferenças em 269 usuários |

### Principais

| Empresa principal | Logins | Árvore permitida depois da 4A (empresa + filiais diretas) |
|---|---|---|
| 2c3a2a68… | 1 (é o super admin) | 2c3a2a68 — como super admin continua global |
| 405d9da9… | 0 | 405d9da9 |
| 40d91cc4… | 0 | 40d91cc4, 01c59d97, 3332726e, a9563ebf |
| 75447c33… | 0 | 75447c33, 0753e6f6, 0fe4b778, 52df99c9, 7b27f8ad, 814c58d9 |

Nenhum principal que não seja super admin tem login hoje, então não há como
simular um principal real em produção. O comportamento do principal foi provado
na homologação (`2026-12-10_bloco4a_homologacao_log.txt`): principal da M só
M e F; principal da Y só Y e W.

Dados de PGR por empresa: 2c3a2a68… (1 doc, 15 textos), 40d91cc4… (1 doc,
15 textos, 66 itens), 75447c33… (4 docs, 60 textos — só o super admin vê, antes
e depois, porque não há usuário com login nessa árvore), d3419ac5… (1 doc,
17 textos, 30 itens).

## Limitação conhecida (não corrigida nesta etapa, por decisão do responsável)

`is_in_user_company_tree()` considera só a empresa do **perfil** do usuário e
as filiais **diretas** (`empresa_pai_id`). Não inclui netas nem liberações extras
em `usuario_empresas`, e não confere a marcação de empresa autorizada. Fica para
uma etapa própria (4F, funções), se aprovada.

## Pendências registradas

- O cabeçalho do arquivo aplicado (linhas 19–20) menciona catálogos CAT e cursos
  globais, que não se aplicam à 4A. É só comentário; o arquivo aplicado foi
  mantido byte a byte para preservar o SHA-256 autorizado. Correção à parte.
- `supabase/tests/bloco4/gerar_bloco4.py` ainda gera as 5 etapas em
  `supabase/pendentes/`. Se for rodado de novo, recria a 4A lá; apagar a cópia
  recriada (a oficial é a de `supabase/migrations/`).
