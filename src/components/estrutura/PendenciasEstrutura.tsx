import React, { useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AlvoPendencia, CATEGORIA_DO_TIPO, CategoriaPendencia, GRUPO_PENDENCIA, ORDEM_CATEGORIAS, Pendencia, ROTULO_CATEGORIA,
  TipoPendencia,
} from "@/lib/estruturaEmpresa";

/*
 * As pendências vêm em três blocos (impeditivas, técnicas, complementares).
 * Dentro de cada bloco, esta é a ordem dos tipos.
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
    return ORDEM_CATEGORIAS.map((c) => ({
      categoria: c,
      tipos: ORDEM.filter((t) => CATEGORIA_DO_TIPO[t] === c && mapa.has(t)).map((t) => ({ tipo: t, itens: mapa.get(t)! })),
    })).filter((c) => c.tipos.length > 0);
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
    <div className="space-y-4">
      {grupos.map((c) => (
        <section key={c.categoria} aria-label={`Pendências ${ROTULO_CATEGORIA[c.categoria].titulo.toLowerCase()}`} className="space-y-2">
          <CabecalhoCategoria categoria={c.categoria} total={c.tipos.reduce((n, t) => n + t.itens.length, 0)} />
          {c.tipos.map((g) => (
            <GrupoPendencias key={g.tipo} tipo={g.tipo} itens={g.itens} inicialAberto={c.categoria !== "complementar"}
              onCorrigir={onCorrigir} />
          ))}
        </section>
      ))}
    </div>
  );
}

const COR_CATEGORIA: Record<CategoriaPendencia, string> = {
  impeditiva: "bg-red-600",
  tecnica: "bg-amber-500",
  complementar: "bg-slate-400",
};

function CabecalhoCategoria({ categoria, total }: { categoria: CategoriaPendencia; total: number }) {
  const r = ROTULO_CATEGORIA[categoria];
  return (
    <div className="flex items-start gap-2 px-0.5">
      <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", COR_CATEGORIA[categoria])} aria-hidden />
      <div className="min-w-0">
        <h3 className="text-sm font-semibold">{r.titulo} <span className="font-normal text-muted-foreground">({total})</span></h3>
        <p className="text-xs text-muted-foreground">{r.explicacao}</p>
      </div>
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
        className="flex min-h-11 w-full items-center gap-2 px-3 py-2.5 text-left">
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
                <p className="break-words text-sm">{p.titulo}</p>
                <p className="text-xs text-muted-foreground">{p.detalhe}</p>
              </div>
              <Button size="sm" variant="outline" className="min-h-9 shrink-0 px-2.5 text-xs" onClick={() => onCorrigir(p.alvo)}
                aria-label={`${p.alvo.tipo === "limpeza" ? "Revisar" : p.alvo.tipo === "colaboradores" ? "Abrir" : "Corrigir"}: ${p.titulo}`}>
                {p.alvo.tipo === "limpeza" ? "Revisar" : p.alvo.tipo === "colaboradores" ? "Abrir" : "Corrigir"}
              </Button>
            </li>
          ))}
          {itens.length > VISIVEIS && (
            <li className="px-3 py-2">
              <button type="button" className="min-h-8 text-xs font-medium text-primary hover:underline" onClick={() => setTodos((v) => !v)}>
                {todos ? "Mostrar menos" : `Mostrar mais ${itens.length - VISIVEIS}`}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
