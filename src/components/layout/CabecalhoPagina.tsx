import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface CabecalhoPaginaProps {
  modulo?: string;
  titulo?: string;
  actions?: ReactNode;
  className?: string;
}

/**
 * Cabeçalho único da área autenticada: trilha do módulo + título da tela.
 * Não substitui o PageHeader interno das páginas; evita título duplicado
 * quando a página já desenha o próprio h1.
 */
export function CabecalhoPagina({ modulo, titulo, actions, className }: CabecalhoPaginaProps) {
  if (!modulo && !titulo && !actions) return null;
  return (
    <header
      className={cn(
        "hidden border-b border-border bg-card/80 px-8 py-3 lg:block",
        className,
      )}
    >
      <div className="mx-auto flex max-w-[112.5rem] items-center justify-between gap-4">
        <nav aria-label="Trilha" className="min-w-0 text-xs text-muted-foreground">
          <ol className="flex items-center gap-1.5">
            {modulo && <li className="truncate">{modulo}</li>}
            {modulo && titulo && titulo !== modulo && (
              <>
                <li aria-hidden className="opacity-50">/</li>
                <li className="truncate font-medium text-foreground">{titulo}</li>
              </>
            )}
            {!modulo && titulo && <li className="truncate font-medium text-foreground">{titulo}</li>}
          </ol>
        </nav>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
