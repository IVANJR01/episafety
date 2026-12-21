/*
 * Coleta a ciência complementar das entregas importadas que ainda estão
 * sem assinatura. Não mistura com o botão Assinar das entregas feitas aqui.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import SignatureCanvas, { type SignatureCanvasRef } from "@/components/SignatureCanvas";
import { isOnline } from "@/lib/offlineStorage";
import { BUCKET_ASSINATURAS, reduzirAssinatura } from "@/lib/assinaturasImportadas";
import {
  arquivoComplementarJaExiste, arquivoComplementarValido, caminhoComplementar, filtrarPendentes, type PendenteHistorico,
} from "@/lib/assinaturaComplementar";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  empresaId: string | null;
}

async function sha1Hex(b: Blob): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-1", await b.arrayBuffer()));
  return Array.from(d).map((x) => x.toString(16).padStart(2, "0")).join("");
}

function dataBr(iso: string): string {
  const dia = iso.slice(0, 10).split("-").reverse().join("/");
  return dia;
}

export default function AssinarHistoricoDialog({ open, onOpenChange, empresaId }: Props) {
  const { toast } = useToast();
  const pad = useRef<SignatureCanvasRef>(null);
  const [linhas, setLinhas] = useState<PendenteHistorico[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [busca, setBusca] = useState("");
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [funcId, setFuncId] = useState("");
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);

  const carregar = async () => {
    if (!empresaId) return;
    if (!isOnline()) {
      toast({ title: "A coleta do histórico precisa de internet", variant: "destructive" });
      return;
    }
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
    setLinhas(todas);
    setCarregando(false);
  };

  useEffect(() => {
    if (!open) return;
    setBusca(""); setInicio(""); setFim(""); setFuncId(""); setMarcadas([]);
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

  const salvar = async () => {
    if (!empresaId || selecionadas.length === 0) return;
    const dataUrl = pad.current?.getDataURL();
    if (!dataUrl) {
      toast({ title: "Desenhe a assinatura antes de salvar", variant: "destructive" });
      return;
    }
    setSalvando(true);
    try {
      const blob = await reduzirAssinatura(await (await fetch(dataUrl)).blob());
      const sha = await sha1Hex(blob);
      const caminho = caminhoComplementar(empresaId, sha);
      const up = await supabase.storage.from(BUCKET_ASSINATURAS).upload(caminho, blob, { contentType: "image/jpeg", upsert: false });
      // Mesma imagem já guardada: reutiliza o caminho e não regrava os bytes.
      if (up.error && !arquivoComplementarJaExiste(up.error)) throw up.error;
      const arquivo = `arquivo:${BUCKET_ASSINATURAS}/${caminho}`;
      if (!arquivoComplementarValido(empresaId, arquivo)) throw new Error("Arquivo de assinatura inválido");

      const { data, error } = await (supabase.rpc as any)("registrar_assinatura_complementar", {
        p_empresa: empresaId,
        p_ids: selecionadas.map((l) => l.id),
        p_arquivo: arquivo,
      });
      if (error) throw error;
      const gravadas = Number(data?.gravadas || 0);
      const recusadas = Number(data?.recusadas || 0);
      toast({
        title: gravadas > 0 ? "Ciência registrada" : "Nenhuma entrega foi assinada",
        description: recusadas > 0
          ? `${gravadas} gravada(s). ${recusadas} já tinham assinatura ou não puderam ser alteradas.`
          : `${gravadas} entrega(s) com ciência complementar.`,
        variant: gravadas > 0 ? "default" : "destructive",
      });
      setMarcadas([]);
      pad.current?.clear();
      await carregar();
    } catch (e: any) {
      toast({ title: "Não foi possível gravar a ciência", description: e?.message || String(e), variant: "destructive" });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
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
            <Input value={busca} onChange={(e) => { setBusca(e.target.value); setFuncId(""); setMarcadas([]); }} placeholder="Nome ou matrícula" />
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
                onClick={() => { setFuncId(c.id); setMarcadas([]); }}
              >
                <span>{c.nome}{c.matricula ? ` · ${c.matricula}` : ""}</span>
                <span className="text-xs text-muted-foreground">{c.qtd}</span>
              </button>
            ))}
          </div>
        )}

        {funcId && (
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
                    Entrega {dataBr(l.data_entrega)} · CA {l.ca || "—"} · {l.quantidade} un. · {l.motivo || "—"}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}

        {selecionadas.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              O colaborador declara ciência, agora, das entregas de{" "}
              {[...new Set(selecionadas.map((l) => dataBr(l.data_entrega)))].join(", ")}.
              Isto não é assinatura do sistema anterior.
            </p>
            <SignatureCanvas ref={pad} label="Assinatura do colaborador" />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
          <Button onClick={() => void salvar()} disabled={salvando || selecionadas.length === 0}>
            {salvando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Registrar ciência
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
