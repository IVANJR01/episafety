import { useEffect, useState } from "react";
import { Rows3, Rows4 } from "lucide-react";
import { aplicarDensidade, lerDensidade, type DensidadeInterface } from "@/lib/densidade";
import { cn } from "@/lib/utils";

/** Alterna densidade confortável/compacta. Só apresentação; não muda dado. */
export function DensidadeToggle({ compacto, className }: { compacto?: boolean; className?: string }) {
  const [densidade, setDensidade] = useState<DensidadeInterface>("comfortable");

  useEffect(() => {
    const atual = lerDensidade();
    setDensidade(atual);
    aplicarDensidade(atual);
  }, []);

  const proxima: DensidadeInterface = densidade === "compact" ? "comfortable" : "compact";
  const rotulo = densidade === "compact" ? "Densidade compacta" : "Densidade confortável";

  return (
    <button
      type="button"
      onClick={() => {
        setDensidade(proxima);
        aplicarDensidade(proxima);
      }}
      className={cn(
        "flex items-center gap-2 rounded-lg text-xs text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground",
        compacto ? "w-full justify-center p-2.5" : "w-full px-3 py-2",
        className,
      )}
      aria-pressed={densidade === "compact"}
      aria-label={rotulo}
      title={rotulo}
    >
      {densidade === "compact" ? <Rows4 className="h-4 w-4" /> : <Rows3 className="h-4 w-4" />}
      {!compacto && <span>{densidade === "compact" ? "Compacta" : "Confortável"}</span>}
    </button>
  );
}
