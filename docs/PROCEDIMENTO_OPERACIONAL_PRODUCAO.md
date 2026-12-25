# Procedimento Operacional de Produção — EPISafety

Documento de referência operacional para segurança, MFA/AAL2, integração Google Drive, migração controlada do Storage, backups, restauração, alertas SST e verificação pós-implantação no ambiente `estmuducawmftvpbeutm` (`https://safetysolucoes.com`).

> **Regra de segurança:** nunca versionar, registrar em log ou compartilhar no chat tokens, senhas, segredos TOTP, `Client Secret`, `Refresh Token`, chaves do Vault ou dados pessoais de colaboradores/ASOs.

---

## 1. Estado Base Verificado (25/12/2026)

- **Frontend publicado (`main` / Vercel):** commit `bbd40de71eed35b34aaf821bb35780241766d1d4`, deployment `dpl_B2KA2cJKbb8K7dx6y239W9gUW5LP` (`READY`).
- **Supabase (`estmuducawmftvpbeutm`):** `195` tabelas no schema `public` com `100%` de RLS habilitado; `25` Edge Functions ativas; `13` Edge secrets configurados (`GDRIVE_PROXY_SIGNING_SECRET` ativo); `arquivos_drive_metadados = 0`; `backup_drive_enviados = 0`; `audit_log = 6.649` linhas.
- **Bloqueadores exclusivos de ação do proprietário (Categoria B):**
  1. **Super Admin MFA TOTP:** `user_roles` possui `1` usuário `super_admin` com `has_verified_mfa = false` (`1` fator `totp` em `auth.mfa_factors` com `status = 'unverified'` desde `2026-07-25T21:16:07Z`).
  2. **Google Drive OAuth:** `google_drive_client_id`, `google_drive_client_secret` e `google_drive_refresh_token` ausentes no `vault.secrets`; `backup_drive_config.conta_email = null`.
  3. **`CRON_ALERTAS_SECRET`:** ausente nos secrets das Edge Functions; impede o deploy e a execução de `alertas-vencimento-sst` (a leitura de `cron_alertas_vencimento_secret` via CLI é bloqueada com erro `42501`).
  4. **Navegador para QA visual autenticado:** `chrome.exe` e `Chrome\User Data` presentes no host Windows, porém sem processo ativo e com `DevToolsActivePort = False`.

---

## 2. Hardening MFA TOTP + AAL2 Estrito

### Arquitetura implementada
- **Frontend:** `src/lib/aal2.ts`, `src/hooks/useMfaStatus.ts`, `src/components/MfaGate.tsx`, `src/components/AdminLayout.tsx`, `src/components/RouteGuard.tsx`, `src/pages/Auth.tsx`, `src/pages/SetupMfa.tsx` e `src/App.tsx`.
  - Mesmo com `VITE_MFA_ENFORCEMENT_ENABLED=false`, fatores verificados exigem `aal2`.
  - Rotas administrativas (`requireSuperAdmin`) exigem fator TOTP verificado e sessão `aal2`, redirecionando para `/setup-mfa` com preservação da rota de destino e proteção anti-loop (`!location.pathname.startsWith("/setup-mfa")`).
- **Backend (Edge Functions):** `supabase/functions/_shared/aal2.ts` (`exigirAal2Obrigatorio`) aplicado a:
  - `admin-set-password` (v4)
  - `google-drive` (v4)
  - `backup-diario` (v9 — chamadas manuais autenticadas; execuções agendadas validam `x-cron-secret`)
  - `migrate-to-drive` (v2)
  - `gdrive-storage` (v2 — exclusões permanentes)

### Procedimento para o proprietário ativar o MFA TOTP
1. Acessar `https://safetysolucoes.com/auth` com a conta Super Admin.
2. Entrar com usuário e senha; o sistema conduzirá para `/setup-mfa` se ainda não houver fator verificado.
3. Escanear o QR Code no aplicativo autenticador (Google Authenticator, Authy, 1Password etc.) e confirmar com o código TOTP de 6 dígitos.
4. Validar que o retorno para `/admin/backups` mantém a sessão em `aal2` sem looping de redirecionamento.

---

## 3. Conexão Google Drive OAuth (Admin → Backups)

### Diagnóstico OAuth verificado (`google-drive` + `Backups.tsx`)
- **Redirect URI oficial:** `https://estmuducawmftvpbeutm.supabase.co/functions/v1/google-drive`.
- **Escopo solicitado:** `https://www.googleapis.com/auth/drive.file openid email` com `access_type=offline`, `prompt=consent` e `include_granted_scopes=true`.
- **Proteções implementadas:** `state` aleatório único com TTL de 15 minutos, limpeza automática de estados expirados no GET e POST, `avaliarReconexaoOAuth` impedindo troca silenciosa de conta sem `trocar_conta = true`, e atualização no frontend (`src/pages/Backups.tsx`) com `.trim()` e botão **"Atualizar Client ID / Secret"** quando `tem_credenciais = true` e `conectado = false`.

1. No Google Cloud Console da conta responsável pelos arquivos do EPISafety:
   - Confirmar **Google Drive API** habilitada e OAuth Consent Screen configurada.
   - Confirmar URI de redirecionamento exata acima configurada nas credenciais OAuth.
2. Acessar `https://safetysolucoes.com/admin/backups` já autenticado em `aal2`.
3. Na seção **Cópia no Google Drive**, preencher `Client ID` e `Client Secret` OAuth e clicar em **Conectar ao Google Drive** até retornar com `?drive=ok`.
4. Confirmar que `backup_drive_config` exibe o e-mail da conta conectada, `ultimo_erro = null`, e que os 3 segredos foram gravados com segurança no `vault.secrets` (sem expor valores).

---

## 4. Migração Controlada Storage → Google Drive (Sem Exclusão no Storage)

> **Regra obrigatória durante a implantação inicial:** **NÃO** executar limpeza/exclusão de objetos nos buckets operacionais do Supabase Storage antes de validação completa de integridade e autorização explícita.

### Inventário base dos 6 buckets operacionais (25/12/2026)
- `assinaturas-entregas`: 6.642 objetos (~101,11 MiB)
- `documentos-internos`: 132 objetos (~66,58 MiB)
- `inspecoes-fotos`: 126 objetos (~36,29 MiB)
- `solicitacoes-materiais-imagens`: 446 objetos (~30,90 MiB)
- `sst-documentos`: 11 objetos (~26,90 MiB)
- `company-logos`: 3 objetos (~2,07 MiB)
- *Obs.: 31 objetos operacionais têm mesma combinação de tamanho+nome (verificar antes de qualquer deduplicação).*

### Sequência segura de execução (após MFA + OAuth ativos)
1. **Teste piloto (`dryRun` / lote reduzido):** acionar `migrate-to-drive` em lote controlado com `excluirOriginal: false` (padrão seguro), conferindo criação de registros em `public.arquivos_drive_metadados` e integridade SHA-256 + `tamanho_bytes`.
2. **Validar leitura no frontend:** conferir download/visualização via `gdrive-proxy` (URL assinada por HMAC via `GDRIVE_PROXY_SIGNING_SECRET`, respeitando isolamento multiempresa por `empresa_id`).
3. **Avanço incremental por bucket:** processar lotes pequenos (começando por `company-logos`, `sst-documentos`, `inspecoes-fotos`, `documentos-internos`, `solicitacoes-materiais-imagens` e por fim `assinaturas-entregas`), mantendo os arquivos originais no Supabase Storage até auditoria final.

---

## 5. Backups, Verificação de Recuperação e Restauração

Ver também a política detalhada em [POLITICA_RETENCAO_BACKUP.md](POLITICA_RETENCAO_BACKUP.md).

### Situação real dos snapshots no Storage e diagnóstico de `24/12` (25/12/2026)
- **`2026-12-24` (`06:00Z` no Storage — parcial):** execução `eda890a7-4d71-4d8f-ac84-9e804599056c` (`2026-12-24T06:00:02.59Z`) gravou apenas os `13` primeiros objetos alfabéticos (`analises_ia.json.gz` até `asos.json.gz`, encerrando em `06:00:10.835Z`) e foi interrompida imediatamente ao tentar exportar a 14ª tabela (`audit_log`, ~`28,9 MB` JSON bruto) sem paginação por keyset (encerrada como zumbi às `2026-12-25T11:48:05Z`). Não há `resumo.json`, `usuarios.json` nem os demais arquivos daquele horário; os `180` objetos restantes do estado de `06:00Z` não podem ser reconstituídos retroativamente para o instante exato das `06:00Z`.
- **`2026-12-24` (`22:28:17Z` em `pre_deploy_backup_20261224/` — completo do mesmo dia):** snapshot completo da mesma data (`manifesto-auditoria-2026-12-24.json` e `restore_test_report.json`), validado em teste isolado em disco com `193/193` checksums SHA-256 íntegros, `30.997` registros sem duplicidade, `audit_log` íntegro com `6.566` linhas (`0` eventos inseridos durante `24/12/2026`, confirmado em banco ao vivo; SHA-256 `c88f495c83f4023af5402591b5bab55225449a11950bc019ce6b147b23e9b8a9`) e `schema_and_metadata.json.gz` (`287` migrações, `179` funções, `710` políticas RLS, `235` triggers; SHA-256 `f469eeeb810b036c0210eec740c8575d160012c28ec80a97a3dd1e3e2d068ac7`).
- **`2026-12-25` (`06:00Z` no Storage):** execução `1c5c63fb-5c34-4379-8069-98e062a44632` (`ok`, `06:00:05Z`–`06:01:39Z`) gravou `195` objetos (`193` tabelas + `resumo.json` + `usuarios.json`, `31.002` linhas). As únicas `2` tabelas criadas posteriormente em `25/12` são `arquivos_drive_metadados` e `backup_locks` (`195` tabelas em `public` ao todo). Sync ao Google Drive segue em `0` aguardando OAuth.

### Execução no ambiente de produção após conectar o Drive
1. Disparar execução real de `backup-diario` (`modo: "completo"`) em `/admin/backups` para enviar o dia atual completo e concluir a sincronização ao Google Drive sem OOM (`audit_log` paginado por keyset).
2. Usar o botão **Testar recuperação** em `/admin/backups` (`modo: "verificar_recuperacao"`), que valida `manifesto-AAAA-MM-DD.json`, baixa o item do Drive, confere `tamanho_bytes` + `sha256` e grava `recuperacao_verificada_em` em `backup_drive_enviados`.
3. **Nunca** executar restauração destrutiva sobre o banco de produção; todo ensaio de restauração SQL deve ocorrer em instância/diretório isolado.

---

## 6. Alertas SST (`alertas-vencimento-sst`)

### Hardening implementado (`bbd40de7`)
- Núcleo puro em `supabase/functions/_shared/alertasSstCore.ts` e entrypoint em `supabase/functions/alertas-vencimento-sst/index.ts`.
- Comparação em tempo constante do cabeçalho `x-cron-secret`, rate limit *fail-closed*, escape HTML (`escapeHtml`) contra XSS em e-mails, modo `dryRun`, idempotência diária por empresa via `audit_log` (`ALERTA_VENCIMENTO_SST_ENVIADO`) e zero exposição de PII em logs.

### Provisionamento do segredo e deploy (após ação do proprietário)
1. No **Supabase Dashboard → SQL Editor** (como proprietário, sem colar o segredo no chat):
   ```sql
   SELECT decrypted_secret
   FROM vault.decrypted_secrets
   WHERE name = 'cron_alertas_vencimento_secret';
   ```
2. Copiar o valor retornado localmente e definir como Edge Function Secret no projeto `estmuducawmftvpbeutm` (via **Dashboard → Edge Functions → Secrets** ou terminal local seguro `npx supabase secrets set CRON_ALERTAS_SECRET=<valor> --project-ref estmuducawmftvpbeutm`).
3. Em seguida, publicar e testar em `dryRun`:
   - `npx supabase functions deploy alertas-vencimento-sst --project-ref estmuducawmftvpbeutm --no-verify-jwt`
   - Testar invocação sem segredo (`401`/`403`) e invocação autorizada com `dryRun: true`.

---

## 7. Checklist de QA Visual Autenticado e Auditoria Contínua

1. Iniciar o Chrome com depuração remota ativa (`chrome://inspect/#remote-debugging` ou porta local autorizada pelo proprietário) e realizar login autenticado (com `aal2` para rotas Admin).
2. Validar visualmente sem erros de console (`0` erros 5xx/CORS/recursos quebrados) em desktop e mobile:
   - Rotas públicas: `/auth`, `/reset-password`, `/planos`, `/verificar-aso` (logo `/marca/logo-256.webp`, mascaramento de CPF no ASO).
   - Fluxo de segurança: `/setup-mfa` e bloqueio de rota `/admin/*` sem `aal2`.
   - Rotas autenticadas SST: `/admin/backups`, Dashboard, Funcionários, Entregas EPI, ASOs, PGR, PCMSO, LTCAT, Inspeções, Extintores e Levantamento em Campo.
3. Antes de qualquer release de código:
   - `npm run typecheck` (`0` erros)
   - `npm test -- --run` (`184` arquivos; documentar o caso intencionalmente ignorado em `src/lib/osPdf.test.ts`, se mantido)
   - `npm run build` (`exit 0`)
   - `npm run lint` — os `14` módulos recentes/críticos de segurança (`aal2`, `useMfaStatus`, `MfaGate`, `AdminLayout`, `RouteGuard`, `Auth`, `SetupMfa`, `Backups`, `App`, `_shared/aal2`, `_shared/alertasSstCore`, `alertas-vencimento-sst`, `authMfaSeguranca.test.tsx`, `alertasVencimentoSst.test.ts`) estão com `0` erros/warnings; erros críticos de `rules-of-hooks` (`AsoList.tsx`), `no-shadow-restricted-names` (`CadastroCursos.tsx`, `Treinamentos.tsx`), `no-constant-condition`/`no-useless-escape` (`secureStorage.ts`) e `no-self-assign` (`scheduled-backup/index.ts`) foram corrigidos, permanecendo apenas o débito pré-existente de `@typescript-eslint/no-explicit-any` no código legado.
4. Dependências (`npm audit --omit=dev`): dependência não utilizada `zod` foi removida eliminando `GHSA-mrhx-c7xc-m3w5`; permanecem `6` vulnerabilidades residuais (`4` altas, `2` moderadas) envolvendo `xlsx` (sem correção publicada; restrito à leitura/gravação local no navegador), `exceljs` (`unzipper`/`uuid` sem impacto no navegador pois apenas `writeBuffer` roda em produção) e `react-router`/`react-router-dom` v6 (upgrade major para v7 exige plano próprio; app SPA sem SSR).
