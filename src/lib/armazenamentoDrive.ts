/**
 * Camada única de armazenamento principal no Google Drive.
 *
 * Toda operação passa pelo backend autorizado (`gdrive-storage` / `gdrive-proxy`),
 * sem expor tokens OAuth ou credenciais do Google no navegador e sem gerar
 * links públicos (`anyone`).
 */
import { supabase } from "@/integrations/supabase/client";

export const GDRIVE_REF_PREFIX = "gdrive://";
export const MAX_ARQUIVO_BYTES = 50 * 1024 * 1024; // 50 MB

export type ModuloDrive =
  | "DOCUMENTOS"
  | "ENTREGAS_EPI"
  | "INSPECOES"
  | "ASO"
  | "TREINAMENTOS"
  | "RELATORIOS_PDF"
  | "FOTOS"
  | "BACKUPS"
  | "DOCUMENTOS_GERAIS";

const EXTENSOES_BLOQUEADAS = new Set([
  "exe", "bat", "cmd", "sh", "ps1", "msi", "dll", "js", "mjs", "html", "htm", "svg",
]);

const MIMES_PERMITIDOS = new Set([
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

export interface ArquivoDriveMetadado {
  id: string;
  empresa_id: string;
  modulo: ModuloDrive;
  nome_original: string;
  nome_armazenado: string;
  mime_type: string;
  tamanho_bytes: number;
  drive_file_id: string;
  drive_folder_id: string | null;
  caminho_logico: string;
  hash_sha256: string;
  status: "ativo" | "excluido" | "migrando" | "quarentena";
  created_at: string;
  updated_at: string;
}

export interface ResultadoUploadDrive {
  id: string;
  driveFileId: string;
  driveFolderId: string;
  caminhoLogico: string;
  hashSha256: string;
  tamanhoBytes: number;
  mimeType: string;
  ref: string;
  metadado: ArquivoDriveMetadado;
}

export function isGDriveRef(valor?: string | null): boolean {
  return typeof valor === "string" && valor.startsWith(GDRIVE_REF_PREFIX);
}

export function extrairDriveFileIdDeRef(valor?: string | null): string | null {
  if (!valor) return null;
  if (valor.startsWith(GDRIVE_REF_PREFIX)) {
    const id = valor.slice(GDRIVE_REF_PREFIX.length).trim();
    return id || null;
  }
  return null;
}

export function validarArquivoUpload(
  file: Blob,
  fileName: string,
  maxBytes = MAX_ARQUIVO_BYTES,
): { ok: true; mimeType: string } | { ok: false; erro: string } {
  if (!file || file.size <= 0) {
    return { ok: false, erro: "Arquivo vazio não pode ser enviado." };
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      erro: `Arquivo excede o limite máximo permitido (${Math.round(maxBytes / (1024 * 1024))} MB).`,
    };
  }
  const ext = (fileName.split(".").pop() || "").toLowerCase();
  if (EXTENSOES_BLOQUEADAS.has(ext)) {
    return { ok: false, erro: `Formato de arquivo não permitido por segurança (.${ext}).` };
  }
  const mime = (file.type || "application/octet-stream").split(";")[0].trim().toLowerCase();
  if (!mime.startsWith("image/") && !MIMES_PERMITIDOS.has(mime)) {
    return { ok: false, erro: `Tipo de arquivo não permitido (${mime}).` };
  }
  return { ok: true, mimeType: mime };
}

function lerBlobComoArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error("Falha ao ler arquivo"));
    reader.readAsArrayBuffer(blob);
  });
}

export async function calcularSha256Hex(blob: Blob): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const buf = await lerBlobComoArrayBuffer(blob);
    // Cópia para Uint8Array no realm atual evita rejeição cross-realm do SubtleCrypto
    const bytes = Uint8Array.from(new Uint8Array(buf));
    const digest = await subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

export async function enviarArquivoDrive(params: {
  file: File | Blob;
  fileName?: string;
  empresaId?: string;
  modulo: ModuloDrive | string;
  referenciaTabela?: string;
  referenciaId?: string;
  maxBytes?: number;
  deduplicar?: boolean;
}): Promise<ResultadoUploadDrive> {
  const nome = params.fileName || (params.file instanceof File ? params.file.name : `arquivo_${Date.now()}.bin`);
  const validacao = validarArquivoUpload(params.file, nome, params.maxBytes);
  if (validacao.ok === false) {
    throw new Error(validacao.erro);
  }

  const sha256 = await calcularSha256Hex(params.file);
  const arquivo =
    params.file instanceof File
      ? params.file
      : new File([params.file], nome, { type: validacao.mimeType });

  const form = new FormData();
  form.append("action", "upload");
  form.append("file", arquivo);
  form.append("fileName", nome);
  form.append("modulo", String(params.modulo));
  if (params.empresaId) form.append("empresaId", params.empresaId);
  if (sha256) form.append("sha256", sha256);
  if (params.referenciaTabela) form.append("referenciaTabela", params.referenciaTabela);
  if (params.referenciaId) form.append("referenciaId", params.referenciaId);
  if (params.deduplicar) form.append("deduplicar", "true");

  const { data, error } = await supabase.functions.invoke("gdrive-storage", { body: form });
  if (error) {
    const msg = (data as any)?.error || error.message || "Falha ao enviar arquivo para o Google Drive.";
    throw new Error(msg);
  }
  if ((data as any)?.error) throw new Error((data as any).error);
  return data as ResultadoUploadDrive;
}

async function comRetentativa<T>(fn: () => Promise<T>, tentativas = 3): Promise<T> {
  let ultimoErro: unknown;
  for (let i = 0; i < tentativas; i++) {
    try {
      return await fn();
    } catch (err) {
      ultimoErro = err;
      const msg = err instanceof Error ? err.message : String(err ?? "");
      const transit = /network|fetch|timeout|429|502|503|504/i.test(msg);
      if (!transit || i + 1 >= tentativas) throw err;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw ultimoErro;
}

export async function obterUrlTemporariaDrive(
  idOrDriveFileId: string,
  ttlSeconds = 300,
): Promise<{ signedUrl: string; exp: number; hashSha256?: string; mimeType?: string }> {
  const cleanId = extrairDriveFileIdDeRef(idOrDriveFileId) || idOrDriveFileId;
  return await comRetentativa(async () => {
    const { data, error } = await supabase.functions.invoke("gdrive-storage", {
      body: { action: "sign", id: cleanId, ttlSeconds },
    });
    if (error || !(data as any)?.signedUrl) {
      throw new Error((data as any)?.error || error?.message || "Falha ao gerar URL temporária do Drive.");
    }
    return data as { signedUrl: string; exp: number; hashSha256?: string; mimeType?: string };
  });
}

export async function baixarArquivoDrive(
  idOrDriveFileId: string,
  validarSha256?: string | null,
): Promise<Blob> {
  const { signedUrl, hashSha256, mimeType } = await obterUrlTemporariaDrive(idOrDriveFileId, 180);
  const res = await comRetentativa(async () => {
    const r = await fetch(signedUrl);
    if (!r.ok && (r.status === 429 || r.status >= 502)) {
      throw new Error(`HTTP ${r.status}`);
    }
    return r;
  });
  if (!res.ok) throw new Error(`Falha ao baixar arquivo (HTTP ${res.status}).`);
  const rawBuffer = await res.arrayBuffer();
  const bytes = Uint8Array.from(new Uint8Array(rawBuffer));
  const contentType = mimeType || res.headers.get("content-type") || "application/octet-stream";

  const hashEsperado = validarSha256 || hashSha256;
  if (hashEsperado) {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      throw new Error("Falha na verificação de integridade SHA-256 do arquivo baixado.");
    }
    const digest = await subtle.digest("SHA-256", bytes);
    const hashAtual = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    if (hashAtual !== hashEsperado.toLowerCase()) {
      throw new Error("Falha na verificação de integridade SHA-256 do arquivo baixado.");
    }
  }
  return new Blob([bytes], { type: contentType });
}

export async function listarArquivosDrive(params: {
  empresaId?: string;
  modulo?: ModuloDrive | string;
  status?: "ativo" | "excluido";
  q?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ files: ArquivoDriveMetadado[]; total: number; page: number; pageSize: number }> {
  const { data, error } = await supabase.functions.invoke("gdrive-storage", {
    body: { action: "list", ...params },
  });
  if (error || (data as any)?.error) {
    throw new Error((data as any)?.error || error?.message || "Falha ao listar arquivos.");
  }
  return data as { files: ArquivoDriveMetadado[]; total: number; page: number; pageSize: number };
}

export async function atualizarMetadadosDrive(params: {
  id: string;
  nomeOriginal?: string;
  modulo?: ModuloDrive | string;
}): Promise<ArquivoDriveMetadado> {
  const { data, error } = await supabase.functions.invoke("gdrive-storage", {
    body: { action: "update", ...params },
  });
  if (error || !(data as any)?.metadado) {
    throw new Error((data as any)?.error || error?.message || "Falha ao atualizar metadados.");
  }
  return (data as any).metadado as ArquivoDriveMetadado;
}

export async function excluirArquivoDrive(idOrDriveFileId: string, permanent = false): Promise<void> {
  const cleanId = extrairDriveFileIdDeRef(idOrDriveFileId) || idOrDriveFileId;
  const { data, error } = await supabase.functions.invoke("gdrive-storage", {
    body: { action: "delete", id: cleanId, permanent },
  });
  if (error || (data as any)?.error) {
    throw new Error((data as any)?.error || error?.message || "Falha ao excluir arquivo.");
  }
}

export async function restaurarArquivoDrive(idOrDriveFileId: string): Promise<ArquivoDriveMetadado> {
  const cleanId = extrairDriveFileIdDeRef(idOrDriveFileId) || idOrDriveFileId;
  const { data, error } = await supabase.functions.invoke("gdrive-storage", {
    body: { action: "restore", id: cleanId },
  });
  if (error || !(data as any)?.metadado) {
    throw new Error((data as any)?.error || error?.message || "Falha ao restaurar arquivo.");
  }
  return (data as any).metadado as ArquivoDriveMetadado;
}

export async function obterResumoConsumoDrive(empresaId?: string) {
  const { data, error } = await supabase.functions.invoke("gdrive-storage", {
    body: { action: "stats", empresaId },
  });
  if (error || (data as any)?.error) {
    throw new Error((data as any)?.error || error?.message || "Falha ao consultar consumo do Drive.");
  }
  return (data as any).resumo;
}
