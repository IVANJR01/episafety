import React, { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useNucleoMestreSst } from "@/hooks/useNucleoMestreSst";
import { proximoCodigoGes } from "@/lib/sstEstrutura";
import { AlertCircle, Loader2, Search } from "lucide-react";

/**
 * O formulário ÚNICO de grupo de exposição (GES).
 *
 * Havia dois: um na aba GES e outro dentro do setor ("Novo GES neste Setor"),
 * cada um com campos, textos e regras diferentes — código obrigatório num,
 * escondido no outro; nome obrigatório num, opcional no outro; um marcava
 * TODAS as funções do setor de saída e as arrancava, sem avisar, do grupo em
 * que já estavam. Agora os dois botões abrem este mesmo formulário.
 *
 * Só três coisas são pedidas: nome, nº de trabalhadores e funções. O código é
 * o próximo da sequência; o critério de agrupamento é montado a partir das
 * funções na hora de gerar o PGR (`criterioDoGrupo`).
 */
export function GesFormDialog({
  open, onOpenChange, ges, setorId,
}: {
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
  /** Grupo a editar; ausente = novo grupo. */
  ges?: any | null;
  /** Setor de onde o formulário foi aberto: as funções dele vêm primeiro. */
  setorId?: string | null;
}) {
  const {
    gesList, funcoes, setores, gheFuncoes,
    saveGes, vincularGesSetor, definirFuncoesDoGes,
    // O GES só conta como salvo se o banco aceitou (sem cair no cache do
    // navegador): logo em seguida ele recebe setor e funções, que exigem o
    // GES gravado de verdade.
  } = useNucleoMestreSst({ exigirPersistencia: true });
  const { toast } = useToast();

  const [id, setId] = useState<string | undefined>();
  const [nome, setNome] = useState("");
  const [trabalhadores, setTrabalhadores] = useState<string>("");
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState("");
  const [avisoRepetido, setAvisoRepetido] = useState("");
  const [salvando, setSalvando] = useState(false);

  /** Em que grupo cada função está hoje. */
  const gesDaFuncao = useMemo(() => {
    const mapa = new Map<string, any>();
    for (const v of gheFuncoes as any[]) {
      if (!v.funcao_id) continue;
      const g = (gesList as any[]).find((x) => x.id === v.ghe_id);
      if (g) mapa.set(v.funcao_id, g);
    }
    return mapa;
  }, [gheFuncoes, gesList]);

  const nomeDoSetor = (sid?: string | null) =>
    (setores as any[]).find((s) => s.id === sid)?.nome ?? "";

  // Preenche ao abrir. Novo grupo aberto de um setor já vem com as funções
  // do setor que ainda não têm grupo — nunca as que já estão em outro.
  useEffect(() => {
    if (!open) return;
    setErro("");
    setAvisoRepetido("");
    setBusca("");
    if (ges) {
      setId(ges.id);
      const guardado = (ges.nome || "").trim();
      const ehSoCodigo = !guardado || guardado.toLowerCase() === String(ges.codigo || "").toLowerCase();
      setNome(ehSoCodigo ? "" : guardado);
      const manual = ges.trabalhadores ?? ges.quantidade_trabalhadores ?? ges.trabalhadores_expostos;
      setTrabalhadores(manual === null || manual === undefined || manual === "" ? "" : String(manual));
      setMarcadas(
        (gheFuncoes as any[]).filter((v) => v.ghe_id === ges.id && v.funcao_id).map((v) => v.funcao_id),
      );
    } else {
      setId(undefined);
      // Sugere o nome do setor — a não ser que já haja um grupo com ele:
      // aí o segundo grupo do setor precisa de nome próprio.
      const sugestao = setorId ? nomeDoSetor(setorId) : "";
      const jaUsado = (gesList as any[]).some(
        (g) => (g.nome || "").trim().toLowerCase() === sugestao.trim().toLowerCase(),
      );
      setNome(jaUsado ? "" : sugestao);
      setTrabalhadores("");
      setMarcadas(
        setorId
          ? (funcoes as any[]).filter((f) => f.setor_id === setorId && !gesDaFuncao.has(f.id)).map((f) => f.id)
          : [],
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ges?.id, setorId]);

  const codigo = ges?.codigo || proximoCodigoGes((gesList as any[]).map((g) => g.codigo));

  /** Funções agrupadas por setor, com o setor de origem primeiro. */
  const grupos = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const mapa = new Map<string, { setorId: string; setorNome: string; funcoes: any[] }>();
    for (const f of funcoes as any[]) {
      if (termo && !String(f.nome || "").toLowerCase().includes(termo)) continue;
      const sid = f.setor_id || "";
      if (!mapa.has(sid)) mapa.set(sid, { setorId: sid, setorNome: nomeDoSetor(sid) || "Sem setor", funcoes: [] });
      mapa.get(sid)!.funcoes.push(f);
    }
    // Primeiro o setor de onde se abriu, ou os setores das funções que o
    // grupo já tem — é onde a pessoa vai mexer.
    const primeiros = new Set<string>();
    if (setorId) primeiros.add(setorId);
    if (ges?.id) {
      const ids = new Set((gheFuncoes as any[]).filter((v) => v.ghe_id === ges.id).map((v) => v.funcao_id));
      (funcoes as any[]).forEach((f) => { if (ids.has(f.id) && f.setor_id) primeiros.add(f.setor_id); });
    }
    return [...mapa.values()].sort((a, b) => {
      const pa = primeiros.has(a.setorId) ? 0 : 1;
      const pb = primeiros.has(b.setorId) ? 0 : 1;
      return pa - pb || a.setorNome.localeCompare(b.setorNome, "pt-BR");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [funcoes, setores, busca, setorId, ges?.id, gheFuncoes]);

  const alternar = (fid: string, marcar: boolean) =>
    setMarcadas((prev) => (marcar ? [...new Set([...prev, fid])] : prev.filter((x) => x !== fid)));

  const alternarSetor = (lista: any[], marcar: boolean) =>
    setMarcadas((prev) => {
      const ids = lista.map((f) => f.id);
      return marcar ? [...new Set([...prev, ...ids])] : prev.filter((x) => !ids.includes(x));
    });

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro("");

    // Grupo repetido: avisa uma vez; clicar de novo em Salvar confirma.
    const nomeLimpo = nome.trim();
    if (!id && nomeLimpo && !avisoRepetido) {
      const igual = (gesList as any[]).find(
        (g) => (g.nome || "").trim().toLowerCase() === nomeLimpo.toLowerCase(),
      );
      if (igual) {
        setAvisoRepetido(
          `Já existe o grupo ${igual.codigo} “${igual.nome}”. Clique em Salvar de novo para criar outro mesmo assim.`,
        );
        return;
      }
    }

    setSalvando(true);
    try {
      const n = trabalhadores.trim() === "" ? null : Math.max(0, Math.trunc(Number(trabalhadores)));
      const salvo: any = await saveGes({
        id,
        codigo,
        // `nome` é NOT NULL. Em branco grava o código, que `nomeDoGrupo`
        // troca pelo nome do setor na hora de exibir.
        nome: nomeLimpo || codigo,
        trabalhadores: n,
        // Preserva o que o formulário não mostra: o espelho em ghe_ges
        // copiaria um campo ausente como vazio.
        ...(ges ? { criterio_agrupamento: ges.criterio_agrupamento ?? null, descricao: ges.descricao ?? null } : {}),
        _silencioso: true,
      } as any);
      // Guarda o id já: se o passo seguinte falhar, tentar de novo ATUALIZA
      // este grupo em vez de criar um segundo igual.
      setId(salvo.id);

      if (setorId) {
        await vincularGesSetor({ ges_id: salvo.id, setor_id: setorId, nome: nomeDoSetor(setorId) });
      }
      await definirFuncoesDoGes({ ges_id: salvo.id, funcao_ids: marcadas, _silencioso: true });

      toast({ title: id ? "Grupo atualizado" : "Grupo criado", description: `${codigo} · ${marcadas.length} função(ões).` });
      onOpenChange(false);
    } catch (err: any) {
      setErro(err?.message || "Não foi possível salvar o grupo.");
    } finally {
      setSalvando(false);
    }
  };

  const totalFuncoes = (funcoes as any[]).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Sem foco automático no Nome: no celular ele abria o teclado e
          rolava o formulário, escondendo os rótulos atrás do título. */}
      <DialogContent className="sm:max-w-[520px] max-h-[92vh] flex flex-col" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{ges ? "Editar grupo" : "Novo grupo"} <span className="font-mono text-primary">{codigo}</span></DialogTitle>
          <DialogDescription>Marque as funções que têm a mesma exposição.</DialogDescription>
        </DialogHeader>

        <form onSubmit={salvar} className="flex min-h-0 flex-1 flex-col gap-4">
          {erro && (
            <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{erro}</span>
            </div>
          )}
          {avisoRepetido && (
            <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{avisoRepetido}</span>
            </div>
          )}

          <div className="grid grid-cols-[1fr_120px] gap-3">
            <div>
              <Label htmlFor="ges-nome" className="text-xs">Nome</Label>
              <Input
                id="ges-nome" className="mt-1"
                value={nome}
                onChange={(e) => { setNome(e.target.value); setAvisoRepetido(""); }}
                placeholder="Em branco = nome do setor"
              />
            </div>
            <div>
              <Label htmlFor="ges-trab" className="text-xs">Trabalhadores</Label>
              <Input
                id="ges-trab" className="mt-1" type="number" min={0} inputMode="numeric"
                value={trabalhadores}
                onChange={(e) => setTrabalhadores(e.target.value)}
                placeholder={ges?.trabalhadores_cadastrados != null ? String(ges.trabalhadores_cadastrados) : "Ex: 7"}
              />
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">Funções <span className="text-muted-foreground">({marcadas.length} marcadas)</span></Label>
              {totalFuncoes > 10 && (
                <div className="relative w-40">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" className="h-8 pl-7 text-xs" />
                </div>
              )}
            </div>
            <div className="min-h-[120px] flex-1 overflow-y-auto rounded-md border">
              {grupos.length === 0 ? (
                <p className="p-4 text-center text-xs text-muted-foreground">
                  {totalFuncoes === 0 ? "Nenhuma função cadastrada ainda." : "Nenhuma função encontrada."}
                </p>
              ) : grupos.map((g) => {
                const todas = g.funcoes.every((f) => marcadas.includes(f.id));
                return (
                  <div key={g.setorId} className="border-b last:border-b-0">
                    <div className="sticky top-0 z-10 flex items-center justify-between bg-muted/80 px-2.5 py-1.5 backdrop-blur">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g.setorNome}</span>
                      <button
                        type="button" className="text-[11px] font-medium text-primary hover:underline"
                        onClick={() => alternarSetor(g.funcoes, !todas)}
                      >
                        {todas ? "Desmarcar" : "Marcar todas"}
                      </button>
                    </div>
                    {g.funcoes.map((f) => {
                      const marcada = marcadas.includes(f.id);
                      const atual = gesDaFuncao.get(f.id);
                      const emOutro = atual && atual.id !== id;
                      return (
                        <label key={f.id} className="flex cursor-pointer items-center gap-2.5 px-2.5 py-2 text-sm hover:bg-muted/50">
                          <input
                            type="checkbox" className="h-4 w-4 rounded border-input"
                            checked={marcada}
                            onChange={(e) => alternar(f.id, e.target.checked)}
                          />
                          <span className="min-w-0 flex-1 truncate">{f.nome}</span>
                          {emOutro && (
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] ${marcada ? "bg-amber-100 text-amber-800" : "bg-muted text-muted-foreground"}`}
                              title={marcada ? `Sai de ${atual.codigo} e vem para este grupo` : `Hoje em ${atual.codigo}`}
                            >
                              {marcada ? `sai de ${atual.codigo}` : atual.codigo}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>Cancelar</Button>
            <Button type="submit" disabled={salvando}>
              {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
