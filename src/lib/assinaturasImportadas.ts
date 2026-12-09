/*
 * Assinaturas do histórico de EPI importado do sistema anterior.
 *
 * O arquivo do sistema anterior traz, para cada entrega, um LINK para a
 * imagem da assinatura no armazenamento de lá. Se aquela conta for
 * encerrada, os links morrem e as fichas ficam sem assinatura. Aqui cada
 * imagem é baixada (pela função assinatura-importada, porque o navegador não
 * lê aquele armazenamento direto), reduzida e guardada no bucket privado
 * `assinaturas-entregas` do SafetySoluções. A entrega passa a apontar para
 * "arquivo:assinaturas-entregas/<empresa>/<id>.jpg".
 *
 * Redução: as originais são PNG de ~24 KB (até 1.200 px de largura) — 6 mil
 * delas seriam ~140 MB, mais a cópia do backup, perto do limite de 1 GB do
 * armazenamento. Em JPEG com no máximo 700 px a assinatura continua nítida na
 * ficha (a caixa da ficha tem 6 cm) e fica com ~8 KB.
 */
import { supabase } from "@/integrations/supabase/client";

export const BUCKET_ASSINATURAS = "assinaturas-entregas";
const PREFIXO = `arquivo:${BUCKET_ASSINATURAS}/`;

/** É uma assinatura guardada como arquivo (histórico importado)? */
export function assinaturaEmArquivo(valor: unknown): valor is string {
  return typeof valor === "string" && valor.startsWith(PREFIXO);
}

/** Caminho no bucket a partir do valor gravado na entrega. */
export function caminhoDaAssinatura(valor: string): string {
  return valor.slice(PREFIXO.length);
}

/** Nome do arquivo derivado do link de origem: o mesmo link vira sempre o mesmo arquivo. */
export async function caminhoParaLink(empresaId: string, link: string): Promise<string> {
  const resumo = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(link));
  const hex = Array.from(new Uint8Array(resumo)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${empresaId}/${hex.slice(0, 40)}.jpg`;
}

/** Medidas finais: cabe em max×max mantendo a proporção, nunca aumenta. */
export function medidasReduzidas(w: number, h: number, maxW = 700, maxH = 350): { w: number; h: number } {
  const f = Math.min(1, maxW / w, maxH / h);
  return { w: Math.max(1, Math.round(w * f)), h: Math.max(1, Math.round(h * f)) };
}

/** Reduz a imagem e devolve JPEG com fundo branco (PNG transparente viraria preto). */
export async function reduzirAssinatura(original: Blob): Promise<Blob> {
  // Chega como octet-stream: o tipo de imagem sai dos primeiros bytes.
  if (!original.type.startsWith("image/")) {
    const ini = new Uint8Array(await original.slice(0, 2).arrayBuffer());
    original = new Blob([original], { type: ini[0] === 0x89 ? "image/png" : "image/jpeg" });
  }
  const bitmap = await createImageBitmap(original);
  const { w, h } = medidasReduzidas(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return await new Promise<Blob>((ok, erro) =>
    canvas.toBlob((b) => (b ? ok(b) : erro(new Error("Falha ao reduzir a assinatura"))), "image/jpeg", 0.85));
}

/** Imagem da assinatura guardada, como data URL (para a Ficha de EPI). */
export async function dataUrlDaAssinatura(valor: string): Promise<string | null> {
  if (!assinaturaEmArquivo(valor)) return null;
  try {
    const { data, error } = await supabase.storage.from(BUCKET_ASSINATURAS).download(caminhoDaAssinatura(valor));
    if (error || !data) return null;
    return await new Promise<string>((ok, erro) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => erro(r.error);
      r.readAsDataURL(data);
    });
  } catch {
    return null;
  }
}

export interface ProgressoAssinaturas {
  feitas: number;
  falhas: number;
  restantes: number;
}

/**
 * Baixa e guarda todas as assinaturas que faltam. Pode ser interrompida e
 * retomada: o que já foi guardado não volta para a fila.
 */
export async function guardarAssinaturasImportadas(
  empresaId: string,
  aoAvancar: (p: ProgressoAssinaturas) => void,
  deveParar: () => boolean = () => false,
  simultaneas = 4,
): Promise<ProgressoAssinaturas> {
  const p: ProgressoAssinaturas = { feitas: 0, falhas: 0, restantes: 0 };
  const falharam = new Set<string>();

  const uma = async (link: string) => {
    try {
      const { data, error } = await supabase.functions.invoke("assinatura-importada", { body: { url: link } });
      if (error || !(data instanceof Blob)) throw error || new Error("sem imagem");
      const reduzida = await reduzirAssinatura(data);
      const caminho = await caminhoParaLink(empresaId, link);
      const up = await supabase.storage.from(BUCKET_ASSINATURAS).upload(caminho, reduzida, { contentType: "image/jpeg", upsert: true });
      if (up.error) throw up.error;
      const { error: e2 } = await (supabase.rpc as any)("vincular_assinatura_importada", {
        p_empresa: empresaId, p_url: link, p_arquivo: `${PREFIXO}${caminho}`,
      });
      if (e2) throw e2;
      p.feitas++;
    } catch {
      falharam.add(link);
      p.falhas++;
    }
  };

  for (;;) {
    if (deveParar()) break;
    const { data, error } = await (supabase.rpc as any)("assinaturas_importadas_pendentes", { p_empresa: empresaId, p_limite: 300 });
    if (error) throw error;
    // PostgREST devolve conjunto de texto como lista de valores (ou de objetos, conforme a versão).
    const links = ((data || []) as unknown[]).map((x) => (typeof x === "string" ? x : String(Object.values(x as object)[0] ?? "")));
    const fila = links.filter((l) => l && !falharam.has(l));
    if (fila.length === 0) break;
    p.restantes = fila.length;
    let i = 0;
    const trabalhador = async () => {
      while (i < fila.length && !deveParar()) {
        const link = fila[i++];
        await uma(link);
        p.restantes = Math.max(0, fila.length - i);
        aoAvancar({ ...p });
      }
    };
    await Promise.all(Array.from({ length: simultaneas }, trabalhador));
  }
  return p;
}

/**
 * Assinatura do histórico que ainda não foi guardada aqui (só o link do
 * sistema anterior): busca agora, para a Ficha de EPI não sair sem ela, e
 * aproveita para guardar — quem tem permissão já deixa salva; para os
 * demais, a ficha sai com a imagem do mesmo jeito.
 */
export async function assinaturaDiretoDaOrigem(empresaId: string | null, link: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.functions.invoke("assinatura-importada", { body: { url: link } });
    if (error || !(data instanceof Blob)) return null;
    const reduzida = await reduzirAssinatura(data);
    if (empresaId) {
      void (async () => {
        try {
          const caminho = await caminhoParaLink(empresaId, link);
          const up = await supabase.storage.from(BUCKET_ASSINATURAS).upload(caminho, reduzida, { contentType: "image/jpeg", upsert: true });
          if (!up.error) {
            await (supabase.rpc as any)("vincular_assinatura_importada", { p_empresa: empresaId, p_url: link, p_arquivo: `${PREFIXO}${caminho}` });
          }
        } catch { /* sem permissão para guardar: a ficha sai com a imagem mesmo assim */ }
      })();
    }
    return await new Promise<string>((ok, erro) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => erro(r.error);
      r.readAsDataURL(reduzida);
    });
  } catch {
    return null;
  }
}
