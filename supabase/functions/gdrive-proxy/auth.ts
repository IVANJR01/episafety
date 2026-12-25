const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_ID_RE = /^[a-zA-Z0-9_-]{15,128}$/;

export function urlContemFileIdExato(url: string, fileId: string): boolean {
  if (!url || !fileId) return false;
  const escaped = fileId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const boundaryRe = new RegExp(`(?:^|[^a-zA-Z0-9_-])${escaped}(?:$|[^a-zA-Z0-9_-])`);
  if (boundaryRe.test(url)) return true;
  try {
    const decoded = decodeURIComponent(url);
    return decoded !== url && boundaryRe.test(decoded);
  } catch {
    return false;
  }
}

export async function paginarTabelaEmpresas<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  extractEmpresaId: (row: T) => string | null | undefined,
  pageSize = 500,
): Promise<string[]> {
  const ids = new Set<string>();
  let offset = 0;

  while (true) {
    const rows = await fetchPage(offset, offset + pageSize - 1);
    if (!rows || rows.length === 0) break;

    for (const r of rows) {
      const empId = extractEmpresaId(r);
      if (empId) ids.add(empId);
    }

    if (rows.length < pageSize) break;
    offset += pageSize;
  }

  return Array.from(ids);
}

export async function paginarInspecoesSubestacao(
  fetchPage: (from: number, to: number) => Promise<Array<{ empresa_id?: string | null; fotos?: unknown }>>,
  fileId: string,
  pageSize = 500,
): Promise<string[]> {
  const ids = new Set<string>();
  let offset = 0;

  while (true) {
    const rows = await fetchPage(offset, offset + pageSize - 1);
    if (!rows || rows.length === 0) break;

    for (const r of rows) {
      if (
        r.empresa_id &&
        Array.isArray(r.fotos) &&
        r.fotos.some((u: unknown) => typeof u === "string" && urlContemFileIdExato(u, fileId))
      ) {
        ids.add(r.empresa_id);
      }
    }

    if (rows.length < pageSize) break;
    offset += pageSize;
  }

  return Array.from(ids);
}

export interface GdriveAuthDeps {
  signingSecret?: string;
  anonKey?: string;
  nowSec?: () => number;
  verifyUserJwt: (token: string) => Promise<string | null>;
  getFileEmpresaIds: (fileId: string) => Promise<string[]>;
  isUserInEmpresa: (userId: string, empresaId: string) => Promise<boolean>;
  checkRateLimit: (key: string) => Promise<{ allowed: boolean; reason?: "rate_limit" | "unavailable" }>;
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function gerarAssinaturaHmac(
  fileId: string,
  empresaId: string,
  exp: number,
  secret: string,
): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const payload = `${fileId}|${empresaId}|${exp}`;
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return toHex(sig);
}

export async function verificarAssinaturaHmac(params: {
  fileId: string;
  empresaId: string;
  exp: number;
  sig: string;
  secret: string;
  nowSec: number;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!params.secret) {
    return { ok: false, error: "Assinatura indisponível no servidor" };
  }
  if (!UUID_RE.test(params.empresaId) || !Number.isFinite(params.exp) || !params.sig) {
    return { ok: false, error: "Parâmetros de assinatura inválidos" };
  }
  if (params.exp <= params.nowSec) {
    return { ok: false, error: "URL assinada expirada" };
  }
  const expected = await gerarAssinaturaHmac(params.fileId, params.empresaId, params.exp, params.secret);
  if (!constantTimeEqual(expected, params.sig.toLowerCase())) {
    return { ok: false, error: "Assinatura HMAC inválida" };
  }
  return { ok: true };
}

export type AutorizacaoGdriveResult =
  | { ok: true; mode: "jwt" | "hmac"; empresaId: string; userId?: string }
  | { ok: false; status: number; error: string };

export async function autorizarGdriveProxy(
  req: Request,
  fileId: string | null,
  clientIpKey: string,
  deps: GdriveAuthDeps,
): Promise<AutorizacaoGdriveResult> {
  const rl = await deps.checkRateLimit(clientIpKey);
  if (!rl.allowed) {
    if (rl.reason === "unavailable") {
      return { ok: false, status: 503, error: "Serviço de controle de taxa indisponível" };
    }
    return { ok: false, status: 429, error: "Limite de requisições excedido" };
  }

  if (!fileId || !FILE_ID_RE.test(fileId)) {
    return { ok: false, status: 400, error: "Missing or invalid file ID" };
  }

  const url = new URL(req.url);
  const authHeader = req.headers.get("authorization") || "";
  const hasBearer = authHeader.startsWith("Bearer ");
  const token = hasBearer ? authHeader.slice(7).trim() : "";
  const hasUserToken = Boolean(token && token !== deps.anonKey);

  // 1. Autenticação via JWT: exige vínculo real do usuário com a empresa dona do arquivo
  if (hasUserToken) {
    const userId = await deps.verifyUserJwt(token);
    if (!userId) {
      return { ok: false, status: 403, error: "Token de usuário inválido ou expirado" };
    }

    const empresasDoArquivo = await deps.getFileEmpresaIds(fileId);
    if (empresasDoArquivo.length === 0) {
      return { ok: false, status: 403, error: "Arquivo não autorizado ou não vinculado a nenhuma empresa" };
    }

    for (const empId of empresasDoArquivo) {
      const autorizado = await deps.isUserInEmpresa(userId, empId);
      if (autorizado) {
        return { ok: true, mode: "jwt", empresaId: empId, userId };
      }
    }

    return { ok: false, status: 403, error: "Usuário sem permissão para acessar arquivos desta empresa" };
  }

  // 2. Acesso sem JWT (<img> / <video>): exige URL assinada temporária (HMAC-SHA256)
  const empParam = url.searchParams.get("emp") || "";
  const expParam = Number(url.searchParams.get("exp") || "");
  const sigParam = url.searchParams.get("sig") || "";

  if (!empParam || !expParam || !sigParam) {
    return { ok: false, status: 401, error: "Autenticação ou URL assinada obrigatória" };
  }

  const now = deps.nowSec ? deps.nowSec() : Math.floor(Date.now() / 1000);
  const hmacCheck = await verificarAssinaturaHmac({
    fileId,
    empresaId: empParam,
    exp: expParam,
    sig: sigParam,
    secret: deps.signingSecret || "",
    nowSec: now,
  });
  if (hmacCheck.ok === false) {
    return { ok: false, status: 403, error: hmacCheck.error };
  }

  const empresasDoArquivo = await deps.getFileEmpresaIds(fileId);
  if (!empresasDoArquivo.includes(empParam)) {
    return { ok: false, status: 403, error: "Arquivo não pertence à empresa informada na assinatura" };
  }

  return { ok: true, mode: "hmac", empresaId: empParam };
}
