/*
 * Grava a ciência complementar de um lote já revisado.
 * A imagem sobe com upsert desligado. Se o mesmo arquivo já existe, o caminho é reutilizado.
 * Depois da função do banco, só volta como gravado o id que realmente ficou assinado.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  arquivoComplementarJaExiste, arquivoComplementarValido, caminhoComplementar,
} from "@/lib/assinaturaComplementar";
import { BUCKET_ASSINATURAS, reduzirAssinatura } from "@/lib/assinaturasImportadas";

async function sha1Hex(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-1", await blob.arrayBuffer()));
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function gravarCienciaComplementar(empresaId: string, ids: string[], dataUrl: string): Promise<string[]> {
  if (!empresaId || ids.length === 0 || !dataUrl) return [];
  const blob = await reduzirAssinatura(await (await fetch(dataUrl)).blob());
  const caminho = caminhoComplementar(empresaId, await sha1Hex(blob));
  const upload = await supabase.storage.from(BUCKET_ASSINATURAS).upload(caminho, blob, {
    contentType: "image/jpeg",
    upsert: false,
  });
  if (upload.error && !arquivoComplementarJaExiste(upload.error)) throw upload.error;

  const arquivo = `arquivo:${BUCKET_ASSINATURAS}/${caminho}`;
  if (!arquivoComplementarValido(empresaId, arquivo)) throw new Error("Arquivo de assinatura inválido");

  const { error } = await (supabase.rpc as any)("registrar_assinatura_complementar", {
    p_empresa: empresaId,
    p_ids: ids,
    p_arquivo: arquivo,
  });
  if (error) throw error;

  const { data, error: leitura } = await (supabase.from as any)("entregas_importadas")
    .select("id, assinatura, assinatura_fonte")
    .in("id", ids);
  if (leitura) throw leitura;
  return ((data || []) as { id: string; assinatura: string | null; assinatura_fonte: string | null }[])
    .filter((linha) => linha.assinatura_fonte === "complementar" && !!linha.assinatura)
    .map((linha) => linha.id);
}
