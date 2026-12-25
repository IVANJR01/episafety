/**
 * Endpoint legado desativado por segurança.
 *
 * Anteriormente devolvia o `access_token` OAuth do Google Drive para o navegador.
 * A arquitetura atual processa uploads, downloads, assinaturas e exclusões
 * exclusivamente no backend autorizado (`gdrive-storage` e `gdrive-proxy`) usando
 * segredos protegidos no Vault.
 */
import { resolveCors } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  const corsHeaders = resolveCors(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  return new Response(
    JSON.stringify({
      error: "Endpoint desativado por segurança: utilize gdrive-storage / gdrive-proxy.",
    }),
    {
      status: 410,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    },
  );
});
