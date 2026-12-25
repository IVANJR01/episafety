// Storage helpers para fotos do módulo de Inspeções.
// Provider principal: Google Drive (`gdrive://<fileId>`) via gdrive-storage.
// Retrocompatibilidade: paths legados no bucket `inspecoes-fotos`.
import { supabase } from "@/integrations/supabase/client";
import {
  enviarArquivoDrive,
  excluirArquivoDrive,
  extrairDriveFileIdDeRef,
  isGDriveRef,
  obterUrlTemporariaDrive,
} from "@/lib/armazenamentoDrive";

export const INSPECOES_BUCKET = "inspecoes-fotos";
export const MAX_INSPECAO_PHOTO_BYTES = 8 * 1024 * 1024; // 8 MB
const ALLOWED_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

export function buildInspecaoPath(
  empresaId: string,
  inspectionId: string,
  label: "antes" | "depois",
  ext = "jpg",
): string {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return `${empresaId}/inspecoes/${inspectionId}/${label}_${ts}_${rand}.${ext}`;
}

export async function uploadInspecaoPhoto(
  file: File | Blob,
  empresaId: string,
  inspectionId: string,
  label: "antes" | "depois",
): Promise<{ path: string; signedUrl: string | null }> {
  if (!empresaId) throw new Error("empresa_id ausente para upload da foto.");
  if (!inspectionId) throw new Error("inspection_id ausente para upload da foto.");
  if (!file || (file as Blob).size === 0) throw new Error(`Foto ${label} inválida (arquivo vazio).`);
  if ((file as Blob).size > MAX_INSPECAO_PHOTO_BYTES) {
    throw new Error(`Foto ${label} excede o tamanho máximo de 8 MB.`);
  }
  const type = ((file as Blob).type || "image/jpeg").toLowerCase();
  if (!ALLOWED_MIME.has(type)) {
    throw new Error(`Formato de imagem não suportado (${type}). Use JPG, PNG ou WEBP.`);
  }
  const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const path = buildInspecaoPath(empresaId, inspectionId, label, ext);

  try {
    const res = await enviarArquivoDrive({
      file,
      fileName: `${label}_${inspectionId}.${ext}`,
      empresaId,
      modulo: "INSPECOES",
      referenciaTabela: "conformidades",
      referenciaId: inspectionId,
      maxBytes: MAX_INSPECAO_PHOTO_BYTES,
    });
    const signedUrl = await getInspecaoPhotoSignedUrl(res.ref);
    return { path: res.ref, signedUrl };
  } catch (driveErr) {
    const msg = driveErr instanceof Error ? driveErr.message : String(driveErr ?? "");
    if (!/conectado no Vault|Failed to send a request|404|Not Found/i.test(msg)) {
      console.warn("[inspecoesStorage] falha Drive, tentando bucket legado:", msg);
    }
  }

  const { error } = await supabase.storage.from(INSPECOES_BUCKET).upload(path, file, {
    contentType: type,
    upsert: false,
  });
  if (error) {
    console.error("[inspecoesStorage] upload error", error, { path });
    throw new Error(error.message || "Falha no upload ao Supabase Storage");
  }

  const signedUrl = await getInspecaoPhotoSignedUrl(path);
  return { path, signedUrl };
}

export async function getInspecaoPhotoSignedUrl(
  path: string,
  ttlSec = 600,
): Promise<string | null> {
  if (!path) return null;
  if (isGDriveRef(path)) {
    try {
      const { signedUrl } = await obterUrlTemporariaDrive(path, ttlSec);
      return signedUrl;
    } catch (e) {
      console.warn("[inspecoesStorage] sign Drive failed", e, path);
      return null;
    }
  }
  try {
    const { data, error } = await supabase.storage
      .from(INSPECOES_BUCKET)
      .createSignedUrl(path, ttlSec);
    if (error) {
      console.warn("[inspecoesStorage] createSignedUrl failed", error.message, path);
      return null;
    }
    return data?.signedUrl || null;
  } catch (e) {
    console.warn("[inspecoesStorage] createSignedUrl exception", e);
    return null;
  }
}

/**
 * Assina VÁRIAS fotos numa requisição só.
 *
 * O relatório assinava uma a uma: 17 fotos, 17 idas ao servidor, e ainda
 * espremidas dentro de lotes de dois itens — a espera de rede virava o custo
 * principal antes de qualquer download começar. A API de storage já aceita a
 * lista inteira de uma vez.
 *
 * Devolve um mapa caminho -> URL assinada. Caminho que falhar simplesmente não
 * entra no mapa; quem chama trata como foto sem URL, do mesmo jeito que já
 * tratava antes.
 */
export async function getInspecaoPhotoSignedUrls(
  paths: string[],
  ttlSec = 900,
): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  const limpos = [...new Set(paths.filter(Boolean))];
  if (limpos.length === 0) return mapa;

  const drivePaths = limpos.filter((p) => isGDriveRef(p));
  const storagePaths = limpos.filter((p) => !isGDriveRef(p));

  if (drivePaths.length > 0) {
    await Promise.all(
      drivePaths.map(async (p) => {
        try {
          const { signedUrl } = await obterUrlTemporariaDrive(p, ttlSec);
          if (signedUrl) mapa.set(p, signedUrl);
        } catch {
          // ignora falha pontual mantendo os demais
        }
      }),
    );
  }

  if (storagePaths.length === 0) return mapa;

  try {
    const { data, error } = await supabase.storage
      .from(INSPECOES_BUCKET)
      .createSignedUrls(storagePaths, ttlSec);
    if (error) {
      console.warn("[inspecoesStorage] createSignedUrls falhou", error.message);
      return mapa;
    }
    for (const item of data || []) {
      if (item?.path && item?.signedUrl && !item.error) mapa.set(item.path, item.signedUrl);
    }
  } catch (e) {
    console.warn("[inspecoesStorage] createSignedUrls exceção", e);
  }
  return mapa;
}

export async function deleteInspecaoPhoto(path: string): Promise<void> {
  if (!path) return;
  if (isGDriveRef(path)) {
    await excluirArquivoDrive(extrairDriveFileIdDeRef(path) || path, false).catch(() => {});
    return;
  }
  const { error } = await supabase.storage.from(INSPECOES_BUCKET).remove([path]);
  if (error && !/not.*found/i.test(error.message)) {
    console.warn("[inspecoesStorage] delete failed", error.message, path);
  }
}

/** Detecta um path canônico do bucket inspecoes-fotos (não é URL http nem data URI). */
export function isInspecaoStoragePath(value: string | null | undefined): value is string {
  if (!value || typeof value !== "string") return false;
  if (isGDriveRef(value)) return true;
  if (value.startsWith("http://") || value.startsWith("https://")) return false;
  if (value.startsWith("data:") || value.startsWith("blob:")) return false;
  return /^[0-9a-fA-F-]{8,}\/inspecoes\//.test(value);
}

/*
 * ── Fotos da lista de inspeções: uma ida ao servidor, endereço reaproveitado ──
 *
 * Cada foto da lista pedia o próprio endereço assinado: 120 apontamentos,
 * duas fotos cada, e a lista desenhada duas vezes (versão de computador e de
 * celular, uma escondida) — umas 240 idas ao servidor ao abrir a tela. E o
 * endereço mudava a cada abertura, então o celular baixava de novo as mesmas
 * fotos (média de 284 KB cada) em vez de usar as que já tinha.
 *
 * Agora: os pedidos feitos no mesmo instante viram UM só (createSignedUrls),
 * e o endereço fica guardado enquanto vale — a mesma foto tem sempre o mesmo
 * endereço e o navegador reaproveita o download.
 */
const VALIDADE_LISTA_SEG = 60 * 60;
const MARGEM_MS = 5 * 60 * 1000;
const CHAVE_SESSAO = "inspecoes:urls-assinadas";

type Guardado = { url: string; expira: number };
const enderecos = new Map<string, Guardado>();
const pendentes = new Map<string, Promise<string | null>>();
let fila: { path: string; ok: (url: string | null) => void }[] = [];
let agendado = false;

function carregarDaSessao() {
  try {
    const bruto = JSON.parse(sessionStorage.getItem(CHAVE_SESSAO) || "{}") as Record<string, Guardado>;
    for (const [p, g] of Object.entries(bruto)) if (g?.url && g.expira > Date.now() + MARGEM_MS) enderecos.set(p, g);
  } catch { /* sessão indisponível: só memória */ }
}
function salvarNaSessao() {
  try {
    const agora = Date.now();
    const vivos: Record<string, Guardado> = {};
    for (const [p, g] of enderecos) if (g.expira > agora + MARGEM_MS) vivos[p] = g;
    sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(vivos));
  } catch { /* sem espaço: só memória */ }
}
let sessaoLida = false;

/** Endereço ainda válido já guardado para a foto, ou null. */
export function enderecoGuardado(path: string): string | null {
  if (!sessaoLida) { sessaoLida = true; carregarDaSessao(); }
  const g = enderecos.get(path);
  return g && g.expira > Date.now() + MARGEM_MS ? g.url : null;
}

async function esvaziarFila(assinar: typeof getInspecaoPhotoSignedUrls) {
  agendado = false;
  const lote = fila;
  fila = [];
  const mapa = await assinar(lote.map((l) => l.path), VALIDADE_LISTA_SEG);
  const expira = Date.now() + VALIDADE_LISTA_SEG * 1000;
  for (const { path, ok } of lote) {
    const url = mapa.get(path) || null;
    if (url) enderecos.set(path, { url, expira });
    pendentes.delete(path);
    ok(url);
  }
  salvarNaSessao();
}

/**
 * Endereço assinado da foto, juntando com os outros pedidos do mesmo
 * instante numa requisição só. Pedidos repetidos da mesma foto esperam o
 * mesmo resultado.
 */
export function enderecoDaFoto(
  path: string,
  assinar: typeof getInspecaoPhotoSignedUrls = getInspecaoPhotoSignedUrls,
): Promise<string | null> {
  if (!path) return Promise.resolve(null);
  const pronto = enderecoGuardado(path);
  if (pronto) return Promise.resolve(pronto);
  const esperando = pendentes.get(path);
  if (esperando) return esperando;
  const promessa = new Promise<string | null>((ok) => {
    fila.push({ path, ok });
    if (!agendado) { agendado = true; setTimeout(() => void esvaziarFila(assinar), 25); }
  });
  pendentes.set(path, promessa);
  return promessa;
}

/** Só para testes. */
export function __limparEnderecos() { enderecos.clear(); pendentes.clear(); fila = []; agendado = false; }
