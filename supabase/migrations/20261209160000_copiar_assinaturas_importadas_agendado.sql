-- Copia as assinaturas do histórico importado no servidor, a cada 2 minutos,
-- sem depender da janela de importação aberta no navegador
-- (função copiar-assinaturas-importadas). Sem pendência, termina na hora.
select cron.schedule(
  'copiar-assinaturas-importadas',
  '*/2 * * * *',
  $cron$
  select net.http_post(
    url := 'https://estmuducawmftvpbeutm.supabase.co/functions/v1/copiar-assinaturas-importadas',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-chave-backup', (select decrypted_secret from vault.decrypted_secrets where name = 'backup_diario_chave')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $cron$
);
