import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

import { resolveCors } from "../_shared/cors.ts";
import { checkRateLimitStrict, clientKey } from "../_shared/rateLimit.ts";
import { baixarArquivoDrive, lerSegredos, tokenDeAcesso } from "../_shared/googleDrive.ts";
import { autorizarGdriveProxy, gerarAssinaturaHmac, paginarInspecoesSubestacao, paginarTabelaEmpresas, urlContemFileIdExato } from "./auth.ts";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DEFAULT_TTL_SECONDS = 300;
const MAX_TTL_SECONDS = 900;

serve(async (req) => {
  const corsHeaders = resolveCors(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const url = new URL(req.url);
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : null;
  const fileId = url.searchParams.get("id") || body?.id || null;
  const raw = url.searchParams.get("raw") === "1" || url.searchParams.get("raw") === "true" || body?.raw === true;
  const action = body?.action || url.searchParams.get("action") || null;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const signingSecret = Deno.env.get("GDRIVE_PROXY_SIGNING_SECRET") || "";

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "Configuração do servidor incompleta" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  const authCheck = await autorizarGdriveProxy(req, fileId, clientKey(req, null, "gdrive-proxy"), {
    signingSecret,
    anonKey,
    checkRateLimit: (key) => checkRateLimitStrict({ key, limit: 120, windowSeconds: 60, failClosed: true }),
    verifyUserJwt: async (token) => {
      if (!anonKey) return null;
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false },
      });
      const { data, error } = await userClient.auth.getUser();
      if (error || !data?.user?.id) return null;
      return data.user.id;
    },
    getFileEmpresaIds: async (fid) => {
      const pattern = `%${fid}%`;
      const [metaIds, empIds, entIds, vidIds, confIds, extIds, seIds, docIds] = await Promise.all([
        paginarTabelaEmpresas(
          async (from, to) => {
            const { data } = await admin.from("arquivos_drive_metadados").select("empresa_id, drive_file_id").eq("drive_file_id", fid).eq("status", "ativo").order("id", { ascending: true }).range(from, to);
            return data || [];
          },
          (r) => (r.empresa_id && r.drive_file_id === fid ? r.empresa_id : null),
          500,
        ),
        paginarTabelaEmpresas(
          async (from, to) => {
            const { data } = await admin.from("empresa_config").select("id, logo_url").ilike("logo_url", pattern).order("id", { ascending: true }).range(from, to);
            return data || [];
          },
          (r) => (r.id && typeof r.logo_url === "string" && urlContemFileIdExato(r.logo_url, fid) ? r.id : null),
          500,
        ),
        paginarTabelaEmpresas(
          async (from, to) => {
            const { data } = await admin.from("entregas").select("empresa_id, foto_reconhecimento").ilike("foto_reconhecimento", pattern).order("id", { ascending: true }).range(from, to);
            return data || [];
          },
          (r) => (r.empresa_id && typeof r.foto_reconhecimento === "string" && urlContemFileIdExato(r.foto_reconhecimento, fid) ? r.empresa_id : null),
          500,
        ),
        paginarTabelaEmpresas(
          async (from, to) => {
            const { data } = await admin.from("videos_treinamento").select("empresa_id, video_url").ilike("video_url", pattern).order("id", { ascending: true }).range(from, to);
            return data || [];
          },
          (r) => (r.empresa_id && typeof r.video_url === "string" && urlContemFileIdExato(r.video_url, fid) ? r.empresa_id : null),
          500,
        ),
        paginarTabelaEmpresas(
          async (from, to) => {
            const { data } = await admin.from("conformidades").select("empresa_id, foto_antes, foto_depois").or(`foto_antes.ilike.${pattern},foto_depois.ilike.${pattern}`).order("id", { ascending: true }).range(from, to);
            return data || [];
          },
          (r) => (
            r.empresa_id &&
            ((typeof r.foto_antes === "string" && urlContemFileIdExato(r.foto_antes, fid)) ||
              (typeof r.foto_depois === "string" && urlContemFileIdExato(r.foto_depois, fid)))
              ? r.empresa_id
              : null
          ),
          500,
        ),
        paginarTabelaEmpresas(
          async (from, to) => {
            const { data } = await admin.from("extintor_inspecoes").select("empresa_id, foto_url").ilike("foto_url", pattern).order("id", { ascending: true }).range(from, to);
            return data || [];
          },
          (r) => (r.empresa_id && typeof r.foto_url === "string" && urlContemFileIdExato(r.foto_url, fid) ? r.empresa_id : null),
          500,
        ),
        paginarInspecoesSubestacao(async (from, to) => {
          const { data } = await admin
            .from("inspecoes_subestacao")
            .select("empresa_id, fotos")
            .not("fotos", "is", null)
            .order("id", { ascending: true })
            .range(from, to);
          return data || [];
        }, fid, 500),
        paginarTabelaEmpresas(
          async (from, to) => {
            const { data } = await admin.from("internal_document_versions").select("empresa_id, caminho_arquivo").ilike("caminho_arquivo", pattern).order("id", { ascending: true }).range(from, to);
            return data || [];
          },
          (r) => (r.empresa_id && typeof r.caminho_arquivo === "string" && urlContemFileIdExato(r.caminho_arquivo, fid) ? r.empresa_id : null),
          500,
        ),
      ]);

      return Array.from(new Set<string>([...metaIds, ...empIds, ...entIds, ...vidIds, ...confIds, ...extIds, ...seIds, ...docIds]));
    },
    isUserInEmpresa: async (userId, empresaId) => {
      const { data: isSa } = await admin.rpc("is_super_admin", { _user_id: userId });
      if (isSa === true) return true;
      const [{ data: ativo }, { data: inTree }] = await Promise.all([
        admin.rpc("is_usuario_ativo", { _user_id: userId }),
        admin.rpc("is_in_user_company_tree", { _user_id: userId, _empresa_id: empresaId }),
      ]);
      return ativo === true && inTree === true;
    },
  });

  if (!authCheck.ok) {
    return new Response(JSON.stringify({ error: authCheck.error }), {
      status: authCheck.status,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  // Emissão de URL temporária assinada com HMAC-SHA256 (exige sessão JWT autorizada)
  if (action === "sign") {
    if (authCheck.mode !== "jwt") {
      return new Response(JSON.stringify({ error: "Autenticação de usuário obrigatória para assinar URL" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    if (!signingSecret) {
      return new Response(JSON.stringify({ error: "GDRIVE_PROXY_SIGNING_SECRET não configurado" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    const reqTtl = Number(body?.ttlSeconds || DEFAULT_TTL_SECONDS);
    const ttl = Math.max(30, Math.min(Number.isFinite(reqTtl) ? reqTtl : DEFAULT_TTL_SECONDS, MAX_TTL_SECONDS));
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const sig = await gerarAssinaturaHmac(fileId!, authCheck.empresaId, exp, signingSecret);

    const signedUrlObj = new URL(`${supabaseUrl}/functions/v1/gdrive-proxy/media`);
    signedUrlObj.searchParams.set("id", fileId!);
    signedUrlObj.searchParams.set("emp", authCheck.empresaId);
    signedUrlObj.searchParams.set("exp", String(exp));
    signedUrlObj.searchParams.set("sig", sig);
    if (raw) signedUrlObj.searchParams.set("raw", "1");

    return new Response(JSON.stringify({
      signedUrl: signedUrlObj.toString(),
      empresaId: authCheck.empresaId,
      exp,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "private, no-store" },
    });
  }

  try {
    if (raw) {
      const rangeHeader = req.headers.get("range") ?? undefined;
      const fileResponse = await fetchDriveFile(fileId!, rangeHeader, admin);

      if (!fileResponse) {
        return new Response(JSON.stringify({ error: "Could not fetch Google Drive file." }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }

      const headers = new Headers(corsHeaders);
      const sourceType = fileResponse.headers.get("content-type") || "application/octet-stream";
      headers.set("Content-Type", normalizeContentType(sourceType, url.pathname));
      headers.set("Cache-Control", "private, no-store");
      headers.set("Accept-Ranges", fileResponse.headers.get("accept-ranges") || "bytes");

      const contentLength = fileResponse.headers.get("content-length");
      const contentRange = fileResponse.headers.get("content-range");
      if (contentLength) headers.set("Content-Length", contentLength);
      if (contentRange) headers.set("Content-Range", contentRange);

      return new Response(fileResponse.body, {
        status: fileResponse.status,
        headers,
      });
    }

    const directUrl = await resolveDirectUrl(fileId!, admin);
    if (!directUrl) {
      return new Response(JSON.stringify({ error: "Could not resolve Google Drive download URL." }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    return new Response(JSON.stringify({ url: directUrl }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Proxy error", message: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
});

async function resolveDirectUrl(fileId: string, admin: any): Promise<string | null> {
  const response = await fetchDriveFile(fileId, "bytes=0-0", admin);
  if (!response) return null;
  const finalUrl = response.url || null;
  try {
    await response.body?.cancel();
  } catch {}
  return finalUrl;
}

async function fetchDriveFile(fileId: string, rangeHeader?: string, admin?: any): Promise<Response | null> {
  // 1. Tenta primeiro acesso autenticado via Drive API v3 (suporta arquivos privados sem link público)
  if (admin) {
    try {
      const segredos = await lerSegredos(admin);
      if (segredos?.refresh_token) {
        const token = await tokenDeAcesso(segredos);
        const apiResp = await baixarArquivoDrive(token, fileId, rangeHeader);
        if (!looksLikeHtml(apiResp) && (apiResp.ok || apiResp.status === 206)) {
          return apiResp;
        }
        await apiResp.body?.cancel().catch(() => {});
      }
    } catch {
      // Fallback controlado abaixo caso o arquivo seja legado fora do escopo drive.file
    }
  }

  const urls = [
    `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`,
    `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t&authuser=0`,
  ];

  for (const downloadUrl of urls) {
    const initialResponse = await fetch(downloadUrl, {
      method: "GET",
      headers: buildBaseHeaders(rangeHeader),
      redirect: "follow",
    });

    if (!looksLikeHtml(initialResponse) && (initialResponse.ok || initialResponse.status === 206)) {
      return initialResponse;
    }

    const html = await initialResponse.text();
    const retryRequest = buildRetryRequest(fileId, initialResponse, html, rangeHeader);
    if (!retryRequest) continue;

    const retryResponse = await fetch(retryRequest.url, {
      method: "GET",
      headers: retryRequest.headers,
      redirect: "follow",
    });

    if (!looksLikeHtml(retryResponse) && (retryResponse.ok || retryResponse.status === 206)) {
      return retryResponse;
    }

    try {
      await retryResponse.body?.cancel();
    } catch {}
  }

  return null;
}

function buildRetryRequest(fileId: string, response: Response, html: string, rangeHeader?: string) {
  const confirmMatch = html.match(/confirm=([a-zA-Z0-9_-]+)/);
  const uuidMatch = html.match(/uuid=([a-zA-Z0-9_-]+)/);
  const setCookies = response.headers.getSetCookie?.() || [];
  const cookieStr = setCookies.map((cookie: string) => cookie.split(";")[0]).join("; ");

  const params = new URLSearchParams({
    id: fileId,
    export: "download",
    confirm: confirmMatch?.[1] || "t",
  });

  if (uuidMatch?.[1]) {
    params.set("uuid", uuidMatch[1]);
  }

  return {
    url: `https://drive.usercontent.google.com/download?${params.toString()}`,
    headers: {
      ...buildBaseHeaders(rangeHeader),
      ...(cookieStr ? { Cookie: cookieStr } : {}),
    },
  };
}

function buildBaseHeaders(rangeHeader?: string): Record<string, string> {
  return {
    "User-Agent": UA,
    Accept: "*/*",
    ...(rangeHeader ? { Range: rangeHeader } : {}),
  };
}

function normalizeContentType(contentType: string, pathname: string): string {
  if (contentType && contentType !== "application/octet-stream") {
    return contentType;
  }

  const lower = pathname.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".xml")) return "application/xml";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

function looksLikeHtml(response: Response): boolean {
  const contentType = response.headers.get("content-type") || "";
  return contentType.includes("text/html");
}
