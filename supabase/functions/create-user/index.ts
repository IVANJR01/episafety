/*
 * Cria a conta de login de um usuário e liga o perfil à empresa.
 *
 * Quem pode e o que pode está em `_shared/gestaoUsuarios.ts` (achado CRIT-03
 * da auditoria): antes, um e-mail que já tinha conta tinha a SENHA trocada
 * e era mudado de empresa sem conferir de quem era a conta — dava para
 * tomar a conta de qualquer pessoa, inclusive do administrador do sistema.
 * Agora a senha de conta existente nunca é trocada aqui.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { resolveCors } from "../_shared/cors.ts";
import { exigirAal2SeMfaAtivo } from "../_shared/aal2.ts";
import { checkRateLimit, clientKey } from "../_shared/rateLimit.ts";
import {
  identificarPedinte,
  podeAdministrarEmpresa,
  podeMexerNaConta,
  type ConsultasDeUsuario,
} from "../_shared/gestaoUsuarios.ts";
import { acharUsuarioPorEmail, consultasSupabase } from "../_shared/consultasUsuarios.ts";

const json = (body: unknown, status: number, corsHeaders: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  const corsHeaders = resolveCors(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const __rl_ok = await checkRateLimit({ key: clientKey(req, null, "create-user"), limit: 5, windowSeconds: 60 });
  if (!__rl_ok) {
    return json({ error: "Rate limit excedido. Aguarde alguns segundos e tente novamente." }, 429, corsHeaders);
  }
  try {
    const { email, password, nome, empresa_id } = await req.json();

    if (!email || !password) {
      return json({ error: "Email e senha são obrigatórios" }, 400, corsHeaders);
    }
    if (String(password).length < 6) {
      return json({ error: "Senha deve ter no mínimo 6 caracteres" }, 400, corsHeaders);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const consultas: ConsultasDeUsuario = consultasSupabase(adminClient);

    // Quem pede e se pode administrar a empresa informada.
    const authHeader = req.headers.get("Authorization");
    const pedinte = await identificarPedinte(authHeader, consultas);
    if (!pedinte.ok) return json({ error: pedinte.erro }, pedinte.status, corsHeaders);
    const naEmpresa = await podeAdministrarEmpresa(pedinte, empresa_id, consultas);
    if (naEmpresa !== true) return json({ error: naEmpresa.erro }, naEmpresa.status, corsHeaders);

    const token = (authHeader || "").replace(/^Bearer\s+/i, "");
    const aalCheck = await exigirAal2SeMfaAtivo(adminClient, pedinte.userId, token);
    if (!aalCheck.ok) return json({ error: aalCheck.error }, aalCheck.status, corsHeaders);

    const emailLimpo = String(email).toLowerCase().trim();
    const { data: newUser, error: createError } = await adminClient.auth.admin.createUser({
      email: emailLimpo,
      password,
      email_confirm: true,
      user_metadata: { nome: nome || "" },
    });

    if (createError) {
      console.error("Create user error:", createError.message);
      if (createError.message.includes("already been registered")) {
        /*
         * A conta já existe. A SENHA NÃO É TROCADA — era por aqui que se
         * tomava a conta dos outros. Só se liga o perfil à empresa, e só
         * quando a conta é de quem pede (ou ainda não tem empresa).
         */
        const existente = await acharUsuarioPorEmail(adminClient, emailLimpo);
        if (existente) {
          const { data: perfil } = await adminClient
            .from("profiles").select("empresa_id").eq("user_id", existente.id).maybeSingle();
          const pode = await podeMexerNaConta(
            pedinte,
            { userId: existente.id, empresaAtual: (perfil?.empresa_id as string | null) ?? null },
            consultas,
          );
          if (pode !== true) return json({ error: pode.erro }, pode.status, corsHeaders);
          if (empresa_id) {
            await adminClient.from("profiles").update({ empresa_id }).eq("user_id", existente.id);
          }
          console.log(`[create-user] conta existente vinculada user=${existente.id} por=${pedinte.userId} empresa=${empresa_id ?? "-"}`);
          return json({ user_id: existente.id, already_exists: true, senha_alterada: false }, 200, corsHeaders);
        }
      }
      return json({ error: createError.message }, 400, corsHeaders);
    }

    // Update empresa_id on the profile created by trigger (which doesn't set empresa_id)
    if (empresa_id && newUser.user.id) {
      // Small delay to ensure trigger has fired and profile exists
      await new Promise((r) => setTimeout(r, 500));
      await adminClient.from("profiles").update({ empresa_id }).eq("user_id", newUser.user.id);
    }
    console.log(`[create-user] conta criada user=${newUser.user.id} por=${pedinte.userId} empresa=${empresa_id ?? "-"}`);

    return json({ user_id: newUser.user.id }, 200, corsHeaders);
  } catch (err) {
    console.error("Unexpected error:", (err as Error).message);
    return json({ error: (err as Error).message }, 500, corsHeaders);
  }
});
