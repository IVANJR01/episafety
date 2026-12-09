/*
 * "Fichas assinadas (PDF)": tira as assinaturas das Fichas de EPI em PDF
 * emitidas pelo sistema anterior e liga cada uma à entrega importada certa.
 *
 * Existe porque o CSV de controle de EPI do sistema anterior não traz o link
 * da assinatura de nenhuma entrega depois de 07/08/2024 — mas a ficha em PDF
 * de lá traz a assinatura impressa, com data/hora e código. Aceita vários
 * PDFs de uma vez, e PDF com vários trabalhadores.
 */
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { CheckCircle2, FileUp, Loader2, AlertTriangle, Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { BUCKET_ASSINATURAS } from "@/lib/assinaturasImportadas";

interface Props { open: boolean; onOpenChange: (v: boolean) => void; empresaId: string | null }

interface Resultado {
  arquivos: number; paginas: number; assinaturasLidas: number;
  ligadas: number; jaAssinadas: number; semColaborador: number; semEntrega: number;
  naoAchadas: { nome: string; entrega: string; ca: string; motivo: string }[];
  falhas: string[];
}

const LOTE = 150;

interface Pendente { nome: string; matricula: string | null; cpf: string | null; entregas: number; primeira: string; ultima: string }

const dataBr = (iso: string) => (iso || "").slice(0, 10).split("-").reverse().join("/");

/** Lista de quem falta, para baixar as fichas em PDF no sistema anterior. */
function baixarListaPendentes(lista: Pendente[]) {
  const campo = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const linhas = [
    ["Colaborador", "Matrícula", "CPF", "Entregas sem assinatura", "Primeira", "Última"].map(campo).join(";"),
    ...lista.map((p) => [p.nome, p.matricula, p.cpf, p.entregas, dataBr(p.primeira), dataBr(p.ultima)].map(campo).join(";")),
  ];
  const blob = new Blob(["\ufeff" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "fichas-em-pdf-que-faltam.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function sha1Hex(b: Blob): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-1", await b.arrayBuffer()));
  return Array.from(d).map((x) => x.toString(16).padStart(2, "0")).join("");
}

export default function ImportarFichasAssinadasDialog({ open, onOpenChange, empresaId }: Props) {
  const { toast } = useToast();
  const entrada = useRef<HTMLInputElement>(null);
  const [rodando, setRodando] = useState(false);
  const [etapa, setEtapa] = useState("");
  const [pendentes, setPendentes] = useState<Pendente[] | null>(null);

  const carregarPendentes = async () => {
    if (!empresaId) return;
    const { data } = await (supabase.rpc as any)("fichas_pdf_pendentes", { p_empresa: empresaId });
    if (data) setPendentes(data as Pendente[]);
  };
  useEffect(() => { if (open) void carregarPendentes(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, empresaId]);
  const totalPendente = (pendentes || []).reduce((s, p) => s + Number(p.entregas || 0), 0);
  const [progresso, setProgresso] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const fechar = (v: boolean) => {
    if (rodando) return;
    if (!v) { setResultado(null); setProgresso(0); setEtapa(""); }
    onOpenChange(v);
  };

  const processar = async (arquivos: File[]) => {
    if (!empresaId || arquivos.length === 0) return;
    if (!navigator.onLine) { toast({ title: "Sem internet", description: "A importação precisa de conexão.", variant: "destructive" }); return; }
    setRodando(true);
    setResultado(null);
    const r: Resultado = { arquivos: arquivos.length, paginas: 0, assinaturasLidas: 0, ligadas: 0, jaAssinadas: 0, semColaborador: 0, semEntrega: 0, naoAchadas: [], falhas: [] };
    try {
      const { lerFichasAssinadas } = await import("@/lib/lerPdfFichaAnterior");
      const enviadas = new Map<string, string>(); // sha1 da imagem → valor "arquivo:..."
      let itens: any[] = [];
      const enviarLote = async () => {
        if (itens.length === 0) return;
        const { data, error } = await (supabase.rpc as any)("vincular_assinaturas_ficha_pdf", { p_empresa: empresaId, p_itens: itens });
        if (error) throw error;
        r.ligadas += Number(data?.ligadas || 0);
        r.jaAssinadas += Number(data?.ja_assinadas || 0);
        r.semColaborador += Number(data?.sem_colaborador || 0);
        r.semEntrega += Number(data?.sem_entrega || 0);
        r.naoAchadas.push(...((data?.nao_achadas || []) as Resultado["naoAchadas"]));
        itens = [];
      };
      for (let a = 0; a < arquivos.length; a++) {
        const f = arquivos[a];
        try {
          setEtapa(`Lendo ${f.name} (${a + 1}/${arquivos.length})`);
          const lido = await lerFichasAssinadas(await f.arrayBuffer());
          r.paginas += lido.paginas;
          r.assinaturasLidas += lido.assinaturas.length;
          for (const s of lido.assinaturas) {
            const sha = await sha1Hex(s.imagem);
            let valor = enviadas.get(sha);
            if (!valor) {
              const caminho = `${empresaId}/ficha-${sha}.jpg`;
              const up = await supabase.storage.from(BUCKET_ASSINATURAS).upload(caminho, s.imagem, { contentType: "image/jpeg", upsert: true });
              if (up.error) throw up.error;
              valor = `arquivo:${BUCKET_ASSINATURAS}/${caminho}`;
              enviadas.set(sha, valor);
            }
            itens.push({
              nome: s.trabalhador.nome, matricula: s.trabalhador.matricula,
              entrega: s.linha.entrega, ca: s.linha.ca, qtd: s.linha.qtd,
              assinado_em: s.linha.assinadoEm, codigo: s.linha.codigo, arquivo: valor,
            });
            if (itens.length >= LOTE) await enviarLote();
          }
        } catch (e: any) {
          r.falhas.push(`${f.name}: ${e?.message || e}`);
        }
        setProgresso(Math.round(((a + 1) / arquivos.length) * 100));
      }
      await enviarLote();
    } catch (e: any) {
      r.falhas.push(String(e?.message || e));
    } finally {
      setResultado(r);
      setRodando(false);
      void carregarPendentes();
      setEtapa("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Fichas assinadas do sistema anterior (PDF)</DialogTitle>
          <DialogDescription>
            Para as entregas que vieram sem assinatura no arquivo de controle de EPI: escolha as Fichas de EPI em PDF emitidas pelo sistema anterior.
            Cada assinatura impressa na ficha é guardada aqui e ligada à entrega certa (mesmo colaborador, mesma data de entrega, mesmo CA). Pode escolher vários PDFs de uma vez.
          </DialogDescription>
        </DialogHeader>

        <input ref={entrada} type="file" accept="application/pdf,.pdf" multiple className="hidden"
          onChange={(e) => { const fs = Array.from(e.target.files || []); e.target.value = ""; void processar(fs); }} />

        {pendentes && !rodando && (
          pendentes.length === 0 ? (
            <p className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-xs text-green-800 dark:bg-green-950/30 dark:text-green-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />Todas as entregas importadas já estão com assinatura.
            </p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <p>
                Faltam assinaturas em <strong>{totalPendente}</strong> entrega(s) de <strong>{pendentes.length}</strong> colaborador(es).
                Baixe no sistema anterior a Ficha de EPI em PDF de cada um da lista.
              </p>
              <Button size="sm" variant="outline" onClick={() => baixarListaPendentes(pendentes)}>
                <Download className="mr-1 h-4 w-4" />Baixar lista
              </Button>
            </div>
          )
        )}

        {!rodando && !resultado && (
          <button type="button" onClick={() => entrada.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-sm text-muted-foreground hover:border-primary/50 hover:bg-primary/5">
            <FileUp className="h-8 w-8" />
            <span className="font-medium text-foreground">Escolher as fichas em PDF</span>
            <span>Importe o histórico (CSV) antes — as assinaturas são ligadas às entregas já importadas.</span>
          </button>
        )}

        {rodando && (
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{etapa || "Processando…"}</p>
            <Progress value={progresso} />
          </div>
        )}

        {resultado && (
          <div className="space-y-3 text-sm">
            <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="h-5 w-5 text-green-600" />Concluído</p>
            <ul className="space-y-0.5 text-xs">
              <li>{resultado.arquivos} arquivo(s), {resultado.paginas} página(s), {resultado.assinaturasLidas} assinatura(s) encontradas</li>
              <li className="text-green-700 dark:text-green-400"><strong>{resultado.ligadas}</strong> entrega(s) agora com assinatura</li>
              {resultado.jaAssinadas > 0 && <li>{resultado.jaAssinadas} já estavam assinadas (nada mudou)</li>}
              {resultado.semColaborador + resultado.semEntrega > 0 && (
                <li className="text-amber-700 dark:text-amber-400">{resultado.semColaborador + resultado.semEntrega} linha(s) da ficha sem entrega correspondente aqui</li>
              )}
            </ul>
            {resultado.naoAchadas.length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-md border p-2 text-xs">
                {resultado.naoAchadas.slice(0, 50).map((n, i) => (
                  <p key={i}>{n.nome} · {n.entrega.split("-").reverse().join("/")} · CA {n.ca || "—"} — {n.motivo}</p>
                ))}
              </div>
            )}
            {resultado.falhas.length > 0 && (
              <div className="flex gap-2 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <div>{resultado.falhas.slice(0, 5).map((f, i) => <p key={i}>{f}</p>)}</div>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {resultado && <Button variant="outline" onClick={() => { setResultado(null); entrada.current?.click(); }}>Importar mais fichas</Button>}
          {!rodando && <Button variant="outline" onClick={() => fechar(false)}>Fechar</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
