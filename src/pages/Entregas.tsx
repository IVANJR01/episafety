import { linhasDaFicha } from "@/lib/fichaEpiLinhas";
/*
 * Importações diretas, e não import() na hora: a Ficha de EPI precisa sair
 * também sem internet, e o que vem por import() é um arquivo à parte que
 * pode não estar no aparelho.
 */
import { calcularCodigosDaFicha } from "@/lib/codigoAssinatura";
import { codigoImpressoDaLinha, type PendenteHistorico } from "@/lib/assinaturaComplementar";
import {
  ROTULO_ORIGEM, contagemDoLote, idsMarcados, loteDoColaborador, preSelecionar, textoDaContagem,
} from "@/lib/assinaturaUnica";
import { gravarAssinaturaUnica, resultadoCompleto, textoDoResultado } from "@/lib/gravarAssinaturaUnica";
import { gravarCienciaComplementar } from "@/lib/gravarCienciaComplementar";
import { assinaturaDeitadaDataUrl } from "@/lib/assinaturaDeitada";
import { COLUNAS_DA_LISTA_DE_ENTREGAS, completarImagens } from "@/lib/entregasLeves";
import { assinaturaDiretoDaOrigem, assinaturaEmArquivo, dataUrlDaAssinatura } from "@/lib/assinaturasImportadas";
import ImportarHistoricoEpiDialog from "@/components/entregas/ImportarHistoricoEpiDialog";
import ImportarFichasAssinadasDialog from "@/components/entregas/ImportarFichasAssinadasDialog";
import AssinarHistoricoDialog from "@/components/entregas/AssinarHistoricoDialog";
import { useState, useRef, useMemo, useCallback, useEffect } from "react";
import { episParaEscolher, mostrarLocalDeBaixa, rotuloSalvarEntrega } from "@/lib/entregaSimples";
import { useFormDraft } from "@/hooks/useFormDraft";
import { Plus, Trash2, FileText, Search, Loader2, PenLine, CheckCircle2, AlertCircle, ScanFace, ShieldCheck, Camera, WifiOff, RotateCcw, Link } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useSupabaseCrud, useSupabaseQuery } from "@/hooks/useSupabaseData";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { isOnline, addToSyncQueue, getCachedData, setCachedData, getSyncQueue, removeFromSyncQueue } from "@/lib/offlineStorage";

/**
 * Põe na fila a assinatura de várias entregas e diz se TODAS couberam.
 *
 * O retorno de addToSyncQueue era ignorado em três lugares: com o
 * aparelho sem espaço, a assinatura não era guardada e a tela dizia
 * "Assinatura salva offline" do mesmo jeito. O colaborador ia embora
 * achando que tinha assinado.
 */
function enfileirarAssinaturas(ids: string[], payload: Record<string, unknown>): boolean {
  let todas = true;
  for (const id of ids) {
    if (!addToSyncQueue({ table: "entregas", type: "update", payload: { id, ...payload } })) todas = false;
  }
  return todas;
}

const AVISO_SEM_ESPACO = {
  title: "Assinatura NÃO foi guardada",
  description: "O aparelho está sem espaço para guardar offline. Conecte-se à internet e assine de novo.",
  variant: "destructive" as const,
};
import { isNetworkFailure } from "@/lib/offlineViewCache";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, colunaAcoes, colunaIdentificacao } from "@/components/ui/data-table";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { CloudOff, PackageOpen, Upload, X, History, FileCheck2 } from "lucide-react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/hooks/use-toast";
import SignatureCanvas, { type SignatureCanvasRef } from "@/components/SignatureCanvas";
import FullscreenSignature from "@/components/FullscreenSignature";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { gerarFichaEPI, preloadFotosReconhecimento, urlToBase64 } from "@/lib/gerarFichaEPI";
import { avaliarValidade } from "@/lib/validadeCertificado";
import { garantirDocumento, publicarVersao } from "@/lib/arquivoDigital";
import CameraCapture from "@/components/CameraCapture";
import {
  planejarDevolucao, planejarEstorno, localizarEntregaDeOrigem,
  lerAuditoriaDaDevolucao, DESTINOS_DE_DEVOLUCAO, type DestinoDevolucao,
} from "@/lib/entregaDevolucao";
import { situacaoDoCa } from "@/lib/validadeDoCa";
import {
  impedimentoParaSalvar, statusDaEntrega, registroDeEntrega, registroOffline,
  linhaDoCache, entregaAtivaParaSubstituir, descarteDaSubstituicao,
  /* Era uma cópia idêntica aqui dentro; duas cópias da mesma regra é o
     jeito mais fácil de uma divergir da outra sem ninguém perceber. */
  normalizarTipo as normalizeEntregaTipo,
} from "@/lib/entregaRegistro";

const tipoTone: Record<string, StatusTone> = {
  entrega: "info",
  substituicao: "warning",
  perda: "danger",
  dano: "warning",
  devolucao: "neutral",
};

const statusTone = (status: string): StatusTone => {
  if (status === "ativo") return "success";
  if (status === "perdido" || status === "danificado") return "danger";
  if (status === "substituido") return "warning";
  return "neutral";
};

const statusLabel = (status: string): string => {
  if (status === "ativo") return "Ativo";
  if (status === "substituido") return "Substituído";
  if (status === "perdido") return "Perdido";
  if (status === "danificado") return "Danificado";
  if (status === "devolvido") return "Devolvido";
  return status;
};


interface Entrega { id: string; funcionario_id: string; epi_id: string; quantidade: number; data: string; tipo: string; observacao: string | null; status: string; created_at: string; assinatura_colaborador: string | null; foto_reconhecimento: string | null; empresa_id?: string | null; unidade_origem_id?: string | null; vida_util_dias?: number | null; previsao_substituicao?: string | null; }
interface Funcionario { id: string; nome: string; cargo: string | null; setor: string | null; cpf: string | null; matricula: string | null; data_admissao: string | null; empresa_id?: string | null; }
interface EPI { id: string; nome: string; estoque: number; ca: string | null; descricao: string | null; validade: string | null; empresa_id?: string | null; source_epi_id?: string; tamanho?: string | null; vida_util_dias?: number | null; }
/** EPI na lista da nova entrega: cada um com quantidade e motivo. */
interface EpiItem { epi: EPI; quantidade: number; tipo?: string; }
/** O EPI aberto no quadro "quantidade / motivo" antes de entrar na lista. */
interface ItemEmEdicao { epi: EPI; quantidade: string; tipo: string; jaNaLista: boolean }
const MOTIVOS_DO_ITEM = [
  { value: "entrega", label: "Entrega" },
  { value: "substituicao", label: "Substituição" },
  { value: "perda", label: "Perda" },
  { value: "dano", label: "Dano" },
] as const;
const nomeDoEpi = (epi: EPI) => `${epi.nome}${epi.tamanho ? ` (${epi.tamanho})` : ""}`;
interface Unidade { id: string; nome: string; tipo: string; }

const tipoLabels: Record<string, string> = { entrega: "Entrega", substituicao: "Substituição", perda: "Perda", dano: "Dano", devolucao: "Devolução" };

/**
 * A parte da observação que interessa a quem lê a lista.
 *
 * O descarte automático grava uma trilha de auditoria na própria observação —
 * id da entrega de origem, status anterior, quem processou. É informação para
 * conferência posterior, não para a tela: no card aparecia
 * "Entrega origem: 1a61bc1e-7ea4-4d78-a8cd-…", um identificador interno que
 * não diz nada e ainda ocupava as duas linhas disponíveis, escondendo o
 * motivo real do registro. O texto completo continua gravado no banco.
 */
const TRECHOS_TECNICOS = /^(entrega origem|status anterior|processado por)\s*:/i;
const observacaoLegivel = (obs?: string | null): string =>
  (obs || "")
    .split("•")
    .map((p) => p.trim())
    .filter((p) => p && !TRECHOS_TECNICOS.test(p))
    .join(" • ");

/** Data ISO (YYYY-MM-DD) no formato brasileiro, sem passar por fuso. */
const fmtData = (d?: string | null): string => {
  if (!d) return "—";
  const [ano, mes, dia] = d.slice(0, 10).split("-");
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : d;
};



const TEXTO_SEM_COPIA = {
  titulo: "Entregas ainda não guardadas neste aparelho",
  descricao: "Sem internet agora. Assim que conectar, o sistema guarda as entregas desta empresa para consultar offline. Novas entregas podem ser registradas normalmente.",
};

export default function Entregas() {
  /*
   * A lista vem sem as imagens de assinatura e selfie (no lugar, a marca de
   * "imagem no servidor"): eram 4,7 MB para 109 entregas. A Ficha busca as
   * imagens daquele trabalhador na hora (src/lib/entregasLeves.ts).
   */
  const { data: entregas, loading: loadingEntregas, verificado, add, remove, refetch } = useSupabaseCrud<Entrega>("entregas", "created_at", undefined, COLUNAS_DA_LISTA_DE_ENTREGAS);
  /*
   * Sem internet não há servidor para conferir: "Conferindo assinaturas…"
   * ficava girando para sempre. Offline vale a última cópia guardada (que
   * já traz a marca de quem assinou) — volta a conferir quando o sinal voltar.
   */
  const assinaturasConferidas = verificado || !isOnline();
  const { data: funcionarios, loading: loadingFuncionarios } = useSupabaseQuery<Funcionario>("funcionarios");
  const { data: epis, loading: loadingEpis, refetch: refetchEpis } = useSupabaseQuery<EPI>("epis");

  /*
   * A lista só faz sentido com as três consultas prontas.
   *
   * Cada linha de entrega guarda apenas os ids do colaborador e do EPI — os
   * nomes vêm de `funcionarios` e `epis`. Com o gate olhando só para
   * `entregas`, a tela abria assim que ela resolvia (o que é imediato quando
   * vem do cache local) e as buscas por id ainda caíam em listas vazias: todo
   * card aparecia com "—" no lugar do colaborador e "EPI não localizado no
   * cadastro", como se os dados tivessem sumido.
   */
  const loading = loadingEntregas || loadingFuncionarios || loadingEpis;
  /*
   * Sem internet e sem nada guardado: "Nenhuma entrega registrada" dava a
   * entender que as entregas tinham sumido. Diz a verdade.
   */
  const semCopiaOffline = !isOnline() && (entregas?.length ?? 0) === 0;
  const { toast } = useToast();
  const { canEdit, canCreate, canDelete, pode } = usePermissions("entregas");
  /*
   * Ações que o administrador pode bloquear uma a uma em Usuários →
   * Permissões (ACOES_FINAS em src/lib/permissions.ts). Liberadas por padrão.
   */
  const podeAbaFichas = pode("fichas_aba");
  const podeAbaHistorico = pode("historico_aba");
  const podeFicha = pode("gerar_ficha");
  const podeDevolver = pode("registrar_devolucao");
  const podeDesfazerDevolucao = pode("desfazer_devolucao");
  const podeAssinarHistorico = pode("assinar_historico");
  const podeLinkAssinatura = pode("link_assinatura");
  const { user, empresaId, contratoId, isSuperAdmin, isPrincipal } = useAuth();
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [fichasPdfAberto, setFichasPdfAberto] = useState(false);
  const [assinarHistoricoAberto, setAssinarHistoricoAberto] = useState(false);


  const offlinePendingIds = useMemo(() => {
    const queue = getSyncQueue();
    return new Set(queue.filter(op => op.table === "entregas").map(op => op.payload?.id).filter(Boolean));
  }, [entregas]);

  const [open, setOpen] = useState(false);
  const [fichaOpen, setFichaOpen] = useState(false);
  const [signOpen, setSignOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [fichaSearch, setFichaSearch] = useState("");
  const [fichaFuncId, setFichaFuncId] = useState("");
  // Entregas do histórico importado do sistema anterior (também saem na ficha).
  const [fichaImportadas, setFichaImportadas] = useState<number | null>(null);
  useEffect(() => {
    setFichaImportadas(null);
    if (!podeFicha || !fichaFuncId || !isOnline()) return;
    let vivo = true;
    void (supabase.from as any)("entregas_importadas")
      .select("id", { count: "exact", head: true })
      .eq("funcionario_id", fichaFuncId).is("excluido_em", null)
      .then(({ count }: { count: number | null }) => { if (vivo) setFichaImportadas(count ?? 0); });
    return () => { vivo = false; };
  }, [fichaFuncId]);
  /* Exclusão é definitiva e leva a assinatura junto — precisa passar por
     confirmação que diga exatamente qual registro está sendo apagado. */
  const [confirmDelete, setConfirmDelete] = useState<Entrega | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingConfirmation, setSavingConfirmation] = useState(false);
  const [selectedUnsigned, setSelectedUnsigned] = useState<string[]>([]);
  const [selectedHistorico, setSelectedHistorico] = useState<string[]>([]);
  const [historicoPendente, setHistoricoPendente] = useState<PendenteHistorico[]>([]);
  const [carregandoHistoricoAssinatura, setCarregandoHistoricoAssinatura] = useState(false);
  const [signMode, setSignMode] = useState<"new" | "existing">("new");
  const [signFuncId, setSignFuncId] = useState<string>("");

  const [pendingEntrega, setPendingEntrega] = useState<any>(null);
  const [shouldOpenSignatureAfterSave, setShouldOpenSignatureAfterSave] = useState(false);
  const sigEntregaRef = useRef<SignatureCanvasRef>(null);
  const [signInputType, setSignInputType] = useState<"assinatura" | "facial">("assinatura");

  // Tipo único e global do Arquivo Digital pra Ficha de EPI — mesmo padrão
  // do asoTipoId em AsoList.tsx. Resolvido uma vez; se a migration ainda não
  // rodou, fica null e o arquivamento em handleGerarFicha vira no-op.
  const [fichaEpiTipoId, setFichaEpiTipoId] = useState<string | null>(null);
  useEffect(() => {
    if (!isOnline()) return;
    (supabase.from as any)("internal_document_types")
      .select("id")
      .is("empresa_id", null)
      .ilike("nome", "Ficha de EPI")
      .maybeSingle()
      .then(({ data }: any) => setFichaEpiTipoId(data?.id || null))
      .catch(() => {});
  }, []);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [fullscreenSigOpen, setFullscreenSigOpen] = useState(false);
  const [savedSignatureDataUrl, setSavedSignatureDataUrl] = useState<string | null>(null);
  const [sigNonce, setSigNonce] = useState(0);

  // Devolução confirmation modal state
  const [devolucaoTarget, setDevolucaoTarget] = useState<Entrega | null>(null);
  const [devolucaoObs, setDevolucaoObs] = useState("");
  const [devolucaoDestino, setDevolucaoDestino] = useState<DestinoDevolucao>("estoque");
  const [devolucaoSaving, setDevolucaoSaving] = useState(false);
  const [estornoDialogOpen, setEstornoDialogOpen] = useState(false);
  const [estornoTarget, setEstornoTarget] = useState<Entrega | null>(null);
  const [estornoSaving, setEstornoSaving] = useState(false);

  // Substituição + descarte automático
  const [descarteSubstituicao, setDescarteSubstituicao] = useState(true);
  const [descarteDescricao, setDescarteDescricao] = useState("");

  const resetSignState = useCallback(() => {
    setSignOpen(false);
    setPendingEntrega(null);
    setSelectedUnsigned([]);
    setSelectedHistorico([]);
    setSignMode("new");
    setSignFuncId("");
    setSignInputType("assinatura");
    setCapturedPhoto(null);
    setSavedSignatureDataUrl(null);
    setFullscreenSigOpen(false);
    setSigNonce(n => n + 1);
  }, []);

  const rollbackPendingEntrega = useCallback(async () => {
    const ids = pendingEntrega?.entrega_ids || [];
    if (signMode !== "new" || ids.length === 0) return true;

    if (!isOnline()) {
      const queueIdsToRemove = getSyncQueue()
        .filter(op => op.table === "entregas" && ids.includes(op.payload?.id))
        .map(op => op.id);

      queueIdsToRemove.forEach(removeFromSyncQueue);

      const cached = getCachedData<Entrega>("entregas") || [];
      setCachedData("entregas", cached.filter((e) => !ids.includes(e.id)));
      toast({ title: "Entrega cancelada", description: "Registro temporário removido do histórico local." });
      refetch();
      return true;
    }

    const { error } = await (supabase.from as any)("entregas")
      .delete()
      .in("id", ids);

    if (error) {
      toast({ title: "Falha ao cancelar entrega", description: "Tente novamente para remover do histórico.", variant: "destructive" });
      return false;
    }

    toast({ title: "Entrega cancelada", description: "Nenhum registro foi mantido no histórico." });
    refetch();
    return true;
  }, [pendingEntrega, signMode, toast, refetch]);

  const handleCancelSignatureFlow = useCallback(async () => {
    if (savingConfirmation) return;
    const rolledBack = await rollbackPendingEntrega();
    if (!rolledBack) return;
    resetSignState();
  }, [rollbackPendingEntrega, resetSignState, savingConfirmation]);

  const openFullscreenSignature = useCallback(() => {
    setShouldOpenSignatureAfterSave(false);
    setSignOpen(false);
    setSigNonce(n => n + 1);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setFullscreenSigOpen(true));
    });
  }, []);

  const closeFullscreenSignature = useCallback((dataUrl?: string) => {
    if (savingConfirmation) return;

    if (!dataUrl) {
      if (signMode === "new" && pendingEntrega) {
        void handleCancelSignatureFlow();
        return;
      }

      setFullscreenSigOpen(false);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setSignOpen(true));
      });
      return;
    }

    setSavedSignatureDataUrl(dataUrl);

    if (dataUrl && signMode === "new" && pendingEntrega) {
      const saveDirectly = async () => {
        const ids = pendingEntrega?.entrega_ids || [];
        if (ids.length === 0) {
          setFullscreenSigOpen(false);
          return;
        }

        setSavingConfirmation(true);
        try {
          const updatePayload = { assinatura_colaborador: dataUrl };

          if (!isOnline()) {
            if (!enfileirarAssinaturas(ids, updatePayload)) {
              toast(AVISO_SEM_ESPACO);
              return;
            }
            const cached = getCachedData<Entrega>("entregas") || [];
            setCachedData("entregas", cached.map(e => ids.includes(e.id) ? { ...e, ...updatePayload } : e));
            toast({ title: "Assinatura salva offline", description: `${ids.length} entrega(s) atualizada(s).` });
          } else {
            try {
              const results = await Promise.all(
                ids.map(id =>
                  (supabase.from as any)("entregas").update(updatePayload).eq("id", id)
                )
              );
              
              const failed = results.filter(r => r.error);
              if (failed.length > 0) {
                const hasNetErr = failed.some(f => isNetworkFailure(f.error));
                if (hasNetErr) {
                  if (!enfileirarAssinaturas(ids, updatePayload)) {
                    toast(AVISO_SEM_ESPACO);
                    return;
                  }
                  const cached = getCachedData<Entrega>("entregas") || [];
                  setCachedData("entregas", cached.map(e => ids.includes(e.id) ? { ...e, ...updatePayload } : e));
                  toast({ title: "Assinatura salva offline (sem sinal)", description: "A assinatura foi guardada no aparelho e sincronizará quando voltar a internet." });
                } else {
                  console.error("Failed to save signature directly:", failed.map(r => r.error));
                  if (failed.length === ids.length) {
                    toast({ title: "Falha ao salvar assinatura", description: "Ocorreu um erro no servidor. Tente novamente.", variant: "destructive" });
                  } else {
                    toast({ title: "Salvo parcialmente", description: "Alguns itens falharam ao salvar.", variant: "destructive" });
                  }
                }
              } else {
                toast({ title: `Assinatura salva em ${ids.length} entrega(s)!` });
              }
            } catch (err) {
              if (!enfileirarAssinaturas(ids, updatePayload)) {
                toast(AVISO_SEM_ESPACO);
                return;
              }
              const cached = getCachedData<Entrega>("entregas") || [];
              setCachedData("entregas", cached.map(e => ids.includes(e.id) ? { ...e, ...updatePayload } : e));
              toast({ title: "Assinatura salva offline (sem sinal)", description: "A assinatura foi guardada no aparelho e sincronizará automaticamente." });
            }
          }
          refetch();
        } finally {
          setSavingConfirmation(false);
          setFullscreenSigOpen(false);
          resetSignState();
        }
      };
      saveDirectly();
      return;
    }

    setFullscreenSigOpen(false);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setSignOpen(true));
    });
  }, [savingConfirmation, signMode, pendingEntrega, refetch, toast, handleCancelSignatureFlow, resetSignState]);

  const entregaDefaults = {
    funcionario_id: "", quantidade: 1,
    data: new Date().toISOString().split("T")[0],
    tipo: "entrega" as string, observacao: "",
    unidade_origem_id: empresaId || "",
  };
  const { form, setForm, resetForm, hasDraft } = useFormDraft("entregas_mov", entregaDefaults);

  const [unidades, setUnidades] = useState<Unidade[]>([]);
  useEffect(() => {
    const loadUnidades = async () => {
      // 1. Ler do cache local primeiro
      const cached = getCachedData<Unidade>("empresa_config");
      if (cached && cached.length > 0) {
        setUnidades(cached);
      }
      // 2. Se online, atualizar do servidor
      if (isOnline()) {
        try {
          const { data } = await supabase.from("empresa_config").select("id, nome, tipo").order("nome");
          if (data && data.length > 0) {
            setUnidades(data as Unidade[]);
            setCachedData("empresa_config", data as any);
          }
        } catch (err) {
          console.warn("Offline: mantendo unidades do cache", err);
        }
      }
      // 3. Fallback de segurança se ainda estiver vazio e temos empresaId
      setUnidades(prev => {
        if (prev.length === 0 && empresaId) {
          return [{ id: empresaId, nome: "Unidade Principal", tipo: "matriz" }];
        }
        return prev;
      });
    };
    loadUnidades();
  }, [empresaId]);

  // Auto-fill unidade_origem_id when empresaId changes and form is empty
  useEffect(() => {
    if (empresaId && !form.unidade_origem_id) {
      setForm(prev => ({ ...prev, unidade_origem_id: empresaId }));
    }
  }, [empresaId]);

  useEffect(() => {
    const normalizedTipo = normalizeEntregaTipo(form.tipo);
    if (form.tipo !== normalizedTipo) {
      setForm(prev => ({ ...prev, tipo: normalizedTipo }));
    }
  }, [form.tipo, setForm]);

  const [epiCaSearch, setEpiCaSearch] = useState("");
  const [epiSearching, setEpiSearching] = useState(false);
  const [quickRegisterCA, setQuickRegisterCA] = useState<string | null>(null);
  const [quickRegisterNome, setQuickRegisterNome] = useState("");
  const [quickRegisterTamanho, setQuickRegisterTamanho] = useState("");
  const [quickRegisterSaving, setQuickRegisterSaving] = useState(false);
  const [epiDropdownResults, setEpiDropdownResults] = useState<EPI[]>([]);
  /** Lista de EPIs aberta ao tocar no campo, mesmo sem digitar (como no app de campo). */
  const [listaEpiAberta, setListaEpiAberta] = useState(false);
  /** Lista de trabalhadores aberta ao tocar no campo. */
  const [listaFuncAberta, setListaFuncAberta] = useState(false);
  /** Abre o seletor de unidade de origem (fica fechado numa linha "Sai de: …"). */
  const [trocarUnidade, setTrocarUnidade] = useState(false);
  const [epiList, setEpiList] = useState<EpiItem[]>([]);
  const [contractEpis, setContractEpis] = useState<EPI[]>([]);

  useEffect(() => {
    const loadContractEpis = async () => {
      if (!contratoId) {
        setContractEpis([]);
        return;
      }

      const { data, error } = await supabase
        .from("contrato_epis")
        .select("epi_id, estoque, empresa_id, epis!inner(id, nome, ca, descricao, validade, empresa_id, tamanho)")
        .eq("contrato_id", contratoId);

      if (error) {
        console.error("Erro ao carregar EPIs do contrato:", error);
        // Fallback: if RLS blocks the inner join, try without inner join
        const { data: fallbackData } = await supabase
          .from("contrato_epis")
          .select("epi_id, estoque, empresa_id")
          .eq("contrato_id", contratoId);

        if (fallbackData && fallbackData.length > 0) {
          // Load EPI details separately
          const epiIds = fallbackData.map((d: any) => d.epi_id);
          const { data: episData } = await supabase
            .from("epis")
            .select("id, nome, ca, descricao, validade, empresa_id, tamanho")
            .in("id", epiIds);

          const episMap = new Map((episData || []).map((e: any) => [e.id, e]));
          const mapped = fallbackData
            .filter((item: any) => episMap.has(item.epi_id))
            .map((item: any) => {
              const ep = episMap.get(item.epi_id)!;
              return {
                id: item.epi_id,
                source_epi_id: item.epi_id,
                nome: ep.nome,
                ca: ep.ca,
                descricao: ep.descricao,
                validade: ep.validade,
                empresa_id: item.empresa_id ?? ep.empresa_id,
                estoque: item.estoque || 0,
                tamanho: ep.tamanho,
              };
            });
          setContractEpis(mapped);
          return;
        }
      }

      const mapped = ((data || []) as any[])
        .filter((item) => item && item.epi_id)
        .map((item) => {
          const ep = Array.isArray(item.epis) ? item.epis[0] : item.epis;
          return {
            id: item.epi_id,
            source_epi_id: item.epi_id,
            nome: ep?.nome || "EPI não localizado",
            ca: ep?.ca || null,
            descricao: ep?.descricao || null,
            validade: ep?.validade || null,
            empresa_id: item.empresa_id ?? ep?.empresa_id,
            estoque: item.estoque || 0,
            tamanho: ep?.tamanho || null,
          };
        });

      setContractEpis(mapped);
    };

    loadContractEpis();
  }, [contratoId, open, empresaId]);

  const availableEpis = useMemo(() => {
    if (contratoId) return contractEpis;
    return epis;
  }, [contratoId, contractEpis, epis]);

  const [itemEmEdicao, setItemEmEdicao] = useState<ItemEmEdicao | null>(null);

  /*
   * Escolher o EPI abre um quadro com quantidade e motivo. O motivo já vem
   * sugerido: Substituição quando o colaborador tem esse EPI ativo, Entrega
   * quando não tem. Vida útil e previsão de substituição saíram da entrega
   * (pedido do técnico, dezembro/2026): o que já foi gravado com elas
   * continua no histórico, mas a entrega nova não pergunta nem grava.
   */
  const addEpiToList = useCallback((epi: EPI) => {
    const naLista = epiList.find(e => e.epi.id === epi.id);
    const idNoBanco = epi.source_epi_id || epi.id;
    const temAtivo = !!form.funcionario_id && !!entregaAtivaParaSubstituir(entregas, form.funcionario_id, idNoBanco);
    setItemEmEdicao({
      epi,
      quantidade: String(naLista?.quantidade ?? 1),
      tipo: naLista?.tipo || (temAtivo ? "substituicao" : "entrega"),
      jaNaLista: !!naLista,
    });
    setEpiCaSearch("");
    setEpiDropdownResults([]);
    setListaEpiAberta(false);
  }, [epiList, entregas, form.funcionario_id]);

  const confirmarItem = useCallback(() => {
    if (!itemEmEdicao) return;
    const quantidade = Math.max(1, Math.round(Number(itemEmEdicao.quantidade) || 1));
    const novo: EpiItem = { epi: itemEmEdicao.epi, quantidade, tipo: itemEmEdicao.tipo };
    setEpiList(prev => prev.some(e => e.epi.id === novo.epi.id)
      ? prev.map(e => e.epi.id === novo.epi.id ? novo : e)
      : [...prev, novo]);
    setItemEmEdicao(null);
  }, [itemEmEdicao]);

  const removeEpiFromList = (epiId: string) => {
    setEpiList(prev => prev.filter(e => e.epi.id !== epiId));
  };

  // Lista aberta: todos os EPIs ao tocar no campo; filtra a cada letra.
  useEffect(() => {
    if (!listaEpiAberta) {
      setEpiDropdownResults([]);
      return;
    }
    setEpiDropdownResults(episParaEscolher(availableEpis, epiCaSearch));
  }, [epiCaSearch, availableEpis, listaEpiAberta]);

  const handleSearchCA = async () => {
    if (!epiCaSearch.trim()) return;
    const foundByCA = availableEpis.find(e => e.ca === epiCaSearch.trim());
    if (foundByCA) {
      addEpiToList(foundByCA);
      return;
    }
    if (epiDropdownResults.length > 0) return;

    setEpiSearching(true);
    try {
      const { data, error } = await supabase.functions.invoke("consulta-ca", {
        body: { ca: epiCaSearch.trim() },
      });
      if (error || !data?.nome) {
        toast({ title: "C.A. não encontrado", description: "Você pode cadastrar esse EPI manualmente abaixo.", variant: "destructive" });
        setEpiSearching(false);
        setQuickRegisterCA(epiCaSearch.trim());
        setEpiCaSearch("");
        return;
      }
      const { data: newEpi, error: insertErr } = await (supabase.from as any)("epis").insert({
        nome: data.nome,
        ca: epiCaSearch.trim(),
        categoria: data.categoria || null,
        fabricante: data.fabricante || null,
        descricao: data.descricao || null,
        aprovado_para: data.aprovado_para || null,
        validade: data.validade || null,
        estoque: 0,
        empresa_id: empresaId,
      }).select().single();
      if (insertErr) {
        toast({ title: "Erro ao cadastrar EPI", variant: "destructive" });
      } else {
        if (!contratoId) {
          addEpiToList(newEpi);
        } else {
          toast({ title: "C.A. encontrado", description: "Esse item precisa ser primeiro vinculado ao estoque do contrato para aparecer na entrega.", variant: "destructive" });
        }
        toast({ title: `EPI "${data.nome}" cadastrado automaticamente via C.A.` });
      }
    } catch {
      toast({ title: "Erro na consulta do C.A.", variant: "destructive" });
    }
    setEpiSearching(false);
  };

  const handleQuickRegister = async () => {
    if (!quickRegisterNome.trim()) return;
    setQuickRegisterSaving(true);
    try {
      const { data: newEpi, error: insertErr } = await (supabase.from as any)("epis").insert({
        nome: quickRegisterNome.trim(),
        ca: quickRegisterCA?.trim() || null,
        tamanho: quickRegisterTamanho.trim() || null,
        estoque: 0,
        estoque_minimo: 5,
        empresa_id: empresaId,
      }).select().single();
      
      if (insertErr) {
        toast({ title: "Erro ao cadastrar EPI", description: insertErr.message, variant: "destructive" });
      } else {
        toast({ title: "EPI cadastrado com sucesso!" });
        addEpiToList(newEpi);
        setQuickRegisterCA(null);
        setQuickRegisterNome("");
        setQuickRegisterTamanho("");
        refetchEpis(); // Reload the EPI list in the background
      }
    } catch {
      toast({ title: "Erro de conexão", variant: "destructive" });
    }
    setQuickRegisterSaving(false);
  };

  const matchFunc = (func: Funcionario, term: string) => {
    if (!term) return true;
    const t = term.toLowerCase();
    return (func.nome || "").toLowerCase().includes(t) || (func.cpf && func.cpf.includes(t)) || (func.matricula && func.matricula.toLowerCase().includes(t));
  };

  /** Contagem de entregas por funcionário — pré-computada uma vez para
   *  evitar O(n×m) toda vez que o dropdown renderiza. */
  const entregaCountByFunc = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entregas) {
      map.set(e.funcionario_id, (map.get(e.funcionario_id) || 0) + 1);
    }
    return map;
  }, [entregas]);

  const [abaAtiva, setAbaAtiva] = useState<"entregas" | "fichas" | "historico">("entregas");
  const [filtroTipo, setFiltroTipo] = useState<string>("todos");
  const [filtroAssinatura, setFiltroAssinatura] = useState<string>("todas");

  const filteredEntregas = useMemo(() => {
    return entregas.filter(e => {
      if (searchTerm) {
        const func = funcionarios.find(f => f.id === e.funcionario_id);
        if (!func || !matchFunc(func, searchTerm)) return false;
      }
      if (filtroTipo !== "todos" && e.tipo !== filtroTipo) return false;
      if (filtroAssinatura === "assinadas" && (!e.assinatura_colaborador || e.tipo === "devolucao")) return false;
      if (filtroAssinatura === "pendentes" && (!!e.assinatura_colaborador || e.tipo === "devolucao")) return false;
      return true;
    });
  }, [entregas, funcionarios, searchTerm, filtroTipo, filtroAssinatura]);

  const pendentesPorFunc = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entregas) {
      if (!e.assinatura_colaborador && e.tipo !== "devolucao") {
        map.set(e.funcionario_id, (map.get(e.funcionario_id) || 0) + 1);
      }
    }
    return map;
  }, [entregas]);

  const fichaFilteredFuncs = useMemo(() => {
    if (!podeAbaFichas && !podeFicha) return [];
    const base = fichaSearch ? funcionarios.filter(f => matchFunc(f, fichaSearch)) : funcionarios;
    return [...base].sort((a, b) => {
      const countA = entregaCountByFunc.get(a.id) || 0;
      const countB = entregaCountByFunc.get(b.id) || 0;
      return countB - countA;
    });
  }, [funcionarios, fichaSearch, entregaCountByFunc, podeAbaFichas, podeFicha]);

  const [formFuncSearch, setFormFuncSearch] = useState("");
  const formFilteredFuncs = useMemo(() => {
    if (!formFuncSearch) return funcionarios;
    return funcionarios.filter(f => matchFunc(f, formFuncSearch));
  }, [funcionarios, formFuncSearch]);

  const optimizePhotoDataUrl = useCallback(async (dataUrl: string) => {
    try {
      return await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const maxSide = 960;
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");

          if (!ctx) {
            resolve(dataUrl);
            return;
          }

          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.72));
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
      });
    } catch {
      return dataUrl;
    }
  }, []);

  useEffect(() => {
    if (!shouldOpenSignatureAfterSave || !pendingEntrega) return;
    if (open || fullscreenSigOpen || signOpen) return;

    setShouldOpenSignatureAfterSave(false);
    setSignMode("new");
    setSignInputType("assinatura");
    setSigNonce(n => n + 1);
    setFullscreenSigOpen(true);
  }, [shouldOpenSignatureAfterSave, open, pendingEntrega, fullscreenSigOpen, signOpen]);

  const handleSave = async () => {
    if (saving) return;

    /* Quem decide o que falta e o que gravar é src/lib/entregaRegistro.ts. */
    const impedimento = impedimentoParaSalvar({ form, itens: epiList, empresaId });
    if (impedimento) {
      toast({
        title: impedimento.titulo,
        description: impedimento.descricao,
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    const normalizedTipo = normalizeEntregaTipo(form.tipo);
    const status = statusDaEntrega(normalizedTipo);


    if (!isOnline()) {
      const insertedIds: string[] = [];
      const cached = getCachedData<Entrega>("entregas") || [];

      for (const item of epiList) {
        const tempId = crypto.randomUUID();
        const payload = registroOffline({
          form, item, status, empresaId, idProvisorio: tempId, contratoId,
        });

        const queued = addToSyncQueue({ table: "entregas", type: "insert", payload });
        if (!queued) {
          toast({
            title: "Memória offline cheia",
            description: "Não foi possível salvar todas as movimentações offline. Sincronize pendências e tente novamente.",
            variant: "destructive",
          });
          break;
        }

        insertedIds.push(tempId);
        cached.unshift(linhaDoCache({ form, item, status, idProvisorio: tempId }) as Entrega);
      }

      if (insertedIds.length === 0) {
        setSaving(false);
        return;
      }

      setCachedData("entregas", cached);
      toast({
        title: insertedIds.length === epiList.length ? "Salvo offline" : "Salvo parcialmente offline",
        description: `${insertedIds.length} de ${epiList.length} item(ns) salvo(s).`,
      });

      /*
       * A troca do EPI antigo não é feita sem internet: ela é uma função do
       * banco, e a fila offline só sabe gravar linha por linha. Antes isso
       * acontecia calado — a entrega nova subia depois e o colaborador
       * ficava com os dois EPIs ativos na ficha. Agora pelo menos avisa.
       */
      if (descarteSubstituicao) {
        const antigos = epiList
          .filter((item) => entregaAtivaParaSubstituir(entregas, form.funcionario_id, item.epi.source_epi_id || item.epi.id))
          .map((item) => item.epi.nome);
        if (antigos.length > 0) {
          toast({
            title: "O EPI antigo continua ativo",
            description: `Sem internet, a troca não encerra o anterior de: ${antigos.join(", ")}. Quando tiver sinal, faça a devolução dele.`,
            variant: "destructive",
            duration: 15000,
          });
        }
      }
      setPendingEntrega({ funcionario_id: form.funcionario_id, entrega_ids: insertedIds });
      setOpen(false);
      resetForm();
      setFormFuncSearch("");
      setEpiCaSearch("");
      setEpiList([]);
      setEpiDropdownResults([]);
      setSaving(false);
      setShouldOpenSignatureAfterSave(true);
      return;
    }

    const userResult = await supabase.auth.getUser();
    const currentUserId = userResult.data.user?.id || null;
    let responsavelNome: string | null = null;

    if (currentUserId) {
      const { data: profile } = await (supabase.from as any)("profiles")
        .select("nome")
        .eq("user_id", currentUserId)
        .maybeSingle();
      responsavelNome = profile?.nome || null;
    }

    const results = await Promise.allSettled(
      epiList.map(async (item) => {
        const insertResult = await (supabase.from as any)("entregas")
          .insert(registroDeEntrega({
            form, item, status, empresaId, usuarioId: currentUserId, contratoId,
          }))
          .select("id")
          .single();

        if (insertResult.error) {
          console.error("Entrega insert error:", JSON.stringify(insertResult.error), "payload:", { funcionario_id: form.funcionario_id, epi_id: item.epi.id, empresa_id: empresaId, tipo: normalizedTipo, tipo_raw: form.tipo });
          throw insertResult.error;
        }

        // Contract stock sync is now handled by DB trigger (trg_sync_contrato_stock)

        return insertResult.data.id as string;
      })
    );

    const insertedIds: string[] = [];
    const failedEpis: string[] = [];
    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        insertedIds.push(r.value);
      } else {
        failedEpis.push(epiList[i].epi.nome);
        console.error("Erro ao registrar entrega:", JSON.stringify(r.reason));
      }
    });

    if (failedEpis.length > 0) {
      const errorDetails = results
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map(r => r.reason?.message || r.reason?.details || JSON.stringify(r.reason))
        .join("; ");
      toast({ title: `${failedEpis.length} EPI(s) com erro`, description: `Falha: ${failedEpis.join(", ")}. ${errorDetails}`, variant: "destructive" });
    }
    if (insertedIds.length === 0) {
      const isNetFailure = results.some(r => r.status === "rejected" && isNetworkFailure(r.reason));
      if (isNetFailure) {
        // Fallback automático para modo offline se a conexão caiu no meio do envio
        const cached = getCachedData<Entrega>("entregas") || [];
        for (const item of epiList) {
          const tempId = crypto.randomUUID();
          /* O retorno era ignorado: sem espaço, a entrega não era guardada e
             a tela dizia "salva com segurança no aparelho". */
          const guardada = addToSyncQueue({
            table: "entregas",
            type: "insert",
            payload: registroOffline({ form, item, status, empresaId, idProvisorio: tempId, contratoId }),
          });
          if (!guardada) {
            toast({
              title: "Entrega NÃO foi guardada",
              description: `${item.epi.nome}: o aparelho está sem espaço para guardar offline. Tente de novo com internet.`,
              variant: "destructive",
            });
            continue;
          }
          insertedIds.push(tempId);
          cached.unshift(linhaDoCache({ form, item, status, idProvisorio: tempId }) as Entrega);
        }
        if (insertedIds.length === 0) {
          /* Nada coube: o formulário fica aberto, com o que foi digitado. */
          setSaving(false);
          return;
        }
        setCachedData("entregas", cached);
        toast({
          title: "Salvo offline (queda de conexão)",
          description: `${insertedIds.length} entrega(s) salva(s) com segurança no aparelho. Sincronizará quando a internet voltar.`,
        });
        setPendingEntrega({ funcionario_id: form.funcionario_id, entrega_ids: insertedIds });
        setOpen(false);
        resetForm();
        setFormFuncSearch("");
        setEpiCaSearch("");
        setEpiList([]);
        setEpiDropdownResults([]);
        setSaving(false);
        setShouldOpenSignatureAfterSave(true);
        return;
      }

      toast({ title: "Nenhum EPI foi registrado", description: "Verifique permissões ou tente novamente.", variant: "destructive" });
      setSaving(false);
      return;
    }

    /*
     * Descarte automático: quando o EPI novo substitui um que o
     * colaborador já tinha, o antigo é encerrado. O antigo NÃO volta ao
     * estoque, porque foi trocado por ter acabado, rasgado ou vencido.
     */
    const substituicoesComErro: string[] = [];
    if (descarteSubstituicao && insertedIds.length > 0) {
      for (const item of epiList) {
        const epiId = item.epi.source_epi_id || item.epi.id;
        const entregaAntiga = entregaAtivaParaSubstituir(
          entregas, form.funcionario_id, epiId,
        );
        if (!entregaAntiga) continue;

        const plano = descarteDaSubstituicao({
          entregaAntiga,
          data: form.data,
          operador: user?.email || null,
          descricaoDoEstado: descarteDescricao,
          empresaId,
          usuarioId: currentUserId,
        });

        /*
         * Uma chamada só. Antes eram duas gravações soltas — criar o
         * descarte e marcar a antiga como substituída — e falhar na
         * segunda deixava o colaborador com DOIS EPIs ativos do mesmo
         * tipo na ficha. Pior: o erro era só impresso no console, então
         * o técnico nunca sabia.
         */
        const { error: erroSubstituicao } = await (supabase.rpc as any)("substituir_entrega_epi", {
          _entrega_antiga_id: entregaAntiga.id,
          _data: plano.registro.data,
          _observacao: plano.registro.observacao,
          _empresa_id: plano.registro.empresa_id,
        });

        if (erroSubstituicao) {
          console.error("Erro ao descartar item antigo automaticamente:", erroSubstituicao);
          substituicoesComErro.push(item.epi.nome);
        }
      }
    }

    /*
     * A entrega nova foi gravada; o que falhou foi encerrar a antiga. O
     * técnico precisa saber, porque a ficha vai mostrar os dois EPIs até
     * alguém corrigir.
     */
    if (substituicoesComErro.length > 0) {
      toast({
        title: "EPI novo registrado, mas o antigo continua ativo",
        description: `Não foi possível encerrar o EPI anterior de: ${substituicoesComErro.join(", ")}. Encerre pela devolução.`,
        variant: "destructive",
      });
    }

    setPendingEntrega({ funcionario_id: form.funcionario_id, entrega_ids: insertedIds });
    setOpen(false);
    resetForm();
    setFormFuncSearch("");
    setEpiCaSearch("");
    setEpiList([]);
    setEpiDropdownResults([]);
    setDescarteSubstituicao(true);
    setDescarteDescricao("");
    setSaving(false);
    setShouldOpenSignatureAfterSave(true);
  };

  const confirmDevolver = async () => {
    if (!devolucaoTarget || !podeDevolver) return;
    /*
     * A devolução é uma função do banco (grava a devolução e encerra a
     * entrega numa transação só) e ainda não entra na fila offline. Sem
     * internet a chamada falhava e a tela mostrava "Failed to fetch", em
     * inglês. O mesmo vale para o estorno, que já avisava.
     */
    if (!isOnline()) {
      toast({
        title: "Devolução precisa de internet",
        description: "Sem sinal agora. Nada foi alterado — faça a devolução quando a conexão voltar.",
        variant: "destructive",
      });
      return;
    }
    setDevolucaoSaving(true);

    const entrega = devolucaoTarget;
    const epiObj = epis.find(ep => ep.id === entrega.epi_id);
    const funcObj = funcionarios.find(f => f.id === entrega.funcionario_id);

    /* Quem decide o que gravar é src/lib/entregaDevolucao.ts. Aqui só grava. */
    const plano = planejarDevolucao({
      entrega,
      destino: devolucaoDestino,
      observacao: devolucaoObs,
      operador: user?.email || user?.id || null,
      empresaId,
      usuarioId: user?.id || null,
    });

    try {
      /*
       * Uma chamada só, uma transação só. Antes eram duas gravações em
       * sequência e, quando a segunda falhava, o navegador tentava apagar
       * a primeira na mão: internet caindo no meio deixava devolução
       * registrada com o EPI ainda marcado como entregue. Agora o banco
       * grava as duas ou não grava nenhuma.
       */
      const { error: devolucaoError } = await (supabase.rpc as any)("devolver_entrega_epi", {
        _entrega_id: entrega.id,
        _quantidade: plano.registro.quantidade,
        _data: plano.registro.data,
        _observacao: plano.registro.observacao,
        _empresa_id: plano.registro.empresa_id,
      });

      if (devolucaoError) throw devolucaoError;

      // A sincronia com o estoque de contrato é feita pelo trigger do
      // banco (trg_sync_contrato_stock).

      toast({
        title: devolucaoDestino === "estoque" ? "EPI devolvido ao estoque!" : "EPI registrado como descarte/avaria",
        description: `${epiObj?.nome || "EPI"} — ${funcObj?.nome || "colaborador"}.`,
      });
      refetch();
      refetchEpis();
    } catch (erro: any) {
      /*
       * A função do banco recusa devolução repetida e empresa alheia com
       * mensagem própria. Mostrar essa mensagem é melhor que o
       * "Erro ao devolver EPI" genérico, que não diz o que fazer.
       */
      toast({
        title: erro?.message || "Erro ao devolver EPI",
        variant: "destructive",
      });
    } finally {
      setDevolucaoSaving(false);
    }
  };

  const resolveEntregaOrigem = useCallback(
    (devolucao: Entrega) => localizarEntregaDeOrigem(devolucao, entregas),
    [entregas],
  );

  const handleOpenEstorno = (devolucao: Entrega) => {
    if (!podeDesfazerDevolucao) return;
    setEstornoTarget(devolucao);
    setEstornoDialogOpen(true);
  };

  const confirmEstornoDevolucao = async () => {
    if (!estornoTarget) return;
    if (!isOnline()) {
      toast({ title: "Conecte-se para desfazer a devolução", variant: "destructive" });
      return;
    }

    const { entregaDeOrigem, auditoria } = resolveEntregaOrigem(estornoTarget);

    if (!entregaDeOrigem) {
      toast({ title: "Não foi possível localizar a entrega original", variant: "destructive" });
      return;
    }

    setEstornoSaving(true);

    try {
      const { data: contratoTarget, error: contratoTargetError } = await (supabase.rpc as any)("resolve_contrato_target_for_entrega", {
        _funcionario_id: estornoTarget.funcionario_id,
        _unidade_id: (estornoTarget as any).empresa_id,
        _selected_epi_id: estornoTarget.epi_id,
      });

      if (contratoTargetError) throw contratoTargetError;

      const temContrato = Array.isArray(contratoTarget) && !!contratoTarget[0]?.contrato_epi_id;

      /*
       * O estoque só é lido quando pode haver desconto. Ler antes seria
       * uma consulta a mais em todo estorno de EPI de contrato.
       */
      let estoqueAtual: number | null = null;
      if (!temContrato && estornoTarget.quantidade > 0) {
        const { data: epiRow, error: epiLoadError } = await (supabase.from as any)("epis")
          .select("estoque")
          .eq("id", estornoTarget.epi_id)
          .maybeSingle();

        if (epiLoadError) throw epiLoadError;
        estoqueAtual = Number(epiRow?.estoque || 0);
      }

      /* Quem decide o que o estorno desfaz é src/lib/entregaDevolucao.ts. */
      const plano = planejarEstorno({
        devolucao: estornoTarget,
        entregaDeOrigem,
        auditoria,
        operador: user?.email || user?.id || null,
        temContrato,
        estoqueAtual,
      });

      /*
       * Desfazer uma devolução são três gravações: restaurar a entrega,
       * apagar a devolução e descontar o estoque. Antes iam soltas e
       * nenhuma era desfeita em caso de falha — falhar na segunda deixava
       * a entrega restaurada E a devolução ainda no histórico, ou seja, o
       * mesmo EPI aparecendo como entregue e como devolvido. Agora as três
       * vão juntas numa transação do banco.
       */
      const { error: estornoError } = await (supabase.rpc as any)("estornar_devolucao_epi", {
        _devolucao_id: estornoTarget.id,
        _entrega_origem_id: entregaDeOrigem.id,
        _status_restaurado: plano.statusRestaurado,
        _observacao_origem: plano.observacaoDaOrigem,
        _novo_estoque: plano.novoEstoqueDaUnidade,
      });

      if (estornoError) throw estornoError;

      toast({ title: "Devolução desfeita com sucesso" });
      setEstornoDialogOpen(false);
      setEstornoTarget(null);
      refetch();
      refetchEpis();
    } catch (erro: any) {
      toast({
        title: erro?.message || "Erro ao desfazer devolução",
        variant: "destructive",
      });
    } finally {
      setEstornoSaving(false);
    }
  };

  const handleSaveSignature = async () => {
    if (savingConfirmation) return;

    if (signMode === "existing") {
      const lote = loteDoColaborador({
        funcionarioId: signFuncId,
        nativas: entregas.filter((e) => !e.assinatura_colaborador && e.tipo !== "devolucao"),
        historico: historicoPendente,
        nomeEpi: (epiId) => epis.find((ep) => ep.id === epiId)?.nome || "EPI",
        caEpi: (epiId) => epis.find((ep) => ep.id === epiId)?.ca || "—",
        rotuloMotivo: (tipo) => tipoLabels[tipo] || tipo,
      });
      const marcadas = [
        ...selectedUnsigned.map((id) => `atual:${id}`),
        ...selectedHistorico.map((id) => `historico:${id}`),
      ];
      const escolhidos = idsMarcados(lote, marcadas);
      if (escolhidos.nativas.length + escolhidos.historico.length === 0) return;
      if (escolhidos.historico.length > 0 && signInputType === "facial") {
        toast({ title: "O histórico pede a assinatura desenhada", description: "O reconhecimento facial vale só para entrega atual.", variant: "destructive" });
        return;
      }
      const assinatura = savedSignatureDataUrl;
      if (signInputType === "facial" && !capturedPhoto) {
        toast({ title: "Tire a foto do colaborador antes de confirmar", variant: "destructive" });
        return;
      }
      if (signInputType !== "facial" && !assinatura) {
        toast({ title: "Desenhe a assinatura antes de salvar", variant: "destructive" });
        return;
      }

      setSavingConfirmation(true);
      try {
        const online = isOnline();
        let fotoUrl: string | null = null;
        let fotoFallback: string | null = null;
        if (signInputType === "facial" && capturedPhoto) {
          fotoFallback = await optimizePhotoDataUrl(capturedPhoto);
          if (online) {
            try {
              const blob = await (await fetch(fotoFallback)).blob();
              const { uploadToDrive } = await import("@/lib/googleDriveStorage");
              const enviado = await uploadToDrive(blob, "fotos-reconhecimento", `${Date.now()}_${crypto.randomUUID().slice(0, 8)}.jpg`);
              fotoUrl = enviado.publicUrl;
            } catch (uploadErr) {
              console.error("Photo upload failed:", uploadErr);
            }
          }
        }
        const resultado = await gravarAssinaturaUnica({
          idsNativas: escolhidos.nativas,
          idsHistorico: escolhidos.historico,
          online,
          gravarNativa: async (id) => {
            const payload: Record<string, string | null> = signInputType === "facial"
              ? { assinatura_colaborador: "RECONHECIMENTO_FACIAL" }
              : { assinatura_colaborador: assinatura };
            if (fotoUrl) payload.foto_reconhecimento = fotoUrl;
            else if (fotoFallback) payload.foto_reconhecimento = fotoFallback;
            if (!online) {
              if (!addToSyncQueue({ table: "entregas", type: "update", payload: { id, ...payload } })) return false;
              const cached = getCachedData<Entrega>("entregas") || [];
              setCachedData("entregas", cached.map((e) => e.id === id ? { ...e, ...payload } : e));
              return true;
            }
            const { data, error } = await (supabase.from as any)("entregas")
              .update(payload)
              .eq("id", id)
              .is("assinatura_colaborador", null)
              .select("id");
            return !error && Array.isArray(data) && data.length === 1;
          },
          gravarHistorico: async (ids) => {
            if (!empresaId || !assinatura) throw new Error("Assinatura ausente");
            return gravarCienciaComplementar(empresaId, ids, assinatura);
          },
        });

        toast({
          title: resultadoCompleto(resultado) ? "Assinatura registrada" : "Gravação parcial",
          description: textoDoResultado(resultado),
          variant: resultadoCompleto(resultado) ? "default" : "destructive",
        });
        refetch();
        const historico = await carregarHistoricoPendente();
        if (resultadoCompleto(resultado)) {
          resetSignState();
        } else {
          setSelectedUnsigned(resultado.nativasPendentes);
          setSelectedHistorico(resultado.historicoPendentes);
          setHistoricoPendente(historico);
        }
      } finally {
        setSavingConfirmation(false);
      }
      return;
    }

    const ids = pendingEntrega?.entrega_ids || [];
    if (ids.length === 0) return;

    setSavingConfirmation(true);

    try {
      let assinaturaColaborador: string | null = null;
      let fotoUrl: string | null = null;
      let fotoFallbackDataUrl: string | null = null;

      if (signInputType === "facial") {
        if (!capturedPhoto) {
          toast({ title: "Tire a foto do colaborador antes de confirmar", variant: "destructive" });
          return;
        }

        assinaturaColaborador = "RECONHECIMENTO_FACIAL";
        fotoFallbackDataUrl = await optimizePhotoDataUrl(capturedPhoto);

        if (isOnline()) {
          try {
            const blob = await (await fetch(fotoFallbackDataUrl)).blob();
            const { uploadToDrive } = await import("@/lib/googleDriveStorage");
            const result = await uploadToDrive(
              blob,
              "fotos-reconhecimento",
              `${Date.now()}_${crypto.randomUUID().slice(0, 8)}.jpg`
            );
            fotoUrl = result.publicUrl;
          } catch (uploadErr) {
            console.error("Photo upload failed:", uploadErr);
          }
        }
      } else {
        assinaturaColaborador = savedSignatureDataUrl || sigEntregaRef.current?.getDataURL() || null;
        if (!assinaturaColaborador) {
          toast({ title: "Desenhe a assinatura antes de salvar", variant: "destructive" });
          return;
        }
      }

      const updatePayload: any = { assinatura_colaborador: assinaturaColaborador };
      if (fotoUrl) updatePayload.foto_reconhecimento = fotoUrl;
      if (!fotoUrl && fotoFallbackDataUrl) updatePayload.foto_reconhecimento = fotoFallbackDataUrl;

      if (!isOnline()) {
        const queuedIds: string[] = [];

        for (const id of ids) {
          const queued = addToSyncQueue({ table: "entregas", type: "update", payload: { id, ...updatePayload } });
          if (!queued) break;
          queuedIds.push(id);
        }

        if (queuedIds.length === 0) {
          toast({
            title: "Não foi possível salvar offline",
            description: "A memória offline está cheia. Sincronize as pendências e tente novamente.",
            variant: "destructive",
          });
          return;
        }

        const cached = getCachedData<Entrega>("entregas") || [];
        setCachedData("entregas", cached.map(e => queuedIds.includes(e.id) ? { ...e, ...updatePayload } : e));

        toast({
          title: signInputType === "facial" ? "Confirmação por foto salva offline" : "Assinatura salva offline",
          description: `${queuedIds.length} entrega(s) atualizada(s) e pronta(s) para sincronização.`,
        });
      } else {
        const results = await Promise.all(
          ids.map(id =>
            (supabase.from as any)("entregas")
              .update(updatePayload)
              .eq("id", id)
          )
        );

        const failed = results.filter(r => r.error);
        if (failed.length === ids.length) {
          toast({ title: "Falha ao salvar confirmação", description: "Tente novamente.", variant: "destructive" });
          return;
        }

        if (failed.length > 0) {
          toast({
            title: "Salvo parcialmente",
            description: `${ids.length - failed.length} de ${ids.length} entrega(s) confirmada(s).`,
            variant: "destructive",
          });
        } else {
          toast({ title: signInputType === "facial" ? `Reconhecimento facial registrado em ${ids.length} entrega(s)!` : `Assinatura salva em ${ids.length} entrega(s)!` });
        }
      }

      refetch();
      resetSignState();
    } finally {
      setSavingConfirmation(false);
    }
  };

  const unsignedEntregas = useMemo(() => entregas.filter(e => !e.assinatura_colaborador && e.tipo !== "devolucao"), [entregas]);

  const carregarHistoricoPendente = useCallback(async () => {
    if (!empresaId || !isOnline()) {
      setHistoricoPendente([]);
      return [] as PendenteHistorico[];
    }
    setCarregandoHistoricoAssinatura(true);
    const todas: PendenteHistorico[] = [];
    try {
      for (let de = 0; ; de += 1000) {
        const { data, error } = await (supabase.from as any)("entregas_importadas")
          .select("id, empresa_id, funcionario_id, funcionario_nome, matricula, data_entrega, epi_nome, ca, quantidade, motivo, excluido_em, assinatura, assinatura_origem_url")
          .eq("empresa_id", empresaId)
          .is("excluido_em", null)
          .is("assinatura", null)
          .is("assinatura_origem_url", null)
          .order("data_entrega", { ascending: true })
          .range(de, de + 999);
        if (error) {
          toast({ title: "Não foi possível ler o histórico", description: error.message, variant: "destructive" });
          break;
        }
        todas.push(...((data || []) as PendenteHistorico[]));
        if (!data || data.length < 1000) break;
      }
      setHistoricoPendente(todas);
      return todas;
    } finally {
      setCarregandoHistoricoAssinatura(false);
    }
  }, [empresaId, toast]);

  const loteAtual = useMemo(() => {
    if (!signFuncId) return [];
    return loteDoColaborador({
      funcionarioId: signFuncId,
      nativas: unsignedEntregas,
      historico: historicoPendente,
      nomeEpi: (epiId) => epis.find((ep) => ep.id === epiId)?.nome || "EPI",
      caEpi: (epiId) => epis.find((ep) => ep.id === epiId)?.ca || "—",
      rotuloMotivo: (tipo) => tipoLabels[tipo] || tipo,
    });
  }, [signFuncId, unsignedEntregas, historicoPendente, epis]);

  const marcadasDoLote = useMemo(
    () => [...selectedUnsigned.map((id) => `atual:${id}`), ...selectedHistorico.map((id) => `historico:${id}`)],
    [selectedUnsigned, selectedHistorico],
  );

  const aplicarSelecao = (chaves: string[], lote = loteAtual) => {
    const ids = idsMarcados(lote, chaves);
    setSelectedUnsigned(ids.nativas);
    setSelectedHistorico(ids.historico);
  };

  const escolherColaboradorParaAssinar = (funcId: string, historico = historicoPendente) => {
    setSignFuncId(funcId);
    const lote = loteDoColaborador({
      funcionarioId: funcId,
      nativas: unsignedEntregas,
      historico,
      nomeEpi: (epiId) => epis.find((ep) => ep.id === epiId)?.nome || "EPI",
      caEpi: (epiId) => epis.find((ep) => ep.id === epiId)?.ca || "—",
      rotuloMotivo: (tipo) => tipoLabels[tipo] || tipo,
    });
    aplicarSelecao(preSelecionar(lote), lote);
    setSavedSignatureDataUrl(null);
  };

  const openSignExisting = (funcId?: string) => {
    setSignMode("existing");
    setSignOpen(true);
    setSavedSignatureDataUrl(null);
    setSignFuncId(funcId || "");
    setSelectedUnsigned([]);
    setSelectedHistorico([]);
    void carregarHistoricoPendente().then((historico) => {
      if (funcId) escolherColaboradorParaAssinar(funcId, historico);
    });
  };

  const getName = (list: { id: string; nome: string }[], id: string) => list.find(i => i.id === id)?.nome || "—";

  /**
   * Quando a lixeira faz sentido.
   *
   * Excluir é DELETE definitivo: não devolve estoque, não deixa rastro e não
   * tem desfazer. Só cabe onde não existe caminho melhor — ou seja, num
   * registro ainda sem consequência.
   *
   * - Assinada: a assinatura mora na linha e é a prova de entrega do EPI
   *   (CLT art. 166/167). Sai de circulação por devolução, que preserva o
   *   histórico.
   * - Devolução: já tem "Desfazer devolução", que restaura o status anterior
   *   da entrega original, acerta o estoque e grava auditoria. Apagar a linha
   *   deixaria a entrega original travada como devolvida e o estoque errado.
   * - Não conferida com o servidor nesta abertura: enquanto a lista vem só do
   *   retrato guardado no aparelho, campo de assinatura ausente pode ser campo
   *   que não veio, não assinatura que falta. Oferecer excluir aí é oferecer
   *   apagar prova de entrega por causa de dado incompleto — o botão aparece
   *   quando a confirmação chega, um ou dois segundos depois.
   */
  const podeExcluir = (e: Entrega) =>
    canDelete && assinaturasConferidas && !e.assinatura_colaborador && e.tipo !== "devolucao";

  /**
   * O que o colaborador tem em mãos hoje — as entregas que podem voltar.
   *
   * Devolução não é movimentação solta: ela aponta para uma entrega
   * específica, marca aquela linha como devolvida e é por esse vínculo que o
   * "Desfazer devolução" consegue restaurar o estado anterior. Por isso o
   * formulário pede a entrega de origem em vez de deixar escolher um EPI
   * qualquer do catálogo.
   */
  const entregasDevolviveis = useMemo(
    () => entregas.filter(
      (e) => e.funcionario_id === form.funcionario_id && e.status === "ativo" && e.tipo !== "devolucao",
    ),
    [entregas, form.funcionario_id],
  );

  /*
   * Índices por id. Antes cada célula fazia um `find` na lista inteira: com
   * centenas de entregas × centenas de EPIs isso é varredura sobre varredura a
   * cada render. Aqui também dá acesso ao registro completo — a matrícula do
   * funcionário e o CA do EPI, que o card passou a mostrar.
   */
  const funcionarioPorId = useMemo(
    () => new Map(funcionarios.map(f => [f.id, f])),
    [funcionarios],
  );
  const epiPorId = useMemo(() => new Map(epis.map(e => [e.id, e])), [epis]);

  const openFicha = (funcId?: string) => {
    if (!podeFicha) return;
    setFichaFuncId(funcId || "");
    setFichaSearch("");
    setFichaOpen(true);
  };

  const handleGerarFicha = async () => {
    if (!fichaFuncId) { toast({ title: "Selecione um funcionário", variant: "destructive" }); return; }
    const func = funcionarios.find(f => f.id === fichaFuncId);
    if (!func) return;
    const doTrabalhador = entregas.filter(e => e.funcionario_id === fichaFuncId);
    // As imagens de assinatura e selfie, só deste trabalhador, só agora.
    const funcEntregas = isOnline()
      ? await completarImagens(doTrabalhador, async (ids) => {
          const { data, error } = await (supabase.from as any)("entregas")
            .select("id, assinatura_colaborador, foto_reconhecimento").in("id", ids);
          if (error) throw error;
          return data || [];
        })
      : doTrabalhador;
    /*
     * Histórico trazido do sistema anterior (tabela entregas_importadas):
     * entra na mesma ficha, na ordem das datas. Excluídas lá ficam fora —
     * são só trilha de auditoria.
     */
    let historico: any[] = [];
    if (isOnline()) {
      const colunasBase = "id, data_entrega, quantidade, tipo, epi_id, epi_nome, ca, validade_ca, data_devolucao, assinatura, assinatura_origem_url, assinado_em_origem";
      const consulta = (colunas: string) => (supabase.from as any)("entregas_importadas")
        .select(colunas)
        .eq("funcionario_id", fichaFuncId).is("excluido_em", null)
        .order("data_entrega", { ascending: true });
      // As colunas da ciência complementar só existem depois da migration.
      // Sem elas, a ficha continua saindo com o histórico como hoje.
      let { data: imp, error: erroImp } = await consulta(`${colunasBase}, assinatura_fonte, assinado_em_complementar, assinatura_codigo`);
      if (erroImp) ({ data: imp } = await consulta(colunasBase));
      historico = imp || [];
    }
    if (funcEntregas.length === 0 && historico.length === 0) { toast({ title: "Nenhuma entrega encontrada para este funcionário", variant: "destructive" }); return; }

    // Fetch current unit, then resolve parent (empresa mãe) for header
    let emp: any = {};
    if (isOnline()) {
      const { data: empresaData } = await (supabase.from as any)("empresa_config").select("*").eq("id", empresaId).limit(1);
      let unit = empresaData?.[0] || {};
      // If this is a filial, fetch the empresa mãe
      if (unit.empresa_pai_id) {
        const { data: matrizData } = await (supabase.from as any)("empresa_config").select("*").eq("id", unit.empresa_pai_id).limit(1);
        emp = matrizData?.[0] || unit;
      } else {
        emp = unit;
      }
    } else {
      const cached = getCachedData<any>("empresa_config");
      let unit = cached?.find((c: any) => c.id === empresaId) || cached?.[0] || {};
      if (unit.empresa_pai_id) {
        emp = cached?.find((c: any) => c.id === unit.empresa_pai_id) || unit;
      } else {
        emp = unit;
      }
    }

    const now = new Date();

    /*
     * A devolução vira a data na coluna "Devolução" da própria entrega,
     * e não uma linha a mais sem assinatura (regra em fichaEpiLinhas.ts).
     */
    const linhas = linhasDaFicha(funcEntregas, (epiId) => epis.find(ep => ep.id === epiId)?.ca);
    const entregasData = linhas.map(e => {
      const epiCa = epis.find(ep => ep.id === e.epi_id)?.ca || null;
      const dataDevolucao = e.data_devolucao;
      const epiObj = epis.find(ep => ep.id === e.epi_id);
      return {
        // O id entra no código de verificação da assinatura: sem ele, duas
        // entregas assinadas igual no mesmo instante teriam o mesmo código.
        id: e.id,
        data: e.data, created_at: e.created_at, quantidade: e.quantidade,
        epi_nome: epiObj?.nome || "—",
        epi_ca: epiCa,
        epi_descricao: epiObj?.descricao && !/importação do histórico/i.test(epiObj.descricao) ? epiObj.descricao : null,
        epi_validade: epiObj?.validade || null,
        observacao: e.observacao,
        tipo: e.tipo,
        status: e.status,
        data_devolucao: dataDevolucao,
        assinatura_colaborador: e.assinatura_colaborador || null,
        foto_reconhecimento: (e as any).foto_reconhecimento || null,
      };
    });

    for (const h of historico) {
      const epiObj = h.epi_id ? epis.find(ep => ep.id === h.epi_id) : null;
      entregasData.push({
        id: h.id,
        data: String(h.data_entrega).slice(0, 10),
        created_at: h.data_entrega,
        quantidade: h.quantidade,
        epi_nome: h.epi_nome || epiObj?.nome || "—",
        epi_ca: h.ca || epiObj?.ca || null,
        epi_descricao: epiObj?.descricao && !/importação do histórico/i.test(epiObj.descricao) ? epiObj.descricao : null,
        epi_validade: h.validade_ca || epiObj?.validade || null,
        observacao: null,
        tipo: h.tipo,
        status: h.data_devolucao ? "devolvido" : "ativo",
        data_devolucao: h.data_devolucao ? String(h.data_devolucao).slice(0, 10) : null,
        // Assinatura ainda não guardada aqui (link do sistema anterior): conta
        // como assinada, com a imagem "no servidor", em vez de "pendente".
        assinatura_colaborador: h.assinatura || (h.assinatura_origem_url ? "__IMAGEM_NO_SERVIDOR__" : null),
        foto_reconhecimento: null,
        importada: true,
        assinatura_origem_url: h.assinatura ? null : h.assinatura_origem_url,
        assinatura_fonte: h.assinatura_fonte || null,
        assinatura_codigo: h.assinatura_codigo || null,
        // Ciência complementar: a hora impressa é a da coleta neste sistema.
        // Assinatura do sistema anterior: a hora de lá, quando houver.
        assinado_em: h.assinatura_fonte === "complementar"
          ? (h.assinado_em_complementar || null)
          : (h.assinado_em_origem || null),
      } as any);
    }
    entregasData.sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)));

    // Pre-load photos + logo as base64 for PDF embedding
    const fotosBase64 = await preloadFotosReconhecimento(entregasData);
    if (emp.logo_url && !emp.logo_url.startsWith("data:")) {
      const logoB64 = await urlToBase64(emp.logo_url);
      if (logoB64) fotosBase64.set(emp.logo_url, logoB64);
    }

    // Códigos de verificação das assinaturas. Calculados aqui porque usam
    // `crypto.subtle`, que é assíncrono, e montar o PDF é síncrono.
    const codigosAssinatura = (await calcularCodigosDaFicha(entregasData)).map((c, i) =>
      // Ciência complementar imprime o código gravado na coleta.
      // Assinatura colhida no sistema anterior: a ficha diz a procedência.
      codigoImpressoDaLinha(entregasData[i] as any, c));

    // Assinaturas recortadas e deitadas para o papel — depois dos códigos,
    // que valem sobre a imagem como foi gravada.
    const assinaturasDeitadas = await Promise.all(entregasData.map(async (e) => {
      if (e.assinatura_colaborador?.startsWith("data:image")) return assinaturaDeitadaDataUrl(e.assinatura_colaborador);
      // Assinatura do histórico importado, guardada como arquivo.
      if (assinaturaEmArquivo(e.assinatura_colaborador) && isOnline()) {
        const img = await dataUrlDaAssinatura(e.assinatura_colaborador);
        return img ? assinaturaDeitadaDataUrl(img) : null;
      }
      // Ainda não guardada aqui: busca no sistema anterior agora (e guarda).
      const origem = (e as any).assinatura_origem_url as string | null | undefined;
      if (origem && isOnline()) {
        const img = await assinaturaDiretoDaOrigem(empresaId, origem);
        return img ? assinaturaDeitadaDataUrl(img) : null;
      }
      return null;
    }));

    const doc = gerarFichaEPI({
      empresa: { nome: emp.nome || "", cnpj: emp.cnpj || "", endereco: emp.endereco || "", logo_url: emp.logo_url || null },
      funcionario: { nome: func.nome, cargo: func.cargo, setor: func.setor, cpf: func.cpf, matricula: func.matricula, data_admissao: func.data_admissao },
      entregas: entregasData,
      fotosBase64,
      codigosAssinatura,
      assinaturasDeitadas,
    });

    const nomeArquivo = `Ficha_EPI_${func.nome.replace(/\s+/g, "_")}_${now.toISOString().split("T")[0]}.pdf`;

    /*
     * Assinatura digital ICP-Brasil, quando o certificado A1 estiver
     * configurado no projeto.
     *
     * Sem isto a ficha era recusada pelo validador oficial do governo
     * (validar.iti.gov.br) — "documento sem assinatura reconhecível" —, porque
     * o PDF não tinha objeto de assinatura nenhum: só a IMAGEM da assinatura
     * do trabalhador desenhada dentro dele.
     *
     * Falhar aqui NÃO pode impedir a ficha de sair: sem certificado
     * configurado, ou com o serviço fora do ar, o documento continua valendo
     * entre as partes (MP 2.200-2, Art. 10, §2), que é como sempre valeu.
     */
    let blobFinal: Blob = doc.output("blob");
    let assinadoIcp = false;
    let motivoSemAssinatura = "";
    let avisoCertificado: ReturnType<typeof avaliarValidade> = null;
    if (isOnline()) {
      try {
        const b64 = await new Promise<string>((resolve, reject) => {
          const leitor = new FileReader();
          leitor.onload = () => resolve(String(leitor.result).split(",")[1]);
          leitor.onerror = reject;
          leitor.readAsDataURL(blobFinal);
        });
        const { data: respOk, error: erroAssinatura } = await supabase.functions.invoke("assinar-pdf", {
          body: {
            pdfBase64: b64,
            motivo: `Ficha de EPI - ${func.nome}${emp.nome ? ` - ${emp.nome}` : ""}`,
            /*
             * `nome` é o campo /Name do objeto de assinatura: quem a
             * plataforma declara como responsável pela emissão. Estava
             * recebendo a empresa do trabalhador, que não assina nada — quem
             * assina é o certificado da plataforma.
             *
             * Isto NÃO muda a identidade exibida pelos leitores de PDF: essa
             * vem do titular do certificado ICP-Brasil e não é editável.
             */
            nome: "Safety Soluções",
            local: emp.endereco || "Brasil",
            // A função só assina para quem é desta empresa e pode gerar a
            // ficha; sem a empresa ela recusa (achado CRIT-01 da auditoria).
            // A do trabalhador vale mais que a ativa na tela (filial).
            empresa_id: func.empresa_id || empresaId,
          },
        });
        /*
         * Resposta fora de 2xx (sem login, sem permissão, tela antiga) chega
         * como `error`, com o motivo no corpo. Sem ler o corpo, a pessoa via
         * só "ficha gerada" e nunca sabia por que saiu sem certificado.
         */
        type RespostaAssinatura = {
          success?: boolean; pdfBase64?: string; error?: string;
          configuracaoAusente?: boolean; certificado?: { validoAte?: string };
        };
        const contexto = (erroAssinatura as { context?: { json?: () => Promise<RespostaAssinatura> } } | null)?.context;
        const resp: RespostaAssinatura | null = respOk ?? await contexto?.json?.().catch(() => null) ?? null;
        if (resp?.success && resp.pdfBase64) {
          const bin = atob(resp.pdfBase64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          blobFinal = new Blob([bytes], { type: "application/pdf" });
          assinadoIcp = true;
          avisoCertificado = avaliarValidade(resp?.certificado?.validoAte);
        } else {
          motivoSemAssinatura = resp?.configuracaoAusente
            ? "Certificado A1 ainda não cadastrado nos segredos do projeto."
            : String(resp?.error || "");
        }
      } catch (e: any) {
        motivoSemAssinatura = e?.message || "";
      }
    }

    const url = URL.createObjectURL(blobFinal);
    const link = document.createElement("a");
    link.href = url; link.download = nomeArquivo;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);

    if (assinadoIcp) {
      toast({ title: "Ficha gerada e assinada digitalmente",
              description: "Assinatura ICP-Brasil — pode ser conferida em validar.iti.gov.br." });
      /*
       * O aviso vem depois do toast de sucesso, e não no lugar dele: a ficha
       * saiu assinada e quem pediu precisa saber disso. O vencimento é um
       * recado para quem administra o sistema, não uma falha da geração.
       */
      if (avisoCertificado) {
        toast({
          title: avisoCertificado.titulo,
          description: avisoCertificado.mensagem,
          variant: avisoCertificado.nivel === "vencido" ? "destructive" : "default",
        });
      }
    } else {
      toast({ title: "Ficha gerada com sucesso!",
              description: motivoSemAssinatura
                ? `Sem assinatura ICP-Brasil: ${motivoSemAssinatura}`
                : "O PDF foi baixado." });
    }

    // Arquiva a mesma ficha no Arquivo Digital, best-effort: o download já
    // aconteceu, então uma falha aqui (migration não aplicada, offline etc.)
    // não pode voltar atrás nem incomodar quem só queria o PDF.
    if (fichaEpiTipoId && empresaId && isOnline()) {
      try {
        const documentoId = await garantirDocumento({
          empresaId, colaboradorId: fichaFuncId, tipoDocumentoId: fichaEpiTipoId,
          origemTabela: "ficha_epi", origemId: fichaFuncId, userId: user?.id,
        });
        // `blobFinal`, e não `doc`: é a versão que a pessoa baixou. Guardar a
        // sem assinatura deixaria o Arquivo Digital com uma cópia diferente da
        // que circula — e sem valor de prova, justamente onde ele mais serve.
        const arquivo = new File(
          [blobFinal], nomeArquivo, { type: "application/pdf" },
        );
        await publicarVersao({
          empresaId, documentoId, colaboradorId: fichaFuncId, file: arquivo,
          dataEmissao: now.toISOString().slice(0, 10), dataValidade: null, userId: user?.id,
          origemTabela: "ficha_epi", origemId: fichaFuncId,
        });
      } catch {
        // Silencioso de propósito — ver comentário acima.
      }
    }

    setFichaOpen(false);
  };

  const temAbasSecundarias = podeAbaFichas || podeAbaHistorico;
  const abaEfetiva: "entregas" | "fichas" | "historico" =
    (abaAtiva === "fichas" && !podeAbaFichas) || (abaAtiva === "historico" && !podeAbaHistorico)
      ? "entregas"
      : abaAtiva;

  const temFiltrosAtivos = Boolean(searchTerm) || filtroTipo !== "todos" || filtroAssinatura !== "todas";

  return (
    /* pb no celular: o botão flutuante cobriria o rodapé do último card, que
       é justamente onde ficam a observação e os botões de ação. */
    <div className="tela-larga space-y-4 sm:space-y-6 pb-16 lg:pb-0">
      <PageHeader
        title="Entregas e Fichas"
        subtitle="Controle de entregas, devoluções, fichas assinadas e histórico de EPIs."
        actions={
          <>
            {/* A tela abre com o retrato guardado no aparelho e só depois
                recebe o dado do servidor. Nesse intervalo a contagem pode
                estar velha — entrega já assinada em outro aparelho ainda
                aparece como pendente. Anunciar um número nessa hora assusta
                à toa: enquanto a atualização não chega, o botão diz que está
                conferindo em vez de afirmar quantas faltam. */}
            {canEdit && unsignedEntregas.length > 0 && (
              <Button
                variant="outline"
                onClick={() => openSignExisting()}
                disabled={!assinaturasConferidas}
                className="h-11 lg:h-9 text-xs sm:text-sm border-warning/40 text-warning hover:bg-warning/10"
              >
                {!assinaturasConferidas
                  ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" />Conferindo assinaturas…</>
                  : <><PenLine className="w-4 h-4 mr-1.5" />Assinar pendentes ({unsignedEntregas.length})</>}
              </Button>
            )}
            {/* No celular esta ação vira o botão flutuante lá embaixo — perto
                do polegar e sem ocupar altura no topo, que é onde a lista
                precisa de espaço. No desktop segue como único CTA primário. */}
            {canCreate && (
              <Button onClick={() => { refetchEpis(); setOpen(true); }} className="hidden lg:inline-flex text-sm">
                <Plus className="w-4 h-4 mr-1.5" />Nova entrega
              </Button>
            )}
          </>
        }
      />

      <Tabs
        value={abaEfetiva}
        onValueChange={(v) => setAbaAtiva(v as "entregas" | "fichas" | "historico")}
        className="space-y-4"
      >
        {temAbasSecundarias && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <TabsList className={`w-full sm:w-auto grid ${podeAbaFichas && podeAbaHistorico ? "grid-cols-3" : "grid-cols-2"} sm:inline-flex h-11 lg:h-10`}>
              <TabsTrigger value="entregas" className="text-xs sm:text-sm font-medium gap-1.5">
                <PackageOpen className="w-4 h-4 hidden sm:inline" aria-hidden="true" />
                Entregas
                <span className="hidden sm:inline text-xs text-muted-foreground tabular-nums">({entregas.length})</span>
              </TabsTrigger>
              {podeAbaFichas && (
                <TabsTrigger value="fichas" className="text-xs sm:text-sm font-medium gap-1.5">
                  <FileText className="w-4 h-4 hidden sm:inline" aria-hidden="true" />
                  Fichas de EPI
                </TabsTrigger>
              )}
              {podeAbaHistorico && (
                <TabsTrigger value="historico" className="text-xs sm:text-sm font-medium gap-1.5">
                  <History className="w-4 h-4 hidden sm:inline" aria-hidden="true" />
                  Histórico
                </TabsTrigger>
              )}
            </TabsList>

            {abaEfetiva === "entregas" && (
              <p className="text-xs text-muted-foreground tabular-nums">
                {filteredEntregas.length} de {entregas.length} movimentações
              </p>
            )}
          </div>
        )}

        {/* ==================== ABA 1: ENTREGAS ==================== */}
        <TabsContent value="entregas" className="space-y-4 mt-0">
          <div className="flex flex-col md:flex-row md:items-center gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Buscar por CPF, matrícula ou nome..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={filtroTipo} onValueChange={setFiltroTipo}>
                <SelectTrigger className="flex-1 sm:flex-none sm:w-[150px] h-11 lg:h-9 text-xs sm:text-sm" aria-label="Filtrar por tipo">
                  <SelectValue placeholder="Tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os tipos</SelectItem>
                  <SelectItem value="entrega">Entrega</SelectItem>
                  <SelectItem value="substituicao">Substituição</SelectItem>
                  <SelectItem value="devolucao">Devolução</SelectItem>
                  <SelectItem value="perda">Perda</SelectItem>
                  <SelectItem value="dano">Dano</SelectItem>
                </SelectContent>
              </Select>

              <Select value={filtroAssinatura} onValueChange={setFiltroAssinatura}>
                <SelectTrigger className="flex-1 sm:flex-none sm:w-[165px] h-11 lg:h-9 text-xs sm:text-sm" aria-label="Filtrar por assinatura">
                  <SelectValue placeholder="Assinatura" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas assinaturas</SelectItem>
                  <SelectItem value="assinadas">Assinadas</SelectItem>
                  <SelectItem value="pendentes">Pendentes</SelectItem>
                </SelectContent>
              </Select>

              {temFiltrosAtivos && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-11 lg:h-9 text-xs text-muted-foreground"
                  onClick={() => { setSearchTerm(""); setFiltroTipo("todos"); setFiltroAssinatura("todas"); }}
                >
                  <X className="w-3.5 h-3.5 mr-1" />Limpar filtros
                </Button>
              )}
            </div>
          </div>

          {loading ? (
            <ListSkeleton rows={5} />
          ) : (
            <>
              {/* Mobile card layout */}
              <div className="space-y-3 lg:hidden">
                {filteredEntregas.length === 0 ? (
                  temFiltrosAtivos ? (
                    <EmptyState icon={Search} title="Nenhum resultado encontrado" description="Tente ajustar a busca ou os filtros aplicados." />
                  ) : (
                    <EmptyState
                      icon={semCopiaOffline ? CloudOff : PackageOpen}
                      title={semCopiaOffline ? TEXTO_SEM_COPIA.titulo : "Nenhuma entrega registrada"}
                      description={semCopiaOffline ? TEXTO_SEM_COPIA.descricao : "Registre a primeira entrega de EPI para iniciar o controle do colaborador."}
                      action={canCreate ? (
                        <Button onClick={() => { refetchEpis(); setOpen(true); }}>
                          <Plus className="w-4 h-4 mr-2" />Nova Entrega
                        </Button>
                      ) : undefined}
                    />
                  )
                ) : filteredEntregas.map(e => (
                  <Card key={e.id} className="overflow-hidden border-border shadow-[var(--shadow-card)]">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                            {offlinePendingIds.has(e.id) && (
                              <StatusBadge tone="info" size="sm"><WifiOff className="w-3 h-3 mr-0.5" />Offline</StatusBadge>
                            )}
                            {e.tipo === "devolucao" ? null : e.assinatura_colaborador ? (
                              e.assinatura_colaborador === "BIOMETRIA_DIGITAL" || e.assinatura_colaborador === "RECONHECIMENTO_FACIAL" ? (
                                <span className="inline-flex items-center gap-1 text-xs text-success font-medium">
                                  <ScanFace className="w-3.5 h-3.5" />Rec. Facial
                                  {(e as any).foto_reconhecimento && <Camera className="w-3 h-3 ml-0.5" />}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs text-success font-medium"><CheckCircle2 className="w-3.5 h-3.5" />Assinado</span>
                              )
                            ) : (
                              !assinaturasConferidas ? (
                                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="w-3.5 h-3.5 animate-spin" />Conferindo</span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs text-warning font-medium"><AlertCircle className="w-3.5 h-3.5" />Pendente</span>
                              )
                            )}
                          </div>
                          {(() => {
                            const func = funcionarioPorId.get(e.funcionario_id);
                            const epi = epiPorId.get(e.epi_id);
                            return (
                              <div className="flex flex-col gap-2">
                                <div className="flex flex-col">
                                  <span className="font-semibold text-sm leading-snug">{func?.nome || "—"}</span>
                                  {func?.matricula && (
                                    <span className="font-mono text-xs text-muted-foreground">
                                      Matrícula: {func.matricula}
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-col">
                                  <span className="text-[13px] font-medium leading-snug">
                                    {epi?.nome || <span className="text-muted-foreground italic">EPI não localizado no cadastro</span>}
                                  </span>
                                  {epi?.ca && (
                                    <span className="font-mono text-xs text-muted-foreground">
                                      CA: {epi.ca}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                      <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                        <dt className="text-muted-foreground">Motivo</dt>
                        <dd>{tipoLabels[e.tipo] || e.tipo}</dd>

                        <dt className="text-muted-foreground">Situação</dt>
                        <dd className={e.status === "ativo" ? "text-success font-medium" : ""}>
                          {statusLabel(e.status)}
                        </dd>

                        <dt className="text-muted-foreground">Quantidade</dt>
                        <dd className="tabular-nums">{e.quantidade}</dd>

                        <dt className="text-muted-foreground">Data de entrega</dt>
                        <dd className="font-mono tabular-nums">{fmtData(e.data)}</dd>

                        {e.previsao_substituicao && e.tipo !== "devolucao" && (() => {
                          const atrasada = e.status === "ativo" && e.previsao_substituicao <= new Date().toLocaleDateString("en-CA");
                          return (
                            <>
                              <dt className={atrasada ? "text-warning font-medium" : "text-muted-foreground"}>Previsão de substituição</dt>
                              <dd className={`font-mono tabular-nums ${atrasada ? "text-warning font-semibold" : ""}`}>{fmtData(e.previsao_substituicao)}</dd>
                            </>
                          );
                        })()}
                      </dl>
                      {observacaoLegivel(e.observacao) && (
                        <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{observacaoLegivel(e.observacao)}</p>
                      )}

                      {(() => {
                        const podeEstornar = e.tipo === "devolucao" && e.status === "devolvido" && podeDesfazerDevolucao;
                        const podeAssinar = !e.assinatura_colaborador && e.tipo !== "devolucao" && canEdit;
                        if (!podeEstornar && !podeAssinar && !podeExcluir(e)) return null;
                        return (
                        <div className="flex justify-end gap-2 mt-3 pt-3 border-t">
                          {podeEstornar && (
                            <Button size="icon" variant="outline" className="h-11 w-11" title="Desfazer devolução" aria-label="Desfazer devolução" onClick={() => handleOpenEstorno(e)}>
                              <RotateCcw className="w-4 h-4 text-primary" />
                            </Button>
                          )}
                          {podeAssinar && (
                            <Button size="icon" variant="outline" className="h-11 w-11" title="Assinar" aria-label="Assinar" onClick={() => openSignExisting(e.funcionario_id)}>
                              <PenLine className="w-4 h-4 text-warning" />
                            </Button>
                          )}
                          {podeExcluir(e) && (
                            <Button size="icon" variant="outline" className="h-11 w-11" title="Excluir" aria-label="Excluir" onClick={() => setConfirmDelete(e)}>
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                        );
                      })()}
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Desktop table */}
              <Card className="hidden lg:block border-border shadow-[var(--shadow-card)]">
                <CardContent className="p-0">
                  <DataTable className="rounded-none border-0">
                  <Table>
                    <TableHeader>
                       <TableRow>
                        <TableHead className={colunaIdentificacao}>Data</TableHead>
                        <TableHead>Tipo</TableHead>
                        <TableHead>Funcionário</TableHead>
                        <TableHead>EPI</TableHead>
                        <TableHead className="text-right">Qtd</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Assinatura</TableHead>
                        <TableHead className={`w-24 ${colunaAcoes}`}></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredEntregas.length === 0 ? (
                        <TableRow><TableCell colSpan={8} className="p-0">
                          <EmptyState
                            bare
                            icon={temFiltrosAtivos ? Search : semCopiaOffline ? CloudOff : PackageOpen}
                            title={temFiltrosAtivos ? "Nenhum resultado encontrado" : semCopiaOffline ? TEXTO_SEM_COPIA.titulo : "Nenhuma entrega registrada"}
                            description={temFiltrosAtivos ? "Tente ajustar a busca ou os filtros aplicados." : semCopiaOffline ? TEXTO_SEM_COPIA.descricao : "Registre a primeira entrega de EPI para iniciar o controle do colaborador."}
                          />
                        </TableCell></TableRow>
                      ) : filteredEntregas.map(e => (
                        <TableRow key={e.id} title={observacaoLegivel(e.observacao) || undefined}>
                          <TableCell className={`font-mono text-xs whitespace-nowrap tabular-nums ${colunaIdentificacao}`}>{fmtData(e.data)}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              <StatusBadge tone={tipoTone[e.tipo] || "neutral"} size="sm">{tipoLabels[e.tipo] || e.tipo}</StatusBadge>
                              {offlinePendingIds.has(e.id) && (
                                <StatusBadge tone="info" size="sm"><WifiOff className="w-3 h-3 mr-0.5" />Offline</StatusBadge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="leading-tight py-2.5">
                            <div className="flex flex-col">
                              <span className="font-semibold text-sm">{funcionarioPorId.get(e.funcionario_id)?.nome || "—"}</span>
                              {funcionarioPorId.get(e.funcionario_id)?.matricula && (
                                <span className="font-mono text-xs text-muted-foreground mt-0.5">
                                  Matrícula: {funcionarioPorId.get(e.funcionario_id)?.matricula}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="leading-tight py-2.5">
                            <div className="flex flex-col">
                              <span className="font-medium text-[13px]">{epiPorId.get(e.epi_id)?.nome || (
                                <span className="text-muted-foreground italic text-xs">EPI não localizado</span>
                              )}</span>
                              {epiPorId.get(e.epi_id)?.ca && (
                                <span className="font-mono text-xs text-muted-foreground mt-0.5">
                                  CA: {epiPorId.get(e.epi_id)?.ca}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums font-medium">{e.quantidade}</TableCell>
                          <TableCell>
                            <StatusBadge tone={statusTone(e.status)} size="sm">{statusLabel(e.status)}</StatusBadge>
                          </TableCell>

                          <TableCell>
                            {e.tipo === "devolucao" ? (
                              <span className="text-xs text-muted-foreground">—</span>
                            ) : e.assinatura_colaborador ? (
                              e.assinatura_colaborador === "BIOMETRIA_DIGITAL" || e.assinatura_colaborador === "RECONHECIMENTO_FACIAL" ? (
                                <span className="inline-flex items-center gap-1 text-xs text-success font-medium">
                                  <ScanFace className="w-3.5 h-3.5" />Rec. Facial
                                  {(e as any).foto_reconhecimento && <Camera className="w-3 h-3 ml-0.5" />}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs text-success font-medium"><CheckCircle2 className="w-3.5 h-3.5" />Assinado</span>
                              )
                            ) : !assinaturasConferidas ? (
                              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />Conferindo
                              </span>
                            ) : (
                              <Button size="sm" variant="ghost" className="text-xs text-warning hover:text-warning p-0 h-auto font-medium" onClick={() => openSignExisting(e.funcionario_id)}>
                                <AlertCircle className="w-3.5 h-3.5 mr-1" />Pendente
                              </Button>
                            )}
                          </TableCell>
                          <TableCell className={colunaAcoes}>
                            <div className="flex gap-1 justify-end">
                              {e.tipo === "devolucao" && e.status === "devolvido" && podeDesfazerDevolucao && (
                                <Button size="icon" variant="ghost" title="Desfazer devolução" aria-label="Desfazer devolução" onClick={() => handleOpenEstorno(e)}>
                                  <RotateCcw className="w-3.5 h-3.5 text-primary" />
                                </Button>
                              )}
                              {podeExcluir(e) && (
                                <Button size="icon" variant="ghost" title="Excluir" aria-label="Excluir" onClick={() => setConfirmDelete(e)}>
                                  <Trash2 className="w-3.5 h-3.5 text-destructive" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  </DataTable>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        {/* ==================== ABA 2: FICHAS DE EPI ==================== */}
        {podeAbaFichas && (
        <TabsContent value="fichas" className="space-y-4 mt-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Buscar colaborador por nome, CPF ou matrícula..."
                value={fichaSearch}
                onChange={(e) => setFichaSearch(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(isSuperAdmin || isPrincipal) && (
                <Button
                  variant="outline"
                  onClick={() => setFichasPdfAberto(true)}
                  className="text-xs sm:text-sm h-11 lg:h-9"
                  title="Assinaturas das Fichas de EPI em PDF do sistema anterior"
                >
                  <FileCheck2 className="w-4 h-4 mr-1.5" />Fichas assinadas (PDF)
                </Button>
              )}
              {podeFicha && (
                <Button
                  variant="outline"
                  onClick={() => openFicha()}
                  className="text-xs sm:text-sm h-11 lg:h-9"
                >
                  <FileText className="w-4 h-4 mr-1.5" />Emitir ficha
                </Button>
              )}
            </div>
          </div>

          {loading ? (
            <ListSkeleton rows={5} />
          ) : fichaFilteredFuncs.length === 0 ? (
            <EmptyState
              icon={Search}
              title="Nenhum colaborador encontrado"
              description="Ajuste o termo de busca para consultar a ficha de EPI."
            />
          ) : (
            <>
              {/* Mobile cards — Fichas por colaborador */}
              <div className="space-y-3 lg:hidden">
                {fichaFilteredFuncs.map((f) => {
                  const totalMovs = entregaCountByFunc.get(f.id) || 0;
                  const pendentes = pendentesPorFunc.get(f.id) || 0;
                  return (
                    <Card key={f.id} className="border-border shadow-[var(--shadow-card)]">
                      <CardContent className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm leading-snug truncate">{f.nome}</p>
                            <p className="text-xs text-muted-foreground font-mono mt-0.5">
                              {f.matricula ? `Matrícula: ${f.matricula}` : f.cargo || "Colaborador"}
                            </p>
                          </div>
                          <StatusBadge tone={pendentes > 0 ? "warning" : totalMovs > 0 ? "success" : "neutral"} size="sm">
                            {pendentes > 0 ? `${pendentes} pendente${pendentes > 1 ? "s" : ""}` : totalMovs > 0 ? "Em dia" : "Sem entregas"}
                          </StatusBadge>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {totalMovs} movimentaç{totalMovs === 1 ? "ão" : "ões"}
                          </span>
                          <div className="flex items-center gap-2">
                            {canEdit && pendentes > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-11 text-xs border-warning/40 text-warning hover:bg-warning/10"
                                onClick={() => openSignExisting(f.id)}
                              >
                                <PenLine className="w-3.5 h-3.5 mr-1" />Assinar
                              </Button>
                            )}
                            {podeFicha && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-11 text-xs"
                                onClick={() => openFicha(f.id)}
                              >
                                <FileText className="w-3.5 h-3.5 mr-1" />Ficha PDF
                              </Button>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              {/* Desktop table — Fichas por colaborador */}
              <Card className="hidden lg:block border-border shadow-[var(--shadow-card)]">
                <CardContent className="p-0">
                  <DataTable className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className={colunaIdentificacao}>Colaborador</TableHead>
                          <TableHead>Cargo / Setor</TableHead>
                          <TableHead className="text-right">Movimentações</TableHead>
                          <TableHead>Assinaturas</TableHead>
                          <TableHead className={`text-right ${colunaAcoes}`}>Ações</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {fichaFilteredFuncs.map((f) => {
                          const totalMovs = entregaCountByFunc.get(f.id) || 0;
                          const pendentes = pendentesPorFunc.get(f.id) || 0;
                          return (
                            <TableRow key={f.id}>
                              <TableCell className={`leading-tight py-2.5 ${colunaIdentificacao}`}>
                                <div className="flex flex-col">
                                  <span className="font-semibold text-sm">{f.nome}</span>
                                  {f.matricula && (
                                    <span className="font-mono text-xs text-muted-foreground mt-0.5">
                                      Matrícula: {f.matricula}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-sm text-muted-foreground">
                                {[f.cargo, f.setor].filter(Boolean).join(" · ") || "—"}
                              </TableCell>
                              <TableCell className="text-right tabular-nums font-medium">{totalMovs}</TableCell>
                              <TableCell>
                                {!assinaturasConferidas && pendentes > 0 ? (
                                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />Conferindo
                                  </span>
                                ) : pendentes > 0 ? (
                                  <StatusBadge tone="warning" size="sm">
                                    {pendentes} pendente{pendentes > 1 ? "s" : ""}
                                  </StatusBadge>
                                ) : totalMovs > 0 ? (
                                  <StatusBadge tone="success" size="sm">Assinado</StatusBadge>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell className={colunaAcoes}>
                                <div className="flex items-center justify-end gap-1.5">
                                  {canEdit && pendentes > 0 && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-8 text-xs text-warning hover:text-warning hover:bg-warning/10"
                                      onClick={() => openSignExisting(f.id)}
                                    >
                                      <PenLine className="w-3.5 h-3.5 mr-1" />Assinar
                                    </Button>
                                  )}
                                  {podeFicha && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-8 text-xs"
                                      onClick={() => openFicha(f.id)}
                                    >
                                      <FileText className="w-3.5 h-3.5 mr-1" />Ficha PDF
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </DataTable>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>
        )}

        {/* ==================== ABA 3: HISTÓRICO ==================== */}
        {podeAbaHistorico && (
        <TabsContent value="historico" className="space-y-4 mt-0">
          {!(canEdit && podeAssinarHistorico) && !(isSuperAdmin || isPrincipal) ? (
            <EmptyState
              icon={History}
              title="Acesso restrito ao histórico"
              description="Operações de importação e assinatura de registros históricos estão disponíveis para perfis com permissão de edição ou administração."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {canEdit && podeAssinarHistorico && (
                <Card className="border-border shadow-[var(--shadow-card)] flex flex-col">
                  <CardContent className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <div className="inline-flex p-2 rounded-md bg-primary/10 text-primary">
                        <PenLine className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <h2 className="text-base font-semibold text-foreground">Assinatura de histórico</h2>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Colha ciência complementar dos colaboradores para entregas importadas do sistema anterior que chegaram sem assinatura.
                      </p>
                    </div>
                    {canEdit && podeAssinarHistorico && (
                      <Button variant="outline" onClick={() => setAssinarHistoricoAberto(true)} className="w-full h-11 lg:h-9 text-xs sm:text-sm" title="Colher ciência das entregas do histórico que vieram sem assinatura">
                        <PenLine className="w-4 h-4 mr-1.5" />Assinar histórico
                      </Button>
                    )}
                  </CardContent>
                </Card>
              )}

              {(isSuperAdmin || isPrincipal) && (
                <Card className="border-border shadow-[var(--shadow-card)] flex flex-col">
                  <CardContent className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <div className="inline-flex p-2 rounded-md bg-info/10 text-info">
                        <Upload className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <h2 className="text-base font-semibold text-foreground">Importar histórico de entregas</h2>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Traga registros anteriores de entregas e assinaturas do sistema legado de forma segura e idempotente.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => setHistoricoAberto(true)}
                      className="w-full h-11 lg:h-9 text-xs sm:text-sm"
                      title="Trazer entregas e assinaturas do sistema anterior"
                    >
                      <Upload className="w-4 h-4 mr-1.5" />Importar histórico
                    </Button>
                  </CardContent>
                </Card>
              )}

              {(isSuperAdmin || isPrincipal) && (
                <Card className="border-border shadow-[var(--shadow-card)] flex flex-col">
                  <CardContent className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <div className="inline-flex p-2 rounded-md bg-success/10 text-success">
                        <FileCheck2 className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <h2 className="text-base font-semibold text-foreground">Fichas assinadas (PDF)</h2>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Importe e vincule assinaturas extraídas das Fichas de EPI em PDF emitidas no sistema anterior.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => setFichasPdfAberto(true)}
                      className="w-full h-11 lg:h-9 text-xs sm:text-sm"
                      title="Assinaturas das Fichas de EPI em PDF do sistema anterior"
                    >
                      <FileCheck2 className="w-4 h-4 mr-1.5" />Fichas assinadas (PDF)
                    </Button>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* Acompanhamento rápido */}
          <Card className="border-border shadow-[var(--shadow-card)]">
            <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-foreground">Acompanhamento das movimentações</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {entregas.length} movimentações registradas para {entregaCountByFunc.size} colaboradores nesta empresa.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" className="h-11 lg:h-8 text-xs" onClick={() => setAbaAtiva("entregas")}>
                  Ver entregas
                </Button>
                {podeAbaFichas && (
                  <Button variant="outline" size="sm" className="h-11 lg:h-8 text-xs" onClick={() => setAbaAtiva("fichas")}>
                    Consultar fichas
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        )}
      </Tabs>

      {/*
       * Botão flutuante de nova entrega (só no celular).
       *
       * Fica acima da barra de navegação inferior, que é `fixed` com
       * ~3,5rem de altura mais a área segura do aparelho — daí o cálculo no
       * `bottom`, em vez de um valor fixo que encostaria na barra em telas
       * com faixa inferior (iPhone) e flutuaria alto demais nas sem.
       *
       * z-40 fica abaixo do z-50 da barra: o botão não cobre a navegação.
       */}
      {canCreate && (
        <Button
          onClick={() => { refetchEpis(); setOpen(true); }}
          aria-label="Nova entrega"
          className="lg:hidden fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-40 h-14 w-14 rounded-full p-0 shadow-lg"
        >
          <Plus className="w-7 h-7" />
        </Button>
      )}

      {/* Confirmação de exclusão.
          Antes o toque na lixeira apagava na hora — num botão pequeno, num
          celular, em campo. E o registro não vai para lixeira nenhuma: é
          DELETE definitivo. O diálogo nomeia o que será perdido para que dê
          para reconhecer o registro errado antes de confirmar. */}
      <AlertDialog open={!!confirmDelete} onOpenChange={(v) => !v && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir esta movimentação?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>Esta ação é definitiva e não pode ser desfeita.</p>
                {confirmDelete && (
                  <div className="rounded-md border bg-muted/40 p-3 text-sm text-foreground">
                    <p className="font-semibold">{funcionarioPorId.get(confirmDelete.funcionario_id)?.nome || "—"}</p>
                    <p>{epiPorId.get(confirmDelete.epi_id)?.nome || "EPI não localizado"}</p>
                    <p className="text-muted-foreground text-xs mt-1">
                      {tipoLabels[confirmDelete.tipo] || confirmDelete.tipo} • {confirmDelete.quantidade}x • {fmtData(confirmDelete.data)}
                    </p>
                  </div>
                )}
                <p className="text-xs">
                  O estoque <strong>não</strong> é devolvido automaticamente. Se o EPI voltou para a
                  empresa, use <strong>devolução</strong> em vez de excluir.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (confirmDelete) remove(confirmDelete.id); setConfirmDelete(null); }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={open} onOpenChange={v => { setOpen(v); if (!v) { setFormFuncSearch(""); setEpiCaSearch(""); setEpiList([]); setEpiDropdownResults([]); setDescarteSubstituicao(true); setDescarteDescricao(""); setDevolucaoTarget(null); setDevolucaoObs(""); setDevolucaoDestino("estoque"); setListaEpiAberta(false); setListaFuncAberta(false); setTrocarUnidade(false); } }}>
        {/* No celular a entrega ocupa a tela toda, como no app de campo. */}
        <DialogContent className="sm:max-w-lg max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-screen max-sm:max-w-none max-sm:rounded-none max-sm:overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{normalizeEntregaTipo(form.tipo) === "devolucao" ? "Devolução de EPI" : "Nova entrega de EPI"}</DialogTitle>
            {contratoId && contractEpis.length > 0 && (
              <p className="text-xs text-muted-foreground">Usando estoque do contrato ({contractEpis.length} EPIs disponíveis)</p>
            )}
            {/*
              Formato simples (dezembro/2026): Trabalhador → Data → EPI →
              Salvar → assinatura. O seletor "Movimentação" saiu do topo; a
              devolução, que é menos comum, fica num link. O motivo
              (entrega, substituição, perda, dano) é de cada EPI.
            */}
            {podeDevolver && (
              <button
                type="button"
                className="self-start text-xs text-primary underline-offset-2 hover:underline"
                onClick={() => {
                  const devolvendo = normalizeEntregaTipo(form.tipo) === "devolucao";
                  setForm({ ...form, tipo: devolvendo ? "entrega" : "devolucao" });
                  setDevolucaoTarget(null);
                }}
              >
                {normalizeEntregaTipo(form.tipo) === "devolucao" ? "📦 Voltar para entrega" : "↩️ Registrar devolução"}
              </button>
            )}
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div>
              <Label>Trabalhador</Label>
              <Input
                placeholder="Buscar por matrícula, nome ou CPF..."
                value={formFuncSearch}
                onFocus={() => { if (!form.funcionario_id) setListaFuncAberta(true); }}
                onChange={e => { setFormFuncSearch(e.target.value); setForm({...form, funcionario_id: ""}); setDevolucaoTarget(null); setListaFuncAberta(true); }}
                className="mb-2 min-h-[44px]"
              />
              {(formFuncSearch || listaFuncAberta) && formFilteredFuncs.length > 0 && !form.funcionario_id && (
                <div className="border rounded-md max-h-60 overflow-y-auto">
                  {formFilteredFuncs.slice(0, 60).map(f => (
                    <button key={f.id} type="button" className="w-full text-left px-3 py-2.5 hover:bg-accent transition-colors border-b last:border-b-0"
                      onClick={() => { setForm({...form, funcionario_id: f.id}); setFormFuncSearch(f.nome); setDevolucaoTarget(null); setListaFuncAberta(false); }}>
                      <span className="block text-sm font-semibold leading-snug">
                        {f.matricula ? `${f.matricula} - ` : ""}{f.nome}
                      </span>
                      <span className="block text-[11px] uppercase text-muted-foreground">
                        {f.cargo || "Sem função cadastrada"}{f.cpf ? ` · CPF ${f.cpf}` : ""}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {form.funcionario_id && (
                <p className="text-xs text-muted-foreground mt-1">✓ {getName(funcionarios, form.funcionario_id)} selecionado</p>
              )}
            </div>

            {/* Devolução usa a data de hoje (é quando o EPI voltou), definida
                pelo próprio fluxo de devolução. */}
            <div className={normalizeEntregaTipo(form.tipo) === "devolucao" ? "hidden" : ""}>
              <Label>Data de entrega</Label>
              <Input type="date" value={form.data} onChange={e => setForm({...form, data: e.target.value})} className="min-h-[44px]" />
            </div>

            {/* Local de baixa: já vem marcada a unidade da empresa. Fica numa
                linha só ("Sai de: …  trocar"); o seletor abre ao tocar em
                trocar, ou sozinho quando não há unidade marcada. */}
            {normalizeEntregaTipo(form.tipo) !== "devolucao" && (
              trocarUnidade || !form.unidade_origem_id || (unidades.length > 0 && !unidades.some(u => u.id === form.unidade_origem_id)) ? (
                <div>
                  <Label>Local de baixa (unidade de origem)</Label>
                  <Select value={form.unidade_origem_id || ""} onValueChange={v => { setForm({ ...form, unidade_origem_id: v }); setTrocarUnidade(false); }}>
                    <SelectTrigger className="min-h-[44px]"><SelectValue placeholder="Selecione a unidade..." /></SelectTrigger>
                    <SelectContent>
                      {unidades.map(u => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.nome} {u.tipo === "matriz" ? "(Matriz)" : u.tipo === "filial" ? "(Filial)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground mt-1">De onde o EPI está saindo para esta entrega</p>
                </div>
              ) : mostrarLocalDeBaixa(unidades) ? (
                <p className="text-xs text-muted-foreground -mt-2">
                  Sai de: <span className="font-medium text-foreground">{getName(unidades, form.unidade_origem_id)}</span>
                  {" · "}
                  <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setTrocarUnidade(true)}>trocar</button>
                </p>
              ) : null
            )}

            {/* Devolução: escolhe entre o que o colaborador tem em mãos, em vez
                de buscar no catálogo. É essa entrega que será marcada como
                devolvida e que o estorno usa para voltar atrás. */}
            {normalizeEntregaTipo(form.tipo) === "devolucao" ? (
              <>
                <div>
                  <Label>EPI a devolver</Label>
                  {!form.funcionario_id ? (
                    <p className="text-xs text-muted-foreground mt-1">Selecione o funcionário acima.</p>
                  ) : entregasDevolviveis.length === 0 ? (
                    <p className="text-xs text-muted-foreground mt-1">
                      Este colaborador não tem EPI ativo para devolver.
                    </p>
                  ) : (
                    <div className="mt-1 border rounded-md divide-y max-h-48 overflow-y-auto">
                      {entregasDevolviveis.map((it) => {
                        const epi = epiPorId.get(it.epi_id);
                        const escolhido = devolucaoTarget?.id === it.id;
                        return (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => setDevolucaoTarget(it)}
                            className={`w-full text-left px-3 py-2 text-sm transition-colors ${escolhido ? "bg-primary/10" : "hover:bg-accent"}`}
                          >
                            <span className="font-medium">{epi?.nome || "EPI não localizado"}</span>
                            {epi?.ca && <span className="text-muted-foreground ml-2">C.A.: {epi.ca}</span>}
                            <span className="block text-xs text-muted-foreground">
                              {it.quantidade}x • entregue em {fmtData(it.data)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <Label>Destino</Label>
                  <Select value={devolucaoDestino} onValueChange={(v) => setDevolucaoDestino(v as "estoque" | "descarte")}>
                    <SelectTrigger className="min-h-[44px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {DESTINOS_DE_DEVOLUCAO.map((d) => (
                        <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {devolucaoDestino === "estoque"
                      ? "O EPI volta para o estoque e fica disponível."
                      : "O EPI não retorna ao estoque (avaria ou descarte)."}
                  </p>
                </div>
              </>
            ) : (
            <div>
              <Label className="flex items-center gap-1"><Plus className="w-3.5 h-3.5" />Adicionar EPI</Label>
              <p className="text-[11px] text-muted-foreground mb-1">É possível pesquisar o EPI por CA ou nome.</p>
              <div className="flex gap-2">
                <Input
                  placeholder="Toque para ver a lista ou digite o CA / nome..."
                  value={epiCaSearch}
                  onFocus={() => setListaEpiAberta(true)}
                  onChange={e => { setEpiCaSearch(e.target.value); setListaEpiAberta(true); }}
                  onKeyDown={e => e.key === "Enter" && handleSearchCA()}
                  className="min-h-[44px]"
                />
                <Button type="button" variant="outline" onClick={handleSearchCA} disabled={epiSearching}>
                  {epiSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                </Button>
              </div>
              {epiDropdownResults.length > 0 && (
                <div className="mt-2 border rounded-md max-h-64 overflow-y-auto divide-y">
                  {epiDropdownResults.map(epi => {
                    const ca = situacaoDoCa(epi.validade);
                    return (
                      <button key={epi.id} type="button" className="w-full text-left px-3 py-2.5 hover:bg-accent transition-colors grid grid-cols-[3.25rem_1fr_auto] gap-x-2 items-start"
                        onClick={() => addEpiToList(epi)}>
                        <span className="font-mono text-xs text-muted-foreground pt-0.5">{epi.ca || "—"}</span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold leading-snug">{nomeDoEpi(epi)}</span>
                          {epi.descricao && <span className="block text-[11px] text-muted-foreground line-clamp-2">{epi.descricao}</span>}
                          <span className="block text-[11px] text-muted-foreground">Estoque: {epi.estoque}</span>
                        </span>
                        {epi.validade && (
                          <span className={`text-[11px] font-mono tabular-nums ${ca.nivel === "vencido" ? "text-destructive font-semibold" : ca.nivel === "vence_em_breve" ? "text-amber-600" : "text-muted-foreground"}`}
                            title="Validade do CA">
                            {fmtData(epi.validade)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {quickRegisterCA !== null && (
                <div className="mt-3 p-3 border rounded-md bg-destructive/10 border-destructive/20">
                  <p className="text-sm font-medium mb-2 text-destructive">EPI não encontrado. Cadastrar agora?</p>
                  <div className="space-y-3">
                    <div>
                      <Label className="text-xs">Nome do EPI *</Label>
                      <Input 
                        value={quickRegisterNome} 
                        onChange={e => setQuickRegisterNome(e.target.value)} 
                        placeholder="Ex: Luva de Vaqueta" 
                        className="bg-background"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <Label className="text-xs">C.A. (opcional)</Label>
                        <Input 
                          value={quickRegisterCA} 
                          onChange={e => setQuickRegisterCA(e.target.value)} 
                          className="bg-background"
                        />
                      </div>
                      <div className="w-24">
                        <Label className="text-xs">Tamanho (opc)</Label>
                        <Input 
                          value={quickRegisterTamanho} 
                          onChange={e => setQuickRegisterTamanho(e.target.value)} 
                          placeholder="Ex: G" 
                          className="bg-background"
                        />
                      </div>
                    </div>
                    <div className="flex gap-2 justify-end pt-1">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setQuickRegisterCA(null)}>Cancelar</Button>
                      <Button type="button" size="sm" onClick={handleQuickRegister} disabled={!quickRegisterNome.trim() || quickRegisterSaving}>
                        {quickRegisterSaving ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Plus className="w-3 h-3 mr-1" />}
                        Cadastrar e Adicionar
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* Lista de EPIs adicionados */}
              {epiList.length > 0 && (
                <div className="mt-3 space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">EPIs adicionados ({epiList.length}):</p>
                  {epiList.map(item => (
                    <div key={item.epi.id} className="flex items-start justify-between gap-2 p-3 rounded-md border bg-muted/30 text-sm">
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => addEpiToList(item.epi)} title="Toque para alterar">
                        <p className="font-semibold leading-snug">{item.epi.ca ? `${item.epi.ca} - ` : ""}{nomeDoEpi(item.epi)}</p>
                        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                          <dt className="text-muted-foreground">Quantidade</dt><dd className="tabular-nums">{item.quantidade}</dd>
                          <dt className="text-muted-foreground">Motivo</dt><dd>{tipoLabels[normalizeEntregaTipo(item.tipo || form.tipo)]}</dd>
                          {item.epi.validade ? <><dt className="text-muted-foreground">Validade CA</dt><dd className="font-mono tabular-nums">{fmtData(item.epi.validade)}</dd></> : null}
                          <dt className="text-muted-foreground">Estoque</dt><dd className="tabular-nums">{item.epi.estoque}</dd>
                        </dl>
                        {/*
                          * A situação do CA aparece aqui, antes de salvar, e
                          * não só no erro ao salvar: o almoxarife vê o
                          * problema enquanto ainda dá para trocar o item.
                          */}
                        {(() => {
                          const ca = situacaoDoCa(item.epi.validade);
                          if (ca.nivel === "valido") return null;
                          const cor =
                            ca.nivel === "vencido"
                              ? "text-destructive"
                              : ca.nivel === "vence_em_breve"
                                ? "text-amber-600"
                                : "text-muted-foreground";
                          return (
                            <p className={`mt-0.5 flex items-center gap-1 text-xs font-medium ${cor}`}>
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              {ca.mensagem}
                            </p>
                          );
                        })()}
                      </button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="Tirar este EPI" onClick={() => removeEpiFromList(item.epi.id)}>
                        <X className="w-4 h-4 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {/* Descarte de material antigo */}
              {form.funcionario_id && epiList.length > 0 && (() => {
                const episComAtivo = epiList.filter(item => {
                  const epiId = item.epi.source_epi_id || item.epi.id;
                  return entregas.some(e =>
                    e.funcionario_id === form.funcionario_id &&
                    e.epi_id === epiId &&
                    e.status === "ativo" &&
                    e.tipo !== "devolucao"
                  );
                });
                if (episComAtivo.length === 0) return null;
                return (
                  <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                    <Label htmlFor="descarte-substituicao" className="text-xs cursor-pointer">
                      ♻️ Descarte de material antigo?
                    </Label>
                    <Checkbox
                      id="descarte-substituicao"
                      checked={descarteSubstituicao}
                      onCheckedChange={(v) => setDescarteSubstituicao(!!v)}
                    />
                  </div>
                );
              })()}
            </div>
            )}

            {normalizeEntregaTipo(form.tipo) === "devolucao" && (
              <div>
                <Label>Observação</Label>
                <Textarea
                  value={devolucaoObs}
                  onChange={e => setDevolucaoObs(e.target.value)}
                  placeholder="Observações opcionais"
                />
              </div>
            )}
          </div>
          <DialogFooter>
            {/* Devolução reaproveita confirmDevolver: é ele que marca a entrega
                de origem como devolvida, acerta o estoque conforme o destino e
                grava a trilha que o estorno usa depois. Duplicar essa lógica
                aqui seria abrir espaço para as duas versões divergirem. */}
            {normalizeEntregaTipo(form.tipo) === "devolucao" ? (
              <Button
                onClick={async () => { await confirmDevolver(); setOpen(false); }}
                disabled={!devolucaoTarget || devolucaoSaving}
              >
                {devolucaoSaving ? "Registrando..." : "Registrar Devolução"}
              </Button>
            ) : (
              <Button onClick={handleSave} disabled={epiList.length === 0 || saving}>
                {rotuloSalvarEntrega(epiList.length, saving)}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quadro do EPI escolhido: quantidade e motivo. */}
      <Dialog open={!!itemEmEdicao} onOpenChange={(v) => { if (!v) setItemEmEdicao(null); }}>
        <DialogContent className="sm:max-w-sm">
          {itemEmEdicao && (() => {
            const it = itemEmEdicao;
            const ca = situacaoDoCa(it.epi.validade);
            const mudar = (parcial: Partial<ItemEmEdicao>) => setItemEmEdicao(prev => prev ? { ...prev, ...parcial } : prev);
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="text-base leading-snug">
                    {it.epi.ca ? `${it.epi.ca} - ` : ""}{nomeDoEpi(it.epi)}
                  </DialogTitle>
                  {it.epi.validade && (
                    <p className={`text-sm ${ca.nivel === "vencido" ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                      Validade CA: {fmtData(it.epi.validade)}{ca.nivel === "vencido" ? " (vencido)" : ""}
                    </p>
                  )}
                </DialogHeader>
                <div className="grid gap-4 pt-3 pb-1">
                  <div>
                    <Label htmlFor="item-qtd">Quantidade</Label>
                    <Input id="item-qtd" type="number" inputMode="numeric" min={1} value={it.quantidade}
                      onChange={e => mudar({ quantidade: e.target.value })} className="w-28" />
                  </div>
                  <div>
                    <Label>Motivo</Label>
                    <RadioGroup value={it.tipo} onValueChange={v => mudar({ tipo: v })} className="mt-2 gap-2.5">
                      {MOTIVOS_DO_ITEM.map(m => (
                        <div key={m.value} className="flex items-center gap-2">
                          <RadioGroupItem value={m.value} id={`motivo-${m.value}`} />
                          <Label htmlFor={`motivo-${m.value}`} className="font-normal cursor-pointer">{m.label}</Label>
                        </div>
                      ))}
                    </RadioGroup>
                  </div>
                </div>
                <DialogFooter className="gap-2">
                  <Button type="button" variant="outline" onClick={() => setItemEmEdicao(null)}>Cancelar</Button>
                  <Button type="button" onClick={confirmarItem}>{it.jaNaLista ? "Salvar" : "OK"}</Button>
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={signOpen} onOpenChange={(v) => {
        if (!v) {
          if (fullscreenSigOpen) {
            setSignOpen(false);
            return;
          }
          void handleCancelSignatureFlow();
          return;
        }
        setSignOpen(true);
      }}>
        <DialogContent className="sm:max-w-2xl sm:w-[95vw]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {signInputType === "facial" ? <ScanFace className="w-5 h-5" /> : <PenLine className="w-5 h-5" />}
              {signInputType === "facial" ? "Reconhecimento Facial" : "Assinatura do Colaborador"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {signMode === "new" && pendingEntrega && (
              <p className="text-sm text-muted-foreground">
                Entrega registrada! O colaborador <strong>{getName(funcionarios, pendingEntrega.funcionario_id)}</strong> deve confirmar o recebimento do EPI.
              </p>
            )}
            {signMode === "existing" && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">Selecione o colaborador e as entregas pendentes de assinatura:</p>
                
                <div>
                  <Label className="text-xs">Colaborador</Label>
                  <Select value={signFuncId} onValueChange={(v) => escolherColaboradorParaAssinar(v)}>
                    <SelectTrigger><SelectValue placeholder="Selecione o colaborador..." /></SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const funcIds = [...new Set([
                          ...unsignedEntregas.map(e => e.funcionario_id),
                          ...historicoPendente.map(h => h.funcionario_id).filter((id): id is string => !!id),
                        ])];
                        return funcIds.map(fid => {
                          const atuais = unsignedEntregas.filter(e => e.funcionario_id === fid).length;
                          const historico = historicoPendente.filter(h => h.funcionario_id === fid).length;
                          return (
                            <SelectItem key={fid} value={fid}>
                              {getName(funcionarios, fid)} ({textoDaContagem(atuais, historico)})
                            </SelectItem>
                          );
                        });
                      })()}
                    </SelectContent>
                  </Select>
                  {carregandoHistoricoAssinatura && (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Lendo o histórico…</p>
                  )}
                </div>

                {signFuncId && (() => {
                  const funcUnsigned = unsignedEntregas.filter(e => e.funcionario_id === signFuncId);
                  
                  const handleCopyLink = () => {
                    const url = `${window.location.origin}/assinar/${signFuncId}`;
                    navigator.clipboard.writeText(`Acesse este link para assinar o recebimento dos seus EPIs: ${url}`);
                    toast({ title: "Link copiado!", description: "Envie este link para o colaborador assinar remotamente pelo celular." });
                  };

                  return (
                    <>
                      {podeLinkAssinatura && (
                        <div className="flex justify-end mb-2">
                          <Button variant="outline" size="sm" onClick={handleCopyLink} className="text-xs flex items-center gap-2">
                            <Link className="w-3 h-3" />
                            Copiar link p/ WhatsApp
                          </Button>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground">
                          {textoDaContagem(contagemDoLote(loteAtual, marcadasDoLote).atuais, contagemDoLote(loteAtual, marcadasDoLote).historico)}
                          {" · "}
                          {loteAtual.filter((i) => i.origem === "atual").length} atual e {loteAtual.filter((i) => i.origem === "historico").length} do histórico na lista
                        </p>
                        <div className="flex gap-2">
                          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={() => aplicarSelecao(preSelecionar(loteAtual))}>
                            Selecionar todas
                          </Button>
                          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={() => aplicarSelecao([])}>
                            Limpar seleção
                          </Button>
                        </div>
                      </div>
                      <div className="border rounded-md max-h-48 overflow-y-auto divide-y">
                        {loteAtual.map((item) => (
                          <label key={item.chave} className="flex items-start gap-3 px-3 py-2 hover:bg-accent/50 cursor-pointer text-sm">
                            <Checkbox
                              checked={marcadasDoLote.includes(item.chave)}
                              onCheckedChange={() => aplicarSelecao(
                                marcadasDoLote.includes(item.chave)
                                  ? marcadasDoLote.filter((chave) => chave !== item.chave)
                                  : [...marcadasDoLote, item.chave],
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <span className="font-medium">{item.equipamento}</span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                Entrega {item.dataOriginal} · CA {item.ca} · {item.quantidade} un. · {item.motivo}
                              </span>
                              <span className="mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] text-muted-foreground">
                                {ROTULO_ORIGEM[item.origem]}
                              </span>
                            </div>
                          </label>
                        ))}
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            <div className="flex items-center gap-2 p-3 rounded-lg border bg-muted/30">
              <Button
                type="button"
                size="sm"
                variant={signInputType === "assinatura" ? "default" : "outline"}
                onClick={() => setSignInputType("assinatura")}
                className="flex-1"
              >
                <PenLine className="w-4 h-4 mr-1.5" />
                Assinatura
              </Button>
              <Button
                type="button"
                size="sm"
                variant={signInputType === "facial" ? "default" : "outline"}
                onClick={() => setSignInputType("facial")}
                className="flex-1"
              >
                <ScanFace className="w-4 h-4 mr-1.5" />
                Rec. Facial
              </Button>
            </div>

            {signInputType === "assinatura" ? (
              <div className="space-y-3">
                {savedSignatureDataUrl ? (
                  <div className="space-y-2">
                    <span className="text-sm font-medium">Assinatura do Colaborador</span>
                    <div className="border border-input rounded-lg p-2 bg-white">
                      <img src={savedSignatureDataUrl} alt="Assinatura" className="w-full h-24 object-contain" />
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={openFullscreenSignature}>
                      <PenLine className="w-3.5 h-3.5 mr-1" /> Refazer assinatura
                    </Button>
                  </div>
                ) : (
                  <Button type="button" variant="outline" className="w-full h-20 border-dashed flex flex-col gap-1" onClick={openFullscreenSignature}>
                    <PenLine className="w-5 h-5" />
                    <span className="text-sm">Toque para assinar em tela cheia</span>
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3 rounded-lg border bg-muted/20">
                  <div className="flex items-center gap-2 mb-3">
                    <Camera className="w-4 h-4 text-primary" />
                    <p className="font-medium text-sm">Foto do Colaborador</p>
                  </div>
                  <CameraCapture
                    capturedPhoto={capturedPhoto}
                    onCapture={setCapturedPhoto}
                    onClear={() => setCapturedPhoto(null)}
                  />
                </div>
                <div className="flex items-center gap-1 justify-center text-xs text-primary">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Conforme NR-6 — Portaria Nº 2.175/2022</span>
                </div>
              </div>
            )}
          </div>
          {/*
            Não há mais "Pular (Assinar Depois)".
            O botão gravava a entrega sem assinatura e seguia em frente, e foi
            de onde vieram todas as pendências do histórico. Sobraram as duas
            saídas que não deixam registro pela metade: assinar agora, ou
            cancelar — e cancelar apaga a entrega, não a deixa pendurada.

            Fechar o diálogo tem o mesmo efeito de cancelar
            (`onOpenChange` chama o mesmo handler), então sair sem querer
            também não cria pendência.
          */}
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => void handleCancelSignatureFlow()} disabled={savingConfirmation}>
              Cancelar Entrega
            </Button>
            <Button
              onClick={handleSaveSignature}
              disabled={savingConfirmation || (signMode === "existing" && selectedUnsigned.length + selectedHistorico.length === 0)}
            >
              {savingConfirmation ? (
                <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" />Salvando...</>
              ) : signInputType === "facial" ? (
                <><ScanFace className="w-4 h-4 mr-1.5" />Confirmar com Foto {signMode === "existing" && selectedUnsigned.length > 0 ? `(${selectedUnsigned.length})` : ""}</>
              ) : (
                <>✍️ Salvar Assinatura {signMode === "existing" && selectedUnsigned.length + selectedHistorico.length > 0 ? `(${selectedUnsigned.length + selectedHistorico.length})` : ""}</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FullscreenSignature
        key={sigNonce}
        open={fullscreenSigOpen}
        employeeName={(() => {
          const fid = signMode === "new" ? pendingEntrega?.funcionario_id : signFuncId;
          const func = funcionarios?.find((f: any) => f.id === fid);
          return func?.nome;
        })()}
        employeeRole={(() => {
          const fid = signMode === "new" ? pendingEntrega?.funcionario_id : signFuncId;
          const func = funcionarios?.find((f: any) => f.id === fid);
          return func?.cargo || undefined;
        })()}
        onCancel={() => closeFullscreenSignature()}
        onSave={(dataUrl) => closeFullscreenSignature(dataUrl)}
        onFacialRecognition={() => {
          setFullscreenSigOpen(false);
          setSignInputType("facial");
          setCapturedPhoto(null);
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => setSignOpen(true));
          });
        }}
      />

      <Dialog open={fichaOpen} onOpenChange={setFichaOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5" />
              Gerar Ficha de Entrega de EPI
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-5 py-2">
            <p className="text-xs text-muted-foreground">Os dados da empresa serão carregados automaticamente das configurações do sistema.</p>
            <div>
              <Label>Colaborador</Label>
              <Input placeholder="Buscar por CPF, matrícula ou nome..." value={fichaSearch}
                onChange={e => { setFichaSearch(e.target.value); setFichaFuncId(""); }} className="mb-2" />
              {fichaSearch && fichaFilteredFuncs.length > 0 && !fichaFuncId && (
                <div className="border rounded-md max-h-40 overflow-y-auto">
                  {fichaFilteredFuncs.map(f => {
                    return (
                      <button key={f.id} type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors flex items-center justify-between"
                        onClick={() => { setFichaFuncId(f.id); setFichaSearch(f.nome); }}>
                        <div>
                          <span className="font-medium">{f.nome}</span>
                          {f.cpf && <span className="text-muted-foreground text-xs ml-2">CPF: {f.cpf}</span>}
                          {f.matricula && <span className="text-muted-foreground text-xs ml-2">Mat: {f.matricula}</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {fichaFuncId && (
                <p className="text-xs text-muted-foreground mt-1">
                  ✓ {getName(funcionarios, fichaFuncId)} — {entregas.filter(e => e.funcionario_id === fichaFuncId).length} entrega(s) encontrada(s)
                  {!!fichaImportadas && ` + ${fichaImportadas} do sistema anterior`}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFichaOpen(false)}>Cancelar</Button>
            <Button onClick={handleGerarFicha}><FileText className="w-4 h-4 mr-2" />Gerar PDF</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={estornoDialogOpen} onOpenChange={(v) => { if (!estornoSaving) setEstornoDialogOpen(v); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RotateCcw className="w-5 h-5" />
              Desfazer devolução
            </DialogTitle>
          </DialogHeader>
          {estornoTarget && (
            <div className="space-y-4 py-2">
              <div className="rounded-lg border p-3 space-y-1 bg-muted/30">
                <p className="text-sm"><span className="text-muted-foreground">Colaborador:</span> <strong>{getName(funcionarios, estornoTarget.funcionario_id)}</strong></p>
                <p className="text-sm"><span className="text-muted-foreground">EPI:</span> <strong>{getName(epis, estornoTarget.epi_id)}</strong></p>
                <p className="text-sm"><span className="text-muted-foreground">Quantidade:</span> <strong>{estornoTarget.quantidade}</strong></p>
                <p className="text-sm"><span className="text-muted-foreground">Ação:</span> restaurar para <strong>{lerAuditoriaDaDevolucao(estornoTarget.observacao).statusAnterior || "ativo"}</strong></p>
              </div>

              <p className="text-sm text-muted-foreground">
                Confirme apenas se a devolução foi registrada por engano. O item voltará para <strong className="text-foreground">Em uso</strong> e o estoque será estornado automaticamente.
              </p>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setEstornoDialogOpen(false)} disabled={estornoSaving}>Cancelar</Button>
            <Button onClick={confirmEstornoDevolucao} disabled={estornoSaving}>
              {estornoSaving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RotateCcw className="w-4 h-4 mr-2" />}
              Confirmar estorno
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {(isSuperAdmin || isPrincipal) && podeAbaHistorico && (
        <>
          <ImportarHistoricoEpiDialog open={historicoAberto} onOpenChange={setHistoricoAberto} empresaId={empresaId} />
          <ImportarFichasAssinadasDialog open={fichasPdfAberto} onOpenChange={setFichasPdfAberto} empresaId={empresaId} />
        </>
      )}
      {canEdit && podeAbaHistorico && podeAssinarHistorico && (
        <AssinarHistoricoDialog open={assinarHistoricoAberto} onOpenChange={setAssinarHistoricoAberto} empresaId={empresaId} />
      )}
    </div>
  );
}