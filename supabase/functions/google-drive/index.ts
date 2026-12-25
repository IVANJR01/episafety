/**
 * Liga o backup ao Google Drive do dono da conta (OAuth 2.0 do Google).
 *
 *  - POST { acao: "iniciar" | "trocar_conta" } (super admin logado com MFA AAL2):
 *    valida JWT (rejeitando anonKey), registra `state` + `trocar_conta` no banco
 *    e devolve a URL OAuth do Google;
 *  - GET ?code=…&state=… : callback do Google. Limpa estados expirados, confere
 *    `state` de uso único, troca `code` por tokens, protege contra troca acidental
 *    de conta (A2: só apaga `backup_drive_enviados` se e-mail mudou COM autorização
 *    explícita `trocar_conta = true`; na reconexão da mesma conta preserva 100% do índice!).
 *
 * verify_jwt = false no config.toml porque o retorno GET do Google não possui
 * sessão Supabase; a legitimidade é garantida pelo `state` de uso único e TTL.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { resolveCors } from "../_shared/cors.ts";
import { exigirAal2Obrigatorio } from "../_shared/aal2.ts";
import { ESCOPO, lerSegredos } from "../_shared/googleDrive.ts";
import { avaliarReconexaoOAuth } from "../_shared/backupDriveCore.ts";

const TELA = "https://safetysolucoes.com/admin/backups";
const VALIDADE_DO_PEDIDO_MS = 15 * 60_000;

async function descobrirEmailGoogle(accessToken?: string, idToken?: string): Promise<string | null> {
  if (idToken && idToken.includes(".")) {
    try {
      const payload = JSON.parse(atob(idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (typeof payload?.email === "string" && payload.email) return payload.email;
    } catch {
      /* tenta endpoint userinfo */
    }
  }
  if (!accessToken) return null;
  try {
    const r = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!r.ok) return null;
    const info = await r.json().catch(() => ({}));
    return typeof info?.email === "string" ? info.email : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const cors = resolveCors(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const retorno = `${url}/functions/v1/google-drive`;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const voltar = (q: string) => Response.redirect(`${TELA}?${q}`, 302);
  const expiraAntes = () => new Date(Date.now() - VALIDADE_DO_PEDIDO_MS).toISOString();

  // ── Volta do Google OAuth ──
  if (req.method === "GET") {
    // M2: limpa estados expirados também no callback GET.
    await admin.from("backup_drive_estados").delete().lt("criado_em", expiraAntes());

    const p = new URL(req.url).searchParams;
    if (p.get("error")) {
      const motivo = p.get("error_description") || p.get("error")!;
      await admin.from("backup_drive_config").update({ ultimo_erro: `OAuth Google recusado: ${motivo}` }).eq("id", true);
      return voltar(`drive=erro&motivo=${encodeURIComponent(motivo)}`);
    }

    const code = p.get("code");
    const estado = p.get("state");
    if (!code || !estado) return voltar("drive=erro&motivo=resposta-incompleta");

    const { data: pedido } = await admin
      .from("backup_drive_estados")
      .delete()
      .eq("estado", estado)
      .select("criado_em, trocar_conta")
      .maybeSingle();

    if (!pedido || Date.now() - Date.parse(pedido.criado_em) > VALIDADE_DO_PEDIDO_MS) {
      return voltar("drive=erro&motivo=pedido-expirado");
    }

    try {
      const s = await lerSegredos(admin);
      if (!s?.client_id || !s?.client_secret) {
        throw new Error("Client ID ou Client Secret ausentes no Vault antes de concluir o OAuth.");
      }

      const r = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: s.client_id,
          client_secret: s.client_secret,
          redirect_uri: retorno,
          grant_type: "authorization_code",
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.refresh_token) {
        throw new Error(
          d.error_description ||
            d.error ||
            "Google não retornou refresh_token. Remova o acesso anterior na conta Google e tente novamente.",
        );
      }

      const emailNovo = await descobrirEmailGoogle(d.access_token, d.id_token);
      const { data: cfgAtual } = await admin
        .from("backup_drive_config")
        .select("conta_email")
        .eq("id", true)
        .maybeSingle();

      // A2: Avalia se é reconexão da mesma conta (preserva índice) ou troca autorizada de conta.
      const decisao = avaliarReconexaoOAuth({
        emailAnterior: cfgAtual?.conta_email ?? null,
        emailNovo,
        trocarContaSolicitado: pedido.trocar_conta === true,
      });

      if (!decisao.permitido) {
        const msgTroca = decisao.motivo === "conta-diferente-confirme-troca"
          ? "A conta autorizada é diferente da atual. Use 'Conectar outra conta' para confirmar a troca sem apagar backups acidentalmente."
          : "Não foi possível confirmar o e-mail da nova conta Google durante a troca de conta.";
        await admin.from("backup_drive_config").update({ ultimo_erro: msgTroca }).eq("id", true);
        return voltar(`drive=erro&motivo=${encodeURIComponent(decisao.motivo || "troca-nao-autorizada")}`);
      }

      // Só sobrescreve refresh_token no Vault após validar que a conta está autorizada.
      const { error } = await admin.rpc("drive_salvar_refresh", { token: d.refresh_token });
      if (error) throw new Error(error.message);

      if (decisao.resetarIndice) {
        await admin.from("backup_drive_config").update({
          conectado_em: new Date().toISOString(),
          conta_email: emailNovo,
          ultimo_erro: null,
          pasta_id: null,
          pasta_diario_id: null,
          pasta_arquivos_id: null,
          ultima_recuperacao_ok_em: null,
        }).eq("id", true);
        await admin.from("backup_drive_enviados").delete().neq("caminho", "");
      } else {
        await admin.from("backup_drive_config").update({
          conectado_em: new Date().toISOString(),
          ...(emailNovo ? { conta_email: emailNovo } : {}),
          ultimo_erro: null,
        }).eq("id", true);
      }

      return voltar("drive=ok");
    } catch (e) {
      const msg = (e as Error).message || "falha-oauth";
      await admin.from("backup_drive_config").update({ ultimo_erro: msg.slice(0, 300) }).eq("id", true);
      return voltar(`drive=erro&motivo=${encodeURIComponent(msg.slice(0, 120))}`);
    }
  }

  // ── Início do OAuth pela tela de Backups (super admin) ──
  // M2: Rejeição antecipada se header/token estiver ausente ou igual à anonKey pública.
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token || token === anonKey) {
    return new Response(JSON.stringify({ error: "Autenticação de usuário obrigatória" }), {
      status: 401,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  const usuario = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: u } = await usuario.auth.getUser();
  const { data: ehAdmin } = u?.user ? await admin.rpc("is_super_admin", { _user_id: u.user.id }) : { data: false };
  if (!ehAdmin || !u?.user) {
    return new Response(JSON.stringify({ error: "Não autorizado" }), {
      status: 401,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  const aalCheck = await exigirAal2Obrigatorio(admin, u.user.id, token);
  if (!aalCheck.ok) {
    return new Response(JSON.stringify({ error: aalCheck.error }), {
      status: aalCheck.status,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  let body: Record<string, any> = {};
  try {
    body = await req.json();
  } catch {
    /* corpo opcional */
  }
  const trocarConta = body?.acao === "trocar_conta" || body?.trocar_conta === true;

  const s = await lerSegredos(admin);
  if (!s?.client_id || !s?.client_secret) {
    return new Response(
      JSON.stringify({
        error: "Salve o Client ID e o Client Secret no Vault antes de iniciar o OAuth.",
        endereco_de_retorno: retorno,
      }),
      { status: 400, headers: { ...cors, "Content-Type": "application/json" } },
    );
  }

  const estado = crypto.randomUUID() + crypto.randomUUID();
  await admin.from("backup_drive_estados").delete().lt("criado_em", expiraAntes());
  await admin.from("backup_drive_estados").insert({ estado, trocar_conta: trocarConta });

  const google = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  google.search = new URLSearchParams({
    client_id: s.client_id,
    redirect_uri: retorno,
    response_type: "code",
    scope: ESCOPO,
    access_type: "offline",
    prompt: "consent",
    state: estado,
    include_granted_scopes: "true",
  }).toString();

  return new Response(JSON.stringify({ url: google.toString(), endereco_de_retorno: retorno }), {
    headers: { ...cors, "Content-Type": "application/json" },
  });
});
