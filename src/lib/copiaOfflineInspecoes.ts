/*
 * Cópia automática do módulo de Inspeções no aparelho.
 *
 * Mesmo princípio da Gestão de EPIs (copiaOfflineEpi.ts): com internet, o
 * sistema guarda sozinho a lista de inspeções, as obras e as fotos mais
 * recentes, nas mesmas gavetas que a tela lê sem sinal. Ninguém precisa
 * abrir a tela antes de ir para a obra.
 */
import { supabase } from "@/integrations/supabase/client";
import { cachedQuery, setCachedData } from "@/lib/offlineStorage";
import { guardarFotosQueFaltam } from "@/lib/fotosInspecaoOffline";

/** Obras do escopo — a tela e a cópia usam a mesma busca e a mesma gaveta. */
export function buscarObrasDaInspecao(escopo: string[]) {
  return cachedQuery<any>(`obras_inspecao:${[...escopo].sort().join(",")}`, () =>
    (supabase.from as any)("obras")
      .select("id,nome,codigo,status")
      .in("empresa_id", escopo)
      .order("nome", { ascending: true }));
}

let emAndamento: Promise<void> | null = null;

export function guardarCopiaOfflineInspecoes(escopo: string[]): Promise<void> {
  if (escopo.length === 0 || !navigator.onLine) return Promise.resolve();
  if (emAndamento) return emAndamento;
  emAndamento = (async () => {
    try {
      // Mesma consulta e mesma gaveta de InspecoesSE.loadData.
      const { data, error } = await (supabase.from as any)("conformidades")
        .select("*")
        .in("empresa_id", escopo)
        .order("numero", { ascending: true });
      if (error) throw error;
      const registros = (data || []) as any[];
      if (registros.length > 0) setCachedData("conformidades", registros);
      try { await buscarObrasDaInspecao(escopo); } catch { /* tenta na próxima */ }
      // Fotos das inspeções mais recentes primeiro.
      const recentes = [...registros].sort((a, b) => String(b.data_inspecao || "").localeCompare(String(a.data_inspecao || "")));
      await guardarFotosQueFaltam(recentes.flatMap((r) => [r.foto_antes_path, r.foto_depois_path]), 300);
    } catch { /* sinal caiu: tenta na próxima vez */ }
  })().finally(() => { emAndamento = null; });
  return emAndamento;
}
