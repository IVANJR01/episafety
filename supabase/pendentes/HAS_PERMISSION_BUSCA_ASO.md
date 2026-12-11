# Quem lê `aso_exames` e `aso_riscos` — busca no repositório (pendência 4)

**Situação:** só documento. Busca feita no repositório em 11/12/2026, no
commit `f0528fc`. Nada foi consultado em produção para esta busca.

**Pergunta:** algum fluxo legítimo lê `aso_exames` ou `aso_riscos` **sem
login** (papel `anon`)? Se sim, passar as duas políticas para
`authenticated` quebraria esse fluxo, e a revisão 2 da 8.2 não poderia ser
recomendada como está.

**Resposta da busca:** não foi encontrado nenhum. Todas as leituras
encontradas acontecem com usuário logado, ou com `service_role` (função de
servidor), que não passa pelas políticas. Os limites da busca estão na seção 5.

---

## 1. Como a busca foi feita

| O que | Comando / critério |
|---|---|
| Nome das tabelas em todo o repositório (fora das migrations) | `git ls-files \| xargs grep -l "aso_exames\|aso_riscos"` |
| Leitura direta e escrita pela API | `.from("aso_exames")`, `.from("aso_riscos")`, com aspas simples, duplas ou crase |
| Leitura "embutida" (uma tabela puxada junto com outra) | `aso_exames(` e `aso_riscos(` dentro de `.select(...)` |
| Chamadas REST montadas à mão | `rest/v1` em `src/` e `supabase/functions/` |
| Tabela escolhida em tempo de execução | `.from(variável)` e listas de tabelas (`TABLES`, `TABELAS`) |
| Funções de banco que leem as tabelas | `aso_exames`/`aso_riscos` em todas as migrations |
| Rotas públicas | as rotas fora do `ProtectedRoute` em `src/App.tsx` |

Os nomes `aso_exames_catalogo` e `aso_riscos_funcao` são outras tabelas e
foram separados.

## 2. Rotas públicas (sem login) — `src/App.tsx`

| Rota | Tela | O que lê | Usa `aso_exames`/`aso_riscos`? |
|---|---|---|---|
| `/aprovacao-publica` | `AprovacaoPublica.tsx` | RPC `consultar_solicitacao_publica`, `aprovar_solicitacao_publica` | **Não** |
| `/assinar/:id` | `AssinaturaRemota.tsx` | RPC `consultar_entregas_pendentes_publico`, `assinar_entregas_publico` | **Não** |
| `/verificar-aso/:hash` | `VerificarAso.tsx` | tabela `aso_verificacao` e tabela `asos` (com `funcionarios` e `empresa_config` embutidos) | **Não** (ver observação 6.1) |
| `/pgr/validar/:id` | `PgrValidar.tsx` | RPC `pgr_validar_publico` (e `pgr_validar_interno` se houver sessão) | **Não** |
| `/pcmso/validar/:id` | `PcmsoValidar.tsx` | RPC `pcmso_validar_publico` | **Não** |
| `/verificar`, `/verificar/:codigo` | `VerificarFicha.tsx` | RPC `verificar_ficha` | **Não** |
| `/extintores/qr/:qrToken` | `ExtintorQrView.tsx` | `extintores`, `extintor_inspecoes`, `extintor_manutencoes` | **Não** |
| `/planos`, `/privacidade`, `/termos`, `/install`, `/login`, `/auth`, `/reset-password`, `/setup-mfa` | páginas estáticas ou de login | — | **Não** |
| `/homolog/fase3-portal-rh-test`, `/homolog/fase3-all` | telas de teste | **escrevem** em `aso_exames` (para provar que a RLS barra) | Sim, mas **só com login** (as duas param com "Faça login antes de rodar o teste") e só em `localhost` |

As funções RPC públicas acima não leem `aso_exames` nem `aso_riscos` no
texto das migrations. Em produção isso não foi conferido. A leitura 8.4,
bloco I, confere.

## 3. Leituras com login (todas dentro do `ProtectedRoute`)

| Arquivo | Uso |
|---|---|
| `src/pages/aso/AsoNovo.tsx` | lê, apaga e grava exames e riscos ao editar um ASO |
| `src/pages/aso/AsoList.tsx` | grava em `aso_exames` |
| `src/pages/rh/PortalRH.tsx` | grava riscos e exames (Portal RH) |
| `src/lib/asoPdf.ts` | lê `aso_riscos` para montar o PDF; chamado por `AsoHistorico`, `PortalRH`, `AsoList`, `AsoNovo`, `AsoLote` (todas com login) |
| `src/components/pcmso/PcmsoRelatorioTab.tsx` | lê `aso_exames` embutido em `asos` (relatório do PCMSO) |

Todas rodam com o papel `authenticated`. Os testes locais mostram que essas
pessoas leem o mesmo número de linhas antes e depois da correção.

## 4. Servidor (Edge Functions) e rotinas

| Função | Como acessa | Afetada? |
|---|---|---|
| `portal-rh-aso-download` | chama `has_permission` com cliente `service_role` | Não (`service_role` mantém EXECUTE e ignora RLS) |
| `backup-diario` | lê **todas** as tabelas do esquema `public` pela API REST, com a chave `service_role` (lista vem de `backup_listar_tabelas`) | Não (`service_role` ignora RLS) |
| `scheduled-backup` | lista fixa de tabelas, sem `aso_exames`/`aso_riscos`, com `service_role` | Não |
| As outras 21 funções em `supabase/functions/` | nenhuma cita as duas tabelas (nenhuma das 24 cita) | Não |

## 5. Limites da busca

1. **Só o repositório.** Funções, visões, gatilhos ou tarefas agendadas que
   existam só em produção não aparecem aqui. A leitura 8.4 (blocos I e J)
   procura no catálogo de produção, também por texto, com os mesmos limites.
2. **Busca por texto.** Nome de tabela montado em tempo de execução
   (`.from(variavel)`) só foi achado onde a variável vem de uma lista visível.
   O `backup-diario` monta a lista no banco, mas usa `service_role`.
3. **Fora do repositório.** Integrações externas, planilhas, scripts locais
   de alguém ou outro aplicativo que use a chave pública (`anon`) não podem
   ser vistos daqui. Os logs da API em produção mostrariam se alguém lê essas
   tabelas sem login. Isso não foi consultado e precisaria de autorização própria.
4. **Versões antigas do aplicativo.** Uma versão antiga em cache no celular
   roda o código antigo. Só o código atual foi revisto, não o histórico do git.
5. **Materialized views** só entram na leitura 8.4 (bloco J). A leitura 8.1
   não as examinava.

## 6. Observações fora do escopo (só registro)

1. **`/verificar-aso/:hash` lê `asos` sem login.** A política de leitura de
   `asos` (`asos_select_v4`) é `TO authenticated`. Pelo repositório, essa
   tela provavelmente não mostra nada para quem não está logado. Isso não
   tem relação com `has_permission` nem com esta correção, e não foi testado.
   Fica como pendência separada.
2. **As políticas de escrita de `aso_exames` e `aso_riscos`** (`insert`,
   `update`, `delete` v4) também foram criadas sem `TO` (papel `public`).
   Elas não usam `has_permission`, e a correção não mexe nelas. O teste local
   mostra que `anon` continua sem conseguir gravar. Vale uma revisão
   separada (leitura 8.4, bloco F).
