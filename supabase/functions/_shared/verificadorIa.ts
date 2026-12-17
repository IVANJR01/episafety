/*
 * As perguntas de `acessoIa.ts`, feitas ao Supabase de verdade.
 * Usa a chave de serviço, que fica só no servidor; o navegador nunca a vê.
 */
import type { VerificadorIa } from "./acessoIa.ts";

export function verificadorIaSupabase(): VerificadorIa {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const cabecalhos = { "Content-Type": "application/json", apikey: chave, Authorization: `Bearer ${chave}` };
  return {
    async usuarioDoToken(token) {
      // A chave pública (anon) não é usuário: o Auth devolve 401 para ela.
      const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: chave, Authorization: `Bearer ${token}` } });
      if (r.status === 401 || r.status === 403) { await r.body?.cancel(); return null; }
      if (!r.ok) throw new Error(`auth respondeu ${r.status}`);
      const u = await r.json().catch(() => null) as { id?: unknown } | null;
      return typeof u?.id === "string" && u.id ? u.id : null;
    },
    async empresaAutorizada(userId, empresaId) {
      const r = await fetch(`${url}/rest/v1/rpc/is_empresa_authorized`, {
        method: "POST", headers: cabecalhos,
        body: JSON.stringify({ _user_id: userId, _empresa_id: empresaId }),
      });
      if (!r.ok) throw new Error(`is_empresa_authorized respondeu ${r.status}`);
      return (await r.json()) === true;
    },
    async empresaDoColaborador(funcionarioId) {
      const r = await fetch(
        `${url}/rest/v1/funcionarios?select=empresa_id&id=eq.${encodeURIComponent(funcionarioId)}`,
        { headers: cabecalhos },
      );
      if (!r.ok) throw new Error(`funcionarios respondeu ${r.status}`);
      const linhas = await r.json() as Array<{ empresa_id?: string | null }>;
      return linhas[0]?.empresa_id ?? null;
    },
  };
}
