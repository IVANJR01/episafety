/*
 * Copia, no servidor, as assinaturas do histórico de EPI importado.
 *
 * A importação grava cada entrega com o LINK da assinatura no armazenamento
 * do sistema anterior. Antes, a cópia da imagem só acontecia com a janela de
 * importação aberta no navegador — se ninguém deixasse aberta, a Ficha de EPI
 * saía "ASSINADO — imagem no servidor", sem a imagem. Agora o agendamento
 * (pg_cron, a cada 2 minutos) chama esta função, que baixa as pendentes e
 * guarda no bucket privado `assinaturas-entregas`, sem depender de ninguém.
 * Sem pendência, termina na hora.
 *
 * Quem pode chamar: só o agendamento (cabeçalho x-chave-backup, conferido no Vault).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const POR_EXECUCAO = 150;
const TEMPO_MAX_MS = 100_000;

Deno.serve(async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: ok } = await sb.rpc("backup_chave_confere", { chave: req.headers.get("x-chave-backup") || "" });
  if (!ok) return new Response("proibido", { status: 403 });

  const inicio = Date.now();
  const { data: linhas, error } = await sb.from("entregas_importadas")
    .select("empresa_id, assinatura_origem_url")
    .is("assinatura", null).not("assinatura_origem_url", "is", null)
    .limit(POR_EXECUCAO * 3);
  if (error) return Response.json({ erro: error.message }, { status: 500 });

  const links = new Map<string, string>();
  for (const l of linhas || []) if (links.size < POR_EXECUCAO) links.set(l.assinatura_origem_url, l.empresa_id);

  let feitas = 0;
  const erros: string[] = [];
  for (const [link, empresa] of links) {
    if (Date.now() - inicio > TEMPO_MAX_MS) break;
    try {
      if (new URL(link).hostname !== "storage.googleapis.com") throw new Error("link fora do armazenamento esperado");
      const r = await fetch(link);
      if (!r.ok) throw new Error(`origem respondeu ${r.status}`);
      const bytes = new Uint8Array(await r.arrayBuffer());
      const png = bytes[0] === 0x89 && bytes[1] === 0x50;
      const jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
      if (!png && !jpg) throw new Error("não é imagem");
      const resumo = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(link)));
      const nome = Array.from(resumo).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
      const caminho = `${empresa}/${nome}.${png ? "png" : "jpg"}`;
      const up = await sb.storage.from("assinaturas-entregas").upload(caminho, bytes, {
        contentType: png ? "image/png" : "image/jpeg", upsert: true,
      });
      if (up.error) throw new Error(up.error.message);
      const { error: e2 } = await sb.from("entregas_importadas")
        .update({ assinatura: `arquivo:assinaturas-entregas/${caminho}`, assinatura_migrada_em: new Date().toISOString() })
        .eq("assinatura_origem_url", link).is("assinatura", null);
      if (e2) throw new Error(e2.message);
      feitas++;
    } catch (e) {
      erros.push(`${(e as Error).message}`);
    }
  }
  return Response.json({ pendentes_vistas: links.size, feitas, erros: erros.slice(0, 10) });
});
