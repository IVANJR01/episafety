# Migrations pendentes

Esta pasta guarda cópias prontas para colar no **SQL Editor do Supabase**
quando uma migration precisa ser aplicada à mão — o ambiente de
desenvolvimento não alcança o banco de produção (o proxy bloqueia o host e só
há a chave pública, que lê e grava linhas mas não altera estrutura).

## Pendente agora

| Arquivo | O que faz |
|---|---|
| `BLOCO4B_GHE_PCMSO.sql` … `BLOCO4E_ESTOQUE_CURSOS.sql` | **AGUARDANDO APROVAÇÃO.** Bloco 4 (A3), etapas 4B a 4E (a 4A já foi aplicada): o usuário principal deixa de ver e mexer nos dados de todas as empresas e fica limitado à própria árvore (empresa + filiais). Cada etapa tem seu `BLOCO4x_ROLLBACK.sql`. Evidências: `supabase/tests/resultados/2026-12-09_bloco4_*` |
| `MOVIMENTACAO_EPI.sql` | **AGUARDANDO APROVAÇÃO (revisão 3).** Nova movimentação de EPI em passos (Entrega, Substituição, Perda, Dano) com assinatura antes de gravar. Acrescenta 2 colunas em `entregas` (`entrega_origem_id`, `chave_movimentacao`), cria `registrar_movimentacao_epi` e duas funções de apoio que **só respondem de dentro dela** (chamada direta é recusada), faz perda/dano ligados a uma entrega não mexerem no estoque do contrato, troca o gatilho `auto_substituicao_epi` para encerrar **uma** entrega só e passa `devolver_entrega_epi` a recusar devolver mais do que o trabalhador ainda tem (mesma assinatura e mesmas permissões). Confere vínculo empresa × trabalhador × estoque, assinatura PNG/JPEG e baixa parcial por quantidade. Não altera RLS, GRANTs nem dados. Reversão: `MOVIMENTACAO_EPI_ROLLBACK.sql` (bloqueada depois que houver linhas com origem). Evidência: `supabase/tests/resultados/2026-12-10_movimentacao_epi_homologacao_log.txt`. **Aplicar antes de publicar o código**; o código novo funciona sem a migration (cai no jeito antigo), mas a tela de movimentação avisa que a função não foi instalada. |
| `APLICAR_BUCKET_SST_DOCUMENTOS.sql` | Cria o bucket `sst-documentos` e alinha as permissões para PDFs e XMLs do PGR, LTCAT, PPP e eSocial. Sem ele, gerar o PDF oficial devolve **"Bucket not found"**. |
| `APLICAR_BUCKET_LOGO.sql` | Cria o bucket `company-logos` e alinha as permissões dele ao modelo de empresa ativa. Sem ele, enviar a logo em Empresas / Unidades devolve **"Bucket not found"**. |
| `DIAGNOSTICO_INSPECOES_CG3.sql` | **Só consulta, não altera nada.** Mostra o que existe de verdade: inspeções por empresa e por local, quais têm foto, fotos no Storage e obras cadastradas. Rode primeiro. |
| `FOTOS_INSPECOES_CG3.sql` | Grava as 22 fotos das inspeções da CG3, recuperadas de dentro do relatório em PDF. Cada imagem vai no próprio registro (campo `foto_antes`), que a tela e o PDF já sabem exibir. Só preenche quem está sem foto. |
| `RESTAURAR_INSPECOES_BARROCAS.sql` | Grava as **22 inspeções** da CG3 (Barrocas 6, Alojamento Alto Rodrigues 9, Mossoró 5, Estreito 2) na CG3 ENGENHARIA. O texto veio do relatório original em PDF de 07/07/2026, não da cópia do código — que tinha só 15 e não trazia a nº 22, de Barrocas. As 22 fotos "ANTES" também foram recuperadas do PDF e entregues em arquivo à parte; precisam ser anexadas pela tela. |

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
