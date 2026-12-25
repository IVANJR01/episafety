/**
 * Migração controlada Supabase Storage -> Google Drive.
 *
 * Reutiliza exclusivamente o OAuth do Vault (`lerSegredos` + `tokenDeAcesso`),
 * exige Super Administrador em nível AAL2, inventaria todos os buckets,
 * copia arquivos com conferência SHA-256 em `arquivos_drive_metadados` e
 * NUNCA remove objetos antigos automaticamente sem confirmação explícita
 * pós-validação (`action = "purge_migrated"`).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

import { resolveCors } from "../_shared/cors.ts";
import { exigirAal2Obrigatorio } from "../_shared/aal2.ts";
import {
  baixarArquivoDrive,
  calcularSha256Hex,
  enviarArquivo,
  fetchDriveComRetentativa,
  garantirCaminho,
  lerSegredos,
  montarCaminhoLogico,
  montarSegmentosDrive,
  obterMetadadosDrive,
  tokenDeAcesso,
  type ModuloDrive,
} from "../_shared/googleDrive.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BUCKETS_GERENCIADOS = [
  "sst-documentos",
  "documentos-internos",
  "inspecoes-fotos",
  "solicitacoes-materiais-imagens",
  "assinaturas-entregas",
  "conformidades",
  "documentos-treinamento",
  "empresa-assets",
  "fotos-reconhecimento",
  "company-logos",
] as const;

interface StorageEntry {
  bucket: string;
  path: string;
  sizeBytes: number;
  mimeType: string;
}

function mapBucketModulo(bucket: string): ModuloDrive {
  switch (bucket) {
    case "sst-documentos":
      return "RELATORIOS_PDF";
    case "documentos-internos":
    case "documentos-treinamento":
      return "DOCUMENTOS";
    case "inspecoes-fotos":
    case "conformidades":
      return "INSPECOES";
    case "assinaturas-entregas":
    case "fotos-reconhecimento":
      return "ENTREGAS_EPI";
    case "empresa-assets":
    case "company-logos":
    case "solicitacoes-materiais-imagens":
      return "FOTOS";
    default:
      return "DOCUMENTOS_GERAIS";
  }
}

function guessMimeType(fileName: string, metadataMime?: string): string {
  if (metadataMime && metadataMime !== "application/octet-stream") return metadataMime;
  const ext = fileName.split(".").pop()?.toLowerCase();
  const mimeMap: Record<string, string> = {
    pdf: "application/pdf",
    xml: "application/xml",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    mp4: "video/mp4",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  };
  return mimeMap[ext || ""] || "application/octet-stream";
}

function extrairEmpresaDoPath(filePath: string, fallbackEmpresaId: string): { empresaId: string; orfao: boolean } {
  const first = (filePath.split("/")[0] || "").trim();
  if (UUID_RE.test(first)) return { empresaId: first, orfao: false };
  return { empresaId: fallbackEmpresaId, orfao: true };
}

async function listAllFiles(client: any, bucket: string, prefix: string): Promise<StorageEntry[]> {
  const results: StorageEntry[] = [];
  let offset = 0;
  const pageSize = 500;

  while (true) {
    const { data, error } = await client.storage.from(bucket).list(prefix, {
      limit: pageSize,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error || !data || data.length === 0) break;

    for (const item of data) {
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id) {
        const sizeBytes = Number(item.metadata?.size || 0);
        const mime = guessMimeType(item.name, item.metadata?.mimetype);
        results.push({ bucket, path: fullPath, sizeBytes, mimeType: mime });
      } else {
        const sub = await listAllFiles(client, bucket, fullPath);
        results.push(...sub);
      }
    }
    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return results;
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

  try {
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token || token === anonKey) return json(401, { error: "Autenticação obrigatória" });

    const userClient = createClient(SUPABASE_URL, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData?.user) return json(401, { error: "Sessão inválida" });

    const admin = createClient(SUPABASE_URL, serviceKey, { auth: { persistSession: false } });
    const { data: isSa } = await admin.rpc("is_super_admin", { _user_id: authData.user.id });
    if (isSa !== true) {
      return json(403, { error: "Operação restrita ao Super Administrador" });
    }

    const aal = await exigirAal2Obrigatorio(admin, authData.user.id, token);
    if (!aal.ok) return json(aal.status, { error: aal.error });

    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const action = req.headers.get("x-action") || body?.action || "inventory";

    // ── 1. VALIDATE CONNECTION ────────────────────────────────────────────
    if (action === "validate") {
      const segredos = await lerSegredos(admin);
      const driveToken = await tokenDeAcesso(segredos);
      const aboutRes = await fetch(
        "https://www.googleapis.com/drive/v3/about?fields=storageQuota,user",
        { headers: { Authorization: `Bearer ${driveToken}` } },
      );
      const aboutData = await aboutRes.json();
      return json(200, {
        success: true,
        connected: true,
        storageQuota: aboutData.storageQuota || null,
      });
    }

    // Empresa fallback apenas para arquivos sem prefixo UUID no path
    const { data: prof } = await admin.from("profiles").select("empresa_id").eq("user_id", authData.user.id).maybeSingle();
    const { data: firstEmp } = prof?.empresa_id
      ? { data: { id: prof.empresa_id } }
      : await admin.from("empresa_config").select("id").limit(1).maybeSingle();
    const fallbackEmpresaId = firstEmp?.id || "";

    const targetBuckets: string[] = Array.isArray(body?.buckets) && body.buckets.length > 0
      ? body.buckets.filter((b: unknown) => typeof b === "string" && (BUCKETS_GERENCIADOS as readonly string[]).includes(b))
      : [...BUCKETS_GERENCIADOS];

    // ── 2. INVENTORY (SOMENTE LEITURA) ────────────────────────────────────
    if (action === "inventory") {
      const porBucket: Record<string, { arquivos: number; bytes: number; jaMigrados: number; orfaos: number }> = {};
      let totalArquivos = 0;
      let totalBytes = 0;
      let totalJaMigrados = 0;

      const { data: jaMigradosRows } = await admin
        .from("arquivos_drive_metadados")
        .select("origem_bucket, origem_path, hash_sha256")
        .not("origem_bucket", "is", null);

      const migradosSet = new Set(
        (jaMigradosRows || []).map((r: any) => `${r.origem_bucket}:${r.origem_path}`),
      );
      const assinaturasPorTamNome = new Map<string, number>();

      for (const bucket of targetBuckets) {
        const entries = await listAllFiles(admin, bucket, "");
        let bucketBytes = 0;
        let bucketMigrados = 0;
        let bucketOrfaos = 0;

        for (const e of entries) {
          bucketBytes += e.sizeBytes;
          if (migradosSet.has(`${bucket}:${e.path}`)) bucketMigrados++;
          const { orfao } = extrairEmpresaDoPath(e.path, fallbackEmpresaId);
          if (orfao) bucketOrfaos++;
          const chaveDup = `${e.sizeBytes}:${e.path.split("/").pop()}`;
          assinaturasPorTamNome.set(chaveDup, (assinaturasPorTamNome.get(chaveDup) || 0) + 1);
        }

        porBucket[bucket] = {
          arquivos: entries.length,
          bytes: bucketBytes,
          jaMigrados: bucketMigrados,
          orfaos: bucketOrfaos,
        };
        totalArquivos += entries.length;
        totalBytes += bucketBytes;
        totalJaMigrados += bucketMigrados;
      }

      const possiveisDuplicados = Array.from(assinaturasPorTamNome.values()).filter((n) => n > 1).length;

      return json(200, {
        success: true,
        totalArquivos,
        totalBytes,
        totalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
        totalJaMigrados,
        possiveisDuplicados,
        porBucket,
      });
    }

    // ── 3. MIGRATE (CÓPIA NÃO-DESTRUTIVA COM SHA-256) ─────────────────────
    if (action === "migrate") {
      if (!fallbackEmpresaId) return json(400, { error: "Nenhuma empresa cadastrada para vincular objetos sem prefixo" });
      const limit = Math.max(1, Math.min(200, Number(body?.limit || 50)));
      const dryRun = body?.dryRun === true;

      const segredos = await lerSegredos(admin);
      const driveToken = dryRun ? "" : await tokenDeAcesso(segredos);

      const results: Array<{ bucket: string; path: string; driveFileId?: string; sha256?: string; status: string }> = [];
      let totalMigrated = 0;
      let totalBytes = 0;
      const errors: string[] = [];

      for (const bucket of targetBuckets) {
        if (totalMigrated >= limit) break;
        const entries = await listAllFiles(admin, bucket, "");

        for (const e of entries) {
          if (totalMigrated >= limit) break;

          const { data: existente } = await admin
            .from("arquivos_drive_metadados")
            .select("id, drive_file_id, hash_sha256")
            .eq("origem_bucket", bucket)
            .eq("origem_path", e.path)
            .maybeSingle();

          if (existente) {
            results.push({ bucket, path: e.path, driveFileId: existente.drive_file_id, sha256: existente.hash_sha256, status: "ja_migrado" });
            continue;
          }

          if (dryRun) {
            results.push({ bucket, path: e.path, status: "pendente_dry_run" });
            totalMigrated++;
            totalBytes += e.sizeBytes;
            continue;
          }

          try {
            const { data: fileBlob, error: dlErr } = await admin.storage.from(bucket).download(e.path);
            if (dlErr || !fileBlob) {
              errors.push(`Download ${bucket}/${e.path}: ${dlErr?.message || "vazio"}`);
              results.push({ bucket, path: e.path, status: "erro_download" });
              continue;
            }

            const bytes = new Uint8Array(await fileBlob.arrayBuffer());
            const hashSha256 = await calcularSha256Hex(bytes);
            const { empresaId } = extrairEmpresaDoPath(e.path, fallbackEmpresaId);
            const modulo = mapBucketModulo(bucket);
            const nomeOriginal = e.path.split("/").pop() || "arquivo";
            const nomeArmazenado = `${Date.now()}_${nomeOriginal}`;
            const segmentos = montarSegmentosDrive(empresaId, modulo);
            const folderId = await garantirCaminho(driveToken, segmentos);
            const caminhoLogico = montarCaminhoLogico(empresaId, modulo, nomeArmazenado);

            const driveFileId = await enviarArquivo(driveToken, folderId, nomeArmazenado, bytes, e.mimeType);
            const metaDrive = await obterMetadadosDrive(driveToken, driveFileId);
            let driveChecksumOk = Boolean(
              metaDrive?.sha256Checksum && metaDrive.sha256Checksum.toLowerCase() === hashSha256,
            );

            // Se a API do Drive não devolver sha256Checksum de imediato, valida via download de conferência
            if (!driveChecksumOk && body?.verifyDownload !== false) {
              const { response: verResp } = await fetchDriveComRetentativa(
                (tk) => baixarArquivoDrive(tk, driveFileId),
                driveToken,
                segredos,
              );
              if (verResp.ok) {
                const downloadedBytes = new Uint8Array(await verResp.arrayBuffer());
                const downloadedHash = await calcularSha256Hex(downloadedBytes);
                driveChecksumOk = downloadedHash === hashSha256;
              }
            }

            if (!driveChecksumOk) {
              errors.push(`SHA-256 divergente ou não comprovado no Drive para ${bucket}/${e.path}`);
              results.push({ bucket, path: e.path, driveFileId, status: "erro_sha256" });
              continue;
            }

            await admin.from("arquivos_drive_metadados").insert({
              empresa_id: empresaId,
              modulo,
              nome_original: nomeOriginal,
              nome_armazenado: nomeArmazenado,
              mime_type: e.mimeType,
              tamanho_bytes: bytes.length,
              drive_file_id: driveFileId,
              drive_folder_id: folderId,
              caminho_logico: caminhoLogico,
              hash_sha256: hashSha256,
              usuario_upload: authData.user.id,
              status: "ativo",
              origem_bucket: bucket,
              origem_path: e.path,
              migrado_validado: true,
            });

            // NÃO remove o original do Supabase Storage nesta etapa!
            totalMigrated++;
            totalBytes += bytes.length;
            results.push({ bucket, path: e.path, driveFileId, sha256: hashSha256, status: "migrado_preservado_storage" });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            errors.push(`${bucket}/${e.path}: ${msg}`);
            results.push({ bucket, path: e.path, status: `erro: ${msg}` });
          }
        }
      }

      return json(200, {
        success: true,
        dryRun,
        totalMigrated,
        totalBytes,
        totalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
        results,
        errors,
      });
    }

    // ── 4. PURGE_MIGRATED (SOMENTE APÓS VALIDAÇÃO E CONFIRMAÇÃO EXPLÍCITA) ──
    if (action === "purge_migrated") {
      if (body?.confirmPurge !== "CONFIRMAR_EXCLUSAO_POS_VALIDACAO") {
        return json(400, { error: "Confirmação explícita obrigatória (confirmPurge)" });
      }
      const limit = Math.max(1, Math.min(200, Number(body?.limit || 50)));
      const { data: candidatos, error } = await admin
        .from("arquivos_drive_metadados")
        .select("id, origem_bucket, origem_path, drive_file_id, tamanho_bytes")
        .eq("status", "ativo")
        .eq("migrado_validado", true)
        .not("origem_bucket", "is", null)
        .not("origem_path", "is", null)
        .limit(limit);

      if (error) throw error;

      const segredos = await lerSegredos(admin);
      const driveToken = await tokenDeAcesso(segredos);
      let removidos = 0;
      let bytesLiberados = 0;

      for (const item of candidatos || []) {
        const remote = await obterMetadadosDrive(driveToken, item.drive_file_id);
        if (!remote || remote.trashed) continue;
        const { error: rmErr } = await admin.storage.from(item.origem_bucket).remove([item.origem_path]);
        if (!rmErr) {
          removidos++;
          bytesLiberados += Number(item.tamanho_bytes || 0);
        }
      }

      return json(200, {
        success: true,
        removidos,
        bytesLiberados,
        mbLiberados: Number((bytesLiberados / (1024 * 1024)).toFixed(2)),
      });
    }

    return json(400, { error: "Ação inválida. Use: validate, inventory, migrate ou purge_migrated" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro desconhecido";
    console.error("[migrate-to-drive] erro:", message);
    return json(500, { error: message });
  }
});
