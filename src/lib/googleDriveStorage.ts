/**
 * Compatibilidade para uploads diretos ao Google Drive.
 *
 * Delegado integralmente à camada única `armazenamentoDrive.ts` (Edge Function
 * autenticada `gdrive-storage` usando Vault), sem expor `accessToken` OAuth
 * no navegador e sem gerar permissões públicas (`anyone`).
 */
import {
  baixarArquivoDrive,
  enviarArquivoDrive,
  excluirArquivoDrive,
  extrairDriveFileIdDeRef,
  listarArquivosDrive,
  obterUrlTemporariaDrive,
} from "@/lib/armazenamentoDrive";

export interface DriveUploadResult {
  fileId: string;
  publicUrl: string;
  webViewLink: string;
}

export async function uploadToDrive(
  file: File | Blob,
  folder: string,
  fileName?: string,
  _options?: { makePublic?: boolean },
): Promise<DriveUploadResult> {
  const res = await enviarArquivoDrive({
    file,
    fileName,
    modulo: folder,
  });
  return {
    fileId: res.driveFileId,
    publicUrl: res.ref,
    webViewLink: res.ref,
  };
}

export async function deleteFromDrive(fileId: string): Promise<void> {
  const id = extrairDriveFileIdDeRef(fileId) || fileId;
  await excluirArquivoDrive(id, false);
}

export async function listDriveFiles(folder: string) {
  const res = await listarArquivosDrive({ modulo: folder, page: 1, pageSize: 50 });
  return res.files.map((f) => ({
    id: f.drive_file_id,
    name: f.nome_original,
    createdTime: f.created_at,
    size: String(f.tamanho_bytes),
    webViewLink: `gdrive://${f.drive_file_id}`,
  }));
}

export async function downloadFileFromDrive(fileId: string, _folder: string): Promise<Blob> {
  const id = extrairDriveFileIdDeRef(fileId) || fileId;
  return await baixarArquivoDrive(id);
}

/**
 * Resolve uma URL temporária assinada via HMAC no backend para arquivo no Drive.
 */
export async function getDriveSignedUrl(fileId: string, ttlSeconds = 300): Promise<string> {
  const id = extrairDriveFileIdDeRef(fileId) || fileId;
  const { signedUrl } = await obterUrlTemporariaDrive(id, ttlSeconds);
  return signedUrl;
}

export function getDrivePublicUrl(fileId: string): string {
  const id = extrairDriveFileIdDeRef(fileId) || fileId;
  return `gdrive://${id}`;
}

export function getDriveDownloadUrl(fileId: string): string {
  const id = extrairDriveFileIdDeRef(fileId) || fileId;
  return `gdrive://${id}`;
}
