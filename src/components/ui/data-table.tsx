import * as React from "react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface DataTableProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  /** Altura máxima com rolagem interna; o cabeçalho permanece visível. */
  maxHeightClass?: string;
}

/**
 * Envelope de tabela operacional.
 *
 * Garante rolagem horizontal, cabeçalho grudado e colunas de identificação
 * e ações visíveis. Não busca dado nem altera coluna de negócio.
 */
export function DataTable({ children, className, maxHeightClass = "max-h-[70vh]", ...props }: DataTableProps) {
  return (
    <div
      className={cn(
        "data-table relative w-full overflow-auto rounded-md border border-border bg-card",
        maxHeightClass,
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export const colunaIdentificacao =
  "sticky left-0 z-20 bg-card shadow-[inset_-1px_0_0_hsl(var(--border))]";

export const colunaAcoes =
  "sticky right-0 z-20 bg-card text-right shadow-[inset_1px_0_0_hsl(var(--border))]";

interface DataTableActionsProps {
  label: string;
  children: React.ReactNode;
}

/** Menu único de ações da linha — alvos maiores e coluna mais estreita. */
export function DataTableActions({ label, children }: DataTableActionsProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-9 w-9"
          aria-label={label}
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[10rem]">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
