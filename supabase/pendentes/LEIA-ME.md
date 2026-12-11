# Migrations pendentes

Esta pasta guarda cópias prontas para colar no **SQL Editor do Supabase**
quando uma migration precisa ser aplicada à mão — o ambiente de
desenvolvimento não alcança o banco de produção (o proxy bloqueia o host e só
há a chave pública, que lê e grava linhas mas não altera estrutura).

## Pendente agora

| Arquivo | O que faz |
|---|---|
| `BLOCO4B_GHE_PCMSO.sql` … `BLOCO4E_ESTOQUE_CURSOS.sql` | **AGUARDANDO APROVAÇÃO.** Bloco 4 (A3), etapas 4B a 4E (a 4A já foi aplicada): o usuário principal deixa de ver e mexer nos dados de todas as empresas e fica limitado à própria árvore (empresa + filiais). Cada etapa tem seu `BLOCO4x_ROLLBACK.sql`. Evidências: `supabase/tests/resultados/2026-12-09_bloco4_*` |
| `MOVIMENTACAO_EPI.sql` | **Revisão 8 aprovada no código; produção não autorizada** (revisão 8 `787f4d0`; revisões 3 `9f915d9`, 4 `fdd5ae3`, 5 `c819700` e 7 `00c60ed` NÃO aprovadas para produção; revisão 6 `889ecdd` aprovada com condições). **Pendências antes de produção: ver "Pendências da movimentação de EPI" abaixo. Nova movimentação de EPI em passos (Entrega, Substituição, Perda, Dano) com assinatura antes de gravar. Acrescenta 2 colunas em `entregas` (`entrega_origem_id`, `chave_movimentacao`) e cria `registrar_movimentacao_epi`, `baixar_epis_desligamento` e funções de apoio que **só respondem de dentro delas**. Revisão 4: devolução parcial ligada à entrega; baixa por desligamento tudo ou nada; prova da mesma substituição da tela antiga; trava real do estoque; "principal" só na própria empresa em devolver/substituir. Revisão 5: `estornar_devolucao_epi` passa a ser decidido pelo banco (vínculo, saldo, situação, observação e estoque; os parâmetros antigos da tela são ignorados; "principal" só na própria empresa); prova da substituição antiga exige o mesmo usuário, o mesmo EPI/CA e uma única movimentação ligada; a baixa por desligamento trava todas as entregas antes de gravar (sem impasse); a tela não tem mais gravação item por item sem a função ("Atualização do banco pendente. Nada foi gravado."). Revisão 6: o gatilho que desfaz o estoque do contrato ao apagar uma linha (usado pelo estorno) trava o estoque antes de ler (sem atualização perdida), recusa quando há mais de uma linha de estoque do mesmo EPI no contrato e apaga do histórico só o registro daquela linha. Revisão 7: esse registro só é apagado quando corresponde exatamente a uma linha (nenhum: nada é apagado; dúvida: recusa e nada é gravado; registro dividido com outra linha ainda gravada: fica até a última). Revisão 8: o motivo gravado é conferido sempre, também com um candidato só. Ordem das travas: `MOVIMENTACAO_EPI_ORDEM_DAS_TRAVAS.md`. Não altera RLS, GRANTs de tabela nem dados. Reversão: `MOVIMENTACAO_EPI_ROLLBACK.sql` (bloqueada depois que houver linhas com origem). Evidências em `supabase/tests/resultados/`: `2026-12-10_movimentacao_epi_homologacao_log.txt`, `2026-12-10_funcionarios_politicas_producao.txt`, `2026-12-10_funcoes_estorno_permissao_producao.txt`, `2026-12-10_revisao5_contraprova_revisao4.txt`, `2026-12-11_movimentacao_epi_homologacao_log.txt` (revisão 6), `2026-12-11_revisao6_contraprova_revisao5.txt`, `2026-12-11_movimentacao_epi_homologacao_log_revisao7.txt`, `2026-12-11_revisao7_contraprova_revisao6.txt`, `2026-12-11_movimentacao_epi_homologacao_log_revisao8.txt`, `2026-12-11_revisao8_contraprova_revisao7.txt`. **Ordem de implantação: migration, validação e só então o código.** |
| `APLICAR_BUCKET_SST_DOCUMENTOS.sql` | Cria o bucket `sst-documentos` e alinha as permissões para PDFs e XMLs do PGR, LTCAT, PPP e eSocial. Sem ele, gerar o PDF oficial devolve **"Bucket not found"**. |
| `APLICAR_BUCKET_LOGO.sql` | Cria o bucket `company-logos` e alinha as permissões dele ao modelo de empresa ativa. Sem ele, enviar a logo em Empresas / Unidades devolve **"Bucket not found"**. |
| `DIAGNOSTICO_INSPECOES_CG3.sql` | **Só consulta, não altera nada.** Mostra o que existe de verdade: inspeções por empresa e por local, quais têm foto, fotos no Storage e obras cadastradas. Rode primeiro. |
| `FOTOS_INSPECOES_CG3.sql` | Grava as 22 fotos das inspeções da CG3, recuperadas de dentro do relatório em PDF. Cada imagem vai no próprio registro (campo `foto_antes`), que a tela e o PDF já sabem exibir. Só preenche quem está sem foto. |
| `RESTAURAR_INSPECOES_BARROCAS.sql` | Grava as **22 inspeções** da CG3 (Barrocas 6, Alojamento Alto Rodrigues 9, Mossoró 5, Estreito 2) na CG3 ENGENHARIA. O texto veio do relatório original em PDF de 07/07/2026, não da cópia do código — que tinha só 15 e não trazia a nº 22, de Barrocas. As 22 fotos "ANTES" também foram recuperadas do PDF e entregues em arquivo à parte; precisam ser anexadas pela tela. |

### Pendências da movimentação de EPI (antes de qualquer autorização de produção)

1. Estoque da empresa na devolução (decisão de negócio a formalizar).
2. Aposentadoria da tela antiga, que ainda grava direto nas tabelas, e ordem de publicação coordenada. Inventário aprovado como base (11/12/2026), com os ajustes A–D incorporados: `MOVIMENTACAO_EPI_TELA_ANTIGA_INVENTARIO.md`. Aposentadoria não autorizada.
3. Permissões de `has_permission` para `PUBLIC`/`anon` (pendência de segurança independente). Avaliação e SQL propostos (não executados): `HAS_PERMISSION_AVALIACAO.md`. Consulta 8.1 executada uma vez em produção (11/12/2026, só leitura): `../tests/resultados/2026-12-11_pendencia4_has_permission_dependencias_producao.txt`. **Resultado: 2 políticas (`aso_exames_select_v4`, `aso_riscos_select_v4`) valem para o papel `public` (inclui anon); a correção 8.2 precisa de revisão e não deve ser executada como está.** **Revisão 2 da 8.2 preparada só no repositório (não executada; aplicação não autorizada):** `HAS_PERMISSION_CORRECAO.sql` e `HAS_PERMISSION_REVERSAO.sql`. As duas políticas passam para `TO authenticated` e só depois `has_permission` perde EXECUTE de `PUBLIC`/`anon`, na mesma transação. Busca no código (nenhum fluxo sem login lê as duas tabelas): `HAS_PERMISSION_BUSCA_ASO.md`. Testes locais: `../tests/has_permission/rodar_testes.sh`, 76 casos, 0 falhas (`../tests/resultados/2026-12-11_has_permission_revisao2_testes_log.txt`). Leitura 8.4 executada uma vez em produção (11/12/2026, só catálogo): `../tests/resultados/2026-12-11_pendencia4_leitura_8_4_producao.txt` — md5 das duas políticas conferem; Postgres 17.6; `is_principal`/`is_super_admin` sem EXECUTE para anon. **Aplicação da 8.2 continua não autorizada, aguardando avaliação.** Teste local do cenário misto de produção, com expectativas por versão (11/12/2026): **PG 16.15 120/120 e PG 17.6 120/120**. No PG 17.6, sem a correção, anon recebe 0 linhas sem erro só por uma otimização do planejador (não é garantia; com uma regra de anon em `asos` o erro volta). Diagnóstico: `../tests/resultados/2026-12-11_has_permission_diagnostico_pg16_pg17.txt`; seção 6.1 de `HAS_PERMISSION_AVALIACAO.md`. Correção e reversão sem alteração; aplicação não autorizada.
4. Plano de correção para frente, já que o rollback fica bloqueado depois que houver movimentações. Proposta aprovada com ajustes (11/12/2026), ajustes A–D incorporados: `MOVIMENTACAO_EPI_PLANO_CORRECAO_PARA_FRENTE.md`.
5. Verificação de possíveis estoques duplicados em produção. Lida em 11/12/2026: nenhuma duplicidade por contrato + EPI (há índice único); 2 grupos (5 linhas) de EPIs diferentes com o mesmo CA no mesmo contrato: **bloqueio de liberação** (L1), a tratar antes da migration. Evidências: `2026-12-11_pendencia1_estoques_duplicados_producao.txt` e `2026-12-11_pendencia1b_grupos_por_ca_producao.txt`.
6. Histórico agrupado pelo gatilho de inclusão, que ainda pode registrar duas linhas iguais numa única entrada.
7. Marcar como "não conciliadas" as entradas do histórico do contrato que ficam sem vínculo comprovado com a linha estornada (a revisão 8 as preserva em vez de apagar por aproximação), para o administrador saber que existem.

> O bucket `solicitacoes-materiais-imagens` já foi criado (confirmado no banco
> em 29/07), então `APLICAR_BUCKET_IMAGENS.sql` saiu daqui.
>
> Os dois casos foram o mesmo defeito: uma migration antiga criou as *policies*
> do bucket e esqueceu de criar o bucket. Ao mexer em storage, criar sempre os
> dois na mesma migration.

As migrations aplicadas ficam apenas em `supabase/migrations/`, que é o
histórico oficial. Manter cópia aqui depois de aplicada só confunde: dá a
entender que ainda falta rodar alguma coisa.

## Já aplicadas (não precisam ser rodadas de novo)

| Quando | Migration | O que fez |
|---|---|---|
| 28/07/2026 | `20260728000000_sst_atividades_e_contexto.sql` | Criou `sst_atividades` e o contexto hierárquico do inventário |
| 28/07/2026 | `20260728000100_sst_coletas_campo.sql` | Criou as tabelas do levantamento em campo |
| 29/07/2026 | `20260729120000_solicitacoes_materiais_rls_empresa_ativa.sql` | RLS da solicitação de materiais alinhada ao modelo de empresa ativa |
| 29/07/2026 | `20260729180000_bucket_solicitacoes_materiais_imagens.sql` | Criou o bucket das imagens da solicitação de materiais |
| 09/12/2026 | `20261209224956_bloco1_revogar_funcoes_abertas.sql` | Bloco 1 (C1): tirou de visitantes e usuários logados a execução de 6 funções perigosas. Desfazer: `supabase/rollback/` |
| 09/12/2026 | `20261209232135_bloco2_sst_express_politicas.sql` | Bloco 2 (C2): SST Express (inventário, plano de ação, histórico) só para logado na empresa ativa. Desfazer: `supabase/rollback/` |
| 10/12/2026 | `20261210001915_bloco4a_pgr_sst.sql` | Bloco 4, etapa 4A (A3): nas 22 tabelas de PGR e matriz de risco, o usuário principal ficou limitado à própria empresa e filiais diretas; super admin segue global. Evidências: `supabase/tests/resultados/2026-12-10_depois_bloco4a.md`. Desfazer: `supabase/rollback/` |
| 09/12/2026 | `20261209233956_bloco3_extintores_politicas.sql` | Bloco 3 (A1): extintores, inspeções, manutenções e cadastros de apoio só para logado na empresa ativa; visitante só pelo QR Code (função própria); view obedece à RLS. Desfazer: `supabase/rollback/` |

## Quando surgir uma nova

1. A migration entra em `supabase/migrations/` (histórico).
2. Uma cópia é colocada aqui e esta lista passa a apontá-la como pendente.
3. Depois de aplicada, a cópia sai e a linha vem para a tabela acima.
