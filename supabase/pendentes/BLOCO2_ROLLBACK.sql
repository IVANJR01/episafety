-- =============================================================================
-- DESFAZ o BLOCO 2 — devolve as 6 políticas do SST Express ao estado de
-- 09/12/2026 (PUBLIC, condição "true").
--
-- ⚠️  ATENÇÃO: isto REABRE a falha C2 — qualquer pessoa sem login volta a
--     ler, incluir, alterar e apagar nessas três tabelas. Só usar em
--     emergência, se a correção quebrar algo que não dê para corrigir de
--     outro jeito.
-- =============================================================================

BEGIN;

ALTER POLICY "Usuários podem editar inventário" ON public.sst_inventario_riscos   TO public USING (true);
ALTER POLICY "Usuários podem ver inventário"    ON public.sst_inventario_riscos   TO public USING (true);
ALTER POLICY "Usuários podem editar plano"      ON public.sst_plano_acao          TO public USING (true);
ALTER POLICY "Usuários podem ver plano"         ON public.sst_plano_acao          TO public USING (true);
ALTER POLICY "Usuários podem editar historico"  ON public.sst_documento_historico TO public USING (true);
ALTER POLICY "Usuários podem ver historico"     ON public.sst_documento_historico TO public USING (true);

-- Confere que voltou exatamente ao estado auditado.
DO $$
DECLARE _t text; _n int;
BEGIN
  FOREACH _t IN ARRAY ARRAY['sst_inventario_riscos','sst_plano_acao','sst_documento_historico'] LOOP
    SELECT count(*) INTO _n FROM pg_policies
     WHERE schemaname = 'public' AND tablename = _t
       AND roles = '{public}' AND qual = 'true' AND with_check IS NULL;
    IF _n <> 2 THEN
      RAISE EXCEPTION 'Rollback não voltou ao estado auditado em % (% de 2).', _t, _n;
    END IF;
  END LOOP;
END $$;

COMMIT;
