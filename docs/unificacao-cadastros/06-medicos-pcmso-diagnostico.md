# Médicos e profissionais do PCMSO — diagnóstico e proposta

> Somente leitura do código e consultas SELECT no banco de produção (sem nomes,
> sem CPF). Nada foi alterado. Nenhum SQL desta página foi executado.

## 1. O que o banco mostra (16/12/2026)

| Verificação | Resultado |
|---|---|
| `aso_medicos`: linhas / ativas | 5 / 5 |
| Grupos repetidos por número + UF do conselho | **1 grupo, 3 linhas** (CRM 10790-CE) |
| As 3 linhas do CRM 10790 | mesma empresa, todas ativas, todas `responsavel_pcmso = true`, **criadas no mesmo minuto** (13/12/2026 12:46) |
| Registro A | nome gravado com título ("Dr. ...") — 0 vínculos |
| Registro B | nome com erro de digitação ("Chves") — 0 vínculos |
| Registro C | **1 PCMSO** aponta para ele como coordenador — 0 ASO, 0 CAT |
| Restrição de unicidade em `aso_medicos` | **nenhuma** (só chave primária) |
| Quem aponta para `aso_medicos` | `asos.medico_id`, `pcmso.medico_responsavel_id`, `cat_comunicacoes.medico_id`, `pcmso_documentos.medico_coordenador_id` (todas sem ação na exclusão = bloqueiam) |

Consultas usadas: M01 (colunas, restrições, grupos repetidos, contagem do CRM
10790) e M02 (vínculos de cada um dos 3 registros, identificados só como A/B/C).

## 2. Origem da duplicidade (código)

1. **Cadastro sem conferência.** Três telas fazem `insert` direto em
   `aso_medicos` sem procurar antes o mesmo conselho + número + UF:
   - `src/components/pcmso/PcmsoCapaTab.tsx:218` (botão de salvar o médico digitado);
   - `src/components/pcmso/PcmsoProfissionalModal.tsx:152` (Adicionar Médico/Fonoaudiólogo);
   - `src/pages/aso/AsoMedicos.tsx` (cadastro do ASO).
   O banco também não impede. Três cliques/salvamentos = três médicos.
2. **Nome não padronizado.** Só o modal tira "Dr." do começo; a Capa grava o
   que foi digitado. A tela ainda acrescenta "Dr(a)." na frente → "Dr(a). Dr. ...".
3. **A seção 14 do PDF não é do PCMSO.** `src/lib/pcmsoPdfContextoLoader.ts:263`
   imprime **todos os médicos ativos da empresa**, não os habilitados naquele
   PCMSO. Não existe tabela de atribuições (coordenador, examinador,
   fonoaudiólogo…). Por isso as 3 linhas saem no PDF.
4. **Dados presumidos no PDF.** Se não houver coordenador, o PDF usa um médico
   fixo no código (`pcmsoPdfContextoLoader.ts:242`); se não houver médicos, usa
   uma lista fixa de 9 médicos reais (`:275`). Isso contraria a regra "não
   transformar dado ausente em valor presumido".
5. **Coordenador vira examinador automaticamente**: como a seção 14 é "todos
   os ativos", quem é coordenador aparece também como examinador.

## 3. Proposta (nada executado)

**Banco (migration aditiva, precisa da sua aprovação):**
- Colunas `conselho` (CRM, CRFa…), `registro_numero` (só dígitos) e
  `registro_uf` em `aso_medicos`, preenchidas a partir de `crm`/`uf_crm`.
- Índice único parcial `(empresa_id, conselho, registro_numero, registro_uf)`
  **criado só depois** da consolidação aprovada (senão falha com as 3 linhas).
- Tabela `pcmso_profissionais (pcmso_id, profissional_id, atribuicao)` com
  único `(pcmso_id, profissional_id, atribuicao)` e RLS igual à de
  `pcmso_documentos` (sem ampliar permissão).
- Rollback: `drop table pcmso_profissionais; drop index ...; alter table ... drop column ...`.

**Consolidação do CRM 10790 (caso a caso, sua aprovação):** manter o registro C
(o único com vínculo), corrigir o nome, e **desativar** A e B (`ativo = false`),
sem apagar. Nenhum vínculo precisa ser movido.

**Código:**
- `src/lib/profissionalSaude.ts`: `normalizarNome` (sem títulos, acentos,
  pontuação, espaços), `chaveRegistro` (conselho+número+UF), `acharDuplicado`,
  `rotuloProfissional`. Com testes e sabotagem.
- As três telas de cadastro procuram pela chave antes de inserir; se achar,
  oferecem "usar o cadastro existente".
- Seleção do coordenador: lista única pela chave, mostra "Nome — CRM 10790/CE",
  grava só o id.
- Seção "profissionais habilitados" passa a ler `pcmso_profissionais` do
  próprio PCMSO, um cartão por pessoa com as atribuições em etiquetas.
- PDF seção 14: uma linha por profissional com a coluna de atribuições;
  sem médico fixo nem lista fixa — se faltar, a emissão avisa e bloqueia.
- PCMSO já emitido: não muda (o PDF emitido continua o mesmo).

**Testes:** unitários da normalização/chave (Dr./Dra./Dr(a)., acento, caixa,
"Chves" ≠ "Chaves" por nome mas igual por registro), PDF com coordenador que
também é examinador sai uma vez só, ausência de médico bloqueia emissão.

## 4. Implementado (16/12/2026) — sem commit, sem banco

- `src/lib/profissionalSaude.ts` + teste (20 casos, 5 sabotagens quebraram).
- Capa do PCMSO: lista única pelo registro, rótulo "Nome — CRM 10790/CE",
  procura o registro antes de cadastrar, cartões com atribuições clicáveis.
- Modal "Adicionar Médico/Fonoaudiólogo" e ASO → Médicos: não criam cadastro
  com registro já existente; nome gravado sem título.
- PDF seção 14: uma linha por profissional + coluna "Atribuições no PCMSO";
  sem lista fixa de médicos; sem coordenador o PDF não é gerado e o PCMSO não
  pode ser ativado. Teste `src/lib/pcmsoProfissionaisPdf.test.ts` (2 sabotagens quebraram).
- Migration `supabase/migrations/20261216120000_pcmso_profissionais.sql` (não aplicada).
- Consolidação + trava: `propostas-sql/M6_medicos_consolidacao_e_trava.sql` (não executado).
- Enquanto a tabela nova não existir, a tela avisa e o PDF usa os médicos
  ativos da empresa sem repetição (coordenador uma vez só).
- Suíte completa: 156 arquivos, 1678 testes passando; build OK.

## 5. Aplicado no banco de produção (16/12/2026, com autorização)

- Migration `pcmso_profissionais` aplicada (tabela + 3 políticas, restritas à empresa).
- M6 aplicado: backup `backup_m6_aso_medicos` (3 linhas, RLS ligada, sem
  política); cadastro usado pelo PCMSO mantido e nome padronizado; os 2
  repetidos **desativados** (não apagados); índice único
  `aso_medicos_registro_unico_ativo` criado.
- Conferência: CRM 10790 = 1 ativo (o coordenador do PCMSO) e 2 inativos.
- Código ainda **não publicado** (sem merge/deploy).
