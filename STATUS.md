# STATUS — EPISafety

Retrato para retomar o trabalho. Detalhes ficam nos documentos citados;
aqui só o resumo e o ponteiro. Atualizado em 23/12/2026.

## Estado atual

- Em produção: https://safetysolucoes.com (Vercel + Supabase próprio, ver `README.md`).
- `main` local sincronizada com `origin/main` em 23/12/2026 (fast-forward
  `27e44dc7..a6e3c96a`, 32 commits, sem conflito). `AGENTS.md` e `STATUS.md`
  seguem como arquivos novos, ainda não commitados.

## Funcionalidades implementadas

Módulos no menu (estrutura em `docs/architecture/NAVIGATION_REFACTOR.md`):
Cadastro Mestre (empresas/unidades, estrutura e GES, colaboradores, dossiê),
Gestão SST (PGR, LTCAT, PPP, laudos e programas), Saúde Ocupacional (PCMSO,
ASO, Portal RH, vencimentos), EPIs (cadastro, estoque, solicitações,
entregas e fichas), Treinamentos/DDS, Inspeções e Extintores NR-23,
Relatórios, Comercial, Administração.

Referências por tema:
- LTCAT completo (versionamento, MFA, publicação, PDF, QR Code): `docs/ltcat-modulo-relatorio-final.md`.
- Assinatura da Ficha de EPI (código de conferência + PAdES): `docs/ASSINATURA_DIGITAL.md`.
- Offline: fila de gravação em ~9 telas: `docs/AUDITORIA_OFFLINE.md`.
- IA das inspeções (troca para OpenAI): `docs/IA_CHATGPT_INSPECOES.md`.
- Profissionais do PCMSO unificados (aplicado no banco em 16/12/2026): `docs/unificacao-cadastros/06-medicos-pcmso-diagnostico.md`.

Últimas entregas (21/12/2026, já presentes na cópia local):
ajustes mobile/tablet, assinatura única de pendências + histórico, ciência
complementar de entregas importadas, busca global no cabeçalho, conta só RH
emitindo ASO, correções de PDF do ASO, DataTable nas listas (lotes 1–3).

## Em desenvolvimento

- Homologação interna Fase 2B (usuários U1–U5, MFA, Drive BYOK): checklist
  em `docs/fase-2b-checklist.md`, itens ainda desmarcados. Fase 3 bloqueada
  até concluí-lo.
- Revisão da nomenclatura do menu ("Tarefa 2" de
  `docs/checkpoints/CHECKPOINT-0001-NAVEGACAO.md`); parte já foi feita no
  remoto (renomeação de Laudos/Central, commit de 21/12/2026).

## Pendências e bugs conhecidos

- SQL manual pendente (buckets `sst-documentos` e `company-logos`, que causam
  "Bucket not found"; restauração de inspeções e fotos da CG3): lista e ordem
  em `supabase/pendentes/LEIA-ME.md`.
- Cerca de 80 telas não gravam sem internet (PGR, PCMSO, LTCAT, PPP, CAT,
  ASO etc.): `docs/AUDITORIA_OFFLINE.md` §4.
- Publicação do código do PCMSO (profissionais) não confirmada na
  documentação.
- Migrações vindas na sincronização, **não confirmadas no banco**:
  `20261221121000_rls_rh_emissao_aso`, `20261221160000_importacao_epi_idempotente`,
  `20261221190000_assinatura_complementar_historico`; Edge Function `backup-diario`
  também sem confirmação de publicação. Consulta somente leitura bloqueada em
  23/12/2026: o MCP `supabase_mcp` retornou falta de permissão em
  `estmuducawmftvpbeutm` (conta atual só acessa `XPREMIUM` e `PISCOSAFETY`) e
  não há CLI `supabase` instalada localmente.

## Última etapa concluída

- Remoto: acabamento mobile e tablet (PR #25, 21/12/2026).
- Local: Ordem de Serviço genérica com procedimentos específicos (17/12/2026).
- Este repositório: eliminação completa dos 137 erros de TypeScript
  (137 → 0), com `typecheck`, `test` e `build` verdes (23/12/2026, alterações
  locais ainda não commitadas). Decisões aplicadas: fallback de e-mail de
  compras corrigido para `usuarios_liberados`; remoção de arquivos órfãos de
  recursos já descontinuados (`sst-express` + rota residual em `App.tsx`,
  `GesManagementTab.tsx` e `orcamentoPagamento.ts`).

## Próximas ações prioritárias

1. Revisar e commitar as correções locais (`AGENTS.md`, `STATUS.md` e
   correções de TypeScript).
2. Conferir no projeto Supabase `estmuducawmftvpbeutm` (painel ou conta
   autorizada) se as 3 migrações de 21/12/2026 estão aplicadas e se
   `backup-diario` está publicada.
3. Aplicar os SQL de `supabase/pendentes` (rodar o diagnóstico da CG3 primeiro).
4. Concluir o checklist da Fase 2B.
5. Ligar a fila offline por prioridade: Levantamento de campo → ASO/Arquivo
   Digital → assistente do PGR (`docs/AUDITORIA_OFFLINE.md` §5).

## Decisões técnicas relevantes

- Documentos gerados no navegador; sem backend para PDF/Word/Excel.
- Regras de norma em `src/lib` com teste; fonte única (ex.: matriz de saúde do GES).
- Fila offline ligada tela a tela, nunca de forma global no cliente Supabase.
- Bucket e políticas de storage criados na mesma migração.
- Funções do banco com `search_path` vazio e nomes qualificados.
- Fase 2B proíbe ICP-Brasil, XMLDSig e envio real ao eSocial.
- Demais regras: `AGENTS.md` e `.claude/skills/episafety/SKILL.md`.

## Validações

Realizadas:
- 23/12/2026 (sobre `a6e3c96a` + correções locais não commitadas):
  - `npm run typecheck`: **OK** — 0 erros (`137 → 0`).
  - `npm test`: **OK** — 172/172 arquivos, 1683 testes passando, 1 ignorado.
  - `npm run build`: **OK** — bundle gerado, `dist/planos.html` e service worker com 172 arquivos offline.
- 16/12/2026: suíte completa com 1678 testes passando e build OK (PCMSO).
- Navegação: `AppLayout.menu.test.ts` 5/5 e build OK (CHECKPOINT-0001).

Pendentes:
- Conferência em produção (`estmuducawmftvpbeutm`) das 3 migrações de 21/12/2026
  e da Edge Function `backup-diario` (sem permissão no MCP atual e sem CLI local).
- Itens de homologação da Fase 2B.
- Conferir no banco os SQL de `supabase/pendentes` depois de aplicados.
