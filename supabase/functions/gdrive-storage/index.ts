/**
 * Edge Function `gdrive-storage` — Camada backend autorizada do Google Drive.
 *
 * Reutiliza integralmente o OAuth via Vault (`lerSegredos` + `tokenDeAcesso`),
 * valida JWT + usuário ativo + vínculo multi-tenant com a empresa, aplica
 * rate limit fail-closed, valida MIME/tamanho/SHA-256 e registra metadados e
 * auditoria em `public.arquivos_drive_metadados`.
 *
 * Nunca cria links públicos (`anyone`) e nunca retorna tokens Google ao cliente.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

import { resolveCors } from "../_shared/cors.ts";
import { checkRateLimitStrict, clientKey } from "../_shared/rateLimit.ts";
import { exigirAal2Obrigatorio } from "../_shared/aal2.ts";
import {
  alterarLixeiraDrive,
  apagar,
  baixarArquivoDrive,
  calcularSha256Hex,
  enviarArquivo,
  fetchDriveComRetentativa,
  garantirCaminho,
  lerSegredos,
  montarCaminhoLogico,
  montarSegmentosDrive,
  normalizarModuloDrive,
  obterMetadadosDrive,
  tokenDeAcesso,
} from "../_shared/googleDrive.ts";
import { gerarAssinaturaHmac } from "../gdrive-proxy/auth.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB por arquivo

const ALLOWED_MIME_PREFIXES = ["image/"];
const ALLOWED_EXACT_MIMES = new Set([
  "application/pdf",
  "application/xml",
  "text/xml",
  "text/plain",
  "text/csv",
  "application/json",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/zip",
  "video/mp4",
  "video/webm",
  "application/octet-stream",
]);

const BLOCKED_EXTENSIONS = new Set(["exe", "bat", "cmd", "sh", "ps1", "msi", "dll", "js", "mjs", "html", "htm", "svg"]);

function sanitizarNomeArquivo(nome: string): string {
  const clean = (nome || "arquivo")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\/\\<>:"|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 180);
  return clean || "arquivo";
}

function validarMimeENome(nome: string, mimeType: string, size: number): { ok: true; mime: string } | { ok: false; error: string } {
  if (size <= 0) return { ok: false, error: "Arquivo vazio não permitido" };
  if (size > MAX_UPLOAD_BYTES) return { ok: false, error: `Arquivo excede o limite de ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB` };

  const ext = (nome.split(".").pop() || "").toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) {
    return { ok: false, error: `Extensão de arquivo não permitida (.${ext})` };
  }

  const mime = (mimeType || "application/octet-stream").split(";")[0].trim().toLowerCase();
  const allowed = ALLOWED_EXACT_MIMES.has(mime) || ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p));
  if (!allowed) {
    return { ok: false, error: `Tipo MIME não permitido (${mime})` };
  }
  return { ok: true, mime };
}

async function autorizarUsuarioEmpresa(admin: any, userId: string, empresaId: string): Promise<boolean> {
  if (!UUID_RE.test(empresaId)) return false;
  const { data: isSa } = await admin.rpc("is_super_admin", { _user_id: userId });
  if (isSa === true) return true;

  const [{ data: ativo }, { data: inTree }] = await Promise.all([
    admin.rpc("is_usuario_ativo", { _user_id: userId }),
    admin.rpc("is_in_user_company_tree", { _user_id: userId, _empresa_id: empresaId }),
  ]);
  return ativo === true && inTree === true;
}

Deno.serve(async (req) => {
  const corsHeaders = resolveCors(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const signingSecret = Deno.env.get("GDRIVE_PROXY_SIGNING_SECRET") || "";

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token || token === anonKey) {
    return json(401, { error: "Autenticação de usuário obrigatória" });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData?.user) {
    return json(401, { error: "Sessão inválida ou expirada" });
  }

  const userId = authData.user.id;
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const rl = await checkRateLimitStrict({
    key: clientKey(req, userId, "gdrive-storage"),
    limit: 90,
    windowSeconds: 60,
    failClosed: true,
  });
  if (!rl.allowed) {
    return json(rl.reason === "unavailable" ? 503 : 429, { error: "Limite de requisições excedido" });
  }

  const url = new URL(req.url);
  const contentType = req.headers.get("content-type") || "";
  let bodyJson: Record<string, any> = {};
  let formData: FormData | null = null;

  if (req.method === "POST") {
    if (contentType.includes("multipart/form-data")) {
      formData = await req.formData();
    } else {
      bodyJson = await req.json().catch(() => ({}));
    }
  }

  const action =
    url.searchParams.get("action") ||
    req.headers.get("x-action") ||
    (formData ? String(formData.get("action") || "upload") : String(bodyJson.action || ""));

  try {
    // ── RESOLVER EMPRESA PADRÃO SE OMITIDA ────────────────────────────────
    const resolveTargetEmpresa = async (requestedEmpresaId?: string | null): Promise<string> => {
      if (requestedEmpresaId && UUID_RE.test(requestedEmpresaId)) {
        const ok = await autorizarUsuarioEmpresa(admin, userId, requestedEmpresaId);
        if (!ok) throw Object.assign(new Error("Sem permissão para a empresa solicitada"), { status: 403 });
        return requestedEmpresaId;
      }
      const { data: prof } = await admin.from("profiles").select("empresa_id").eq("user_id", userId).maybeSingle();
      if (!prof?.empresa_id) throw Object.assign(new Error("Empresa do usuário não identificada"), { status: 400 });
      const ok = await autorizarUsuarioEmpresa(admin, userId, prof.empresa_id);
      if (!ok) throw Object.assign(new Error("Usuário inativo ou sem permissão nesta empresa"), { status: 403 });
      return prof.empresa_id;
    };

    // ── UPLOAD ────────────────────────────────────────────────────────────
    if (action === "upload" && req.method === "POST") {
      if (!formData) return json(400, { error: "Envio multipart/form-data obrigatório" });
      const file = formData.get("file");
      if (!(file instanceof File)) return json(400, { error: "Arquivo ausente" });

      const empresaId = await resolveTargetEmpresa(formData.get("empresaId") as string | null);
      const modulo = normalizarModuloDrive((formData.get("modulo") || formData.get("folder")) as string | null);
      const customName = sanitizarNomeArquivo((formData.get("fileName") as string | null) || file.name);
      const sha256Esperado = (formData.get("sha256") as string | null)?.trim().toLowerCase() || null;
      const referenciaTabela = (formData.get("referenciaTabela") as string | null) || null;
      const referenciaId = (formData.get("referenciaId") as string | null) || null;

      const check = validarMimeENome(customName, file.type, file.size);
      if (!check.ok) return json(400, { error: check.error });

      const bytes = new Uint8Array(await file.arrayBuffer());
      const hashSha256 = await calcularSha256Hex(bytes);
      if (sha256Esperado && sha256Esperado !== hashSha256) {
        return json(422, { error: "Divergência de integridade SHA-256 no upload" });
      }

      // Idempotência opcional para retentativas sem duplicar arquivo com mesmo hash
      if (String(formData.get("deduplicar") || "") === "true") {
        const { data: existente } = await admin
          .from("arquivos_drive_metadados")
          .select("*")
          .eq("empresa_id", empresaId)
          .eq("modulo", modulo)
          .eq("hash_sha256", hashSha256)
          .eq("status", "ativo")
          .limit(1)
          .maybeSingle();
        if (existente) {
          return json(200, {
            success: true,
            deduplicado: true,
            id: existente.id,
            fileId: existente.drive_file_id,
            driveFileId: existente.drive_file_id,
            driveFolderId: existente.drive_folder_id,
            caminhoLogico: existente.caminho_logico,
            hashSha256: existente.hash_sha256,
            tamanhoBytes: existente.tamanho_bytes,
            mimeType: existente.mime_type,
            ref: `gdrive://${existente.drive_file_id}`,
            metadado: existente,
          });
        }
      }

      const segredos = await lerSegredos(admin);
      const driveToken = await tokenDeAcesso(segredos);
      const segmentos = montarSegmentosDrive(empresaId, modulo);
      const folderId = await garantirCaminho(driveToken, segmentos);

      const stamp = Date.now();
      const nomeArmazenado = `${stamp}_${customName}`;
      const caminhoLogico = montarCaminhoLogico(empresaId, modulo, nomeArmazenado);

      const driveFileId = await enviarArquivo(driveToken, folderId, nomeArmazenado, bytes, check.mime);

      const { data: meta, error: insErr } = await admin
        .from("arquivos_drive_metadados")
        .insert({
          empresa_id: empresaId,
          modulo,
          nome_original: customName,
          nome_armazenado: nomeArmazenado,
          mime_type: check.mime,
          tamanho_bytes: bytes.length,
          drive_file_id: driveFileId,
          drive_folder_id: folderId,
          caminho_logico: caminhoLogico,
          hash_sha256: hashSha256,
          usuario_upload: userId,
          status: "ativo",
          referencia_tabela: referenciaTabela,
          referencia_id: referenciaId,
        })
        .select("*")
        .single();

      if (insErr) {
        await alterarLixeiraDrive(driveToken, driveFileId, true).catch(() => {});
        throw new Error(`Erro ao gravar metadados: ${insErr.message}`);
      }

      return json(200, {
        success: true,
        id: meta.id,
        fileId: driveFileId,
        driveFileId,
        driveFolderId: folderId,
        caminhoLogico,
        hashSha256,
        tamanhoBytes: bytes.length,
        mimeType: check.mime,
        ref: `gdrive://${driveFileId}`,
        metadado: meta,
      });
    }

    // ── LISTAGEM PAGINADA / PESQUISA ──────────────────────────────────────
    if (action === "list") {
      const empresaId = await resolveTargetEmpresa(url.searchParams.get("empresaId") || bodyJson.empresaId);
      const modulo = url.searchParams.get("modulo") || bodyJson.modulo || null;
      const status = url.searchParams.get("status") || bodyJson.status || "ativo";
      const search = (url.searchParams.get("q") || bodyJson.q || "").trim();
      const page = Math.max(1, Number(url.searchParams.get("page") || bodyJson.page || 1));
      const pageSize = Math.max(1, Math.min(100, Number(url.searchParams.get("pageSize") || bodyJson.pageSize || 25)));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      let query = admin
        .from("arquivos_drive_metadados")
        .select("*", { count: "exact" })
        .eq("empresa_id", empresaId)
        .eq("status", status)
        .order("created_at", { ascending: false })
        .range(from, to);

      if (modulo) query = query.eq("modulo", normalizarModuloDrive(modulo));
      if (search) query = query.ilike("nome_original", `%${search}%`);

      const { data, count, error } = await query;
      if (error) throw error;

      return json(200, {
        success: true,
        files: data || [],
        total: count || 0,
        page,
        pageSize,
      });
    }

    // ── ESTATÍSTICAS DE CONSUMO POR EMPRESA ───────────────────────────────
    if (action === "stats") {
      const empresaId = await resolveTargetEmpresa(url.searchParams.get("empresaId") || bodyJson.empresaId);
      const { data, error } = await userClient.rpc("resumo_armazenamento_drive", { p_empresa_id: empresaId });
      if (error) throw error;
      return json(200, { success: true, resumo: data });
    }

    // ── AUXILIAR PARA RESOLVER E AUTORIZAR UM REGISTRO DE ARQUIVO ─────────
    const resolverArquivoAutorizado = async (idOrDriveId: string | null, statusPermitidos = ["ativo"]) => {
      if (!idOrDriveId) throw Object.assign(new Error("Identificador de arquivo obrigatório"), { status: 400 });
      const col = UUID_RE.test(idOrDriveId) ? "id" : "drive_file_id";
      const { data: meta } = await admin
        .from("arquivos_drive_metadados")
        .select("*")
        .eq(col, idOrDriveId)
        .in("status", statusPermitidos)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!meta) throw Object.assign(new Error("Arquivo não encontrado ou sem autorização"), { status: 404 });
      const ok = await autorizarUsuarioEmpresa(admin, userId, meta.empresa_id);
      if (!ok) throw Object.assign(new Error("Acesso negado a arquivo de outra empresa"), { status: 403 });
      return meta;
    };

    const registrarAuditoriaLeitura = async (acao: string, meta: { id: string; empresa_id: string; drive_file_id: string }) => {
      await admin.from("audit_log").insert({
        user_id: userId,
        user_email: authData.user.email?.toLowerCase() || null,
        action: acao,
        entity_type: "arquivos_drive_metadados",
        entity_id: meta.id,
        empresa_id: meta.empresa_id,
        new_data: { drive_file_id: meta.drive_file_id },
      }).catch(() => {});
    };

    // ── SIGN (URL TEMPORÁRIA HMAC) ───────────────────────────────────────
    if (action === "sign" || action === "url") {
      if (!signingSecret) return json(500, { error: "GDRIVE_PROXY_SIGNING_SECRET não configurado" });
      const targetId = String(bodyJson.id || bodyJson.fileId || url.searchParams.get("id") || "");
      const meta = await resolverArquivoAutorizado(targetId, ["ativo"]);
      const ttl = Math.max(30, Math.min(900, Number(bodyJson.ttlSeconds || 300)));
      const exp = Math.floor(Date.now() / 1000) + ttl;
      const sig = await gerarAssinaturaHmac(meta.drive_file_id, meta.empresa_id, exp, signingSecret);

      const signed = new URL(`${supabaseUrl}/functions/v1/gdrive-proxy/${encodeURIComponent(meta.nome_original)}`);
      signed.searchParams.set("id", meta.drive_file_id);
      signed.searchParams.set("emp", meta.empresa_id);
      signed.searchParams.set("exp", String(exp));
      signed.searchParams.set("sig", sig);
      signed.searchParams.set("raw", "1");

      await registrarAuditoriaLeitura("DRIVE_SIGN", meta);

      return json(200, {
        success: true,
        signedUrl: signed.toString(),
        exp,
        empresaId: meta.empresa_id,
        hashSha256: meta.hash_sha256,
        mimeType: meta.mime_type,
      });
    }

    // ── DOWNLOAD AUTENTICADO VIA BACKEND ──────────────────────────────────
    if (action === "download" || action === "view") {
      const targetId = String(url.searchParams.get("id") || bodyJson.id || bodyJson.fileId || "");
      const meta = await resolverArquivoAutorizado(targetId, ["ativo"]);
      const segredos = await lerSegredos(admin);
      const driveToken = await tokenDeAcesso(segredos);
      const rangeHeader = req.headers.get("range") || undefined;
      const { response: resp } = await fetchDriveComRetentativa(
        (tk) => baixarArquivoDrive(tk, meta.drive_file_id, rangeHeader),
        driveToken,
        segredos,
      );
      if (!resp.ok && resp.status !== 206) {
        return json(502, { error: `Falha ao obter arquivo do Drive (HTTP ${resp.status})` });
      }

      const inline = action === "view" || url.searchParams.get("inline") === "1";
      await registrarAuditoriaLeitura(inline ? "DRIVE_VIEW" : "DRIVE_DOWNLOAD", meta);
      const headers = new Headers(corsHeaders);
      headers.set("Content-Type", meta.mime_type || resp.headers.get("content-type") || "application/octet-stream");
      headers.set("Cache-Control", "private, no-store");
      headers.set(
        "Content-Disposition",
        `${inline ? "inline" : "attachment"}; filename="${sanitizarNomeArquivo(meta.nome_original)}"`,
      );
      headers.set("X-Content-SHA256", meta.hash_sha256);
      return new Response(resp.body, { status: resp.status, headers });
    }

    // ── ATUALIZAR METADADOS ───────────────────────────────────────────────
    if (action === "update" && req.method === "POST") {
      const targetId = String(bodyJson.id || bodyJson.fileId || "");
      const meta = await resolverArquivoAutorizado(targetId, ["ativo", "excluido"]);
      const patch: Record<string, unknown> = {};
      if (typeof bodyJson.nomeOriginal === "string" && bodyJson.nomeOriginal.trim()) {
        patch.nome_original = sanitizarNomeArquivo(bodyJson.nomeOriginal);
      }
      if (typeof bodyJson.modulo === "string" && bodyJson.modulo.trim()) {
        patch.modulo = normalizarModuloDrive(bodyJson.modulo);
      }
      if (Object.keys(patch).length === 0) {
        return json(400, { error: "Nenhum campo válido informado para atualização" });
      }
      const { data: updated, error } = await admin
        .from("arquivos_drive_metadados")
        .update(patch)
        .eq("id", meta.id)
        .select("*")
        .single();
      if (error) throw error;
      return json(200, { success: true, metadado: updated });
    }

    // ── EXCLUSÃO CONTROLADA (SOFT DELETE / PURGE) ─────────────────────────
    if (action === "delete" && req.method === "POST") {
      const targetId = String(bodyJson.id || bodyJson.fileId || "");
      const permanent = bodyJson.permanent === true;
      const meta = await resolverArquivoAutorizado(targetId, permanent ? ["ativo", "excluido"] : ["ativo"]);

      const segredos = await lerSegredos(admin);
      const driveToken = await tokenDeAcesso(segredos);

      if (permanent) {
        const { data: isSa } = await admin.rpc("is_super_admin", { _user_id: userId });
        if (isSa !== true) return json(403, { error: "Exclusão permanente restrita ao Super Administrador" });
        const aal = await exigirAal2Obrigatorio(admin, userId, token);
        if (!aal.ok) return json(aal.status, { error: aal.error });

        await apagar(driveToken, meta.drive_file_id);
        await admin.from("arquivos_drive_metadados").delete().eq("id", meta.id);
        return json(200, { success: true, deleted: true, permanent: true });
      }

      await alterarLixeiraDrive(driveToken, meta.drive_file_id, true);
      await admin.from("arquivos_drive_metadados").update({ status: "excluido" }).eq("id", meta.id);
      return json(200, { success: true, deleted: true, permanent: false });
    }

    // ── RECUPERAÇÃO DE ARQUIVO DA LIXEIRA ─────────────────────────────────
    if (action === "restore" && req.method === "POST") {
      const targetId = String(bodyJson.id || bodyJson.fileId || "");
      const meta = await resolverArquivoAutorizado(targetId, ["excluido"]);
      const segredos = await lerSegredos(admin);
      const driveToken = await tokenDeAcesso(segredos);

      const remoteMeta = await obterMetadadosDrive(driveToken, meta.drive_file_id);
      if (!remoteMeta) return json(404, { error: "Arquivo não existe mais no Google Drive" });

      await alterarLixeiraDrive(driveToken, meta.drive_file_id, false);
      const { data: restored, error } = await admin
        .from("arquivos_drive_metadados")
        .update({ status: "ativo" })
        .eq("id", meta.id)
        .select("*")
        .single();
      if (error) throw error;
      return json(200, { success: true, restored: true, metadado: restored });
    }

    return json(400, {
      error: "Ação inválida. Use: upload, list, stats, sign, download, view, update, delete ou restore",
    });
  } catch (err: any) {
    const status = typeof err?.status === "number" ? err.status : 500;
    const msg = err instanceof Error ? err.message : "Erro interno no serviço de armazenamento";
    console.error("[gdrive-storage] erro:", msg);
    return json(status, { error: msg });
  }
});
