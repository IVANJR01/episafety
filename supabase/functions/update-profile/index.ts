/*
 * Liga o perfil de um usuário (achado pelo e-mail) a uma empresa.
 *
 * Quem pode está em `_shared/gestaoUsuarios.ts` (achado ALTO-01 da
 * auditoria): antes, um "principal" mudava de empresa QUALQUER usuário,
 * de qualquer cliente, só digitando o e-mail. Agora a conta tem de ser da
 * árvore de quem pede (ou ainda sem empresa), e nunca a de um super admin.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { resolveCors } from "../_shared/cors.ts";
import {
  identificarPedinte,
  podeAdministrarEmpresa,
  podeMexerNaConta,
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

  try {
    const { email, empresa_id } = await req.json();
    if (!email) return json({ error: "Email é obrigatório" }, 400, corsHeaders);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const consultas = consultasSupabase(adminClient);

    const pedinte = await identificarPedinte(req.headers.get("Authorization"), consultas);
    if (!pedinte.ok) return json({ error: pedinte.erro }, pedinte.status, corsHeaders);
    const naEmpresa = await podeAdministrarEmpresa(pedinte, empresa_id, consultas);
    if (naEmpresa !== true) return json({ error: naEmpresa.erro }, naEmpresa.status, corsHeaders);

    const alvo = await acharUsuarioPorEmail(adminClient, String(email));
    if (!alvo) return json({ error: "Usuário não encontrado" }, 404, corsHeaders);

    const { data: perfil } = await adminClient
      .from("profiles").select("empresa_id").eq("user_id", alvo.id).maybeSingle();
    const pode = await podeMexerNaConta(
      pedinte,
      { userId: alvo.id, empresaAtual: (perfil?.empresa_id as string | null) ?? null },
      consultas,
    );
    if (pode !== true) return json({ error: pode.erro }, pode.status, corsHeaders);

    // Update profiles with empresa_id using service role (bypasses RLS)
    const { error } = await adminClient
      .from("profiles")
      .update({ empresa_id: empresa_id || null })
      .eq("user_id", alvo.id);
    if (error) {
      console.error("Update profile error:", error.message);
      return json({ error: error.message }, 400, corsHeaders);
    }
    console.log(`[update-profile] user=${alvo.id} por=${pedinte.userId} empresa=${empresa_id ?? "-"}`);
    return json({ success: true, user_id: alvo.id }, 200, corsHeaders);
  } catch (err) {
    console.error("Unexpected error:", (err as Error).message);
    return json({ error: (err as Error).message }, 500, corsHeaders);
  }
});
