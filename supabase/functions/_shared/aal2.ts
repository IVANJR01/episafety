export interface AdminUserLookupClient {
  auth: {
    admin: {
      getUserById: (id: string) => Promise<{
        data: { user?: { factors?: Array<{ status?: string }> } | null } | null;
        error: unknown;
      }>;
    };
  };
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Exige sessão em AAL2 quando o administrador já possui fator MFA verificado no Supabase Auth.
 */
export async function exigirAal2SeMfaAtivo(
  admin: AdminUserLookupClient,
  userId: string,
  token: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data?.user) {
    return { ok: false, status: 401, error: "Sessão administrativa inválida" };
  }

  const factors = Array.isArray(data.user.factors) ? data.user.factors : [];
  const temMfaVerificado = factors.some((f) => f?.status === "verified");
  if (!temMfaVerificado) {
    return { ok: true };
  }

  const payload = decodeJwtPayload(token);
  if (payload?.aal !== "aal2") {
    return {
      ok: false,
      status: 403,
      error: "Confirme a autenticação em duas etapas (MFA/AAL2) antes de executar esta operação administrativa",
    };
  }

  return { ok: true };
}

/**
 * Exige obrigatoriamente fator MFA verificado e sessão em AAL2.
 * Usuários sem MFA ou apenas com fator pendente (unverified) são bloqueados com 403.
 */
export async function exigirAal2Obrigatorio(
  admin: AdminUserLookupClient,
  userId: string,
  token: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data?.user) {
    return { ok: false, status: 401, error: "Sessão administrativa inválida" };
  }

  const factors = Array.isArray(data.user.factors) ? data.user.factors : [];
  const temMfaVerificado = factors.some((f) => f?.status === "verified");
  if (!temMfaVerificado) {
    return {
      ok: false,
      status: 403,
      error: "Ative a autenticação em duas etapas (MFA/TOTP) em /setup-mfa antes de executar esta operação administrativa",
    };
  }

  const payload = decodeJwtPayload(token);
  if (payload?.aal !== "aal2") {
    return {
      ok: false,
      status: 403,
      error: "Confirme a autenticação em duas etapas (MFA/AAL2) antes de executar esta operação administrativa",
    };
  }

  return { ok: true };
}
