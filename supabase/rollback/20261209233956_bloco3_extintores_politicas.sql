-- =============================================================================
-- DESFAZ o BLOCO 3 — devolve as 7 políticas dos extintores e a view ao
-- estado de 09/12/2026.
--
-- ⚠️  ATENÇÃO: isto REABRE a falha A1 — qualquer logado volta a mexer nos
--     extintores de todos os clientes, e o visitante volta a ler tudo.
--     Só usar em emergência.
-- =============================================================================

BEGIN;

ALTER POLICY extintores_all_auth        ON public.extintores                 USING (true) WITH CHECK (true);
ALTER POLICY ext_inspecoes_all_auth     ON public.extintor_inspecoes         USING (true) WITH CHECK (true);
ALTER POLICY ext_manutencoes_all_auth   ON public.extintor_manutencoes       USING (true) WITH CHECK (true);
ALTER POLICY ext_apoio_all_auth         ON public.extintores_cadastros_apoio USING (true) WITH CHECK (true);

ALTER POLICY extintores_anon_read       ON public.extintores           USING (true);
ALTER POLICY ext_inspecoes_anon_read    ON public.extintor_inspecoes   USING (true);
ALTER POLICY ext_manutencoes_anon_read  ON public.extintor_manutencoes USING (true);

ALTER VIEW public.vw_extintores_situacao RESET (security_invoker);

-- Confere que voltou exatamente ao estado auditado.
DO $$
DECLARE _n int;
BEGIN
  SELECT count(*) INTO _n FROM pg_policies
   WHERE schemaname = 'public' AND (
         (tablename, policyname) IN (('extintores','extintores_all_auth'),
                                     ('extintor_inspecoes','ext_inspecoes_all_auth'),
                                     ('extintor_manutencoes','ext_manutencoes_all_auth'),
                                     ('extintores_cadastros_apoio','ext_apoio_all_auth'))
         AND cmd = 'ALL' AND roles = '{authenticated}' AND qual = 'true' AND with_check = 'true')
      OR ((tablename, policyname) IN (('extintores','extintores_anon_read'),
                                      ('extintor_inspecoes','ext_inspecoes_anon_read'),
                                      ('extintor_manutencoes','ext_manutencoes_anon_read'))
         AND cmd = 'SELECT' AND roles = '{anon}' AND qual = 'true' AND with_check IS NULL);
  IF _n <> 7 THEN
    RAISE EXCEPTION 'Rollback não voltou ao estado auditado (% de 7 políticas).', _n;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.vw_extintores_situacao'::regclass
                AND coalesce(reloptions::text, '') ~ 'security_invoker') THEN
    RAISE EXCEPTION 'Rollback: a view ainda tem security_invoker.';
  END IF;
END $$;

COMMIT;
