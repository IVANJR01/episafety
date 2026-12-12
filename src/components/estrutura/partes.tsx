import React from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { Contagem, ContagemGes, EXPLICACAO_ORIGEM, GesEstrutura } from "@/lib/estruturaEmpresa";

/**
 * Número de colaboradores que diz de onde veio.
 *
 * Contagem pelo TEXTO do cadastro leva "≈" e a palavra "estimado": é uma
 * comparação de nomes, não um vínculo. A explicação completa fica na dica.
 */
export function NumeroColaboradores({ contagem, className }: { contagem: Contagem; className?: string }) {
  const estimado = contagem.origem === "texto_setor" || contagem.origem === "texto_cargo";
  const onde = contagem.origem === "texto_setor" ? "pelo setor escrito" : contagem.origem === "texto_cargo" ? "pelo cargo escrito" : "com o GES no cadastro";
  return (
    <span
      className={cn("inline-flex items-center gap-1 text-xs text-muted-foreground", className)}
      title={EXPLICACAO_ORIGEM[contagem.origem]}
    >
      <span className="font-medium text-foreground tabular-nums">{estimado ? "≈ " : ""}{contagem.quantidade}</span>
      <span>{contagem.quantidade === 1 ? "colaborador" : "colaboradores"} {onde}</span>
      {estimado && <Info className="h-3 w-3 shrink-0" aria-hidden />}
    </span>
  );
}

/** Os dois números do GES, lado a lado e nunca somados. */
export function NumerosDoGes({ contagem, className }: { contagem: ContagemGes; className?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground", className)}>
      <span title={EXPLICACAO_ORIGEM.vinculo_ges}>
        <span className="font-medium text-foreground tabular-nums">{contagem.vinculados.quantidade}</span> com o GES no cadastro
      </span>
      <span aria-hidden>·</span>
      <span title={EXPLICACAO_ORIGEM.informado}>
        informado no grupo:{" "}
        {contagem.informado === null
          ? <span className="font-medium text-amber-700 dark:text-amber-400">não informado</span>
          : <span className="font-medium text-foreground tabular-nums">{contagem.informado}</span>}
      </span>
    </span>
  );
}

export function CodigoGes({ ges, className }: { ges: GesEstrutura; className?: string }) {
  return (
    <span className={cn("font-mono text-xs font-semibold text-primary", className)}>
      {ges.codigo || "GES"}
    </span>
  );
}

/** Selo "Sugestão" — tudo que o sistema propõe leva este selo. */
export function SeloSugestao({ className }: { className?: string }) {
  return (
    <span className={cn(
      "inline-flex items-center rounded-full border border-sky-300 bg-sky-50 px-1.5 py-0 text-[10px] font-semibold uppercase tracking-wide text-sky-800",
      "dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300",
      className,
    )}
    >
      Sugestão
    </span>
  );
}

/** Aviso âmbar discreto ("Sem GES", "Sem descrição"). */
export function MarcaPendente({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn(
      "inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200",
      "dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-900",
      className,
    )}
    >
      {children}
    </span>
  );
}
