/*
 * "Importar histórico": traz o controle de EPI do sistema anterior
 * (backup-controle-epi.csv) com as assinaturas.
 *
 * Duas etapas, ambas retomáveis:
 *   1. Entregas: gravadas em `entregas_importadas` pela função do banco
 *      importar_entregas_historico (liga cada uma ao colaborador por CPF ou
 *      nome; reimportar o mesmo arquivo não duplica).
 *   2. Assinaturas: cada imagem é baixada do sistema anterior e guardada no
 *      SafetySoluções (src/lib/assinaturasImportadas.ts). Se a janela fechar
 *      no meio, "Continuar" segue de onde parou.
 */
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertTriangle, CheckCircle2, FileUp, Loader2, PenLine, Archive, Users, Package } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { textoDoCsv } from "@/lib/importarPlanilhaFuncionarios";
import { lerControleEpi, resumirControleEpi, type EntregaDoArquivo, type ResumoControleEpi } from "@/lib/importarHistoricoEpi";
import { guardarAssinaturasImportadas, type ProgressoAssinaturas } from "@/lib/assinaturasImportadas";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  empresaId: string | null;
}

interface Situacao {
  entregas: number; excluidas: number; com_assinatura: number;
  assinatura_pendente: number; links_pendentes: number; sem_assinatura_na_origem: number;
}

const LOTE = 300;
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

export default function ImportarHistoricoEpiDialog({ open, onOpenChange, empresaId }: Props) {
  const { toast } = useToast();
  const arquivo = useRef<HTMLInputElement>(null);
  const parar = useRef(false);
  const [entregas, setEntregas] = useState<EntregaDoArquivo[] | null>(null);
  const [resumo, setResumo] = useState<ResumoControleEpi | null>(null);
  const [criarEpis, setCriarEpis] = useState(true);
  const [etapa, setEtapa] = useState<"inicio" | "previa" | "entregas" | "assinaturas" | "fim">("inicio");
  const [progresso, setProgresso] = useState(0);
  const [resultado, setResultado] = useState({ entregas: 0, historico: 0, ja_existiam: 0, funcionarios_criados: 0, epis_criados: 0 });
  const [assin, setAssin] = useState<ProgressoAssinaturas | null>(null);
  const [situacao, setSituacao] = useState<Situacao | null>(null);

  const atualizarSituacao = async () => {
    if (!empresaId) return;
    const { data } = await (supabase.rpc as any)("resumo_historico_importado", { p_empresa: empresaId });
    if (data) setSituacao(data as Situacao);
  };

  useEffect(() => { if (open) void atualizarSituacao(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, empresaId]);

  // Enquanto as entregas são gravadas, atualizar ou fechar a página interrompe
  // a importação no meio: o navegador pede confirmação antes.
  useEffect(() => {
    if (etapa !== "entregas") return;
    const segurar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", segurar);
    return () => window.removeEventListener("beforeunload", segurar);
  }, [etapa]);

  const ocupado = etapa === "entregas" || etapa === "assinaturas";
  const fechar = (v: boolean) => {
    if (ocupado) return;
    if (!v) { setEntregas(null); setResumo(null); setEtapa("inicio"); setAssin(null); setProgresso(0); }
    onOpenChange(v);
  };

  const lerArquivo = async (f: File) => {
    try {
      const lido = lerControleEpi(textoDoCsv(await f.arrayBuffer()));
      setEntregas(lido.entregas);
      setResumo(resumirControleEpi(lido.entregas));
      setEtapa("previa");
    } catch (e: any) {
      toast({ title: "Arquivo não reconhecido", description: e?.message || "Use o backup-controle-epi.csv do sistema anterior.", variant: "destructive" });
    }
  };

  const baixarAssinaturas = async () => {
    if (!empresaId) return;
    setEtapa("assinaturas");
    parar.current = false;
    try {
      const fim = await guardarAssinaturasImportadas(empresaId, (p) => setAssin(p), () => parar.current);
      setAssin(fim);
    } catch (e: any) {
      toast({ title: "Falha ao guardar assinaturas", description: e?.message, variant: "destructive" });
    }
    await atualizarSituacao();
    setEtapa("fim");
  };

  const importar = async () => {
    if (!entregas || !empresaId) return;
    if (!navigator.onLine) { toast({ title: "Sem internet", description: "A importação precisa de conexão.", variant: "destructive" }); return; }
    setEtapa("entregas");
    const soma = { entregas: 0, historico: 0, ja_existiam: 0, funcionarios_criados: 0, epis_criados: 0 };
    try {
      for (let i = 0; i < entregas.length; i += LOTE) {
        const { data, error } = await (supabase.rpc as any)("importar_entregas_historico", {
          p_empresa: empresaId, p_itens: entregas.slice(i, i + LOTE), p_criar_epis: criarEpis,
        });
        if (error) throw error;
        for (const k of Object.keys(soma) as (keyof typeof soma)[]) soma[k] += Number(data?.[k] || 0);
        setResultado({ ...soma });
        setProgresso(Math.round(((i + LOTE) / entregas.length) * 100));
      }
    } catch (e: any) {
      toast({ title: "A importação parou", description: `${e?.message || e}. O que já entrou está salvo; importe o mesmo arquivo de novo para continuar — nada é duplicado.`, variant: "destructive" });
      setEtapa("previa");
      return;
    }
    await baixarAssinaturas();
  };

  const Cartao = ({ icone: Icone, valor, rotulo, cor = "" }: { icone: any; valor: number | string; rotulo: string; cor?: string }) => (
    <div className="rounded-lg border p-3">
      <div className={`flex items-center gap-1.5 text-xl font-bold ${cor}`}><Icone className="h-4 w-4" />{valor}</div>
      <p className="mt-0.5 text-xs text-muted-foreground">{rotulo}</p>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar histórico de EPI</DialogTitle>
          <DialogDescription>
            Traz as entregas de EPI e as assinaturas do sistema anterior. Elas aparecem na Ficha de EPI de cada colaborador, junto com as entregas feitas aqui. Importe os colaboradores antes.
          </DialogDescription>
        </DialogHeader>

        <input ref={arquivo} type="file" accept=".csv,text/csv" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void lerArquivo(f); e.target.value = ""; }} />

        {etapa === "inicio" && (
          <div className="space-y-3">
            {situacao && situacao.entregas + situacao.excluidas > 0 && (
              <div className="rounded-lg border p-3 text-sm space-y-1">
                <p className="font-medium">Já importado nesta empresa</p>
                <p>{situacao.entregas} entregas · {situacao.com_assinatura} com assinatura guardada · {situacao.excluidas} excluídas (auditoria)</p>
                {situacao.links_pendentes > 0 && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <p className="text-amber-700 dark:text-amber-400">{situacao.assinatura_pendente} entregas com assinatura ainda não guardada.</p>
                    <Button size="sm" onClick={() => void baixarAssinaturas()}><PenLine className="mr-1.5 h-4 w-4" />Continuar</Button>
                  </div>
                )}
              </div>
            )}
            <button type="button" onClick={() => arquivo.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-sm text-muted-foreground hover:border-primary/50 hover:bg-primary/5">
              <FileUp className="h-8 w-8" />
              <span className="font-medium text-foreground">Escolher o arquivo de controle de EPI</span>
              <span>backup-controle-epi.csv</span>
            </button>
          </div>
        )}

        {etapa === "previa" && resumo && (
          <div className="space-y-3">
            {resumo.periodo && <p className="text-sm">Entregas de <strong>{dataBr(resumo.periodo[0])}</strong> a <strong>{dataBr(resumo.periodo[1])}</strong>.</p>}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Cartao icone={Package} valor={resumo.entregas} rotulo="Entregas" cor="text-green-600" />
              <Cartao icone={Users} valor={resumo.pessoas} rotulo="Colaboradores" />
              <Cartao icone={PenLine} valor={resumo.comAssinatura} rotulo="Com assinatura (serão guardadas)" cor="text-blue-600" />
              <Cartao icone={Archive} valor={resumo.excluidas} rotulo="Excluídas lá → auditoria" cor="text-muted-foreground" />
            </div>
            {resumo.semAssinaturaDepoisDaUltima > 0 && resumo.ultimaComAssinatura && (
              <div className="flex gap-2 rounded-md bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <p>
                  O arquivo não traz assinatura em nenhuma entrega depois de <strong>{dataBr(resumo.ultimaComAssinatura)}</strong> ({resumo.semAssinaturaDepoisDaUltima} entregas).
                  O sistema anterior mudou a forma de guardar as assinaturas e a exportação não as inclui. Elas entram como "sem assinatura no sistema anterior";
                  depois da importação, traga essas assinaturas pelo botão <strong>"Fichas assinadas (PDF)"</strong>, com a Ficha de EPI em PDF de cada colaborador baixada do sistema anterior — não encerre a conta de lá antes disso.
                </p>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={criarEpis} onCheckedChange={(v) => setCriarEpis(!!v)} />
              Cadastrar no catálogo de EPIs os equipamentos que ainda não existem (pelo CA), com estoque zero
            </label>
            <p className="text-xs text-muted-foreground">
              Colaborador é encontrado pelo CPF ou pelo nome; quem não estiver cadastrado é criado. O estoque atual não é alterado.
              Importar o mesmo arquivo de novo não duplica nada.
            </p>
          </div>
        )}

        {(etapa === "entregas" || etapa === "assinaturas" || etapa === "fim") && (
          <div className="space-y-3 text-sm">
            <div>
              <p className="flex items-center gap-2 font-medium">
                {etapa === "entregas" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4 text-green-600" />}
                1. Entregas {etapa === "entregas" && `${Math.min(progresso, 100)}%`}
              </p>
              {etapa === "entregas" && <Progress value={progresso} className="mt-1" />}
              {etapa === "entregas" && (
                <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                  Não atualize nem feche esta página até terminar.
                </p>
              )}
              {resultado.entregas + resultado.historico + resultado.ja_existiam > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {resultado.entregas} entregas · {resultado.historico} excluídas (auditoria) · {resultado.ja_existiam} já estavam importadas
                  {resultado.funcionarios_criados > 0 && ` · ${resultado.funcionarios_criados} colaborador(es) criado(s)`}
                  {resultado.epis_criados > 0 && ` · ${resultado.epis_criados} EPI(s) no catálogo`}
                </p>
              )}
            </div>
            <div>
              <p className="flex items-center gap-2 font-medium">
                {etapa === "assinaturas" ? <Loader2 className="h-4 w-4 animate-spin" /> : etapa === "fim" ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <PenLine className="h-4 w-4 text-muted-foreground" />}
                2. Assinaturas
              </p>
              {assin && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {assin.feitas} guardada(s){assin.falhas > 0 && ` · ${assin.falhas} com falha (tente "Continuar" depois)`}{etapa === "assinaturas" && assin.restantes > 0 && ` · faltam ${assin.restantes} neste lote`}
                </p>
              )}
              {etapa === "assinaturas" && <p className="mt-1 text-xs text-muted-foreground">Pode fechar esta janela se quiser: o servidor continua guardando as assinaturas sozinho, a cada 2 minutos, até terminar.</p>}
            </div>
            {etapa === "fim" && situacao && (
              <div className="rounded-lg border p-3">
                <p className="font-medium">Situação final</p>
                <p className="text-xs">{situacao.entregas} entregas importadas · {situacao.com_assinatura} com assinatura guardada no SafetySoluções · {situacao.sem_assinatura_na_origem} sem assinatura no sistema anterior · {situacao.excluidas} excluídas (auditoria)</p>
                {situacao.links_pendentes > 0 && <p className="mt-1 text-xs text-amber-700">{situacao.assinatura_pendente} ainda sem a imagem guardada — o servidor termina sozinho em alguns minutos (ou clique em Continuar).</p>}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {etapa === "previa" && (
            <>
              <Button variant="outline" onClick={() => setEtapa("inicio")}>Escolher outro arquivo</Button>
              <Button onClick={() => void importar()}>Importar {resumo ? resumo.entregas + resumo.excluidas : ""} registros</Button>
            </>
          )}
          {etapa === "assinaturas" && <Button variant="outline" onClick={() => { parar.current = true; }}>Pausar</Button>}
          {etapa === "fim" && situacao && situacao.links_pendentes > 0 && <Button onClick={() => void baixarAssinaturas()}>Continuar</Button>}
          {!ocupado && <Button variant="outline" onClick={() => fechar(false)}>Fechar</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
