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

## Auditoria Final de Pré-Produção e Fechamento (24/12/2026)

- **Validado localmente e em homologação Postgres 17:** Onda 1 + Entregas, Onda 3 (`20261223120000`), Backfill 47 (`backfill_47_final.sql`), Hardening (`20261224100000`), `VerificarAso` (RPC `verificar_aso_por_hash`) e `gdrive-proxy` (HMAC + multi-tenant + paginação completa nas 6 tabelas + rate limit *fail-closed*).
- **Recuperação de senha, logo, dependências e Drive Storage:** corrigido `redirectTo` para `https://safetysolucoes.com/reset-password` em produção (`src/lib/authState.ts`, `src/pages/Auth.tsx`), captura de `PASSWORD_RECOVERY` + `amr: recovery` (`AuthContext.tsx`, `ResetPassword.tsx`), logo `/marca/logo-256.webp` (`w-32 h-32 object-contain`), atualização de `@supabase/supabase-js` (`^2.121.0`) + ferramentas CLI/build (`vite-plugin-pwa`, `@capacitor/cli`, `terser`) para `devDependencies`, e arquitetura unificada Google Drive Storage (`src/lib/armazenamentoDrive.ts`, migration `20261224140000_google_drive_storage_metadados.sql`, `_shared/googleDrive.ts`, `gdrive-storage`, `gdrive-proxy`, `migrate-to-drive` não-destrutiva e `gdrive-token` em `410`).
- **Últimas validações após todas as correções (`exit code 0`):** `npm run typecheck` (`0`), `npm test -- --run` (`181/181` arquivos, `1.733` aprovados, `1` ignorado, `exit code 0`), `npm run build` (`0`); `npm audit --omit=dev` reduzido para `7` vulnerabilidades (`2` moderadas, `5` altas, `0` críticas, `0` baixas).
- **Documentação atualizada:** `AUDITORIA_FINAL_SEGURANCA.md`, `CHECKLIST_FINAL_PRODUCAO.md`, `PLANO_EXECUCAO_PRODUCAO.md`, `PLANO_ROLLBACK_FINAL.md`, `GUIA_ADMINISTRADOR_MFA.md`, `GUIA_RECUPERACAO_SENHA.md` e `STATUS.md`.
- **Aguardando ação/autorização do proprietário:** conexão Google Drive OAuth no Vault (Admin → Backups), URLs/Template no Supabase Auth, rotação de senha + MFA TOTP na conta Super Admin, secrets pendentes no Supabase e migração/limpeza controlada Storage → Drive.

## Inventário de Storage e Blindagem do Backup Google Drive (24/12/2026)

- **Auditoria somente leitura remota (`estmuducawmftvpbeutm`):** Storage da organização somou `1.150,40 MiB` (`EPISAFETY` = `1.139,63 MiB` / `99,06%`, `ZAPVISION` = `10,78 MiB`). O bucket `backups-sistema` concentra `875,78 MiB` (`76,85%`, `13.023` arquivos: `611,94 MiB` em `diario/` e `263,84 MiB` em espelhos `arquivos/` de `7.360` objetos ativos). `vault.secrets` ainda está sem `google_drive_client_id`, `google_drive_client_secret` e `google_drive_refresh_token` (`backup_drive_enviados = 0`).
- **Correções locais (sem alterações remotas):** criado núcleo puro `supabase/functions/_shared/backupDriveCore.ts`, retry/refresh OAuth e validação HTTP em `apagar` no `_shared/googleDrive.ts`, migration `supabase/migrations/20261224160000_backup_drive_blindagem.sql` (`backup_locks`, `backup_adquirir_trava`, `backup_liberar_trava`, `backup_encerrar_zumbis` protegido por lock ativo, `idx_audit_log_occurred_at_id`, triggers filtrados em `backup_execucoes`/`backup_drive_enviados`, `audit_trigger()` em `backup_drive_config`, `drive_status()` com `LEFT JOIN` e `backup_diagnostico_limpeza_storage()` *fail-closed*), atualizadas `backup-diario` (paginação >1.000, exportação de `audit_log` em lotes paginados por keyset `(occurred_at, id)` com corte de snapshot, manifesto SHA-256 e retomada sem OOM, expiração via `drive_pai_id`, orçamento separado, idempotência pré-download, verificação real de recuperação, limpeza após filtro e lock pré-insert), `google-drive` e `src/pages/Backups.tsx`, e política em `docs/POLITICA_RETENCAO_BACKUP.md`. Validação em `src/test/backupGoogleDrive.test.ts` (`10/10`) e `src/test/backupAuditLogLotes.test.ts` (`8/8`, cobrindo 6.566 e 20.000 registros).

## Execução Controlada em Produção (25/12/2026)

- **Backup pré-janela (`--read-only`):** exportadas `193` tabelas (`30.997` registros), `287` versões de `schema_migrations`, `179` funções, `710` policies e `235` triggers com verificação SHA-256/gzip em artefato local (`pre_deploy_backup_20261224/`). Rollbacks preparados em `supabase/pendentes/ONDA3_ROLLBACK.sql`, `rollback_47_final.sql`, `HARDENING_ROLLBACK.sql` e `ROLLBACK_20261224140000_20261224160000.sql`.
- **Banco de produção (`estmuducawmftvpbeutm`):** aplicadas em ordem `20261223120000_onda3_seguranca_permissoes_rls.sql`, backfill fechado de `47` entregas (`SUBESTAÇÃO`, `180` preservadas como `NULL`), `20261224100000_hardening_seguranca_pre_producao.sql`, `20261224140000_google_drive_storage_metadados.sql` e `20261224160000_backup_drive_blindagem.sql`; histórico conciliado em `schema_migrations`; `backup_encerrar_zumbis(15)` encerrou `10` execuções `rodando` (`0` ativas agora).
- **Edge Functions e segredos:** definido `GDRIVE_PROXY_SIGNING_SECRET` e publicadas `backup-diario`, `google-drive`, `gdrive-proxy`, `gdrive-storage`, `migrate-to-drive`, `gdrive-token`, `admin-set-password` e `create-user` (CORS `OPTIONS=200` e bloqueios `401`/`400` sem credencial validados; atualizado `supabase/funcoes-publicadas.json` e `src/test/funcoesDeBorda.test.ts`).
- **Estado atual medido:** `storage_total = 1.125,57 MiB` (`backups-sistema` = `861,73 MiB`), `arquivos_drive_metadados = 0`, `backup_drive_enviados = 0`, `super_admins_com_mfa_verificado = 0`, `db advisors` sem nível `ERROR` (`194` `WARN`).
- **Pendências sob autorização/ação do proprietário:** commit/push em `main` e deploy do frontend na Vercel (compatibilizando `/verificar-aso` e `<DriveImage>` com o novo `gdrive-proxy`), ativação de MFA TOTP + rotação de senha admin, conexão OAuth do Google Drive em `/admin/backups`, extração de `cron_alertas_vencimento_secret` no SQL Editor para `CRON_ALERTAS_SECRET` + deploy de `alertas-vencimento-sst`, conclusão de `2026-12-24` / carga inicial ao Drive com teste real de restauração e limpeza autorizada de `backups-sistema/arquivos/`.
