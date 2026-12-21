/*
 * Atalho da ciência complementar. A lista continua só do histórico:
 * o diálogo unificado de /entregas é que junta entrega atual e histórico.
 * A data original não muda, e a assinatura vale só para o que estiver marcado.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, PenLine } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import FullscreenSignature from "@/components/FullscreenSignature";
import { isOnline } from "@/lib/offlineStorage";
import { filtrarPendentes, type PendenteHistorico } from "@/lib/assinaturaComplementar";
import { dataOriginalBr } from "@/lib/assinaturaUnica";
import { gravarCienciaComplementar } from "@/lib/gravarCienciaComplementar";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  empresaId: string | null;
}

export default function AssinarHistoricoDialog({ open, onOpenChange, empresaId }: Props) {
  const { toast } = useToast();
  const [linhas, setLinhas] = useState<PendenteHistorico[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [busca, setBusca] = useState("");
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [funcId, setFuncId] = useState("");
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [assinatura, setAssinatura] = useState<string | null>(null);
  const [telaCheia, setTelaCheia] = useState(false);
  const [sigNonce, setSigNonce] = useState(0);
  const pedido = useRef(0);

  const carregar = async () => {
    if (!empresaId) return;
    if (!isOnline()) {
      toast({ title: "A coleta do histórico precisa de internet", variant: "destructive" });
      return;
    }
    const atual = ++pedido.current;
    setCarregando(true);
    const todas: PendenteHistorico[] = [];
    const passo = 1000;
    for (let de = 0; ; de += passo) {
      const { data, error } = await (supabase.from as any)("entregas_importadas")
        .select("id, empresa_id, funcionario_id, funcionario_nome, matricula, data_entrega, epi_nome, ca, quantidade, motivo, excluido_em, assinatura, assinatura_origem_url")
        .eq("empresa_id", empresaId)
        .is("excluido_em", null)
        .is("assinatura", null)
        .is("assinatura_origem_url", null)
        .order("data_entrega", { ascending: true })
        .range(de, de + passo - 1);
      if (error) {
        toast({ title: "Não foi possível ler o histórico", description: error.message, variant: "destructive" });
        break;
      }
      todas.push(...((data || []) as PendenteHistorico[]));
      if (!data || data.length < passo) break;
    }
    if (atual !== pedido.current) return;
    setLinhas(todas);
    setCarregando(false);
  };

  useEffect(() => {
    if (!open) return;
    setBusca(""); setInicio(""); setFim(""); setFuncId(""); setMarcadas([]);
    setAssinatura(null); setTelaCheia(false);
    void carregar();
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [open, empresaId]);

  const filtradas = useMemo(
    () => empresaId ? filtrarPendentes(linhas, { empresaId, busca, inicio, fim }) : [],
    [linhas, empresaId, busca, inicio, fim],
  );

  const colaboradores = useMemo(() => {
    const mapa = new Map<string, { id: string; nome: string; matricula: string; qtd: number }>();
    for (const linha of filtradas) {
      const id = linha.funcionario_id || linha.funcionario_nome || linha.id;
      const atual = mapa.get(id);
      if (atual) atual.qtd += 1;
      else mapa.set(id, { id, nome: linha.funcionario_nome || "Sem nome", matricula: linha.matricula || "", qtd: 1 });
    }
    return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [filtradas]);

  const doColaborador = filtradas.filter((l) => (l.funcionario_id || l.funcionario_nome || l.id) === funcId);
  const selecionadas = doColaborador.filter((l) => marcadas.includes(l.id));
  const nomeColaborador = colaboradores.find((c) => c.id === funcId)?.nome;

  const escolher = (id: string) => {
    setFuncId(id);
    const ids = filtradas
      .filter((l) => (l.funcionario_id || l.funcionario_nome || l.id) === id)
      .map((l) => l.id);
    setMarcadas(ids);
    setAssinatura(null);
  };

  const abrirTelaCheia = () => {
    setTelaCheia(true);
    setSigNonce((n) => n + 1);
  };

  const salvar = async () => {
    if (!empresaId || selecionadas.length === 0) return;
    if (!assinatura) {
      toast({ title: "Desenhe a assinatura antes de salvar", variant: "destructive" });
      return;
    }
    setSalvando(true);
    try {
      const gravados = await gravarCienciaComplementar(empresaId, selecionadas.map((l) => l.id), assinatura);
      const pendentes = selecionadas.map((l) => l.id).filter((id) => !gravados.includes(id));
      toast({
        title: gravados.length > 0 ? "Ciência registrada" : "Nenhuma entrega foi assinada",
        description: pendentes.length > 0
          ? `${gravados.length} de ${selecionadas.length} do histórico entraram. ${pendentes.length} continuam pendentes.`
          : `${gravados.length} entrega(s) com ciência complementar.`,
        variant: gravados.length > 0 && pendentes.length === 0 ? "default" : "destructive",
      });
      setMarcadas(pendentes);
      if (pendentes.length === 0) setAssinatura(null);
      await carregar();
    } catch (e: any) {
      toast({ title: "Não foi possível gravar a ciência", description: e?.message || String(e), variant: "destructive" });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <Dialog open={open && !telaCheia} onOpenChange={(v) => { if (!salvando) onOpenChange(v); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Assinar histórico</DialogTitle>
            <DialogDescription>
              Ciência dada agora, neste sistema, das entregas que vieram sem assinatura no arquivo do sistema anterior.
              A data original de cada entrega não muda.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <Label className="text-xs">Colaborador</Label>
              <Input value={busca} onChange={(e) => { setBusca(e.target.value); setFuncId(""); setMarcadas([]); setAssinatura(null); }} placeholder="Nome ou matrícula" />
            </div>
            <div>
              <Label className="text-xs">Entrega de</Label>
              <Input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Entrega até</Label>
              <Input type="date" value={fim} onChange={(e) => setFim(e.target.value)} />
            </div>
          </div>

          {carregando ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Lendo pendências…</p>
          ) : (
            <div className="max-h-40 overflow-y-auto rounded-md border divide-y">
              {colaboradores.length === 0 && <p className="p-3 text-xs text-muted-foreground">Nenhuma entrega pendente neste filtro.</p>}
              {colaboradores.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${funcId === c.id ? "bg-accent" : ""}`}
                  onClick={() => escolher(c.id)}
                >
                  <span>{c.nome}{c.matricula ? ` · ${c.matricula}` : ""}</span>
                  <span className="text-xs text-muted-foreground">{c.qtd}</span>
                </button>
              ))}
            </div>
          )}

          {funcId && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{selecionadas.length} de {doColaborador.length} do histórico</p>
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={() => setMarcadas(doColaborador.map((l) => l.id))}>
                    Selecionar todas
                  </Button>
                  <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={() => setMarcadas([])}>
                    Limpar seleção
                  </Button>
                </div>
              </div>
              <div className="max-h-48 overflow-y-auto rounded-md border divide-y">
                {doColaborador.map((l) => (
                  <label key={l.id} className="flex items-start gap-3 px-3 py-2 text-sm">
                    <Checkbox
                      checked={marcadas.includes(l.id)}
                      onCheckedChange={() => setMarcadas((prev) => prev.includes(l.id) ? prev.filter((id) => id !== l.id) : [...prev, l.id])}
                    />
                    <span>
                      <span className="font-medium">{l.epi_nome || "EPI"}</span>
                      <span className="block text-xs text-muted-foreground">
                        Entrega {dataOriginalBr(l.data_entrega)} · CA {l.ca || "—"} · {l.quantidade} un. · {l.motivo || "—"}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {selecionadas.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                O colaborador declara ciência, agora, das entregas de{" "}
                {[...new Set(selecionadas.map((l) => dataOriginalBr(l.data_entrega)))].join(", ")}.
                Isto não é assinatura do sistema anterior.
              </p>
              {assinatura ? (
                <div className="space-y-2">
                  <img src={assinatura} alt="Assinatura" className="h-24 w-full rounded-md border bg-white object-contain" />
                  <Button type="button" variant="outline" size="sm" onClick={abrirTelaCheia}>Refazer assinatura</Button>
                </div>
              ) : (
                <Button type="button" variant="outline" className="h-20 w-full border-dashed" onClick={abrirTelaCheia}>
                  <PenLine className="mr-2 h-4 w-4" />
                  Assinar em tela cheia
                </Button>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>Fechar</Button>
            <Button onClick={() => void salvar()} disabled={salvando || selecionadas.length === 0 || !assinatura}>
              {salvando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Registrar ciência ({selecionadas.length})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FullscreenSignature
        key={sigNonce}
        open={telaCheia}
        employeeName={nomeColaborador}
        onCancel={() => setTelaCheia(false)}
        onSave={(dataUrl) => { setAssinatura(dataUrl); setTelaCheia(false); }}
      />
    </>
  );
}
