/*
 * Quem pode criar usuário, vincular usuário a uma empresa e trocar senha
 * pelas funções `create-user` e `update-profile`.
 *
 * Por que existe (achados CRIT-03 e ALTO-01 da auditoria):
 *   - `create-user`, ao receber um e-mail que JÁ tinha conta, trocava a
 *     senha dessa conta e a mudava de empresa — sem conferir de quem era a
 *     conta. Um "principal" de qualquer empresa digitava o e-mail de alguém
 *     de outra empresa (ou do administrador do sistema), escolhia a senha e
 *     entrava na conta dele.
 *   - `update-profile` mudava de empresa QUALQUER usuário achado pelo
 *     e-mail, também sem conferir de quem era.
 *
 * A regra agora:
 *   1. Só quem está logado de verdade (a chave pública do site não é usuário).
 *   2. Mexer numa empresa: super admin, ou principal com a empresa na árvore
 *      dele (a própria e as filiais) — como já era na versão publicada.
 *   3. Mexer num usuário que JÁ existe: super admin; ou, para os outros, só
 *      se a conta ainda não tem empresa ou já é da árvore de quem pede — e
 *      nunca numa conta de super admin.
 *   4. Senha de conta que já existe NUNCA é trocada por aqui. Para isso há o
 *      "Esqueci minha senha" e a troca feita pelo Super Administrador.
 *   5. Na dúvida, nega: se a conferência falhar, a resposta é "não foi
 *      possível conferir", nunca "pode".
 *
 * Sem dependência de npm nem do Deno de propósito, para poder ser testado
 * pelo vitest junto com o resto do sistema.
 */

/** O que as funções precisam perguntar ao Supabase. Nos testes, é simulado. */
export interface ConsultasDeUsuario {
  /** Id do usuário dono do token, ou null se o token não é de um usuário. */
  usuarioDoToken(token: string): Promise<string | null>;
  ehSuperAdmin(userId: string): Promise<boolean>;
  ehPrincipal(userId: string): Promise<boolean>;
  /** A empresa é a do usuário ou uma filial dela? */
  naArvore(userId: string, empresaId: string): Promise<boolean>;
}

export interface Pedinte {
  userId: string;
  superAdmin: boolean;
  principal: boolean;
}

export type Negado = { ok: false; status: 400 | 401 | 403 | 409 | 503; erro: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ERRO_CONFERIR = "Não foi possível conferir a permissão agora. Tente de novo.";

/** O token do cabeçalho Authorization, sem o "Bearer ". Vazio se não houver. */
export function extrairToken(cabecalho: string | null | undefined): string {
  const m = /^Bearer\s+(.+)$/i.exec((cabecalho ?? "").trim());
  return m ? m[1].trim() : "";
}

/** Passo 1: quem está pedindo. */
export async function identificarPedinte(
  cabecalho: string | null | undefined,
  c: ConsultasDeUsuario,
): Promise<({ ok: true } & Pedinte) | Negado> {
  const token = extrairToken(cabecalho);
  if (!token) return { ok: false, status: 401, erro: "Sessão obrigatória" };
  let userId: string | null = null;
  try {
    userId = await c.usuarioDoToken(token);
  } catch {
    userId = null;
  }
  if (!userId) return { ok: false, status: 401, erro: "Sessão inválida" };
  try {
    const [superAdmin, principal] = await Promise.all([c.ehSuperAdmin(userId), c.ehPrincipal(userId)]);
    return { ok: true, userId, superAdmin: superAdmin === true, principal: principal === true };
  } catch {
    return { ok: false, status: 503, erro: ERRO_CONFERIR };
  }
}

/**
 * Passo 2: pode administrar usuários desta empresa?
 * Sem empresa informada, só o super admin (como na versão publicada).
 */
export async function podeAdministrarEmpresa(
  p: Pedinte,
  empresaId: unknown,
  c: ConsultasDeUsuario,
): Promise<true | Negado> {
  if (p.superAdmin) return true;
  if (empresaId === undefined || empresaId === null || empresaId === "") {
    return { ok: false, status: 403, erro: "Sem permissão administrativa para esta ação" };
  }
  if (typeof empresaId !== "string" || !UUID.test(empresaId)) {
    return { ok: false, status: 400, erro: "Empresa inválida" };
  }
  if (!p.principal) return { ok: false, status: 403, erro: "Sem permissão administrativa para esta ação" };
  try {
    if ((await c.naArvore(p.userId, empresaId)) === true) return true;
  } catch {
    return { ok: false, status: 503, erro: ERRO_CONFERIR };
  }
  return { ok: false, status: 403, erro: "Sem permissão administrativa para esta empresa" };
}

/**
 * Passo 3: pode mexer nesta conta que já existe?
 * `empresaAtual` é a empresa que está hoje no perfil da conta (ou null).
 */
export async function podeMexerNaConta(
  p: Pedinte,
  alvo: { userId: string; empresaAtual: string | null },
  c: ConsultasDeUsuario,
): Promise<true | Negado> {
  if (p.superAdmin) return true;
  const recusa: Negado = {
    ok: false,
    status: 409,
    erro: "Este e-mail já tem conta ligada a outra empresa. Só o administrador do sistema pode transferi-la.",
  };
  try {
    if ((await c.ehSuperAdmin(alvo.userId)) === true) return recusa;
    if (!alvo.empresaAtual) return true;
    if ((await c.naArvore(p.userId, alvo.empresaAtual)) === true) return true;
  } catch {
    return { ok: false, status: 503, erro: ERRO_CONFERIR };
  }
  return recusa;
}
