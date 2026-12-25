// ============================================================================
// Storage seguro para PDFs/XMLs de SST.
// - Default: Supabase Storage privado (bucket sst-documentos) — homologação.
// - Alternativo: Google Drive BYOK (mantido como provider opcional).
// Banco recebe apenas: hash SHA-256, bucket, path, tamanho, versão.
// XML/PDF binário nunca trafega via audit log nem é gravado em tabelas.
// ============================================================================
import { supabase } from "@/integrations/supabase/client";
import {
  enviarArquivoDrive,
  extrairDriveFileIdDeRef,
  isGDriveRef,
  obterUrlTemporariaDrive,
} from "@/lib/armazenamentoDrive";

export type StorageProvider = "google_drive" | "google_drive_byok" | "supabase_storage";

export const SST_BUCKET = "sst-documentos";
export const SUPABASE_STORAGE_REF_PREFIX = "sb://";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(d))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Sanitiza nome de arquivo para Supabase Storage.
 * Remove acentos, colchetes, barras e caracteres especiais.
 * Mantém apenas [A-Za-z0-9_.-]. Preserva extensão.
 */
export function sanitizeStorageFileName(name: string, maxLen = 180): string {
  if (!name) return "arquivo";
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot + 1) : "";
  const clean = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\[\]\(\)\{\}]/g, "")
      .replace(/[\/\\]/g, "_")
      .replace(/\s+/g, "_")
      .replace(/[^A-Za-z0-9_.-]/g, "")
      .replace(/_+/g, "_")
      .replace(/^[._-]+|[._-]+$/g, "");
  let safeBase = clean(base) || "arquivo";
  const safeExt = clean(ext).toLowerCase();
  if (safeBase.length > maxLen) safeBase = safeBase.slice(0, maxLen);
  return safeExt ? `${safeBase}.${safeExt}` : safeBase;
}

/** Resolve o provider configurado para a empresa. Default: google_drive. */
export async function getEmpresaStorageProvider(
  empresa_id: string,
): Promise<StorageProvider> {
  try {
    const { data } = await (supabase.from as any)("empresa_config")
      .select("storage_provider")
      .eq("id", empresa_id)
      .maybeSingle();
    const p = (data?.storage_provider as string) || "google_drive";
    if (p === "supabase_storage") return "supabase_storage";
    if (p === "google_drive_byok") return "google_drive_byok";
    return "google_drive";
  } catch {
    return "google_drive";
  }
}

export interface UploadDocumentoParams {
  empresa_id: string;
  /** "pdf" ou "xml" */
  kind: "pdf" | "xml";
  /** ex.: "pgr", "cat", "ltcat", "ppp", "s2210", "s2240" */
  modulo: string;
  /** id do documento/evento — base do diretório */
  documento_id: string;
  /** versão do documento (PDFs). XMLs podem omitir. */
  versao?: number;
  /** Nome de arquivo final. */
  fileName: string;
  /** Conteúdo. */
  blob: Blob;
  /** Forçar provider. Default: lê empresa_config. */
  provider?: StorageProvider;
  /** Pasta Drive legada — usada apenas se provider=google_drive_byok. */
  driveFolderFallback?: string;
}

export interface UploadDocumentoResult {
  provider: StorageProvider;
  bucket: string | null;
  path: string | null;
  /** Referência a ser passada ao RPC `_drive_file_id`. Sentinel `sb://...`
   *  para Supabase Storage ou o `fileId` real do Drive. */
  ref: string;
  /** Link visualizável (Drive) ou null (Supabase — usar getSignedUrlSeguro). */
  viewLink: string | null;
  hash: string;
  size: number;
}

export function parseSupabaseStorageRef(ref?: string | null): {
  bucket: string;
  path: string;
} | null {
  if (!ref?.startsWith(SUPABASE_STORAGE_REF_PREFIX)) return null;
  const rest = ref.slice(SUPABASE_STORAGE_REF_PREFIX.length);
  const slash = rest.indexOf("/");
  if (slash <= 0 || slash === rest.length - 1) return null;
  return { bucket: rest.slice(0, slash), path: rest.slice(slash + 1) };
}

/** Faz upload do PDF/XML no provider correto e devolve a referência canônica. */
export async function uploadDocumentoSeguro(
  p: UploadDocumentoParams,
): Promise<UploadDocumentoResult> {
  if (!p.empresa_id || !UUID_RE.test(p.empresa_id)) {
    throw new Error("empresa_id inválido para storage seguro");
  }
  if (!p.documento_id) throw new Error("documento_id é obrigatório");

  const buf = await p.blob.arrayBuffer();
  const hash = await sha256Hex(buf);
  const size = p.blob.size;

  const provider =
    p.provider ?? (await getEmpresaStorageProvider(p.empresa_id));

  // ---------------------- Google Drive (principal) ------------------------
  if (provider === "google_drive" || provider === "google_drive_byok") {
    try {
      const mimeType = p.kind === "pdf" ? "application/pdf" : "application/xml";
      const file =
        p.blob instanceof File
          ? p.blob
          : new File([p.blob], sanitizeStorageFileName(p.fileName), { type: mimeType });
      const res = await enviarArquivoDrive({
        file,
        fileName: sanitizeStorageFileName(p.fileName),
        empresaId: p.empresa_id,
        modulo: p.kind === "pdf" ? "RELATORIOS_PDF" : "DOCUMENTOS",
        referenciaTabela: p.modulo,
        referenciaId: p.documento_id,
      });
      return {
        provider: "google_drive",
        bucket: null,
        path: res.caminhoLogico,
        ref: res.ref,
        viewLink: null,
        hash: res.hashSha256 || hash,
        size: res.tamanhoBytes || size,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? "");
      // Contingência apenas se o Vault do Drive ainda não tiver sido conectado ou função não publicada
      if (!/conectado no Vault|Failed to send a request|404|Not Found/i.test(msg)) {
        throw err;
      }
      console.warn("[secureStorage] Drive indisponível na transição; usando Supabase Storage:", msg);
    }
  }

  // ---------------------- Supabase Storage (fallback/legado) --------------
  if (true) {
    const versaoSeg =
      typeof p.versao === "number" && p.versao > 0 ? `v${p.versao}/` : "";
    const safeName = sanitizeStorageFileName(p.fileName);
    const path = `${p.empresa_id}/${p.kind}/${p.modulo}/${p.documento_id}/${versaoSeg}${safeName}`;

    if (!path.startsWith(`${p.empresa_id}/`)) {
      throw new Error("Path fora do tenant — abortado");
    }

    let uploadResult = await supabase.storage
      .from(SST_BUCKET)
      .upload(path, p.blob, {
        upsert: true,
        contentType:
          p.kind === "pdf" ? "application/pdf" : "application/xml",
      });

    if (uploadResult.error && /bucket not found/i.test(uploadResult.error.message)) {
      // Tenta criar o bucket automaticamente caso o usuário atual tenha permissão
      try {
        const { error: cErr } = await supabase.storage.createBucket(SST_BUCKET, {
          public: false,
          fileSizeLimit: 52428800,
          allowedMimeTypes: ["application/pdf", "application/xml", "text/xml"],
        });
        if (!cErr) {
          uploadResult = await supabase.storage
            .from(SST_BUCKET)
            .upload(path, p.blob, {
              upsert: true,
              contentType:
                p.kind === "pdf" ? "application/pdf" : "application/xml",
            });
        }
      } catch {
        // Falha silenciosa na auto-criação; mensagem amigável abaixo
      }
    }

    if (uploadResult.error) {
      const msg = uploadResult.error.message;
      if (/bucket not found/i.test(msg)) {
        throw new Error(
          `O bucket de armazenamento seguro (${SST_BUCKET}) ainda não foi criado no Supabase. Execute o script APLICAR_BUCKET_SST_DOCUMENTOS.sql no SQL Editor do Supabase.`
        );
      }
      throw new Error(`Falha no upload Supabase Storage: ${msg}`);
    }
    return {
      provider: "supabase_storage",
      bucket: SST_BUCKET,
      path,
      ref: `sb://${SST_BUCKET}/${path}`,
      viewLink: null,
      hash,
      size,
    };
  }

  throw new Error("Nenhum provedor de armazenamento disponível");
}

/** Gera signed URL temporária para Supabase Storage (TTL curto, validado server-side). */
export async function getSignedUrlSeguro(opts: {
  bucket?: string;
  path: string;
  ttl?: number; // segundos, 10..300
  download?: boolean;
}): Promise<string> {
  const bucket = opts.bucket || SST_BUCKET;
  const ttl = Math.min(Math.max(opts.ttl ?? 120, 10), 300);
  const { data, error } = await supabase.functions.invoke("signed-url", {
    body: { bucket, path: opts.path, ttl, download: !!opts.download },
  });
  if (error) {
    const msg =
      (data as any)?.error || error.message || "Falha ao gerar signed URL";
    throw new Error(msg);
  }
  const url = (data as any)?.url;
  if (!url) throw new Error("Signed URL ausente na resposta");
  return url as string;
}

/** Helper: para uma referência canônica devolvida pelo upload, abre a URL adequada. */
export async function resolveDocumentoUrl(opts: {
  provider: StorageProvider;
  bucket?: string | null;
  path?: string | null;
  driveFileId?: string | null;
  driveViewLink?: string | null;
  ttl?: number;
  download?: boolean;
}): Promise<string> {
  const storageRef = parseSupabaseStorageRef(opts.driveFileId);
  const driveIdFromRef = extrairDriveFileIdDeRef(opts.driveFileId);
  const hasStorageRef = Boolean(opts.driveFileId?.startsWith(SUPABASE_STORAGE_REF_PREFIX));
  const isDriveRef = Boolean(driveIdFromRef) || (Boolean(opts.driveFileId) && !storageRef && !opts.bucket);

  if (isDriveRef) {
    const id = driveIdFromRef || opts.driveFileId!;
    const { signedUrl } = await obterUrlTemporariaDrive(id, opts.ttl ?? 300);
    return signedUrl;
  }

  const isSupabaseStorage =
    opts.provider === "supabase_storage" || Boolean(opts.path) || hasStorageRef;

  if (isSupabaseStorage) {
    const path = opts.path || storageRef?.path;
    if (!path) throw new Error("Path ausente para Supabase Storage");
    return getSignedUrlSeguro({
      bucket: opts.bucket || storageRef?.bucket || SST_BUCKET,
      path,
      ttl: opts.ttl,
      download: opts.download,
    });
  }
  if (opts.driveViewLink) return opts.driveViewLink;
  throw new Error("Referência de documento ausente");
}

export async function openDocumentoSeguro(opts: {
  provider?: StorageProvider | string | null;
  bucket?: string | null;
  path?: string | null;
  driveFileId?: string | null;
  driveViewLink?: string | null;
  ttl?: number;
  download?: boolean;
}): Promise<string> {
  const storageRef = parseSupabaseStorageRef(opts.driveFileId);
  const hasStorageRef = Boolean(opts.driveFileId?.startsWith(SUPABASE_STORAGE_REF_PREFIX));
  const provider: StorageProvider =
    isGDriveRef(opts.driveFileId)
      ? "google_drive"
      : opts.provider === "supabase_storage" || (opts.path && !isGDriveRef(opts.path)) || hasStorageRef
      ? "supabase_storage"
      : "google_drive";

  const url = await resolveDocumentoUrl({
    provider,
    bucket: opts.bucket || storageRef?.bucket || null,
    path: opts.path || storageRef?.path || null,
    driveFileId: opts.driveFileId,
    driveViewLink: opts.driveViewLink,
    ttl: opts.ttl ?? 300,
    download: opts.download,
  });
  window.open(url, "_blank", "noopener,noreferrer");
  return url;
}
