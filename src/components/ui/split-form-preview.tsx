import { useState, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SplitFormPreviewProps {
  form: ReactNode;
  preview: ReactNode;
  previewTitle?: string;
  className?: string;
}

/**
 * Formulário à esquerda e prévia à direita, em proporção 7/5 no desktop.
 * A prévia gruda na rolagem. Zoom altera só a leitura, sem disparar salvamento.
 */
export function SplitFormPreview({
  form,
  preview,
  previewTitle = "Prévia",
  className,
}: SplitFormPreviewProps) {
  const [zoom, setZoom] = useState(100);

  return (
    <div className={cn("grid items-start gap-4 lg:grid-cols-12", className)}>
      <section className="lg:col-span-7" aria-label="Formulário">
        {form}
      </section>
      <aside
        className="lg:col-span-5 lg:sticky lg:top-4"
        aria-label={previewTitle}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-muted-foreground">{previewTitle}</p>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="icon"
              variant="outline"
              className="h-8 w-8"
              aria-label="Diminuir zoom da prévia"
              onClick={() => setZoom((z) => Math.max(80, z - 10))}
            >
              <Minus className="h-3.5 w-3.5" />
            </Button>
            <span className="w-10 text-center text-xs tabular-nums text-muted-foreground">{zoom}%</span>
            <Button
              type="button"
              size="icon"
              variant="outline"
              className="h-8 w-8"
              aria-label="Aumentar zoom da prévia"
              onClick={() => setZoom((z) => Math.min(140, z + 10))}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
        {/* zoom escala o texto inteiro. font-size em % não mexe em text-sm. */}
        <div style={{ zoom: zoom / 100 }}>{preview}</div>
      </aside>
    </div>
  );
}
