/*
 * Cabeçalhos para chamar uma Edge Function com `fetch` direto.
 *
 * `supabase.functions.invoke` já manda o login de quem está usando. Quem
 * chama com `fetch` (assistente de NR, análise de certificado — por causa
 * do streaming e do envio de arquivo) precisa mandar o login à mão. Antes
 * mandava a chave pública do site, que não diz quem é o usuário; as
 * funções de IA passaram a recusá-la (ALTO-04).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export async function cabecalhoDaSessao(
  cliente: Pick<SupabaseClient, "auth">,
  chavePublica: string,
): Promise<Record<string, string>> {
  const { data } = await cliente.auth.getSession();
  const token = data.session?.access_token;
  // Sem sessão, vai a chave pública e a função responde "entre no sistema".
  return { apikey: chavePublica, Authorization: `Bearer ${token || chavePublica}` };
}
