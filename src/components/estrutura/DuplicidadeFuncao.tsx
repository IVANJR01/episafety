import React from "react";
import { AlertTriangle } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { FuncaoSemelhante, rotuloGes } from "@/lib/estruturaEmpresa";

/**
 * Aviso de função com nome igual ou parecido já cadastrada.
 *
 * Mostra cada uma com o setor e o GES atual, oferece usar a que já existe e
 * só deixa criar outra com confirmação explícita. Não junta, não troca e não
 * apaga nada sozinho.
 */
export function AvisoDuplicidadeFuncao({ semelhantes, onUsar, rotuloUsar = "Usar esta", confirmado, onConfirmar, idConfirmacao }: {
  semelhantes: FuncaoSemelhante[];
  onUsar: (funcaoId: string) => void;
  rotuloUsar?: string;
  confirmado: boolean;
  onConfirmar: (v: boolean) => void;
  idConfirmacao: string;
}) {
  if (semelhantes.length === 0) return null;
  const igual = semelhantes.some((s) => s.tipo === "igual");
  return (
    <div role="group" aria-label="Funções parecidas já cadastradas"
      className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
      <p className="flex items-start gap-1.5 font-semibold">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        {igual ? "Já existe função com este nome." : "Já existe função com nome parecido."}
      </p>
      <ul className="mt-1.5 space-y-1.5">
        {semelhantes.slice(0, 4).map((s) => (
          <li key={s.funcao.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded bg-background/70 px-2 py-1.5 text-foreground">
            <span className="min-w-0 break-words">
              <span className="font-medium">{s.funcao.nome}</span>
              <span className="block text-muted-foreground">
                Setor: {s.setorNome || "sem setor"} · GES: {s.ges.length ? s.ges.map(rotuloGes).join(", ") : "sem GES"}
              </span>
            </span>
            <button type="button" onClick={() => onUsar(s.funcao.id)}
              className="min-h-9 shrink-0 rounded-md border border-primary/40 px-2.5 font-medium text-primary hover:bg-primary/10"
              aria-label={`${rotuloUsar}: ${s.funcao.nome}${s.setorNome ? ` (${s.setorNome})` : ""}`}>
              {rotuloUsar}
            </button>
          </li>
        ))}
      </ul>
      <label htmlFor={idConfirmacao} className="mt-2 flex min-h-9 cursor-pointer items-start gap-2">
        <Checkbox id={idConfirmacao} checked={confirmado} onCheckedChange={(v) => onConfirmar(v === true)} className="mt-0.5" />
        <span>É outra função. Quero criar mesmo assim.</span>
      </label>
    </div>
  );
}
