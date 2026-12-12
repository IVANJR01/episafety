import React, { useState } from "react";
import { Building2, ChevronDown, ChevronRight, Layers, Pencil, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ArvoreEstrutura as Arvore, DadosEstrutura, GesEstrutura, NoFuncao, NoSetor,
  colaboradoresDoGes, rotuloGes, textoReal,
} from "@/lib/estruturaEmpresa";
import { CodigoGes, MarcaPendente, NumeroColaboradores, NumerosDoGes } from "./partes";

export type AlvoPainel = { tipo: "setor" | "funcao" | "ges"; id: string };

interface Props {
  arvore: Arvore;
  dados: DadosEstrutura;
  /** Setores abertos. `true` = todos. */
  abertos: Set<string> | true;
  onAlternar: (setorId: string) => void;
  onAbrir: (alvo: AlvoPainel) => void;
  onAdicionarFuncoes: (setorId: string) => void;
}

/**
 * A estrutura em árvore: Setor → Funções → GES → Colaboradores.
 *
 * Tudo é clicável e abre o painel lateral do item — não há aba para trocar.
 */
export function ArvoreEstrutura({ arvore, dados, abertos, onAlternar, onAbrir, onAdicionarFuncoes }: Props) {
  const estaAberto = (id: string) => abertos === true || abertos.has(id);

  return (
    <div className="space-y-3">
      {/* Raiz: a empresa e seus estabelecimentos. O setor ainda não tem
          estabelecimento no banco — dito aqui, em vez de inventar a ligação. */}
      <div className="rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Building2 className="h-4 w-4 text-primary" aria-hidden />
          <span className="font-semibold">Empresa ativa</span>
          {dados.estabelecimentos.map((e) => (
            <span key={e.id} className="rounded-md bg-muted px-2 py-0.5 text-xs">{e.nome}</span>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          Os setores ainda não são ligados a um estabelecimento no cadastro; por isso aparecem todos abaixo da empresa.
        </p>
      </div>

      {arvore.setores.map((ns) => (
        <CartaoSetor
          key={ns.setor.id} no={ns} dados={dados} aberto={estaAberto(ns.setor.id)}
          onAlternar={() => onAlternar(ns.setor.id)} onAbrir={onAbrir}
          onAdicionarFuncoes={() => onAdicionarFuncoes(ns.setor.id)}
        />
      ))}

      {arvore.funcoesSemSetor.length > 0 && (
        <section className="rounded-xl border border-dashed border-amber-300 bg-card p-3 dark:border-amber-900" aria-label="Funções sem setor">
          <h3 className="text-sm font-semibold">Funções sem setor</h3>
          <p className="text-xs text-muted-foreground">Abra a função para escolher o setor dela.</p>
          <ul className="mt-2 divide-y">
            {arvore.funcoesSemSetor.map((nf) => (
              <LinhaFuncao key={nf.funcao.id} no={nf} onAbrir={onAbrir} />
            ))}
          </ul>
        </section>
      )}

      {arvore.gesSemFuncao.length > 0 && (
        <section className="rounded-xl border border-dashed bg-card p-3" aria-label="GES sem função">
          <h3 className="text-sm font-semibold">Grupos sem nenhuma função</h3>
          <ul className="mt-2 space-y-1.5">
            {arvore.gesSemFuncao.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" className="text-left text-sm hover:underline" onClick={() => onAbrir({ tipo: "ges", id: g.id })}>
                  {rotuloGes(g)}
                </button>
                <NumerosDoGes contagem={colaboradoresDoGes(dados, g)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {arvore.setores.length === 0 && arvore.funcoesSemSetor.length === 0 && (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          Nenhum setor encontrado.
        </div>
      )}
    </div>
  );
}

function CartaoSetor({ no, dados, aberto, onAlternar, onAbrir, onAdicionarFuncoes }: {
  no: NoSetor; dados: DadosEstrutura; aberto: boolean;
  onAlternar: () => void; onAbrir: (a: AlvoPainel) => void; onAdicionarFuncoes: () => void;
}) {
  const semGes = no.funcoes.filter((f) => f.ges.length === 0).length;
  const corpoId = `setor-${no.setor.id}`;
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-sm" aria-label={`Setor ${no.setor.nome}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
        <button
          type="button" onClick={onAlternar} aria-expanded={aberto} aria-controls={corpoId}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {aberto ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
          <span className="truncate text-base font-semibold">{no.setor.nome}</span>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {no.funcoes.length} {no.funcoes.length === 1 ? "função" : "funções"}
          </span>
        </button>
        <div className="flex flex-wrap items-center gap-1.5">
          {no.ges.map((g) => (
            <button key={g.id} type="button" onClick={() => onAbrir({ tipo: "ges", id: g.id })}
              className="rounded-md border px-1.5 py-0.5 hover:border-primary" title={rotuloGes(g)}>
              <CodigoGes ges={g} />
            </button>
          ))}
          {no.funcoes.length === 0 && <MarcaPendente>Sem funções</MarcaPendente>}
          {semGes > 0 && <MarcaPendente>{semGes} sem GES</MarcaPendente>}
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={onAdicionarFuncoes} className="text-primary">
            <Plus className="mr-1 h-4 w-4" aria-hidden /> Funções
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onAbrir({ tipo: "setor", id: no.setor.id })}
            aria-label={`Editar setor ${no.setor.nome}`} title="Editar setor">
            <Pencil className="h-4 w-4 text-muted-foreground" aria-hidden />
          </Button>
        </div>
      </div>

      {aberto && (
        <div id={corpoId} className="border-t bg-muted/20 px-3 pb-3">
          {no.funcoes.length === 0 ? (
            <div className="py-4 text-center text-sm text-muted-foreground">
              Nenhuma função neste setor.{" "}
              <button type="button" className="font-medium text-primary hover:underline" onClick={onAdicionarFuncoes}>
                Cadastrar funções
              </button>
            </div>
          ) : (
            <ul className="divide-y">
              {no.funcoes.map((nf) => <LinhaFuncao key={nf.funcao.id} no={nf} onAbrir={onAbrir} />)}
            </ul>
          )}

          <div className="mt-2 space-y-2 border-t pt-2">
            {no.ges.map((g) => <ColaboradoresDoGes key={g.id} ges={g} dados={dados} onAbrir={onAbrir} />)}
            <ListaExpansivel
              titulo={<NumeroColaboradores contagem={no.colaboradores} />}
              nomes={no.colaboradores.colaboradores.map((c) => c.nome || "Sem nome")}
            />
          </div>
        </div>
      )}
    </section>
  );
}

function LinhaFuncao({ no, onAbrir }: { no: NoFuncao; onAbrir: (a: AlvoPainel) => void }) {
  const descricao = textoReal(no.funcao.descricao_atividades);
  return (
    <li className="grid gap-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
      <div className="min-w-0">
        <button type="button" onClick={() => onAbrir({ tipo: "funcao", id: no.funcao.id })}
          className="text-left text-sm font-medium hover:text-primary hover:underline">
          {no.funcao.nome}
        </button>
        {descricao
          ? <p className="line-clamp-1 text-xs text-muted-foreground" title={descricao}>{descricao}</p>
          : <p className="text-xs"><MarcaPendente>Sem descrição das atividades</MarcaPendente></p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {no.ges.length === 0 ? (
          <button type="button" onClick={() => onAbrir({ tipo: "funcao", id: no.funcao.id })}>
            <MarcaPendente>Sem GES · definir</MarcaPendente>
          </button>
        ) : no.ges.map((g) => (
          <button key={g.id} type="button" onClick={() => onAbrir({ tipo: "ges", id: g.id })}
            className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs hover:border-primary",
              no.ges.length > 1 && "border-amber-400")}>
            <Layers className="h-3 w-3 text-primary" aria-hidden /> {rotuloGes(g)}
          </button>
        ))}
        <NumeroColaboradores contagem={no.colaboradores} />
      </div>
    </li>
  );
}

function ColaboradoresDoGes({ ges, dados, onAbrir }: { ges: GesEstrutura; dados: DadosEstrutura; onAbrir: (a: AlvoPainel) => void }) {
  const c = colaboradoresDoGes(dados, ges);
  return (
    <ListaExpansivel
      titulo={(
        <span className="inline-flex flex-wrap items-center gap-2">
          <button type="button" onClick={(e) => { e.stopPropagation(); onAbrir({ tipo: "ges", id: ges.id }); }}
            className="text-xs font-medium hover:underline">
            {rotuloGes(ges)}
          </button>
          <NumerosDoGes contagem={c} />
        </span>
      )}
      nomes={c.vinculados.colaboradores.map((p) => p.nome || "Sem nome")}
    />
  );
}

/** Linha com um número e, se houver nomes, um "ver nomes" que abre a lista. */
function ListaExpansivel({ titulo, nomes }: { titulo: React.ReactNode; nomes: string[] }) {
  const [aberta, setAberta] = useState(false);
  return (
    <div className="text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Users className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        {titulo}
        {nomes.length > 0 && (
          <button type="button" onClick={() => setAberta((v) => !v)} className="text-primary hover:underline" aria-expanded={aberta}>
            {aberta ? "ocultar nomes" : "ver nomes"}
          </button>
        )}
      </div>
      {aberta && (
        <ul className="ml-5 mt-1 columns-1 gap-4 text-muted-foreground sm:columns-2">
          {[...nomes].sort((a, b) => a.localeCompare(b, "pt-BR")).map((n, i) => <li key={`${n}-${i}`}>{n}</li>)}
        </ul>
      )}
    </div>
  );
}
