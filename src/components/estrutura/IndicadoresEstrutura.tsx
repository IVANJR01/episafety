import React from "react";
import { AlertTriangle, Briefcase, Building2, LayoutGrid, Layers, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { Indicadores } from "@/lib/estruturaEmpresa";

interface Cartao {
  rotulo: string;
  valor: number;
  detalhe?: string;
  icone: React.ElementType;
  destaque?: boolean;
  onClick?: () => void;
}

/** Os seis números do topo. O de pendências leva até a lista. */
export function IndicadoresEstrutura({ indicadores, onVerPendencias }: {
  indicadores: Indicadores;
  onVerPendencias?: () => void;
}) {
  const cartoes: Cartao[] = [
    { rotulo: "Estabelecimentos", valor: indicadores.estabelecimentos, icone: Building2 },
    { rotulo: "Setores", valor: indicadores.setores, icone: LayoutGrid },
    { rotulo: "Funções", valor: indicadores.funcoes, icone: Briefcase },
    { rotulo: "GES", valor: indicadores.ges, icone: Layers },
    {
      rotulo: "Colaboradores ativos", valor: indicadores.colaboradores, icone: Users,
      detalhe: `${indicadores.colaboradoresComGes} com GES no cadastro`,
    },
    {
      rotulo: "Pendências", valor: indicadores.pendencias, icone: AlertTriangle,
      destaque: indicadores.pendencias > 0, onClick: onVerPendencias,
      detalhe: indicadores.pendencias > 0 ? "Ver o que falta" : "Nada pendente",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" role="list" aria-label="Indicadores da estrutura">
      {cartoes.map((c) => {
        const Icone = c.icone;
        const conteudo = (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">{c.rotulo}</span>
              <Icone className={cn("h-4 w-4", c.destaque ? "text-amber-600" : "text-primary/70")} aria-hidden />
            </div>
            <div className={cn("mt-1 text-2xl font-bold tabular-nums", c.destaque ? "text-amber-700 dark:text-amber-400" : "text-foreground")}>
              {c.valor}
            </div>
            {c.detalhe && <div className="mt-0.5 break-words text-xs text-muted-foreground">{c.detalhe}</div>}
          </>
        );
        const classe = cn(
          "rounded-xl border bg-card p-3 text-left shadow-sm",
          c.destaque && "border-amber-300 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/30",
        );
        return c.onClick ? (
          <button key={c.rotulo} role="listitem" type="button" onClick={c.onClick}
            className={cn(classe, "transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
            {conteudo}
          </button>
        ) : (
          <div key={c.rotulo} role="listitem" className={classe}>{conteudo}</div>
        );
      })}
    </div>
  );
}
