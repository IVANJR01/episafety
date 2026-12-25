import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");

describe("Hardening pré-produção", () => {
  it("migração 20261224100000 protege profiles, aso_verificacao, view e buckets Storage", () => {
    const sql = fs.readFileSync(
      path.join(root, "supabase/migrations/20261224100000_hardening_seguranca_pre_producao.sql"),
      "utf8",
    );
    expect(sql).toContain('DROP POLICY IF EXISTS "Users can view all profiles" ON public.profiles');
    expect(sql).toContain('CREATE POLICY "Tenant view profiles"');
    expect(sql).toContain('DROP POLICY IF EXISTS "aso_verif_public_select" ON public.aso_verificacao');
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.verificar_aso_por_hash(p_hash text)");
    expect(sql).toContain("SET search_path TO ''");
    expect(sql).toContain("ALTER VIEW public.vw_extintores_situacao SET (security_invoker = true)");
    expect(sql).toContain("SET public = false");
    expect(sql).toContain("backups_super_admin_all");
  });

  it("VerificarAso usa RPC verificar_aso_por_hash sem consultar aso_verificacao diretamente", () => {
    const src = fs.readFileSync(path.join(root, "src/pages/VerificarAso.tsx"), "utf8");
    expect(src).toContain('rpc as any)("verificar_aso_por_hash"');
    expect(src).not.toContain('.from("aso_verificacao")');
  });

  it("gdrive-proxy exige multi-tenancy, HMAC, rate limit fail-closed e cache no-store", () => {
    const fn = fs.readFileSync(path.join(root, "supabase/functions/gdrive-proxy/index.ts"), "utf8");
    const auth = fs.readFileSync(path.join(root, "supabase/functions/gdrive-proxy/auth.ts"), "utf8");
    expect(fn).toContain("autorizarGdriveProxy");
    expect(fn).toContain("GDRIVE_PROXY_SIGNING_SECRET");
    expect(fn).toContain("private, no-store");
    expect(fn).toContain("failClosed: true");
    expect(auth).toContain("verificarAssinaturaHmac");
    expect(auth).toContain("getFileEmpresaIds");
    expect(auth).toContain("isUserInEmpresa");
    expect(fn).toContain("videos_treinamento");
    expect(fn).toContain("inspecoes_subestacao");
  });

  it("InspecoesSE usa pré-assinatura HMAC em lote sem chamada síncrona legada", () => {
    const se = fs.readFileSync(path.join(root, "src/pages/InspecoesSE.tsx"), "utf8");
    expect(se).toContain("preAssinarFotosDrive");
    expect(se).not.toContain("getGDriveImageProxyUrl");
  });
});
