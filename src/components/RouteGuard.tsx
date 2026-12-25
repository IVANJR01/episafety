import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useMfaStatus } from "@/hooks/useMfaStatus";
import { deveExigirAal2Admin } from "@/lib/aal2";
import { podeAcessarMenu } from "@/lib/acessoMenu";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface RouteGuardProps {
  /** Chave do módulo em permissions.ts / menuNavegacao.ts. */
  moduleKey?: string;
  /** Exige perfil Super Admin real (isSuperAdmin). */
  requireSuperAdmin?: boolean;
  /** Exige perfil administrativo (Super Admin ou Principal da empresa). */
  requireAdmin?: boolean;
  children: ReactNode;
}

/**
 * Protege rotas internas contra acesso direto pela URL quando o usuário não
 * possui permissão no módulo ou nível administrativo exigido.
 */
export function RouteGuard({
  moduleKey,
  requireSuperAdmin = false,
  requireAdmin = false,
  children,
}: RouteGuardProps) {
  const { loading, isSuperAdmin, isPrincipal, modulosPermitidos } = useAuth();
  const mfa = useMfaStatus();
  const location = useLocation();

  if (loading || (requireSuperAdmin && isSuperAdmin && mfa.loading)) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  let permitido = true;
  if (requireSuperAdmin) {
    permitido = isSuperAdmin;
  } else if (requireAdmin) {
    permitido = isSuperAdmin || isPrincipal;
  } else if (moduleKey) {
    permitido = podeAcessarMenu(moduleKey, {
      isSuperAdmin,
      isPrincipal,
      modulosPermitidos,
    });
  }

  if (permitido && requireSuperAdmin && isSuperAdmin && deveExigirAal2Admin(mfa)) {
    if (!location.pathname.startsWith("/setup-mfa")) {
      return <Navigate to="/setup-mfa" state={{ from: location.pathname }} replace />;
    }
    return null;
  }

  if (!permitido) {
    return (
      <div className="flex items-center justify-center py-12 px-4">
        <Card className="w-full max-w-md border-border shadow-[var(--shadow-card)]">
          <CardContent className="p-6 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-foreground">Acesso não autorizado</h1>
              <p className="text-sm text-muted-foreground">
                Você não possui permissão para acessar esta funcionalidade. Solicite ao administrador da empresa caso precise deste acesso.
              </p>
            </div>
            <Button asChild variant="outline" className="h-11 lg:h-9">
              <Link to="/">
                <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Voltar ao início
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
