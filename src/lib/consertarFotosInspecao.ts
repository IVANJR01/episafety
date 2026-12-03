/*
 * Conserta inspeções que subiram para o servidor SEM a foto.
 *
 * Bug antigo da sincronização: se a foto falhava ao subir (sinal instável na
 * volta da internet), o registro era gravado mesmo assim com o marcador
 * "idbphoto://..." no lugar da foto. A foto continua guardada no celular que
 * registrou (só é apagada depois de subir). Aqui, com internet, o aparelho
 * procura esses registros, envia as fotos que ele tem e corrige o registro.
 * Em outros aparelhos não há o que fazer — eles não têm a foto.
 */
import { supabase } from "@/integrations/supabase/client";
import { uploadInspecaoPhoto } from "@/lib/inspecoesStorage";
import { deleteOfflinePhoto, getOfflinePhotoBlob, isOfflinePhotoMarker } from "@/lib/inspecoesOfflinePhotos";

let rodando = false;

export async function consertarFotosPresas(): Promise<number> {
  if (rodando || !navigator.onLine) return 0;
  rodando = true;
  let consertadas = 0;
  try {
    const { data, error } = await (supabase.from as any)("conformidades")
      .select("id, empresa_id, foto_antes, foto_depois")
      .or("foto_antes.like.idbphoto://*,foto_depois.like.idbphoto://*");
    if (error || !data) return 0;
    for (const reg of data as any[]) {
      for (const campo of ["foto_antes", "foto_depois"] as const) {
        const marcador = reg[campo];
        if (!isOfflinePhotoMarker(marcador)) continue;
        const blob = await getOfflinePhotoBlob(marcador);
        if (!blob) continue; // a foto está em outro aparelho
        const { path } = await uploadInspecaoPhoto(blob, reg.empresa_id, reg.id, campo === "foto_antes" ? "antes" : "depois");
        const { error: e2 } = await (supabase.from as any)("conformidades")
          .update({ [`${campo}_path`]: path, [campo]: null })
          .eq("id", reg.id);
        if (!e2) { await deleteOfflinePhoto(marcador); consertadas++; }
      }
    }
  } catch { /* tenta na próxima vez */ } finally {
    rodando = false;
  }
  return consertadas;
}
