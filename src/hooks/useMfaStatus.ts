import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { hasVerifiedMfaFactor, isCurrentLevelAal2 } from "@/lib/aal2";

export interface MfaStatus {
  loading: boolean;
  required: boolean;
  hasMfa: boolean;
  isAal2: boolean;
  enforced: boolean;
  graceDaysRemaining: number;
  graceUntil: string | null;
}

const DEFAULT: MfaStatus = {
  loading: true,
  required: false,
  hasMfa: false,
  isAal2: false,
  enforced: false,
  graceDaysRemaining: 0,
  graceUntil: null,
};

interface MfaRequiredRpcResponse {
  required?: boolean;
  enforced?: boolean;
  grace_until?: string | null;
  grace_days_remaining?: number | null;
}

/**
 * Server-truth MFA status for the current user.
 * - `required` comes from server-side role check (super_admin / principal / admin).
 * - `enforced` becomes true after the grace period expires.
 */
export function useMfaStatus(): MfaStatus {
  const { user, session } = useAuth();
  const userId = user?.id ?? null;
  const accessToken = session?.access_token ?? null;
  const [state, setState] = useState<MfaStatus>(DEFAULT);

  useEffect(() => {
    let cancelled = false;
    if (!userId || !accessToken) {
      setState({ ...DEFAULT, loading: false });
      return;
    }

    (async () => {
      try {
        // Kill-switch do enforcement de MFA.
        //
        // DESLIGADO POR PADRÃO (2026-07-27), a pedido, enquanto o sistema está em
        // implantação. Não é apenas o banner: com enforcement ligado, o MfaGate
        // redireciona TODAS as rotas para /setup-mfa assim que o prazo de carência
        // vence, e o MfaActionButton bloqueia publicar/assinar PGR, LTCAT, PPP e
        // eSocial. Remover só o banner deixaria o bloqueio chegar sem aviso.
        //
        // Para religar: defina VITE_MFA_ENFORCEMENT_ENABLED=true no ambiente, ou
        // troque o padrão abaixo de "false" para "true". Nada mais precisa mudar —
        // toda a infraestrutura de MFA continua no lugar.
        const enforcementFlag = (import.meta.env.VITE_MFA_ENFORCEMENT_ENABLED ?? "false")
          .toString()
          .toLowerCase();
        const enforcementEnabled = enforcementFlag !== "false" && enforcementFlag !== "0";

        const [{ data: rpc }, { data: factors }, { data: aal }] = await Promise.all([
          supabase.rpc("mfa_required_for_current_user"),
          supabase.auth.mfa.listFactors(),
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        ]);

        if (cancelled) return;
        const rpcData = (rpc ?? null) as MfaRequiredRpcResponse | null;
        const required = enforcementEnabled && Boolean(rpcData?.required);
        const enforced = enforcementEnabled && Boolean(rpcData?.enforced);
        const graceUntil = rpcData?.grace_until ?? null;
        const graceDaysRemaining = rpcData?.grace_days_remaining ?? 0;
        const hasMfa = hasVerifiedMfaFactor(factors);
        const isAal2 = isCurrentLevelAal2(aal);

        setState({
          loading: false,
          required,
          hasMfa,
          isAal2,
          enforced,
          graceDaysRemaining,
          graceUntil,
        });
      } catch {
        if (!cancelled) setState({ ...DEFAULT, loading: false });
      }
    })();

    return () => { cancelled = true; };
  }, [userId, accessToken]);

  return state;
}
