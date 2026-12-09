# Bloco 1 (C1) — resultado da aplicação

Aplicado em 09/12/2026 às 22:49 UTC, com aprovação do responsável.
Migration registrada no banco: `20261209224956 bloco1_revogar_funcoes_abertas`.

## Conferências antes de aplicar

- O SQL tinha as 6 funções na trava inicial e na conferência final.
- As 6 permissões eram exatamente as auditadas.
- Nenhuma tela, Edge Function, tarefa agendada ou outra função usa as
  funções; o único chamador de `pgr_seed_textos` é o gatilho do PGR
  (`trg_pgr_seed_textos`, SECURITY DEFINER do postgres). `sst_unir_cadastro`,
  citado num comentário do código, não existe no banco.

## Assinaturas (mesma fórmula antes e depois)

| Item | Antes | Depois |
|---|---|---|
| ACL de todas as funções do schema public | `6eb18445520bc43f981739397e2ce3c9` | `8aab8a638140cfb68ef3d5e8f258677b` |
| ACL de depois, recolocando nas 6 a permissão antiga | — | `6eb18445520bc43f981739397e2ce3c9` (igual ao antes) |
| Políticas (public + storage) | 699 — `75b84e3fbeec83ea74280095969e7510` | 699 — `75b84e3fbeec83ea74280095969e7510` |
| Funções SECURITY DEFINER executáveis pelo anônimo | 65 | 60 |

A linha 2 prova que **só as 6 funções mudaram**: trocando de volta a permissão
delas, a assinatura de todas as funções fica idêntica à de antes.
Nenhuma política mudou.

## Permissão das 6 funções depois

| Função | anon | authenticated | service_role | postgres |
|---|---|---|---|---|
| unificar_funcionarios_duplicados() | não | não | sim | sim |
| sst_unir_mover_vinculos(text,uuid,uuid[]) | não | não | sim | sim |
| sst_unir_completar_campos(text,uuid,uuid[]) | não | não | sim | sim |
| sst_unir_validar(text,uuid,uuid[]) | não | não | sim | sim |
| sst_teste_tmp() | não | não | sim | sim |
| pgr_seed_textos(uuid) | não | não | sim | sim |

ACL de cada uma: `postgres=X/postgres,service_role=X/postgres`.

## Regressão do PGR (simulada e desfeita)

Transação desfeita com `RAISE EXCEPTION`; empresa e usuário fictícios de teste.

- Usuário de teste logado criou um PGR → o gatilho criou as **15 seções** (ok).
- Mesmo usuário chamando `pgr_seed_textos` direto → **negado** (ok).
- Anônimo chamando `unificar_funcionarios_duplicados` e `sst_teste_tmp` → **negado** (ok).
- Contagem depois: 6 PGRs e 92 seções, igual a antes; 0 PGR na empresa de teste.

## Teste de catálogo depois

| Regra | Antes | Depois |
|---|---|---|
| R1 funções abertas que gravam | 4 | **0** |
| R2 | 14 | 14 |
| R3 | 9 | 9 |
| R4 | 145 (66 tabelas) | 145 (66 tabelas) |
| R5 | 1 | 1 |
| R6 | 6 | 6 |
| R7 | 12 | 12 |

R2–R7 seguem abertas e são os próximos blocos.
