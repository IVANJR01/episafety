# Bloco 3 (A1 — Extintores): auditoria e proposta

**Situação:** APLICADA em 09/12/2026 às 23:39 UTC (migration `20261209233956_bloco3_extintores_politicas`). Resultado em `2026-12-09_depois_bloco3.md`.

Consultas feitas em produção em 09/12/2026. Todas foram somente de leitura (`prova_leitura = NULL`).
A consulta consolidada está em `supabase/tests/bloco3_dependencias.sql`.

Este arquivo não traz nome de empresa nem de pessoa. A empresa dona do único extintor aparece só pelo início do código: `d3419ac5…`.

## 1. Por que o acesso é irrestrito

| Objeto | Regra hoje | Efeito |
|---|---|---|
| `extintores`, `extintor_inspecoes`, `extintor_manutencoes`, `extintores_cadastros_apoio` | Política `*_all_auth`: FOR ALL, papel `authenticated`, `USING (true) WITH CHECK (true)` | Qualquer usuário logado, de qualquer cliente, lê, inclui, altera e apaga dados de todos os clientes. Também pode mover um extintor para outra empresa. |
| `extintores`, `extintor_inspecoes`, `extintor_manutencoes` | Política `*_anon_read`: SELECT, papel `anon`, `USING (true)` | Qualquer visitante, sem login e só com a chave pública do site, lê tudo. |
| `vw_extintores_situacao` | View criada pelo dono do banco, sem `security_invoker` | A view ignora a RLS das tabelas. Visitantes e qualquer usuário logado leem todos os extintores por ela. |
| GRANTs | `anon` e `authenticated` têm todos os privilégios nas 4 tabelas e na view | Hoje quem decide o acesso é só a RLS. Este bloco não mexe em GRANT. |

O RLS está ligado nas 4 tabelas, mas não está forçado.

## 2. Dados reais

| Item | Quantidade |
|---|---|
| Extintores | 1, de uma empresa cliente real (`d3419ac5…`), não da empresa de teste |
| Inspeções | 0 |
| Manutenções | 0 |
| Cadastros de apoio | 0 |
| Linhas sem `empresa_id` | 0 |
| Inspeção ou manutenção apontando para extintor de outra empresa | 0 |
| Usuários autorizados na empresa `d3419ac5…` | 4 |
| Usuários ativos com login | 6 |
| Empresa ativa não autorizada | 0 |
| Usuários com o módulo "extintores" liberado em `usuarios_liberados` | 0 (levantado antes) |

## 3. Dependências

### Banco

- **Gatilhos (todos SECURITY INVOKER, obedecem à RLS de quem grava):**
  - `trg_ext_apos_inspecao` → `ext_trg_apos_inspecao`: atualiza o extintor e, se o resultado for NÃO CONFORME, cria uma linha em `conformidades`.
  - `trg_ext_apos_manutencao` → `ext_trg_apos_manutencao`: atualiza recarga, teste e baixa do extintor.
  - `trg_extintores_updated_at` → `ext_set_updated_at`.
- **Funções:**
  - `extintor_consultar_qr(text)`: SECURITY DEFINER, executável por visitante. É a página pública do QR Code e continua funcionando após a correção.
  - `ext_pode_acessar_empresa(uuid)` e `ext_is_admin()`: SECURITY DEFINER e não são usadas pelas políticas.
- **Chaves estrangeiras para `extintores`:** `extintor_inspecoes` e `extintor_manutencoes`.
- **Views que usam as tabelas:** só `vw_extintores_situacao`.
- **Fora do caso:** sem tabela em publicação realtime, sem bucket de extintores, sem tarefa agendada.

### Código

| Arquivo | Uso | Após a correção |
|---|---|---|
| `src/pages/extintores/ExtintoresDashboard.tsx` | Lê a view; se ela falhar, lê `extintores` filtrando por `empresaId` (empresa ativa). Inclui e apaga. | Igual, porque já filtra pela empresa ativa. |
| `ExtintorFormDialog.tsx` | Inclui e altera com `empresa_id: empresaId` (empresa ativa). | Igual. |
| `ExtintorInspecaoDialog.tsx` | Inclui a inspeção com `empresa_id: extintor.empresa_id` e atualiza o extintor. | Igual: o extintor é sempre da mesma empresa. |
| `ExtintorManutencaoDialog.tsx` | Inclui a manutenção com `empresa_id: extintor.empresa_id`. | Igual. |
| `src/lib/extintoresApoioService.ts` | Lê e grava cadastros de apoio filtrando por `empresaId`. | Igual. |
| `ExtintorQrView.tsx` (rota pública `/extintores/qr/:qrToken`) | 1º chama a função `extintor_consultar_qr`; 2º, se falhar, lê as tabelas direto como visitante; 3º usa cópia local. | O 1º caminho continua funcionando. O 2º deixa de trazer dados, que era justamente o vazamento. |
| Funções de servidor (edge) | Só citam "extintor" em texto de prompt. | Nada muda. |

## 4. `is_active_empresa(auth.uid(), empresa_id)` serve?

Serve, e é a mesma expressão já usada no ASO, nas coletas e no Bloco 2. Ela exige ao mesmo tempo:

- que a linha seja da **empresa ativa** do usuário;
- que o usuário seja **autorizado** nessa empresa.

O sistema já trabalha assim: a tela grava `empresaId`, que vem da empresa ativa. A expressão não confere `usuarios_liberados.ativo`, por isso o usuário inativo continua entrando na própria empresa. Esse é o item M1, pendente.

## 5. Assinaturas em produção (antes do Bloco 3)

| Assinatura | Valor |
|---|---|
| Políticas em public e storage | 699 |
| Outras políticas (fora das 4 tabelas) | `1ab43a6b4c284e422ff1326ced1bf6bf` |
| GRANTs (public e storage) | `034a40cdf2119285735a9b2eae116119` (igual ao depois do Bloco 2) |
| ACL das funções | `8aab8a638140cfb68ef3d5e8f258677b` (igual ao depois do Bloco 2) |
| Opções da view | nenhuma |

## 6. Homologação descartável

O registro completo está em `2026-12-09_bloco3_homologacao_log.txt`, na execução 2, que usa a versão final do SQL.

A primeira execução mostrou o hash de GRANTs mudando. A causa foi a própria consulta de registro, que ordenava por uma constante (`order by 1` dentro de `string_agg`), o que deixa a ordem arbitrária. Ordenada de forma determinística, a assinatura ficou idêntica antes, depois e após o rollback. A trava da migration sempre usou a ordem correta.

## 7. Observações fora do escopo

1. **`extintor_consultar_qr`:** aceita o `id` do extintor além do `qr_token` e devolve todas as colunas e todo o histórico. Proposta futura: aceitar só o token e devolver só os campos da etiqueta.
2. **Conformidade em empresa ativa diferente:** `conformidades` usa a empresa do perfil (`get_user_empresa_id`), não a ativa. Um usuário de várias empresas com outra empresa ativa pode não conseguir gerar a conformidade da inspeção NÃO CONFORME. Isso já acontece hoje.
3. **Usuário inativo:** continua acessando a própria empresa (M1).
4. **Funções SECURITY DEFINER executáveis por visitante:** `ext_is_admin()` e `ext_pode_acessar_empresa(uuid)` só devolvem verdadeiro ou falso, sem dados. Ficam para a revisão M2/M3.
