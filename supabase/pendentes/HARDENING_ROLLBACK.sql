-- Rollback da Migração 20261224100000_hardening_seguranca_pre_producao.sql
-- ATENÇÃO: restaurar as políticas anteriores reintroduz leitura global de profiles e aso_verificacao.

BEGIN;

DROP POLICY IF EXISTS "Tenant view profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can view all profiles" ON public.profiles;
CREATE POLICY "Users can view all profiles"
ON public.profiles FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Tenant select aso_verificacao" ON public.aso_verificacao;
DROP POLICY IF EXISTS "aso_verif_public_select" ON public.aso_verificacao;
CREATE POLICY "aso_verif_public_select"
ON public.aso_verificacao FOR SELECT TO anon, authenticated USING (true);

REVOKE ALL ON FUNCTION public.verificar_aso_por_hash(text) FROM anon, authenticated;
DROP FUNCTION IF EXISTS public.verificar_aso_por_hash(text);

DROP POLICY IF EXISTS "doc_treinamento_select_tenant" ON storage.objects;
DROP POLICY IF EXISTS "doc_treinamento_insert_tenant" ON storage.objects;
DROP POLICY IF EXISTS "doc_treinamento_update_tenant" ON storage.objects;
DROP POLICY IF EXISTS "doc_treinamento_delete_tenant" ON storage.objects;
DROP POLICY IF EXISTS "empresa_assets_select_tenant" ON storage.objects;
DROP POLICY IF EXISTS "empresa_assets_insert_tenant" ON storage.objects;
DROP POLICY IF EXISTS "empresa_assets_update_tenant" ON storage.objects;
DROP POLICY IF EXISTS "empresa_assets_delete_tenant" ON storage.objects;
DROP POLICY IF EXISTS "logos_select_tenant" ON storage.objects;
DROP POLICY IF EXISTS "logos_insert_tenant" ON storage.objects;
DROP POLICY IF EXISTS "logos_update_tenant" ON storage.objects;
DROP POLICY IF EXISTS "logos_delete_tenant" ON storage.objects;
DROP POLICY IF EXISTS "backups_super_admin_all" ON storage.objects;

COMMIT;
