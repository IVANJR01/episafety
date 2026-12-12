import React, { useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AlvoPendencia, GRUPO_PENDENCIA, Pendencia, TipoPendencia } from "@/lib/estruturaEmpresa";

/*
 * Ordem dos grupos: primeiro o que impede o PGR de sair certo (função sem
 * GES, GES vazio), depois completar cadastro, por último o que é só conferir.
 */
const ORDEM: TipoPendencia[] = [
  "funcao_sem_ges", "funcao_em_varios_ges", "ges_sem_funcao", "funcao_sem_setor",
  "setor_sem_funcao", "funcao_sem_descricao", "ges_sem_trabalhadores", "nomes_iguais",
  "colaboradores_sem_ges", "ges_trabalhadores_divergentes", "nomes_parecidos",
  "colaboradores_setor_desconhecido",
];

const VISIVEIS = 4;

export function PendenciasEstrutura({ pendencias, onCorrigir }: {
  pendencias: Pendencia[];
  onCorrigir: (alvo: AlvoPendencia) => void;
}) {
  const grupos = useMemo(() => {
    const mapa = new Map<TipoPendencia, Pendencia[]>();
    for (const p of pendencias) {
      if (!mapa.has(p.tipo)) mapa.set(p.tipo, []);
      mapa.get(p.tipo)!.push(p);
    }
    return ORDEM.filter((t) => mapa.has(t)).map((t) => ({ tipo: t, itens: mapa.get(t)! }));
  }, [pendencias]);

  if (pendencias.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm">
        <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden />
        Nenhuma pendência na estrutura.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {grupos.map((g, i) => (
        <GrupoPendencias key={g.tipo} tipo={g.tipo} itens={g.itens} inicialAberto={i < 3} onCorrigir={onCorrigir} />
      ))}
    </div>
  );
}

function GrupoPendencias({ tipo, itens, inicialAberto, onCorrigir }: {
  tipo: TipoPendencia; itens: Pendencia[]; inicialAberto: boolean; onCorrigir: (a: AlvoPendencia) => void;
}) {
  const [aberto, setAberto] = useState(inicialAberto);
  const [todos, setTodos] = useState(false);
  const confira = itens[0]?.nivel === "confira";
  const mostrados = todos ? itens : itens.slice(0, VISIVEIS);

  return (
    <section className="rounded-xl border bg-card" aria-label={GRUPO_PENDENCIA[tipo]}>
      <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
        {aberto ? <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden />
          : <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />}
        <span className="flex-1 text-sm font-medium">{GRUPO_PENDENCIA[tipo]}</span>
        <span className={cn(
          "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
          confira ? "bg-muted text-muted-foreground" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
        )}>
          {itens.length}
        </span>
      </button>
      {aberto && (
        <ul className="divide-y border-t">
          {mostrados.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm" title={p.titulo}>{p.titulo}</p>
                <p className="text-xs text-muted-foreground">{p.detalhe}</p>
              </div>
              <Button size="sm" variant="outline" className="h-7 shrink-0 px-2 text-xs" onClick={() => onCorrigir(p.alvo)}>
                {p.alvo.tipo === "limpeza" ? "Revisar" : p.alvo.tipo === "colaboradores" ? "Abrir" : "Corrigir"}
              </Button>
            </li>
          ))}
          {itens.length > VISIVEIS && (
            <li className="px-3 py-2">
              <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => setTodos((v) => !v)}>
                {todos ? "Mostrar menos" : `Mostrar mais ${itens.length - VISIVEIS}`}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
