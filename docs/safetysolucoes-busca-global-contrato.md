# Contrato da busca global do cabeçalho (issue #10)

Status: decisões fechadas pelo dono em 20/12/2026 (seção 7) e formato de `funcionarios.cpf` confirmado por leitura (seção 4). Base: `main` em `60a1fee4`, leitura de código e uma leitura só de contagens no Supabase `estmuducawmftvpbeutm`. Nada foi criado: sem endpoint, RPC, tabela, índice, campo no cabeçalho, rota nem PR de código.

Hoje não existe busca única. O cabeçalho (`CabecalhoPagina`) só mostra a trilha. Cada tela tem o próprio filtro local (ex.: `AsoList` filtra `numero_aso`, nome, CPF, empresa; `DossieColaboradores` e `HistoricoVersoes` filtram por `busca`).

## 1. Decisão central: cliente ou consulta nova

**Só cliente não serve.** Cada lista só é carregada quando a pessoa abre a tela (`useQuery` por tela, com chave própria). Logo depois do login, ou numa tela sem relação, não há colaborador, ASO nem PGR em cache. A busca só no cliente daria "nada encontrado" para coisa que existe. O `AppLayout` já carrega uma lista de empresas (`empresa_config`, `id, nome, empresa_pai_id`), mas nenhuma das outras quatro entidades.

**Contrato: consulta nova sob demanda, só leitura, pelo cliente Supabase atual (`supabase.from(...)`).** Mesmas tabelas e mesmo filtro de empresa que as telas de destino já usam, com `ilike` e `limit`. Isso não é endpoint, RPC nem tabela nova. Se a implementação precisar de qualquer um deles, ou de índice (por exemplo `pg_trgm`), volta para esta issue como decisão separada.

Exceção: **empresa** é cliente puro, sobre a lista que o `AppLayout` já tem.

## 2. Entidades, fonte, escopo e permissão

Regra de empresa: cada consulta usa o mesmo filtro que a tela de destino usa. Assim o resultado clicado existe na tela que abre. "Escopo" abaixo é o padrão `empresaScopeIds.length && !isSuperAdmin ? in("empresa_id", empresaScopeIds) : eq("empresa_id", empresaId)`.

| Entidade | Permissão (`moduleKey`) | Fonte já existente | Filtro de empresa | Campos buscados | Destino (rota atual) |
|---|---|---|---|---|---|
| Colaborador | `cadastro_funcionarios` | tabela `funcionarios` (mesma leitura de `DossieColaboradores`) | escopo | `nome`, `matricula`, `cpf` | `/arquivo-digital/dossie/:id` se também tem `arquivo_digital`; senão `/cadastro/funcionarios`, sem filtro |
| ASO | `aso` | tabela `asos` com `funcionarios:funcionario_id(nome, cpf)` (mesma leitura de `AsoList`) | `eq("empresa_id", empresaId)`, como `AsoList` | `numero_aso`, nome e CPF do colaborador | `/aso?aba=asos` |
| Empresa | `cadastro_empresas` | lista `empresasInfo` do `AppLayout` (`empresa_config`, já carregada para o seletor) | as empresas da pessoa (`empresasIds`; administradores veem só matrizes, como o seletor) | `nome` | ação: trocar a empresa ativa com o mesmo `setActiveEmpresaId` do seletor. Sem rota nova |
| PGR | `pgr` | tabela `pgr_documentos` (mesma leitura de `PgrModule`) | escopo | `resp_tec_nome`, `status`, `versao` (texto) | `/pgr/:id` |
| Documento do arquivo digital | `arquivo_digital` | view `internal_documents_situacao` (mesma de `HistoricoVersoes` e `DossieColaborador`) | escopo | `tipo_nome` e nome do colaborador | `/arquivo-digital/dossie/:colaborador_id`. Só documentos com `colaborador_id`, como o dossiê já faz |

Regra de permissão: a mesma do menu, `canAccess` do `AppLayout` (super admin e principal liberados; demais por `canAccessModule`, `view`). A busca deve reusar essa função, não reescrevê-la.

**Ponto crítico.** As políticas RLS lidas nas migrações isolam por empresa (`empresa_id` do usuário), não por `modulos_permitidos`. Então o servidor não barra quem não tem o módulo. **A checagem de `moduleKey` tem de acontecer antes de montar a consulta, no cliente.** Sem permissão, a consulta daquela entidade nem é enviada.

## 3. Sem permissão

- Entidade sem `view`: não consulta, não mostra grupo, não mostra contagem, não diz que existe. O resultado some.
- Nenhuma entidade permitida (ex.: perfil só Portal RH, que abre `/rh/asos` fora do `AppLayout`): o campo de busca nem aparece.
- Resultado cujo destino exige outro `moduleKey` que a pessoa não tem: usa o destino alternativo permitido. Colaborador sem `arquivo_digital` abre `/cadastro/funcionarios`. Sem destino alternativo, o resultado some.
- Troca de empresa durante a busca: descartar resultados pendentes e refazer com a nova empresa. Chave de consulta inclui `empresaId` e escopo.
- Não gravar o texto digitado em log, analytics nem armazenamento local (pode ser nome ou CPF).

## 4. Comportamento

- **Gatilho:** a partir de 2 caracteres, depois de 300 ms sem digitar (debounce). Menos que isso: não consulta.
- **Limite:** 5 resultados por entidade, no máximo 25 no total, ordenados por relevância simples (começa com o termo primeiro). Cada grupo mostra "Ver todos" que abre a tela do módulo, sem filtro novo.
- **Cancelamento:** resposta antiga não sobrescreve a nova (consulta chaveada pelo termo).
- **Prazo:** 10 s por consulta, igual ao `QUERY_TIMEOUT_MS` do app.
- **CPF — formato gravado (leitura segura em `estmuducawmftvpbeutm`, 20/12/2026, só contagens, nenhum valor lido):**
  - Coluna `funcionarios.cpf`: `text`, aceita nulo, sem restrição de formato.
  - 1238 linhas: 227 sem CPF (nulo ou vazio) e 1000 no formato `000.000.000-00`, com pontos e traço. Nenhuma gravada só com dígitos.
  - 11 linhas fora do padrão, todas com pontuação e incompletas: 8 no formato `000.000.000-0` (10 dígitos) e 3 no formato `000.000.000` (9 dígitos).
  - Consequência para a busca: o termo de CPF é convertido para o formato gravado antes do `ilike`. Tirar a pontuação do termo e comparar com o valor gravado não acha nada, porque o banco guarda a pontuação. O campo aceita o termo com ou sem pontuação. A conversão insere pontos e traço nas posições do padrão, inclusive para termo parcial (ex.: `12345678` vira `123.456.78`). Os 11 registros incompletos continuam acháveis por termo parcial, porque o começo deles segue o mesmo padrão. O resultado mostra o CPF mascarado (`***.456.789-**`), nunca inteiro. O filtro local de `AsoList` compara o CPF digitado direto com o valor gravado (`cpf.includes`); a busca global não copia esse comportamento.
- **Estado vazio:** "Nenhum resultado para “termo” na empresa ativa", com o nome da empresa. Sem sugestão que revele dado de outra empresa.
- **Estado de erro:** erro por entidade, sem derrubar as outras. Mostra os grupos que deram certo e, no grupo que falhou, "Não foi possível buscar em ASO" com "Tentar de novo". Erro não vaza mensagem técnica nem nome de tabela.
- **Sem internet:** campo desativado com "Busca disponível só com internet". O app tem modo offline (`isOnline`), mas esta busca não usa o cache offline.
- **Carregando:** indicador por grupo, sem mover o layout.
- **Acessibilidade:** padrão combobox (`role="combobox"`, lista com `role="listbox"`, setas e Enter, Esc fecha), anunciado por região `aria-live` ("3 resultados").

## 5. Invariantes

Não muda: rotas, `path`, querystring, `moduleKey`, `tambem`, redirects, permissões, `src/lib/validadeAso.ts`, schema Supabase, emissão de ASO, PGR e PCMSO. A busca só lê e navega para rotas que já existem. O `EmpresaQuerySync` já recoloca a empresa ativa na querystring a cada navegação, então os links não precisam levar `empresa_id`.

## 6. Fora do contrato (precisa de decisão própria)

- Índice de busca, `pg_trgm`, view ou RPC de busca unificada. Só entram se a medição mostrar lentidão em tabelas grandes (`asos` e `funcionarios` são as mais prováveis).
- Deep link por colaborador em `/cadastro/funcionarios`.
- Busca por conteúdo de PDF.
- Atalho de teclado global (⌘K).
- Correção dos 11 CPFs incompletos. É dado, não busca.

## 7. Decisões fechadas (20/12/2026)

1. **Empresa:** clicar no resultado troca a empresa ativa, igual ao seletor (`setActiveEmpresaId`). Não abre `/cadastro/empresas`.
2. **Colaborador sem `arquivo_digital`:** o resultado aparece e abre a lista de `/cadastro/funcionarios`, sem filtro e sem deep link.
3. **Limites:** 5 resultados por entidade e 25 no total.

## 8. Aceite desta issue

As três decisões estão fechadas e o formato do CPF está confirmado. A implementação pode ser aberta em issue própria, seguindo este documento.
