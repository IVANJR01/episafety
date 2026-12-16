/*
 * DESATIVADA. Foi usada uma única vez para conferir a verificação do domínio
 * de envio de e-mails (Resend). Hoje só responde 410 ("não existe mais").
 *
 * Está no repositório só para o código daqui ser igual ao que está publicado.
 * Pode ser apagada do Supabase quando o dono do sistema autorizar.
 */
Deno.serve(() => new Response("desativada", { status: 410 }));
