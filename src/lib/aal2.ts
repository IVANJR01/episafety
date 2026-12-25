/**
 * Helpers puros de verificação MFA / AAL2 no cliente.
 *
 * Fatores TOTP pendentes (`status !== "verified"`) nunca são considerados ativos,
 * e sessões AAL1 de contas com fator verificado devem sempre concluir TOTP.
 */

export interface MfaFactorSummary {
  status?: string | null;
}

export interface MfaFactorsList {
  totp?: MfaFactorSummary[] | null;
}

export interface AuthenticatorAssuranceSummary {
  currentLevel?: string | null;
  nextLevel?: string | null;
}

export function hasVerifiedMfaFactor(factors?: MfaFactorsList | null): boolean {
  return (factors?.totp ?? []).some((f) => f?.status === "verified");
}

export function isCurrentLevelAal2(aal?: AuthenticatorAssuranceSummary | null): boolean {
  return aal?.currentLevel === "aal2";
}

export function deveReterNoChallengeLogin(params: { hasMfa: boolean; isAal2: boolean }): boolean {
  return params.hasMfa && !params.isAal2;
}

export function deveExigirAal2Admin(params: { hasMfa: boolean; isAal2: boolean }): boolean {
  return !params.hasMfa || !params.isAal2;
}
