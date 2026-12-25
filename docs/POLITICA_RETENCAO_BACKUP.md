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

- **Recuperação de um dia:** via `recuperarBackupDiaDrive` (lê `manifesto-AAAA-MM-DD.json` e baixa cada item validando tamanho e `sha256` item por item) ou pela tela **Admin → Backups**.
- **Concorrência e zumbis:** apenas uma execução por trava lógica via `public.backup_adquirir_trava`; execuções travadas >15 minutos são encerradas via `public.backup_encerrar_zumbis`.
- **Idempotência:** reexecuções após falha ou timeout consultam `public.backup_drive_enviados` (`caminho`, `sha256`, `tamanho_bytes`, `validado_em`) e retomam somente o que faltou.
