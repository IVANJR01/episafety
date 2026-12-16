/*
 * As perguntas de `gestaoUsuarios.ts` feitas ao Supabase de verdade, com a
 * service_role. Usado por `create-user` e `update-profile`.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { ConsultasDeUsuario } from "./gestaoUsuarios.ts";

/** O cliente criado com a service_role. */
type ClienteAdmin = SupabaseClient;

/** Resposta de RPC booleana; erro do banco vira exceção (a regra nega). */
async function rpcBool(cliente: ClienteAdmin, nome: string, args: Record<string, string>): Promise<boolean> {
  const { data, error } = await cliente.rpc(nome, args);
  if (error) throw new Error(`${nome}: ${error.message}`);
  return data === true;
}

export function consultasSupabase(cliente: ClienteAdmin): ConsultasDeUsuario {
  return {
    async usuarioDoToken(token) {
      // A chave pública (anon) não é usuário: o Auth devolve erro para ela.
      const { data, error } = await cliente.auth.getUser(token);
      return !error && data?.user?.id ? data.user.id : null;
    },
    ehSuperAdmin: (userId) => rpcBool(cliente, "is_super_admin", { _user_id: userId }),
    ehPrincipal: (userId) => rpcBool(cliente, "is_principal", { _user_id: userId }),
    naArvore: (userId, empresaId) =>
      rpcBool(cliente, "is_in_user_company_tree", { _user_id: userId, _empresa_id: empresaId }),
  };
}

/**
 * Acha a conta pelo e-mail percorrendo TODAS as páginas.
 *
 * `listUsers()` sem paginação devolve só a primeira página (50 contas): com
 * mais usuários que isso, a conta procurada simplesmente "não existia" e a
 * função falhava calada. A troca de senha do super admin já fazia assim.
 */
export async function acharUsuarioPorEmail(
  cliente: ClienteAdmin,
  email: string,
): Promise<{ id: string } | null> {
  const alvo = email.toLowerCase().trim();
  for (let pagina = 1; pagina <= 20; pagina++) {
    const { data, error } = await cliente.auth.admin.listUsers({ page: pagina, perPage: 1000 });
    if (error) throw new Error(error.message);
    const achado = (data?.users ?? []).find((u: { email?: string }) => u.email?.toLowerCase() === alvo);
    if (achado) return { id: achado.id };
    if ((data?.users ?? []).length < 1000) break;
  }
  return null;
}
