# Bloco 4 (A3 — usuário principal sem limite de empresa): auditoria e proposta

**Situação:** AGUARDANDO APROVAÇÃO. Nada foi alterado em produção.

- **Consultas:** todas em produção, em 09/12/2026, somente de leitura (`prova_leitura = NULL` em todas). Não aparece nome de empresa nem de pessoa.
- **Lista exata das políticas:** `supabase/tests/bloco4/politicas_afetadas.txt`
- **Gerador do SQL:** `supabase/tests/bloco4/gerar_bloco4.py`
- **Homologação:** `supabase/tests/homologacao/bloco4_*.sql`, `supabase/tests/bloco4/rodar_homologacao.sh` e o registro `2026-12-09_bloco4_homologacao_log.txt`

## 1. A falha

```sql
is_principal(u) = existe linha em usuarios_liberados com o e-mail do usuário e is_principal = true
```

A função não diz **de qual empresa** a pessoa é principal. Quando uma política tem `... OR is_principal(auth.uid()) OR ...`, qualquer principal de qualquer cliente passa em todas as empresas.

### Recontagem

| Item | Quantidade |
|---|---|
| Políticas que citam `is_principal` (public + storage) | 277, em 105 tabelas |
| Já limitadas à empresa (`is_principal AND is_in_user_company_tree`, ou dentro de `is_active_empresa(...) AND (...)`) | 114 |
| **Sem limite, em tabelas** | **147 políticas em 67 tabelas** |
| Sem limite, no storage (arquivos) | 16 |

As 147 são as 145 da regra R4 mais 2 que a R4 não pegava: `cursos_documentos`, edição e exclusão de cursos globais.

### Formatos encontrados

| Classe | Expressão de hoje | Quantas |
|---|---|---|
| P1 | `is_super_admin OR is_principal OR is_in_user_company_tree(uid, empresa_id)` | 116 |
| P2 | `is_super_admin OR is_principal` (só principal apaga ou escreve) | 9 (4 em catálogos sem `empresa_id`) |
| P3 | `empresa_id IS NOT NULL AND (super OR principal OR árvore)` | 4 |
| P4 | `empresa_id IS NULL OR super OR principal OR árvore` | 2 |
| G1 | `empresa_id IS NULL AND is_principal` (curso global) | 2 |
| S | Especiais: conferência de estoque (6), histórico de inventário (1), leitura de CAT (1) | 8 |

As expressões de cada linha estão nos arquivos de cada etapa e em `politicas_afetadas.txt`. Nas mesmas 67 tabelas há outras 16 políticas, que não citam principal e não mudam. Não existe política RESTRICTIVE.

## 2. Tabelas por módulo, com dados reais

Contagem de linhas / empresas distintas:

| Etapa | Módulo | Tabelas | Políticas | Dados hoje |
|---|---|---|---|---|
| 4A | PGR e matriz de risco | 22 | 57 | pgr_documentos 6/3, pgr_inventario_itens 96/2, pgr_textos 92/3, pgr_acoes 12/1, pgr_revisoes 8/1, pgr_pdf_versoes 5/1, pgr_assinaturas 3/1, pgr_perigos_catalogo 69 (todas globais), sst_matriz_metodos 1 (global) |
| 4B | GHE e PCMSO | 9 | 28 | ghe_ges 89/5, ghe_funcoes 54/2, ghe_setores 44/3, ghe_exames 3/1, pcmso_cronograma_acoes 12/1, pcmso_documentos 1/1 |
| 4C | PPP e OS de SST | 12 | 20 | sem linhas |
| 4D | eSocial e CAT | 20 | 33 | 4 catálogos globais da CAT (12 a 15 linhas cada); demais sem linhas |
| 4E | Estoque, inventário e cursos | 4 | 9 | cursos_documentos 22/3 (0 globais) |

## 3. Quem é quem hoje em produção

| Perfil | Como o banco reconhece | Hoje |
|---|---|---|
| Super admin | `user_roles.role = 'super_admin'` | 1 (você). Vê todas as empresas, de propósito. Não muda. |
| Usuário principal | `usuarios_liberados.is_principal` | 4 linhas, 4 e-mails, 4 empresas. Só 1 tem login, que é o próprio super admin. Duas das empresas têm filiais (5 e 3). |
| Administrador | `user_roles.role = 'admin'` | **0 usuários.** Ver o ponto 7. |
| Usuário comum | Os demais (269 com papel `usuario`) | Entram pela árvore: empresa do perfil e filiais. Não mudam. |
| service_role | Servidor e funções de borda | Ignora as políticas (RLS). Não muda. |

**Exposição real hoje: nenhuma.** O único principal com login é o super admin. A falha é latente e passa a valer assim que os principais da CG3, G91 ou MALHARIA ALTO SANTO criarem login. Até a correção, continue sem criar esses logins.

## 4. Proposta de troca

| Classe | Hoje | Proposta | Efeito para o principal |
|---|---|---|---|
| P1 | super OR **principal** OR árvore | super OR árvore | Fica só na própria árvore. O termo que sai é exatamente o que dava acesso a tudo. |
| P2 em tabela com empresa | super OR **principal** | super OR (principal AND árvore) | Continua sendo o único (além do super) que apaga, mas só na árvore dele. |
| P2 em catálogo global da CAT | super OR **principal** | super | Catálogo nacional passa a ser editável só pelo super admin. A leitura continua para todo logado. |
| P3 | id não nulo AND (super OR **principal** OR árvore) | id não nulo AND (super OR árvore) | Edita o catálogo de perigos e a matriz só da própria árvore. |
| P4 | global OR super OR **principal** OR árvore | global OR super OR árvore | Continua lendo os itens globais. |
| G1 | global AND **principal** | global AND super | Curso global (de todos os clientes) passa a ser editado só pelo super admin. Hoje há 0 cursos globais. |
| S | ... OR **principal** OR ... | o termo sai | As exceções de contrato e de funcionário continuam. |

Nada é criado nem apagado. Cada etapa usa só `ALTER POLICY`, com o texto completo da expressão.

## 5. Exceções legítimas mantidas

1. **Super admin:** acesso global, que é o desenho do sistema. Se você quiser limitá-lo à empresa ativa, como nos Blocos 2 e 3, isso é outra decisão.
2. **service_role:** servidor, gatilhos e funções de borda.
3. **Itens globais (`empresa_id IS NULL`)** de `pgr_perigos_catalogo` (69), `sst_matriz_metodos` (1) e `cursos_documentos`: leitura liberada para todo logado.
4. **Catálogos da CAT** (agentes, naturezas, partes, situações): leitura liberada para todo logado.
5. **Usuário de campo ligado a um contrato** (`usuarios_liberados.contrato_id`): vê e lança conferência de estoque e histórico de inventário daquele contrato.
6. **Funcionário:** vê a própria CAT (`get_my_funcionario_ids`).
7. **Principal de empresa-mãe:** vê as filiais (`is_in_user_company_tree`).

## 6. Homologação descartável

Feita em Postgres 16 local, só com dados fictícios: empresas M (com filial F), Y (com filial W) e Z.

**Fidelidade:** as 163 políticas das 67 tabelas foram reproduzidas com o texto exato. A assinatura de cada grupo na homologação é **idêntica à de produção**:

| Grupo | Assinatura |
|---|---|
| 4A | `d00e2fed…` |
| 4B | `89526d4e…` |
| 4C | `49221cb3…` |
| 4D | `bea8a452…` |
| 4E | `6dfaaa69…` |

### Resultados por perfil, nas 63 tabelas com empresa e nos 4 catálogos globais

| Perfil | Tabelas com dado de fora visível (antes → depois) | Gravar fora: incluir/alterar/apagar (antes → depois) | Própria empresa: vê / inclui / apaga | Catálogo global: incluir |
|---|---|---|---|---|
| Visitante | 0 → 0 | 0 → 0 | 0 / 0 / 0 | 0 → 0 |
| Logado sem empresa | 0 → 0 | 0 → 0 | 0 / 0 / 0 | 0 → 0 |
| **Principal da M** | **62 → 0** | **60/47/45 → 0/0/0** | 63 / 61 / 46 (igual) | **4 → 0** |
| **Principal da Y** | **62 → 0** | **60/47/45 → 0/0/0** | 63 / 61 / 46 (igual) | **4 → 0** |
| Comum da M | 0 → 0 | 0 → 0 | 63 / 60 / 41 (igual) | 0 → 0 |
| Comum da F | 0 → 0 | 0 → 0 | 63 / 60 / 41 (igual) | 0 → 0 |
| Campo da Z com contrato da Y | 0 → 0 | 1/2/0 → 1/2/0 (exceção do contrato, mantida) | 63 / 60 (igual) | 0 → 0 |
| Funcionário da Y (CAT) | 0 → 0 | 0 → 0 | — | 0 → 0 |
| Super admin | 63 → 63 (global, mantido) | igual | igual | 4 → 4 |
| service_role | tudo → tudo | igual | — | igual |

Outras conferências:
- **Travas e rollback:**
  - Uma segunda aplicação foi barrada pela trava.
  - O rollback, feito de 4E até 4A, devolveu as 5 assinaturas originais, e os testes repetiram o "antes".
  - Um rollback sem a etapa aplicada foi barrado.
  - Uma falha forçada no meio da 4B não deixou nada alterado.
- **Assinaturas** que não podem mudar ficaram iguais em todas as etapas: GRANTs, funções (permissão e código), opções/RLS das tabelas e número de linhas.

## 7. Fora destas 5 etapas, mas parte do A3 (proposta à parte)

### 4F — Funções SECURITY DEFINER

Essas funções rodam com permissão do dono e ignoram RLS. Por isso precisam ser corrigidas no próprio código, com `CREATE OR REPLACE` função a função e homologação própria.

| Tipo | Funções | Falha |
|---|---|---|
| F1 | `esocial_config_upsert`, `esocial_iniciar_retificacao`, `esocial_registrar_download`, `esocial_registrar_ocorrencias`, `esocial_registrar_xml_meta`, `ltcat_abrir_revisao`, `ltcat_assinar_visual`, `ltcat_pdf_registrar`, `ltcat_publicar`, `pgr_abrir_revisao`, `pgr_assinar_visual`, `pgr_pdf_registrar`, `pgr_publicar`, `ppp_publicar` (14) | `_has_perm := super OR principal`. O principal pula a conferência da empresa e pode publicar, assinar ou gerar PDF de documento de outro cliente. |
| F2 | `cat_registrar_pdf`, `cat_registrar_pdf_download`, `devolver_entrega_epi`, `estornar_devolucao_epi`, `substituir_entrega_epi`, `gerar_numero_aso`, `gerar_numero_cat`, `ltcat_importar_avaliacoes_pgr`, `ltcat_validar_interno`, `pgr_validar_interno`, `pgr_marcar_atrasadas`, `ppp_assinar_visual`, `ppp_pdf_registrar`, `s2240_assert_tenant`, `s2240_registrar_mapeamento_audit`, `finalizar_conferencia_estoque` (16) | `IF NOT (super OR principal OR árvore)`. Mesmo problema. |
| F3 | `pgr_acao_set_status`, `pgr_funcionarios_por_ghe` (2) | `IF NOT árvore AND NOT principal` |
| F4 | `get_consolidated_epi_stock`, `get_filial_epis`, `transfer_epi_stock`, `transfer_epi_to_contract`, `transfer_epi_between_contracts` (5) | Estoque de EPI. Precisa de leitura completa do código. |
| Sem falha | `_pode_importar` (já limitado), `has_permission`, `has_aso_full_access` (só usados junto com conferência de empresa), `mfa_required_for_current_user` (não devolve dados) | — |

**Correção proposta (padrão único):** em F1, `_has_perm := super`, e o principal passa pela conferência de árvore e de permissão. Em F2 e F3, o termo `principal` sai, e a árvore continua cobrindo o principal.

### 4G — Função de borda `signed-url`

O código faz `allowed = isSuper || isPrincipal` antes de conferir a árvore. Assim, qualquer principal gera link assinado para arquivo de qualquer empresa. A correção é tirar `isPrincipal` dessa linha. Para valer, isso exige publicar a função, o que é uma ação externa e precisa da sua aprovação. A função `portal-rh-aso-download` já confere a árvore antes e está correta.

### 4H — Storage (16 políticas)

`company-logos`, `sst-documentos`, `solicitacoes-materiais-imagens` e os buckets "sensíveis" (inspeções, conformidades, vídeos, fotos). Proponho tratá-las junto com o bloco de buckets e arquivos (M2), que já está pendente.

### 4I — Tela (não é barreira de segurança, mas confunde)

- `AuthContext.tsx` trata o principal como super admin: `isSuper = superAdmin || isPrincipal`, e o papel `admin` também.
- Depois da correção, a tela continua igual para o próprio principal, porque `empresa_config` já mostra a ele só a própria empresa, a mãe e as filiais.
- Sugestão para depois: separar "principal" de "super admin" na tela.

### Administrador (`admin`)

Há políticas com `has_role(admin)` sem limite de empresa: `internal_documents*`, `document_access_log`, `esocial_import_logs` e `docint` no storage. Hoje há **0 administradores**, então é latente como o A3. Proponho revisar isso numa etapa própria, antes de criar qualquer administrador.

### "Além da empresa ativa"

Todas as políticas do modelo "árvore", inclusive depois do Bloco 4, liberam a empresa do perfil e as filiais, não só a empresa ativa. Detalhes:
- A árvore usa a empresa do **perfil**, não a de `usuario_empresas`. Um usuário liberado em outra empresa por `usuario_empresas` não a vê nesses módulos (situação de hoje, sem mudança).
- Passar esses módulos para `is_active_empresa`, como no ASO e nos Blocos 2 e 3, é outra decisão de modelo. Ela mudaria o que usuários comuns veem, por isso não está no Bloco 4.

## 8. Assinaturas de produção antes do Bloco 4

| Assinatura | Valor |
|---|---|
| Todas as políticas (public + storage) | `b9b975ff809c5bd53a1ea53e8ef6df5f` (699 políticas) |
| GRANTs | `034a40cdf2119285735a9b2eae116119` |
| Funções (permissão + código) | `fc958e1074c1b34c8b19dec40e3e1f87` |
| Opções/RLS das tabelas e views | `668be03c005c21f1ea3811ab8353723b` |
| Grupo 4A / 4B / 4C / 4D / 4E | `d00e2fed…` / `89526d4e…` / `49221cb3…` / `bea8a452…` / `6dfaaa69…` |
| Políticas públicas com "principal" sem limite (contagem ampla) | 169 |

A contagem ampla de 169 inclui 22 políticas que já estão limitadas por outra forma: ASO e `locais_emissao_aso` (dentro de `is_active_empresa`), `audit_log`, `contrato_epis`, `contrato_responsaveis` e `entregas`. Depois do Bloco 4, o esperado é 22.
