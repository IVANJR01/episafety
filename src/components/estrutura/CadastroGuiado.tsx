import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, CheckCircle2, Circle, Loader2, Plus, Trash2, XCircle } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  funcoesPorGes, nomesSemelhantes, rotuloGes, sugerirDescricoes, sugerirGesParaFuncao,
} from "@/lib/estruturaEmpresa";
import {
  EscolhaGes, IdsGravados, Passo, RascunhoEstrutura, funcoesValidas, gravarEstruturaGuiada,
  gruposUsados, idsVazios, validarRascunho,
} from "@/lib/gravarEstruturaGuiada";
import type { EstruturaEmpresa } from "@/hooks/useEstruturaEmpresa";
import { MarcaPendente, SeloSugestao } from "./partes";

const ETAPAS = ["Setor", "Funções", "GES", "Revisão"] as const;

let sequencia = 0;
const novaChave = (prefixo: string) => `${prefixo}-${Date.now().toString(36)}-${(sequencia++).toString(36)}`;

const rascunhoInicial = (setorId?: string | null, setorNome?: string): RascunhoEstrutura => ({
  setor: setorId ? { modo: "existente", id: setorId, nome: setorNome ?? "" } : { modo: "novo", nome: "", descricao: "" },
  funcoes: [{ chave: novaChave("f"), nome: "", descricao: "" }],
  gruposNovos: [],
  gesDaFuncao: {},
});

/**
 * Cadastro guiado: setor → funções → GES → revisão, num painel só.
 *
 * Nada é gravado antes da última etapa. Nada é associado a GES sem a pessoa
 * escolher. Se uma gravação falhar, a tela diz o que ficou gravado e o que não.
 */
export function CadastroGuiado({ aberto, setorInicial, estrutura, onFechar }: {
  aberto: boolean;
  setorInicial?: string | null;
  estrutura: EstruturaEmpresa;
  onFechar: () => void;
}) {
  const { dados, nucleo } = estrutura;
  const nomeSetorInicial = dados.setores.find((s) => s.id === setorInicial)?.nome;
  const [etapa, setEtapa] = useState(0);
  const [r, setR] = useState<RascunhoEstrutura>(() => rascunhoInicial(setorInicial, nomeSetorInicial));
  const [ids, setIds] = useState<IdsGravados>(idsVazios());
  const [passos, setPassos] = useState<Passo[] | null>(null);
  const [gravando, setGravando] = useState(false);
  const [terminou, setTerminou] = useState(false);
  const [erros, setErros] = useState<string[]>([]);

  // Reabrir começa do zero (ou do setor de onde se abriu).
  useEffect(() => {
    if (!aberto) return;
    setR(rascunhoInicial(setorInicial, nomeSetorInicial));
    setEtapa(setorInicial ? 1 : 0);
    setIds(idsVazios());
    setPassos(null);
    setTerminou(false);
    setErros([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, setorInicial]);

  const setorId = r.setor.modo === "existente" ? r.setor.id : null;
  const setorNome = r.setor.modo === "existente" ? r.setor.nome : r.setor.nome.trim();

  const avancar = () => {
    const problemas: string[] = [];
    if (etapa === 0) {
      if (r.setor.modo === "novo" && !r.setor.nome.trim()) problemas.push("Informe o nome do setor.");
      if (r.setor.modo === "existente" && !r.setor.id) problemas.push("Escolha o setor.");
    }
    if (etapa === 1 && funcoesValidas(r).length === 0) problemas.push("Cadastre ao menos uma função.");
    if (etapa === 2) problemas.push(...validarRascunho(r).filter((e) => e.includes("grupo")));
    setErros(problemas);
    if (problemas.length === 0) setEtapa((e) => Math.min(e + 1, ETAPAS.length - 1));
  };

  const gravar = async () => {
    const problemas = validarRascunho(r);
    setErros(problemas);
    if (problemas.length) return;
    setGravando(true);
    const res = await gravarEstruturaGuiada(r, {
      salvarAmbiente: (a) => nucleo.salvarAmbienteNoBanco(a as any) as any,
      salvarSetor: (s) => nucleo.salvarSetorNoBanco(s as any) as any,
      salvarFuncao: (f) => nucleo.salvarFuncaoNoBanco(f as any) as any,
      salvarGes: (g) => nucleo.salvarGesNoBanco(g as any) as any,
      vincularGesSetor: (v) => nucleo.vincularGesSetor(v),
      definirFuncoesDoGes: (v) => nucleo.definirFuncoesDoGes({ ...v, _silencioso: true } as any),
      funcoesAtuaisDoGes: (gid) => funcoesPorGes(dados).get(gid) ?? [],
      codigosExistentes: dados.ges.map((g) => String(g.codigo ?? "")),
    }, ids);
    setIds(res.ids);
    setPassos(res.passos);
    setTerminou(res.ok);
    setGravando(false);
  };

  const recomecar = () => {
    setR(rascunhoInicial());
    setIds(idsVazios());
    setPassos(null);
    setTerminou(false);
    setErros([]);
    setEtapa(0);
  };

  return (
    <Sheet open={aberto} onOpenChange={(v) => { if (!v && !gravando) onFechar(); }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <SheetHeader className="border-b px-5 py-4 text-left">
          <SheetTitle>Montar estrutura</SheetTitle>
          <SheetDescription>Setor, funções e grupos de exposição — nada é gravado antes da revisão.</SheetDescription>
          <ol className="flex gap-1 pt-2" aria-label="Etapas">
            {ETAPAS.map((nome, i) => (
              <li key={nome} className="flex-1">
                <button type="button" disabled={i > etapa || !!passos} onClick={() => setEtapa(i)}
                  aria-current={i === etapa ? "step" : undefined}
                  className={cn("w-full border-t-4 pt-1.5 text-left text-xs font-medium",
                    i < etapa ? "border-primary text-foreground" : i === etapa ? "border-primary text-primary" : "border-muted text-muted-foreground")}>
                  {i + 1}. {nome}
                </button>
              </li>
            ))}
          </ol>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {passos ? (
            <ResultadoGravacao passos={passos} ok={terminou} />
          ) : (
            <>
              {etapa === 0 && <EtapaSetor r={r} setR={setR} estrutura={estrutura} />}
              {etapa === 1 && <EtapaFuncoes r={r} setR={setR} estrutura={estrutura} setorId={setorId} />}
              {etapa === 2 && <EtapaGes r={r} setR={setR} estrutura={estrutura} setorId={setorId} setorNome={setorNome} />}
              {etapa === 3 && <EtapaRevisao r={r} estrutura={estrutura} setorNome={setorNome} />}
            </>
          )}
          {erros.length > 0 && (
            <div role="alert" className="mt-4 flex gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <ul>{erros.map((e) => <li key={e}>{e}</li>)}</ul>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3">
          {passos ? (
            terminou ? (
              <>
                <Button variant="outline" onClick={recomecar}>Cadastrar outro setor</Button>
                <Button onClick={onFechar}>Ver na estrutura</Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={() => setPassos(null)} disabled={gravando}>Voltar à revisão</Button>
                <Button onClick={gravar} disabled={gravando}>
                  {gravando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />} Tentar de novo
                </Button>
              </>
            )
          ) : (
            <>
              <Button variant="ghost" onClick={() => (etapa === 0 ? onFechar() : setEtapa(etapa - 1))} disabled={gravando}>
                {etapa === 0 ? "Cancelar" : "Voltar"}
              </Button>
              {etapa < ETAPAS.length - 1 ? (
                <Button onClick={avancar}>Continuar</Button>
              ) : (
                <Button onClick={gravar} disabled={gravando}>
                  {gravando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />} Salvar e continuar
                </Button>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

type PropsEtapa = {
  r: RascunhoEstrutura;
  setR: React.Dispatch<React.SetStateAction<RascunhoEstrutura>>;
  estrutura: EstruturaEmpresa;
};

/* ─── 1. Setor ───────────────────────────────────────────────────────────── */

function EtapaSetor({ r, setR, estrutura }: PropsEtapa) {
  const { dados } = estrutura;
  const setores = [...dados.setores].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const parecidos = r.setor.modo === "novo" ? nomesSemelhantes(r.setor.nome, dados.setores) : [];
  const usarExistente = (id: string) => {
    const s = dados.setores.find((x) => x.id === id);
    if (s) setR((p) => ({ ...p, setor: { modo: "existente", id: s.id, nome: s.nome } }));
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de setor">
        {(["novo", "existente"] as const).map((modo) => (
          <button key={modo} type="button" role="radio" aria-checked={r.setor.modo === modo}
            disabled={modo === "existente" && setores.length === 0}
            onClick={() => setR((p) => ({
              ...p,
              setor: modo === "novo" ? { modo: "novo", nome: "", descricao: "" } : { modo: "existente", id: "", nome: "" },
            }))}
            className={cn("rounded-lg border p-3 text-left text-sm disabled:opacity-50",
              r.setor.modo === modo ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:border-primary/50")}>
            <span className="font-medium">{modo === "novo" ? "Setor novo" : "Setor já cadastrado"}</span>
            <span className="block text-xs text-muted-foreground">
              {modo === "novo" ? "Criar o setor agora" : "Acrescentar funções a um setor"}
            </span>
          </button>
        ))}
      </div>

      {r.setor.modo === "novo" ? (
        <>
          <div>
            <Label htmlFor="guiado-setor-nome">Nome do setor</Label>
            <Input id="guiado-setor-nome" autoFocus value={r.setor.nome} className="mt-1" placeholder="Ex.: COSTURA"
              onChange={(e) => setR((p) => ({ ...p, setor: { ...(p.setor as any), nome: e.target.value } }))} />
            {parecidos.length > 0 && (
              <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                {parecidos[0].tipo === "igual" ? "Já existe um setor com este nome:" : "Há setor com nome parecido:"}{" "}
                {parecidos.slice(0, 3).map((p) => (
                  <button key={p.item.id} type="button" onClick={() => usarExistente(p.item.id)}
                    className="mr-2 font-semibold underline">usar “{p.item.nome}”</button>
                ))}
              </div>
            )}
          </div>
          <div>
            <Label htmlFor="guiado-setor-desc">Descrição do ambiente <span className="font-normal text-muted-foreground">(opcional)</span></Label>
            <Textarea id="guiado-setor-desc" rows={3} className="mt-1" value={r.setor.descricao}
              placeholder="Ex.: galpão com máquinas de costura, iluminação artificial e ventilação natural."
              onChange={(e) => setR((p) => ({ ...p, setor: { ...(p.setor as any), descricao: e.target.value } }))} />
            <p className="mt-1 text-xs text-muted-foreground">Usada na caracterização do ambiente no PGR.</p>
          </div>
        </>
      ) : (
        <div>
          <Label>Setor</Label>
          <Select value={r.setor.id || undefined} onValueChange={usarExistente}>
            <SelectTrigger className="mt-1" aria-label="Setor"><SelectValue placeholder="Escolha o setor" /></SelectTrigger>
            <SelectContent>
              {setores.map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}

      <p className="rounded-md bg-muted/60 p-2.5 text-xs text-muted-foreground">
        Estabelecimento: o cadastro ainda não liga setores a um estabelecimento. O setor fica na empresa ativa.
      </p>
    </div>
  );
}

/* ─── 2. Funções ─────────────────────────────────────────────────────────── */

function EtapaFuncoes({ r, setR, estrutura, setorId }: PropsEtapa & { setorId: string | null }) {
  const { dados } = estrutura;
  const ultimoRef = useRef<HTMLInputElement>(null);
  const [focarUltimo, setFocarUltimo] = useState(false);
  useEffect(() => {
    if (focarUltimo) { ultimoRef.current?.focus(); setFocarUltimo(false); }
  }, [focarUltimo, r.funcoes.length]);

  const existentes = setorId ? dados.funcoes.filter((f) => f.setor_id === setorId) : [];
  const alterar = (chave: string, campo: "nome" | "descricao", valor: string) =>
    setR((p) => ({ ...p, funcoes: p.funcoes.map((f) => (f.chave === chave ? { ...f, [campo]: valor } : f)) }));
  const adicionar = () => {
    setR((p) => ({ ...p, funcoes: [...p.funcoes, { chave: novaChave("f"), nome: "", descricao: "" }] }));
    setFocarUltimo(true);
  };
  const remover = (chave: string) =>
    setR((p) => {
      const { [chave]: _fora, ...resto } = p.gesDaFuncao;
      const funcoes = p.funcoes.filter((f) => f.chave !== chave);
      return { ...p, funcoes: funcoes.length ? funcoes : [{ chave: novaChave("f"), nome: "", descricao: "" }], gesDaFuncao: resto };
    });

  return (
    <div className="space-y-4">
      {existentes.length > 0 && (
        <div className="rounded-md bg-muted/60 p-2.5 text-xs">
          <span className="font-medium">Já cadastradas neste setor:</span>{" "}
          <span className="text-muted-foreground">{existentes.map((f) => f.nome).join(", ")}</span>
        </div>
      )}
      <ol className="space-y-3">
        {r.funcoes.map((f, i) => {
          const semelhantes = nomesSemelhantes(f.nome, dados.funcoes);
          const sugestoes = sugerirDescricoes(dados, f.nome).filter((t) => t !== f.descricao.trim());
          const ultimo = i === r.funcoes.length - 1;
          return (
            <li key={f.chave} className="rounded-lg border p-3">
              <div className="flex items-start gap-2">
                <span className="mt-2 w-5 shrink-0 text-xs font-semibold text-muted-foreground">{i + 1}.</span>
                <div className="min-w-0 flex-1 space-y-2">
                  <Input ref={ultimo ? ultimoRef : undefined} value={f.nome} placeholder="Nome da função"
                    aria-label={`Nome da função ${i + 1}`}
                    onChange={(e) => alterar(f.chave, "nome", e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (ultimo && f.nome.trim()) adicionar(); } }} />
                  {semelhantes.length > 0 && (
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                      {semelhantes[0].tipo === "igual" ? "Já existe função com este nome" : "Nome parecido com"}:{" "}
                      {semelhantes.slice(0, 3).map((s) => {
                        const setor = dados.setores.find((x) => x.id === s.item.setor_id)?.nome;
                        return `${s.item.nome}${setor ? ` (${setor})` : ""}`;
                      }).join(", ")}.
                    </p>
                  )}
                  <Textarea value={f.descricao} rows={2} placeholder="Descrição das atividades (pode completar depois)"
                    aria-label={`Descrição da função ${i + 1}`}
                    onChange={(e) => alterar(f.chave, "descricao", e.target.value)} />
                  {sugestoes.length > 0 && (
                    <div className="rounded-md border border-dashed p-2 text-xs">
                      <div className="mb-1 flex items-center gap-2"><SeloSugestao /> texto já escrito para outra função com este nome</div>
                      <p className="line-clamp-2 text-muted-foreground">{sugestoes[0]}</p>
                      <button type="button" className="mt-1 font-medium text-primary hover:underline"
                        onClick={() => alterar(f.chave, "descricao", sugestoes[0])}>Usar este texto (editável)</button>
                    </div>
                  )}
                </div>
                <Button type="button" size="icon" variant="ghost" onClick={() => remover(f.chave)}
                  aria-label={`Remover função ${i + 1}`} title="Remover da lista">
                  <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden />
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      <Button type="button" variant="outline" onClick={adicionar} className="w-full border-dashed">
        <Plus className="mr-1 h-4 w-4" aria-hidden /> Adicionar outra função
      </Button>
      <p className="text-xs text-muted-foreground">Dica: Enter no nome da última função abre a próxima.</p>
    </div>
  );
}

/* ─── 3. GES ─────────────────────────────────────────────────────────────── */

const DEPOIS = "depois";

function EtapaGes({ r, setR, estrutura, setorId, setorNome }: PropsEtapa & { setorId: string | null; setorNome: string }) {
  const { dados } = estrutura;
  const composicao = useMemo(() => funcoesPorGes(dados), [dados]);
  const nomeFuncao = new Map(dados.funcoes.map((f) => [f.id, f.nome]));
  const sugestoes = sugerirGesParaFuncao(dados, setorId);
  const idsSugeridos = new Set(sugestoes.map((s) => s.ges.id));
  const outros = [...dados.ges].filter((g) => !idsSugeridos.has(g.id))
    .sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), "pt-BR", { numeric: true }));

  const valor = (e?: EscolhaGes) => (!e || e.tipo === "depois" ? DEPOIS : e.tipo === "existente" ? `e:${e.gesId}` : `n:${e.chave}`);
  const escolher = (chave: string, v: string) => setR((p) => ({
    ...p,
    gesDaFuncao: {
      ...p.gesDaFuncao,
      [chave]: v === DEPOIS ? { tipo: "depois" } : v.startsWith("e:") ? { tipo: "existente", gesId: v.slice(2) } : { tipo: "novo", chave: v.slice(2) },
    },
  }));
  const criarGrupo = () => {
    const jaUsado = dados.ges.some((g) => String(g.nome ?? "").trim().toLowerCase() === setorNome.toLowerCase())
      || r.gruposNovos.some((g) => g.nome.trim().toLowerCase() === setorNome.toLowerCase());
    setR((p) => ({
      ...p, gruposNovos: [...p.gruposNovos, { chave: novaChave("g"), nome: jaUsado ? "" : setorNome, trabalhadores: null }],
    }));
  };
  const alterarGrupo = (chave: string, campo: "nome" | "trabalhadores", v: string) => setR((p) => ({
    ...p,
    gruposNovos: p.gruposNovos.map((g) => (g.chave !== chave ? g : campo === "nome" ? { ...g, nome: v }
      : { ...g, trabalhadores: v.trim() === "" || !/^\d+$/.test(v.trim()) ? null : Number(v.trim()) })),
  }));
  const removerGrupo = (chave: string) => setR((p) => {
    const gesDaFuncao = { ...p.gesDaFuncao };
    for (const [k, e] of Object.entries(gesDaFuncao)) if (e.tipo === "novo" && e.chave === chave) gesDaFuncao[k] = { tipo: "depois" };
    return { ...p, gruposNovos: p.gruposNovos.filter((g) => g.chave !== chave), gesDaFuncao };
  });

  const descreverGes = (gid: string) => {
    const fs = (composicao.get(gid) ?? []).map((id) => nomeFuncao.get(id)).filter(Boolean);
    return fs.length ? fs.join(", ") : "sem funções";
  };

  return (
    <div className="space-y-5">
      <p className="rounded-md border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200">
        Um GES reúne funções com a <strong>mesma exposição</strong> (NR-01). Estar no mesmo setor não basta.
        As sugestões abaixo só mostram o que já existe no setor; a escolha é sua. “Decidir depois” deixa a função sem GES e ela aparece nas pendências.
      </p>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Grupos novos</h3>
          <Button type="button" size="sm" variant="outline" onClick={criarGrupo}>
            <Plus className="mr-1 h-4 w-4" aria-hidden /> Criar grupo novo
          </Button>
        </div>
        {r.gruposNovos.length === 0 && <p className="text-xs text-muted-foreground">Nenhum grupo novo.</p>}
        {r.gruposNovos.map((g, i) => (
          <div key={g.chave} className="flex flex-wrap items-end gap-2 rounded-md border p-2">
            <div className="min-w-[10rem] flex-1">
              <Label className="text-xs" htmlFor={`gn-${g.chave}`}>Nome do grupo novo {i + 1}</Label>
              <Input id={`gn-${g.chave}`} value={g.nome} onChange={(e) => alterarGrupo(g.chave, "nome", e.target.value)} className="mt-1 h-9" />
            </div>
            <div className="w-28">
              <Label className="text-xs" htmlFor={`gt-${g.chave}`}>Trabalhadores</Label>
              <Input id={`gt-${g.chave}`} inputMode="numeric" placeholder="—" className="mt-1 h-9"
                defaultValue={g.trabalhadores ?? ""} onChange={(e) => alterarGrupo(g.chave, "trabalhadores", e.target.value)} />
            </div>
            <Button type="button" size="icon" variant="ghost" onClick={() => removerGrupo(g.chave)} aria-label={`Remover grupo novo ${i + 1}`}>
              <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden />
            </Button>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">GES de cada função</h3>
        <ul className="divide-y rounded-md border">
          {funcoesValidas(r).map((f) => (
            <li key={f.chave} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_16rem] sm:items-center">
              <span className="text-sm font-medium">{f.nome.trim()}</span>
              <Select value={valor(r.gesDaFuncao[f.chave])} onValueChange={(v) => escolher(f.chave, v)}>
                <SelectTrigger aria-label={`GES de ${f.nome.trim()}`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={DEPOIS}>Decidir depois (sem GES)</SelectItem>
                  {r.gruposNovos.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>Grupos novos</SelectLabel>
                      {r.gruposNovos.map((g, i) => (
                        <SelectItem key={g.chave} value={`n:${g.chave}`}>Novo: {g.nome.trim() || `grupo ${i + 1}`}</SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  {sugestoes.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>Sugestões (mesmo setor)</SelectLabel>
                      {sugestoes.map((s) => (
                        <SelectItem key={s.ges.id} value={`e:${s.ges.id}`}>{rotuloGes(s.ges)} — {descreverGes(s.ges.id)}</SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  {outros.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>Outros grupos</SelectLabel>
                      {outros.map((g) => (
                        <SelectItem key={g.id} value={`e:${g.id}`}>{rotuloGes(g)} — {descreverGes(g.id)}</SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                </SelectContent>
              </Select>
            </li>
          ))}
        </ul>
        {sugestoes.length > 0 && (
          <ul className="space-y-1 text-xs text-muted-foreground">
            {sugestoes.map((s) => (
              <li key={s.ges.id} className="flex flex-wrap items-center gap-2"><SeloSugestao /> {rotuloGes(s.ges)}: {s.motivo}.</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ─── 4. Revisão ─────────────────────────────────────────────────────────── */

function EtapaRevisao({ r, estrutura, setorNome }: { r: RascunhoEstrutura; estrutura: EstruturaEmpresa; setorNome: string }) {
  const { dados } = estrutura;
  const funcoes = funcoesValidas(r);
  const grupos = gruposUsados(r);
  const nomeGes = (f: { chave: string }) => {
    const e = r.gesDaFuncao[f.chave];
    if (!e || e.tipo === "depois") return null;
    if (e.tipo === "existente") return rotuloGes(dados.ges.find((g) => g.id === e.gesId));
    const g = r.gruposNovos.find((x) => x.chave === e.chave);
    return `Novo: ${g?.nome.trim() || "grupo"}`;
  };
  const semGes = funcoes.filter((f) => !nomeGes(f)).length;
  const semDescricao = funcoes.filter((f) => !f.descricao.trim()).length;
  const gruposSemTrab = grupos.filter((g) => g.trabalhadores === null).length;
  const descartados = r.gruposNovos.length - grupos.length;

  return (
    <div className="space-y-5">
      <dl className="grid gap-1 text-sm">
        <div className="flex gap-2"><dt className="text-muted-foreground">Setor:</dt>
          <dd className="font-semibold">{setorNome} <span className="font-normal text-muted-foreground">({r.setor.modo === "novo" ? "novo" : "já cadastrado"})</span></dd></div>
      </dl>

      <div className="overflow-hidden rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2">Função</th><th className="px-3 py-2">Descrição</th><th className="px-3 py-2">GES</th></tr>
          </thead>
          <tbody className="divide-y">
            {funcoes.map((f) => (
              <tr key={f.chave} className="align-top">
                <td className="px-3 py-2 font-medium">{f.nome.trim()}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground">
                  {f.descricao.trim() ? <span className="line-clamp-3">{f.descricao.trim()}</span> : <MarcaPendente>Sem descrição</MarcaPendente>}
                </td>
                <td className="px-3 py-2 text-xs">{nomeGes(f) ?? <MarcaPendente>Decidir depois</MarcaPendente>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {grupos.length > 0 && (
        <div className="text-sm">
          <h3 className="font-semibold">Grupos novos</h3>
          <ul className="mt-1 list-inside list-disc text-muted-foreground">
            {grupos.map((g) => (
              <li key={g.chave}>{g.nome.trim()} — trabalhadores: {g.trabalhadores ?? "não informado"}</li>
            ))}
          </ul>
        </div>
      )}

      {(semGes > 0 || semDescricao > 0 || gruposSemTrab > 0 || descartados > 0) && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-semibold">Pode salvar assim. Vai ficar pendente:</p>
          <ul className="mt-1 list-inside list-disc">
            {semGes > 0 && <li>{semGes} função(ões) sem GES</li>}
            {semDescricao > 0 && <li>{semDescricao} função(ões) sem descrição das atividades</li>}
            {gruposSemTrab > 0 && <li>{gruposSemTrab} grupo(s) sem nº de trabalhadores</li>}
            {descartados > 0 && <li>{descartados} grupo(s) novo(s) sem nenhuma função não serão criados</li>}
          </ul>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        A gravação é feita em etapas. Se alguma falhar, você verá exatamente o que ficou gravado e poderá tentar de novo sem duplicar.
      </p>
    </div>
  );
}

function ResultadoGravacao({ passos, ok }: { passos: Passo[]; ok: boolean }) {
  return (
    <div className="space-y-4">
      <div role={ok ? "status" : "alert"} className={cn("flex gap-2 rounded-md border p-3 text-sm",
        ok ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
          : "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200")}>
        {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
        {ok ? "Tudo gravado no banco." : "A gravação parou num erro. O que está marcado como gravado já está no banco; o resto não."}
      </div>
      <ol className="space-y-1.5">
        {passos.map((p, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            {p.estado === "feito" ? <Check className="mt-0.5 h-4 w-4 text-emerald-600" aria-label="gravado" />
              : p.estado === "falhou" ? <XCircle className="mt-0.5 h-4 w-4 text-red-600" aria-label="falhou" />
                : <Circle className="mt-0.5 h-4 w-4 text-muted-foreground" aria-label="não gravado" />}
            <span>
              {p.rotulo}
              <span className="ml-1 text-xs text-muted-foreground">
                {p.estado === "feito" ? "— gravado" : p.estado === "falhou" ? "— falhou" : "— não gravado"}
              </span>
              {p.erro && <span className="block text-xs text-red-700 dark:text-red-400">{p.erro}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
