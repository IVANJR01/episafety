/*
 * Busca a imagem de uma assinatura no armazenamento do sistema anterior.
 *
 * O navegador não consegue ler essas imagens direto (o armazenamento de lá
 * não libera CORS), então a importação do histórico de EPI pede por aqui.
 * Só aceita usuário logado (verify_jwt) e só links de
 * storage.googleapis.com — não é um proxy aberto.
 */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const MAX = 3 * 1024 * 1024;

/** Só usuário logado de verdade (a chave pública do site não basta). */
async function usuarioLogado(req: Request): Promise<boolean> {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { Authorization: auth, apikey: Deno.env.get("SUPABASE_ANON_KEY")! },
  });
  if (!r.ok) { await r.body?.cancel(); return false; }
  const u = await r.json().catch(() => null);
  return !!u?.id;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (!(await usuarioLogado(req))) {
      return new Response(JSON.stringify({ erro: "não autorizado" }), { status: 401, headers: { ...CORS, "Content-Type": "application/json" } });
    }
    const { url } = await req.json();
    const u = new URL(String(url || ""));
    if (u.protocol !== "https:" || u.hostname !== "storage.googleapis.com") {
      return new Response(JSON.stringify({ erro: "link não permitido" }), { status: 400, headers: { ...CORS, "Content-Type": "application/json" } });
    }
    const r = await fetch(u.toString());
    if (!r.ok) {
      return new Response(JSON.stringify({ erro: `origem respondeu ${r.status}` }), { status: 502, headers: { ...CORS, "Content-Type": "application/json" } });
    }
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length > MAX || bytes.length < 50) {
      return new Response(JSON.stringify({ erro: "arquivo fora do tamanho esperado" }), { status: 422, headers: { ...CORS, "Content-Type": "application/json" } });
    }
    const png = bytes[0] === 0x89 && bytes[1] === 0x50;
    const jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!png && !jpg) {
      return new Response(JSON.stringify({ erro: "não é imagem" }), { status: 422, headers: { ...CORS, "Content-Type": "application/json" } });
    }
    // octet-stream: é o tipo que o supabase-js entrega como Blob (image/* viria como texto).
    return new Response(bytes, { headers: { ...CORS, "Content-Type": "application/octet-stream", "X-Tipo-Imagem": png ? "image/png" : "image/jpeg", "Cache-Control": "no-store" } });
  } catch (e) {
    return new Response(JSON.stringify({ erro: String((e as Error)?.message || e) }), { status: 500, headers: { ...CORS, "Content-Type": "application/json" } });
  }
});
