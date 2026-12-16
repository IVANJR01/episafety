/*
 * Lê a mensagem que uma Edge Function devolveu.
 *
 * Quando a função responde com erro (401, 403, 409...), o supabase-js não
 * entrega o corpo em `data`: entrega um `error` genérico ("Edge Function
 * returned a non-2xx status code") e guarda a resposta em `error.context`.
 * Sem ler esse corpo, a tela mostrava a frase genérica e a pessoa nunca
 * sabia o motivo real — por exemplo, "este e-mail já tem conta em outra
 * empresa".
 */
export async function mensagemDaFuncao(
  data: { error?: unknown } | null | undefined,
  error: unknown,
): Promise<string | null> {
  if (data && typeof data.error === "string" && data.error) return data.error;
  if (!error) return null;
  try {
    const ctx = (error as { context?: { json?: () => Promise<{ error?: unknown }> } }).context;
    const corpo = await ctx?.json?.();
    if (corpo && typeof corpo.error === "string" && corpo.error) return corpo.error;
  } catch {
    /* corpo ilegível: cai na mensagem do próprio erro */
  }
  const msg = (error as { message?: unknown }).message;
  return typeof msg === "string" && msg ? msg : "Falha na operação";
}

/**
 * Aviso para quando o e-mail já tinha conta: a senha digitada NÃO foi
 * aplicada (o servidor não troca mais senha de conta existente).
 */
export const AVISO_CONTA_EXISTENTE =
  "Esse e-mail já tinha conta: ela foi vinculada, mas a senha NÃO foi alterada. "
  + "A pessoa entra com a senha que já usa ou pelo \"Esqueci minha senha\".";
