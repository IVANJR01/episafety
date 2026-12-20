import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface AppShellProps {
  sidebar: ReactNode;
  mobileHeader?: ReactNode;
  pageHeader?: ReactNode;
  bottomNav?: ReactNode;
  overlay?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Casca visual do aplicativo autenticado.
 *
 * Não decide permissão, rota nem empresa ativa: só organiza barra lateral,
 * cabeçalho, conteúdo e atalhos do celular. A regra de negócio continua em
 * AppLayout e nas páginas.
 */
export function AppShell({
  sidebar,
  mobileHeader,
  pageHeader,
  bottomNav,
  overlay,
  children,
  className,
}: AppShellProps) {
  return (
    <div className={cn("flex h-screen overflow-hidden bg-background", className)}>
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Ir para o conteúdo
      </a>
      {overlay}
      {sidebar}
      <main id="conteudo-principal" className="flex min-w-0 flex-1 flex-col overflow-auto pb-20 lg:pb-0">
        {mobileHeader}
        {pageHeader}
        {children}
      </main>
      {bottomNav}
    </div>
  );
}
