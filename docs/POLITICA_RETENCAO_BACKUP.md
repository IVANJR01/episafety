# Política de Retenção e Integridade de Backups — EPISafety

## Princípios

1. **Google Drive como destino principal de backup:** quando o OAuth do Google Drive está conectado no Vault (`google_drive_client_id`, `google_drive_client_secret`, `google_drive_refresh_token`), os snapshots diários e os arquivos operacionais são enviados diretamente ao Drive sob a pasta raiz `SafetySoluções - Backups`.
2. **Proibição de espelhamento redundante no Supabase Storage:** com o Drive ativo, o sistema **não** copia arquivos de buckets operacionais (`documentos-internos`, `inspecoes-fotos`, `solicitacoes-materiais-imagens`, `sst-documentos`, `assinaturas-entregas`, `company-logos`) para dentro de `backups-sistema/arquivos/`.
3. **Buffer local temporário seguro:** na geração diária (`modo: "completo"`), `backups-sistema/diario/<YYYY-MM-DD>/` atua apenas como buffer temporário de transporte ou contingência quando o Drive ainda não estiver conectado.
4. **Proibição de exclusão sem prova dupla:** nenhum backup local (`diario/` ou `arquivos/`) pode ser removido antes da confirmação simultânea de:
   - resposta positiva da Drive API (`drive_id`), **e**
   - validação de integridade (`tamanho_bytes` + `sha256`), **e**
   - verificação de recuperação (`recuperacao_verificada_em`) ou preservação do arquivo original validado.

## Retenção por Destino

| Camada | Conteúdo | Retenção | Observação |
|---|---|---|---|
| **Google Drive (`diario/`)** | `tabelas/*.json.gz` (e `tabelas/audit_log/parte-*.json.gz` + `manifesto.json`), `usuarios.json`, `resumo.json`, `manifesto-AAAA-MM-DD.json` | **30 dias** | Remoção automática de dias > 30 dias somente para registros anteriores à janela ativa. |
| **Google Drive (`arquivos/`)** | Espelho de arquivos ativos enviados direto dos buckets originais | **Contínua enquanto ativo** | Deduplicação e retomada idempotente por `caminho` + `tamanho_bytes` + `sha256`. |
| **Supabase `backups-sistema/diario/` (Drive ativo)** | Buffer temporário para montagem e conferência | **Últimos 2 dias (buffer recente)** | Dias mais antigos só ficam elegíveis para remoção após `validado_em` e `recuperacao_verificada_em` gravados em `backup_drive_enviados`. |
| **Supabase `backups-sistema/diario/` (Drive desconectado)** | Contingência offline | **30 dias (ou até conexão do Drive)** | Sem Drive conectado, nunca remove por iniciativa automática fora da janela de 30 dias. |
| **Supabase `backups-sistema/arquivos/`** | Espelho legado | **Desativado com Drive conectado** | Remoção do estoque legado (~263,84 MiB) apenas em janela autorizada via `modo: "limpar_espelho_validado"` com confirmação explícita. |

## Recuperação e Auditoria

- **Recuperação de um dia:** via `recuperarBackupDiaDrive` (lê `manifesto-AAAA-MM-DD.json` e baixa cada item validando tamanho e `sha256` item por item) ou pela tela **Admin → Backups** (botão **Testar recuperação**, acionando `modo: "verificar_recuperacao"` em `backup-diario`).
- **Concorrência e zumbis:** apenas uma execução por trava lógica via `public.backup_adquirir_trava`; execuções travadas >15 minutos são encerradas via `public.backup_encerrar_zumbis`.
- **Idempotência:** reexecuções após falha ou timeout consultam `public.backup_drive_enviados` (`caminho`, `sha256`, `tamanho_bytes`, `validado_em`) e retomam somente o que faltou.

## Evidências de Auditoria e Restauração Isolada (25/12/2026)

- **Estado real no Supabase Storage (`backups-sistema`):**
  - `2026-12-24 (06:00Z)`: snapshot parcial com `13` objetos (`analises_ia` até `asos`); a execução `eda890a7-4d71-4d8f-ac84-9e804599056c` foi interrompida antes da versão v9 ao tentar exportar `audit_log` (`~28,9 MB`) em lote único e encerrada como zumbi em `2026-12-25T11:48:05Z`. As `180` tabelas restantes às `06:00Z` nunca foram gravadas no Storage.
  - `2026-12-24 (22:28:17Z, local pre_deploy_backup_20261224/)`: snapshot completo da mesma data (`193` tabelas, `30.997` registros, `audit_log` com `6.566` linhas e `0` eventos inseridos no dia `24/12` conforme verificado no banco ao vivo), consolidado com proveniência em `manifesto-auditoria-2026-12-24.json` sem misturar datas ou fabricar registros de `06:00Z`.
  - `2026-12-25 (06:00Z)`: snapshot completo com `195` objetos (`193` tabelas + `resumo.json` + `usuarios.json`, `31.002` linhas); as únicas `2` tabelas criadas posteriormente em `25/12` são `arquivos_drive_metadados` e `backup_locks` (perfazendo `195` tabelas em `public`). O envio ao Google Drive segue em `0` enquanto OAuth não for conectado.
- **Teste de restauração isolada em disco (`pre_deploy_backup_20261224/`, sem alteração de produção):**
  - `193/193` checksums SHA-256 conferidos sem divergência (`0` falhas).
  - `193/193` arquivos `.json.gz` descompactados e validados (`30.997` registros totais, `0` IDs primários duplicados, `20.555.041` bytes compactados / `63.366.874` bytes brutos).
  - `audit_log` validado com `6.566` linhas (`28.936.194` bytes JSON / `11.508.372` bytes `.json.gz`, SHA-256 `c88f495c83f4023af5402591b5bab55225449a11950bc019ce6b147b23e9b8a9`).
  - Metadados estruturais íntegros: `287` migrações registradas, `179` funções, `710` políticas RLS e `235` triggers (SHA-256 de `schema_and_metadata.json.gz`: `f469eeeb810b036c0210eec740c8575d160012c28ec80a97a3dd1e3e2d068ac7`).
