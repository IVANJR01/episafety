import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type KpiTone = "neutral" | "success" | "warning" | "danger" | "info";

interface KpiCardProps {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  tone?: KpiTone;
  hint?: string;
  loading?: boolean;
  className?: string;
}

const tomIcone: Record<KpiTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-destructive/10 text-destructive",
  info: "bg-info/10 text-info",
};

/**
 * Indicador sóbrio: superfície branca, borda fina e acento só no ícone/status.
 * O número usa tabular-nums para a coluna não dançar.
 */
export function KpiCard({
  label,
  value,
  icon: Icon,
  tone = "neutral",
  hint,
  loading = false,
  className,
}: KpiCardProps) {
  return (
    <Card className={cn("border-border shadow-[var(--shadow-card)]", className)}>
      <CardContent className="flex items-start gap-3 p-4">
        {Icon && (
          <div className={cn("rounded-md p-2", tomIcone[tone])}>
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
        )}
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          {loading ? (
            <Skeleton className="mt-1.5 h-7 w-16" aria-label="Carregando indicador" />
          ) : (
            <p className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight text-foreground">
              {value}
            </p>
          )}
          {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
