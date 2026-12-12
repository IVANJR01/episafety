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
  onAdicionarFuncao: (setorId: string) => void;
}

/**
 * A estrutura em árvore: Setor → Funções → GES → Colaboradores.
 *
 * Tudo é clicável e abre o painel lateral do item — não há aba para trocar.
 */
export function ArvoreEstrutura({ arvore, dados, abertos, onAlternar, onAbrir, onAdicionarFuncao }: Props) {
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
          onAdicionarFuncao={() => onAdicionarFuncao(ns.setor.id)}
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
                <button type="button" className="min-h-8 break-words text-left text-sm hover:underline" onClick={() => onAbrir({ tipo: "ges", id: g.id })}>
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

function CartaoSetor({ no, dados, aberto, onAlternar, onAbrir, onAdicionarFuncao }: {
  no: NoSetor; dados: DadosEstrutura; aberto: boolean;
  onAlternar: () => void; onAbrir: (a: AlvoPainel) => void; onAdicionarFuncao: () => void;
}) {
  const semGes = no.funcoes.filter((f) => f.ges.length === 0).length;
  const corpoId = `setor-${no.setor.id}`;
  const nFuncoes = `${no.funcoes.length} ${no.funcoes.length === 1 ? "função" : "funções"}`;
  return (
    <section className="rounded-xl border bg-card shadow-sm" aria-label={`Setor ${no.setor.nome}`}>
      {/* Cabeçalho em blocos empilhados no celular (nome | GES | ações) e em
          linha só a partir de telas largas. Nada é cortado: o nome quebra linha. */}
      <div className="flex flex-col gap-2.5 p-3 lg:flex-row lg:items-center lg:gap-4">
        <div className="flex min-w-0 items-start gap-2 lg:flex-1">
          <h3 className="min-w-0 break-words text-base font-semibold leading-snug">{no.setor.nome}</h3>
          <span className="mt-0.5 shrink-0 whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{nFuncoes}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" aria-label="GES do setor">
          {no.ges.length === 0 && no.funcoes.length > 0 && <span className="text-xs text-muted-foreground">Nenhum GES</span>}
          {no.ges.map((g) => (
            <button key={g.id} type="button" onClick={() => onAbrir({ tipo: "ges", id: g.id })}
              className="inline-flex min-h-8 items-center whitespace-nowrap rounded-md border px-2 hover:border-primary"
              title={rotuloGes(g)} aria-label={`Abrir ${rotuloGes(g)}`}>
              <CodigoGes ges={g} />
            </button>
          ))}
          {no.funcoes.length === 0 && <MarcaPendente>Sem funções</MarcaPendente>}
          {semGes > 0 && <MarcaPendente className="whitespace-nowrap">{semGes} sem GES</MarcaPendente>}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={onAlternar} aria-expanded={aberto} aria-controls={corpoId}
            aria-label={`${aberto ? "Fechar" : "Abrir"} setor ${no.setor.nome}`} className="min-h-10">
            {aberto ? <ChevronDown className="mr-1 h-4 w-4" aria-hidden /> : <ChevronRight className="mr-1 h-4 w-4" aria-hidden />}
            {aberto ? "Fechar" : "Abrir"}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onAdicionarFuncao} className="min-h-10 text-primary"
            aria-label={`Adicionar função ao setor ${no.setor.nome}`}>
            <Plus className="mr-1 h-4 w-4" aria-hidden /> Adicionar função
          </Button>
        </div>
      </div>

      {aberto && (
        <div id={corpoId} className="border-t bg-muted/20 px-3 pb-3">
          {no.funcoes.length === 0 ? (
            <div className="py-4 text-center text-sm text-muted-foreground">
              Nenhuma função neste setor.{" "}
              <button type="button" className="min-h-9 font-medium text-primary hover:underline" onClick={onAdicionarFuncao}>
                Cadastrar a primeira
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
          <div className="mt-3 border-t pt-3">
            <Button type="button" size="sm" variant="ghost" className="min-h-10"
              onClick={() => onAbrir({ tipo: "setor", id: no.setor.id })} aria-label={`Editar setor ${no.setor.nome}`}>
              <Pencil className="mr-1.5 h-4 w-4" aria-hidden /> Editar setor
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function LinhaFuncao({ no, onAbrir }: { no: NoFuncao; onAbrir: (a: AlvoPainel) => void }) {
  const descricao = textoReal(no.funcao.descricao_atividades);
  const abrir = () => onAbrir({ tipo: "funcao", id: no.funcao.id });
  return (
    <li className="space-y-1.5 py-3">
      <div className="flex items-start justify-between gap-2">
        <button type="button" onClick={abrir}
          className="min-w-0 break-words text-left text-sm font-medium hover:text-primary hover:underline">
          {no.funcao.nome}
        </button>
        <Button type="button" size="sm" variant="outline" onClick={abrir} className="min-h-9 shrink-0"
          aria-label={`Editar função ${no.funcao.nome}`}>
          <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden /> Editar
        </Button>
      </div>
      {descricao
        ? <p className="line-clamp-2 break-words text-xs text-muted-foreground" title={descricao}>{descricao}</p>
        : <p className="text-xs"><MarcaPendente>Sem descrição das atividades</MarcaPendente></p>}
      <div className="flex flex-wrap items-center gap-2">
        {no.ges.length === 0 ? (
          <button type="button" onClick={abrir} className="min-h-8" aria-label={`Definir GES de ${no.funcao.nome}`}>
            <MarcaPendente>Sem GES · definir</MarcaPendente>
          </button>
        ) : no.ges.map((g) => (
          <button key={g.id} type="button" onClick={() => onAbrir({ tipo: "ges", id: g.id })}
            className={cn("inline-flex min-h-8 max-w-full items-center gap-1 rounded-md border px-2 text-left text-xs hover:border-primary",
              no.ges.length > 1 && "border-amber-400")}>
            <Layers className="h-3 w-3 shrink-0 text-primary" aria-hidden /> <span className="break-words">{rotuloGes(g)}</span>
          </button>
        ))}
        {no.ges.length > 1 && <MarcaPendente>Em {no.ges.length} GES</MarcaPendente>}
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
      <div className="flex items-start gap-2">
        <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {titulo}
        {nomes.length > 0 && (
          <button type="button" onClick={() => setAberta((v) => !v)} className="min-h-8 text-primary hover:underline" aria-expanded={aberta}>
            {aberta ? "ocultar nomes" : "ver nomes"}
          </button>
        )}
        </div>
      </div>
      {aberta && (
        <ul className="ml-5 mt-1 columns-1 gap-4 text-muted-foreground sm:columns-2">
          {[...nomes].sort((a, b) => a.localeCompare(b, "pt-BR")).map((n, i) => <li key={`${n}-${i}`}>{n}</li>)}
        </ul>
      )}
    </div>
  );
}
