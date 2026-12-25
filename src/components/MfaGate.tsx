import { Navigate, useLocation } from "react-router-dom";
import { useMfaStatus } from "@/hooks/useMfaStatus";
import { deveReterNoChallengeLogin } from "@/lib/aal2";
import type { ReactNode } from "react";

/**
 * Hard-block gate:
 * - Usuário com fator MFA verificado em AAL1 sempre completa verificação antes de navegar.
 * - Quando enforcement global está ativo e carência expirou sem TOTP, força /setup-mfa.
 */
export default function MfaGate({ children }: { children: ReactNode }) {
  const status = useMfaStatus();
  const location = useLocation();

  if (status.loading) return <>{children}</>;
  if (location.pathname.startsWith("/setup-mfa")) return <>{children}</>;
  if (deveReterNoChallengeLogin(status)) {
    return <Navigate to="/setup-mfa" replace />;
  }
  if (!status.required) return <>{children}</>;
  if (status.hasMfa) return <>{children}</>;
  if (!status.enforced) return <>{children}</>;

  return <Navigate to="/setup-mfa" replace />;
}
