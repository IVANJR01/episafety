import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { resolveCors } from "../_shared/cors.ts";
import { checkRateLimitStrict, clientKey } from "../_shared/rateLimit.ts";
import {
  type DocumentoSituacaoAlerta,
  avaliarAutorizacaoCron,
  diaAtualBrasilia,
  filtrarDocumentosParaEnvio,
  gerarHtmlAlertaSst,
  inicioDiaBrasiliaUtcIso,
  partirEmails,
} from "../_shared/alertasSstCore.ts";

/**
 * Só o cron autorizado chama esta function — não há sessão de usuário.
 * `verify_jwt` fica desligado no config.toml; a autorização é validada em
 * tempo constante via header `x-cron-secret` comparado a `CRON_ALERTAS_SECRET`.
 */
const REMETENTE = Deno.env.get("RESEND_FROM") || "EpiSafety <onboarding@resend.dev>";

async function enviarEmail(to: string[], subject: string, html: string): Promise<{ enviado: boolean; erro?: string }> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) {
    return { enviado: true };
  }
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: REMETENTE, to, subject, html }),
  });
  if (!resp.ok) {
    const erro = await resp.text();
    return { enviado: false, erro };
  }
  return { enviado: true };
}

Deno.serve(async (req) => {
  const corsHeaders = resolveCors(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const rl = await checkRateLimitStrict({
    key: clientKey(req, null, "alertas-vencimento-sst"),
    limit: 30,
    windowSeconds: 60,
    failClosed: true,
  });
  if (!rl.allowed) {
    return new Response(
      JSON.stringify({ error: rl.reason === "unavailable" ? "Controle de taxa indisponível" : "Limite de requisições excedido" }),
      { status: rl.reason === "unavailable" ? 503 : 429, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } },
    );
  }

  const cronSecret = Deno.env.get("CRON_ALERTAS_SECRET");
  const secretRecebido = req.headers.get("x-cron-secret");
  if (!avaliarAutorizacaoCron(secretRecebido, cronSecret)) {
    return new Response(JSON.stringify({ error: "Não autorizado" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  let body: Record<string, unknown> = {};
  if (req.method === "POST") {
    body = await req.json().catch(() => ({}));
  }
  const dryRun = body?.dryRun === true;
  const forcar = body?.forcar === true;

  const resumo: Array<{
    empresa_id: string;
    empresa_nome: string;
    documentos: number;
    enviado: boolean;
    idempotente?: boolean;
    motivo?: string;
  }> = [];

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const client = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    const { data: candidatos, error } = await (client as unknown as {
      from: (table: string) => {
        select: (cols: string) => {
          in: (col: string, vals: string[]) => Promise<{ data: DocumentoSituacaoAlerta[] | null; error: unknown }>;
        };
      };
    })
      .from("internal_documents_situacao")
      .select("empresa_id, colaborador_id, tipo_nome, dias_aviso, data_validade, situacao, dias_para_vencer")
      .in("situacao", ["vencido", "vence_em_breve"]);
    if (error) throw error;

    const documentos = filtrarDocumentosParaEnvio((candidatos || []) as DocumentoSituacaoAlerta[]);

    const porEmpresa = new Map<string, DocumentoSituacaoAlerta[]>();
    documentos.forEach((d) => {
      const lista = porEmpresa.get(d.empresa_id) || [];
      lista.push(d);
      porEmpresa.set(d.empresa_id, lista);
    });

    const diaHoje = diaAtualBrasilia();
    const inicioDiaIso = inicioDiaBrasiliaUtcIso(diaHoje);

    for (const [empresaId, lista] of porEmpresa) {
      const { data: empresa } = await client
        .from("empresa_config")
        .select("nome, email, email_sst")
        .eq("id", empresaId)
        .maybeSingle();
      const empresaNome = empresa?.nome || "Empresa";

      const emailsSst = partirEmails(empresa?.email_sst);
      const destinatarios = emailsSst.length > 0 ? emailsSst : partirEmails(empresa?.email);
      if (destinatarios.length === 0) {
        resumo.push({
          empresa_id: empresaId,
          empresa_nome: empresaNome,
          documentos: lista.length,
          enviado: false,
          motivo: "sem e-mail configurado",
        });
        continue;
      }

      if (!dryRun && !forcar) {
        const { data: jaEnviadoHoje } = await client
          .from("audit_log")
          .select("id")
          .eq("action", "ALERTA_VENCIMENTO_SST_ENVIADO")
          .eq("entity_type", "empresa_config")
          .eq("entity_id", empresaId)
          .gte("occurred_at", inicioDiaIso)
          .limit(1);
        if (jaEnviadoHoje && jaEnviadoHoje.length > 0) {
          resumo.push({
            empresa_id: empresaId,
            empresa_nome: empresaNome,
            documentos: lista.length,
            enviado: false,
            idempotente: true,
            motivo: "alerta diário já enviado hoje",
          });
          continue;
        }
      }

      const vencidos = lista
        .filter((d) => d.situacao === "vencido")
        .sort((a, b) => (a.dias_para_vencer ?? 0) - (b.dias_para_vencer ?? 0));
      const vencendo = lista
        .filter((d) => d.situacao === "vence_em_breve")
        .sort((a, b) => (a.dias_para_vencer ?? 0) - (b.dias_para_vencer ?? 0));

      if (dryRun) {
        resumo.push({
          empresa_id: empresaId,
          empresa_nome: empresaNome,
          documentos: lista.length,
          enviado: false,
          motivo: `dryRun (${vencidos.length} vencidos, ${vencendo.length} vencendo, ${destinatarios.length} destinatário(s))`,
        });
        continue;
      }

      const colaboradorIds = [...new Set(lista.map((d) => d.colaborador_id).filter(Boolean))] as string[];
      const { data: funcionarios } = colaboradorIds.length
        ? await client.from("funcionarios").select("id, nome").in("id", colaboradorIds)
        : { data: [] as Array<{ id: string; nome: string }> };
      const nomePorColaborador = new Map((funcionarios || []).map((f: { id: string; nome: string }) => [f.id, f.nome]));

      const html = gerarHtmlAlertaSst(empresaNome, vencidos, vencendo, nomePorColaborador);
      const subject = `[${empresaNome}] ${vencidos.length ? `${vencidos.length} vencido(s)` : ""}${vencidos.length && vencendo.length ? " · " : ""}${vencendo.length ? `${vencendo.length} vencendo` : ""} — Arquivo Digital SST`;

      const { enviado, erro } = await enviarEmail(destinatarios, subject, html);
      if (enviado) {
        await client
          .from("audit_log")
          .insert({
            action: "ALERTA_VENCIMENTO_SST_ENVIADO",
            entity_type: "empresa_config",
            entity_id: empresaId,
            empresa_id: empresaId,
            new_data: {
              dia: diaHoje,
              vencidos: vencidos.length,
              vencendo: vencendo.length,
              destinatarios_count: destinatarios.length,
            },
          })
          .catch(() => {});
      }
      resumo.push({
        empresa_id: empresaId,
        empresa_nome: empresaNome,
        documentos: lista.length,
        enviado,
        motivo: erro,
      });
    }

    return new Response(
      JSON.stringify({ success: true, dryRun, empresas_com_pendencia: porEmpresa.size, resumo }),
      { headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("alertas-vencimento-sst error:", e instanceof Error ? e.message : String(e));
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : String(e), resumo }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } },
    );
  }
});
