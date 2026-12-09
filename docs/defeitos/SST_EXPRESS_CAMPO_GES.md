# Defeito: telas do SST Express enviam a coluna `ges`, que não existe

Registrado em 09/12/2026 durante a preparação do Bloco 2 (C2).
**Situação: só documentado. Nenhuma correção feita.** Independe do Bloco 2.

## O que acontece

As duas telas da página **Documentos Express** (`/sst-express`) montam o
registro a salvar espalhando o formulário inteiro e acrescentando `ghe`:

| Tela | Trecho | Campos enviados |
|---|---|---|
| `src/pages/sst-express/SstInventario.tsx:76-82` | `{ ...formData, ghe: formData.ges, ... }` | `ges`, `ambiente`, `setor`, `funcao`, `processo`, `agente`, `perigo`, `fonte`, `probabilidade`, `severidade`, `ghe`, `empresa_id` |
| `src/pages/sst-express/SstPlanoAcao.tsx:67-71` | `{ ...formData, ghe: formData.ges }` | `ges`, `setor`, `oque`, `porque`, `como`, `onde`, `quanto`, `prioridade`, `responsavel`, `status`, `afericao`, `meses`, `ghe`, `empresa_id` |

O campo do formulário chama-se `ges` (é o que aparece na tela, "Ex: GES-01"),
e o código copia o valor para `ghe` — mas **não remove o `ges`** do envio.

## O que o banco tem (produção, consulta só de leitura de 09/12/2026)

- `sst_inventario_riscos`: tem `ghe`, **não tem `ges`**. Todas as outras
  colunas enviadas existem.
- `sst_plano_acao`: tem `ghe`, **não tem `ges`**. Todas as outras colunas
  enviadas existem (`meses` é `jsonb` e recebe a lista de meses).
- As duas tabelas têm 0 linhas.

## Efeito esperado

A API do Supabase (PostgREST) recusa uma inclusão com coluna inexistente
(erro `PGRST204`, "Could not find the 'ges' column ... in the schema cache").
A tela mostra **"Erro ao salvar: ..."** e nada é gravado. Ou seja, **hoje
não é possível incluir nenhum risco nem nenhuma ação** pelo SST Express — o
que bate com as duas tabelas vazias.

Não foi reproduzido em produção (exigiria uma tentativa de gravação). A
conclusão vem da comparação entre o código e a estrutura real do banco.

## Outras observações nas mesmas telas

- A página não está no menu; só se chega digitando `/sst-express`.
- `SstInventario.tsx` importa o ícone de editar (`Edit2`), mas não existe
  edição: só incluir e excluir.
- `sst_documento_historico` não é usada por nenhuma tela.
- Não há testes automatizados dessas telas.

## Propostas (para decisão)

| Opção | O que muda | Prós | Contras |
|---|---|---|---|
| **A. Corrigir a tela** (recomendada se o SST Express for continuar) | Nas duas telas, tirar `ges` do envio: `const { ges, ...resto } = formData; mutate({ ...resto, ghe: ges })`. Mais um teste que confere os campos enviados. | 2 linhas por tela; não toca no banco | Precisa publicar o site |
| B. Criar a coluna `ges` no banco | `ALTER TABLE ... ADD COLUMN ges text` | Tela funciona sem mudar código | Duas colunas com o mesmo dado (`ges` e `ghe`); mexe na estrutura |
| C. Aposentar o SST Express | Tirar a rota `/sst-express` | Menos código parado; o inventário e o plano de ação já existem nos módulos de PGR/Estrutura | Decisão de produto |

Qualquer opção deve vir **depois** do Bloco 2: com as políticas corrigidas, a
inclusão pela tela passa a respeitar a empresa ativa.
