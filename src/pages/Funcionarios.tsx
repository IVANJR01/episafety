import { useState, useRef, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useFormDraft } from "@/hooks/useFormDraft";
import { Plus, Pencil, Trash2, User, Upload, Download, FileSpreadsheet, X, CheckCircle2, AlertCircle, Search, Filter, UserX, RotateCcw, FolderOpen, ChevronLeft, ChevronRight } from "lucide-react";
import BaixaDesligamento from "@/components/BaixaDesligamento";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSupabaseCrud } from "@/hooks/useSupabaseData";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { cachedQuery } from "@/lib/offlineStorage";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import ImportarOneSafetyDialog from "@/components/funcionarios/ImportarOneSafetyDialog";
import { ehArquivoOneSafety, lerCsv } from "@/lib/importarOneSafety";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import * as XLSX from "xlsx";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { acharCpfJaCadastrado, avisoDeCpfRepetido } from "@/lib/cpfDuplicado";

interface Funcionario {
  id: string; nome: string; matricula: string | null; setor: string | null;
  cargo: string | null; data_admissao: string | null; cpf: string | null;
  data_demissao: string | null; unidade_id: string | null; contrato_id: string | null;
  empresa_id: string | null;
}

interface Unidade { id: string; nome: string; tipo: string; }
interface Contrato { id: string; nome: string; unidade_id: string; }

interface ImportRow {
  nome: string; cpf: string; matricula: string; setor: string; cargo: string; data_admissao: string;
  unidade: string; contrato: string; unidade_id?: string; contrato_id?: string;
  valid: boolean; error?: string; action?: "insert" | "update"; existingId?: string;
}

const emptyForm = { nome: "", matricula: "", setor: "", cargo: "", data_admissao: "", cpf: "", data_demissao: "", unidade_id: "", contrato_id: "", ghe_id: "" };

function formatCPF(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

const EXPECTED_COLUMNS = ["nome", "cpf", "matricula", "setor", "cargo", "data_admissao", "unidade", "contrato"];

function normalizeHeader(h: string): string {
  const map: Record<string, string> = {
    "nome": "nome", "nome completo": "nome", "funcionario": "nome", "funcionário": "nome",
    "cpf": "cpf", "c.p.f": "cpf", "c.p.f.": "cpf",
    "matricula": "matricula", "matrícula": "matricula", "mat": "matricula", "registro": "matricula",
    "setor": "setor", "departamento": "setor", "área": "setor", "area": "setor",
    "cargo": "cargo", "função": "cargo", "funcao": "cargo", "função/cargo": "cargo",
    "data admissao": "data_admissao", "data admissão": "data_admissao", "data_admissao": "data_admissao",
    "data de admissão": "data_admissao", "data de admissao": "data_admissao", "admissao": "data_admissao",
    "admissão": "data_admissao",
    "unidade": "unidade", "filial": "unidade", "obra": "unidade",
    "contrato": "contrato",
  };
  const normalized = h.trim().toLowerCase().replace(/[_\-]/g, " ");
  return map[normalized] || normalized;
}

function parseExcelDate(value: any): string {
  if (!value) return "";
  if (typeof value === "number") {
    // Excel serial date
    const date = XLSX.SSF.parse_date_code(value);
    if (date) {
      return `${date.y}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
    }
  }
  const str = String(value).trim();
  // Try DD/MM/YYYY
  const brMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (brMatch) return `${brMatch[3]}-${brMatch[2].padStart(2, "0")}-${brMatch[1].padStart(2, "0")}`;
  // Try YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  return str;
}

function validateRow(row: Omit<ImportRow, "valid" | "error">): { valid: boolean; error?: string } {
  if (!row.nome || !row.nome.trim()) return { valid: false, error: "Nome é obrigatório" };
  return { valid: true };
}

export default function Funcionarios() {
  const navigate = useNavigate();
  const { data: items, loading, add, update, remove, refetch } = useSupabaseCrud<Funcionario>("funcionarios", "nome", true);
  const { canEdit, canCreate, canDelete } = usePermissions("cadastro_funcionarios");
  const { empresaId } = useAuth();
  const [oneSafetyAberto, setOneSafetyAberto] = useState(false);
  const [arquivoOneSafety, setArquivoOneSafety] = useState<File | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Funcionario | null>(null);
  const { form, setForm, resetForm, hasDraft } = useFormDraft("funcionarios", emptyForm);
  const { toast } = useToast();

  // Unidades and Contratos for selects
  const [unidades, setUnidades] = useState<Unidade[]>([]);
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [ghes, setGhes] = useState<{ id: string; codigo: string; nome: string; setor: string | null }[]>([]);
  const [gheFuncoes, setGheFuncoes] = useState<{ id: string; nome_funcao: string }[]>([]);
  const [empresaInfo, setEmpresaInfo] = useState<{ nome: string; cnpj: string | null }>({ nome: "", cnpj: null });

  const fetchUnidadesContratos = async () => {
    const [uResult, cResult] = await Promise.all([
      cachedQuery<Unidade>("empresa_config_unidades", () =>
        supabase.from("empresa_config").select("id, nome, tipo").order("nome") as any
      ),
      cachedQuery<Contrato>("contratos_list", () =>
        supabase.from("contratos").select("id, nome, unidade_id").order("nome") as any
      ),
    ]);
    setUnidades(uResult.data as Unidade[]);
    setContratos(cResult.data as Contrato[]);
  };

  // Load unidades/contratos on mount for display in table
  useEffect(() => { fetchUnidadesContratos(); }, []);

  // Load empresa info + GES
  useEffect(() => {
    if (!empresaId) return;
    supabase.from("empresa_config").select("nome, cnpj").eq("id", empresaId).single().then(({ data }) => {
      if (data) setEmpresaInfo({ nome: data.nome, cnpj: data.cnpj });
    });
    supabase.from("ghe_ges").select("id, codigo, nome, setor").eq("empresa_id", empresaId).eq("status", "ativo").order("codigo").then(({ data }) => {
      setGhes((data as any) || []);
    });
  }, [empresaId]);

  // Helper maps for display
  const unidadeMap = useMemo(() => new Map(unidades.map(u => [u.id, u.nome])), [unidades]);
  const contratoMap = useMemo(() => new Map(contratos.map(c => [c.id, c.nome])), [contratos]);

  const contratosFiltrados = form.unidade_id ? contratos.filter(c => c.unidade_id === form.unidade_id) : contratos;
  const selectedGhe = useMemo(() => ghes.find(g => g.id === form.ghe_id) || null, [ghes, form.ghe_id]);

  // Carrega funções do GES selecionado e sincroniza setor automaticamente
  useEffect(() => {
    if (!form.ghe_id) { setGheFuncoes([]); return; }
    supabase.from("ghe_funcoes").select("id, nome_funcao").eq("ghe_id", form.ghe_id).eq("status", "ativo").order("nome_funcao").then(({ data }) => {
      setGheFuncoes((data as any) || []);
    });
    const ghe = ghes.find(g => g.id === form.ghe_id);
    if (ghe && ghe.setor && form.setor !== ghe.setor) {
      setForm(f => ({ ...f, setor: ghe.setor || "" }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.ghe_id, ghes]);

  // Import state
  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importResult, setImportResult] = useState<{ success: number; errors: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const openNew = () => { setEditing(null); if (!hasDraft()) resetForm(); fetchUnidadesContratos(); setOpen(true); };
  const openEdit = (f: Funcionario) => {
    setEditing(f);
    resetForm({ nome: f.nome, matricula: f.matricula || "", setor: f.setor || "", cargo: f.cargo || "", data_admissao: f.data_admissao || "", cpf: f.cpf || "", data_demissao: f.data_demissao || "", unidade_id: f.unidade_id || "", contrato_id: f.contrato_id || "", ghe_id: (f as any).ghe_id || "" });
    fetchUnidadesContratos();
    setOpen(true);
  };

  /*
   * Trava enquanto grava.
   *
   * O botão "Cadastrar" não desabilitava e `handleSave` demora o tempo de ida
   * e volta ao banco. Um segundo clique nesse intervalo gravava de novo: foi o
   * que aconteceu com o LUANDSON — dois registros nascidos com 1,16 segundo de
   * diferença (17:06:22,836 e 17:06:23,999). A trava é do estado, não só do
   * atributo do botão, porque um clique já em curso não pode nem entrar aqui.
   */
  const [salvando, setSalvando] = useState(false);

  const handleSave = async () => {
    if (salvando) return;
    if (!form.nome.trim()) {
      toast({ title: "Nome obrigatório", variant: "destructive" });
      return;
    }
    if (!form.cpf.trim()) {
      toast({ title: "CPF obrigatório", variant: "destructive" });
      return;
    }
    /*
     * Sem empresa ativa o cadastro vira registro fantasma.
     *
     * `add` grava `empresa_id: empresaId`, e a coluna aceita nulo. Um
     * funcionário gravado com empresa nula é descartado pelo filtro de
     * escopo em toda leitura do app (useSupabaseQuery) — ele existe no
     * banco e não aparece em lugar nenhum: nem na busca, nem na Ficha de
     * EPI. Melhor recusar antes de gravar do que criar o fantasma.
     */
    if (!empresaId) {
      toast({
        title: "Nenhuma empresa ativa",
        description: "Selecione a empresa no topo da tela antes de cadastrar. Sem ela o funcionário não fica vinculado e some das listas.",
        variant: "destructive",
      });
      return;
    }
    /* GES opcional agora
    if (!form.ghe_id) {
      toast({ title: "GES obrigatório", description: "Selecione o GES do colaborador. Esse vínculo é necessário para gerar o ASO automaticamente.", variant: "destructive" });
      return;
    }
    */
    /*
     * CPF que já existe na empresa.
     *
     * A trava acima impede o clique duplo, mas não o outro caminho: o mesmo CPF
     * digitado de novo meses depois. Era o caso do terceiro LUANDSON, cadastrado
     * em março e repetido em setembro sem nenhum aviso. Aqui o cadastro para e
     * diz QUEM já está lá, para dar o que fazer — editar aquele, em vez de
     * criar outro.
     */
    const repetido = acharCpfJaCadastrado(form.cpf, items || [], editing?.id);
    if (repetido) {
      toast({
        title: "Este CPF já está cadastrado",
        description: `${avisoDeCpfRepetido(repetido)}. Edite o cadastro existente em vez de criar outro.`,
        variant: "destructive",
      });
      return;
    }

    // Cargo/Função opcional agora
    const setorAuto = selectedGhe?.setor || form.setor || null;
    const data = { nome: form.nome, matricula: form.matricula || null, setor: setorAuto, cargo: form.cargo || null, data_admissao: form.data_admissao || null, cpf: form.cpf || null, data_demissao: form.data_demissao || null, unidade_id: form.unidade_id || null, contrato_id: form.contrato_id || null, ghe_id: form.ghe_id || null };
    /*
     * Fechar o formulário só quando a gravação deu certo.
     *
     * Antes o diálogo fechava e o rascunho era descartado mesmo quando
     * `add`/`update` devolviam falso. O aviso de erro aparecia, mas o
     * formulário sumia junto — de fora, parecia cadastro concluído, e o
     * funcionário simplesmente não estava lá depois. Dando errado, o que foi
     * digitado continua na tela para tentar de novo.
     */
    setSalvando(true);
    try {
      const gravou = editing ? await update(editing.id, data) : await add(data);
      if (!gravou) return;
      resetForm();
      setOpen(false);
    } finally {
      setSalvando(false);
    }
  };

  // Demissão dialog
  const [demissaoOpen, setDemissaoOpen] = useState(false);
  const [demissaoTarget, setDemissaoTarget] = useState<Funcionario | null>(null);

  const openDemissao = (f: Funcionario) => {
    setDemissaoTarget(f);
    setDemissaoOpen(true);
  };

  const handleDemissaoComplete = async (dataDemissao: string) => {
    if (!demissaoTarget) return;
    await update(demissaoTarget.id, { data_demissao: dataDemissao } as any);
    setDemissaoOpen(false);
    toast({ title: "Desligamento concluído", description: `${demissaoTarget.nome} foi desligado(a) com baixa de EPIs processada.` });
    refetch();
  };

  const handleReativar = async (f: Funcionario) => {
    await update(f.id, { data_demissao: null } as any);
    toast({ title: "Funcionário reativado", description: `${f.nome} voltou para a lista de ativos.` });
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    /*
     * Arquivo do OneSafety pelo "Importar" comum: vai para a importação
     * própria dele. Lido aqui, o cabeçalho deslocado do OneSafety punha o
     * CPF fora do lugar e a tela mostrava 1.231 "erros" com CPF vazio e
     * matrícula "null".
     */
    if (/\.csv$/i.test(file.name)) {
      try {
        if (ehArquivoOneSafety(lerCsv((await file.text()).slice(0, 4000)))) {
          if (fileRef.current) fileRef.current.value = "";
          setArquivoOneSafety(file);
          setOneSafetyAberto(true);
          return;
        }
      } catch { /* segue a importação comum */ }
    }

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const jsonData = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: "" });

        if (jsonData.length === 0) {
          toast({ title: "Planilha vazia", description: "Nenhuma linha encontrada.", variant: "destructive" });
          return;
        }

        // Map headers
        const rawHeaders = Object.keys(jsonData[0]);
        const headerMap: Record<string, string> = {};
        rawHeaders.forEach(h => {
          const norm = normalizeHeader(h);
          if (EXPECTED_COLUMNS.includes(norm)) headerMap[h] = norm;
        });

        // Guardar nomes, cpfs e matrículas existentes para barrar duplicados
        const existingCpfSet = new Set<string>();
        const existingMatriculaSet = new Set<string>();
        const existingNomeSet = new Set<string>();
        items.forEach((f: Funcionario) => {
          if (f.cpf) existingCpfSet.add(f.cpf.replace(/\D/g, ""));
          if (f.matricula) existingMatriculaSet.add(f.matricula.trim().toLowerCase());
          if (f.nome) existingNomeSet.add(f.nome.trim().toLowerCase());
        });

        const seenCpfs = new Set<string>();
        const seenMatriculas = new Set<string>();
        const seenNomes = new Set<string>();

        // Build name-to-id maps for unidade/contrato matching
        const unidadeNameMap = new Map(unidades.map(u => [u.nome.toLowerCase().trim(), u.id]));
        const contratoNameMap = new Map(contratos.map(c => [c.nome.toLowerCase().trim(), { id: c.id, unidade_id: c.unidade_id }]));

        const rows: ImportRow[] = jsonData.map(raw => {
          const mapped: any = { nome: "", cpf: "", matricula: "", setor: "", cargo: "", data_admissao: "", unidade: "", contrato: "" };
          Object.entries(headerMap).forEach(([orig, norm]) => {
            let val = raw[orig] != null ? String(raw[orig]).trim() : "";
            if (norm === "data_admissao") val = parseExcelDate(raw[orig]);
            if (norm === "cpf" && val) val = formatCPF(val);
            mapped[norm] = val;
          });

          // Resolve unidade name to ID
          let resolvedUnidadeId: string | undefined;
          if (mapped.unidade) {
            resolvedUnidadeId = unidadeNameMap.get(mapped.unidade.toLowerCase().trim());
          }

          // Resolve contrato name to ID
          let resolvedContratoId: string | undefined;
          if (mapped.contrato) {
            const contratoMatch = contratoNameMap.get(mapped.contrato.toLowerCase().trim());
            if (contratoMatch) {
              resolvedContratoId = contratoMatch.id;
              // If no unidade specified, infer from contrato
              if (!resolvedUnidadeId) resolvedUnidadeId = contratoMatch.unidade_id;
            }
          }

          let validation = validateRow(mapped);
          let action: "insert" | "update" = "insert";
          let existingId: string | undefined;

          if (validation.valid) {
            const nomeNorm = (mapped.nome || "").trim().toLowerCase();
            const matriculaNorm = (mapped.matricula || "").trim().toLowerCase();
            const cpfDigits = mapped.cpf ? mapped.cpf.replace(/\D/g, "") : "";

            let duplicatedError = "";

            if (nomeNorm && (existingNomeSet.has(nomeNorm) || seenNomes.has(nomeNorm))) {
              duplicatedError = "Nome já cadastrado/duplicado";
            } else if (matriculaNorm && (existingMatriculaSet.has(matriculaNorm) || seenMatriculas.has(matriculaNorm))) {
              duplicatedError = "Matrícula já cadastrada/duplicada";
            } else if (cpfDigits && cpfDigits.length >= 11 && (existingCpfSet.has(cpfDigits) || seenCpfs.has(cpfDigits))) {
              duplicatedError = "CPF já cadastrado/duplicado";
            }

            if (duplicatedError) {
              validation = { valid: false, error: duplicatedError };
            } else {
              if (nomeNorm) seenNomes.add(nomeNorm);
              if (matriculaNorm) seenMatriculas.add(matriculaNorm);
              if (cpfDigits && cpfDigits.length >= 11) seenCpfs.add(cpfDigits);
            }
          }

          return { ...mapped, ...validation, action, existingId, unidade_id: resolvedUnidadeId, contrato_id: resolvedContratoId };
        });

        setImportRows(rows);
        setImportResult(null);
        setImportOpen(true);
      } catch {
        toast({ title: "Erro ao ler arquivo", description: "Verifique se o arquivo é uma planilha válida (.xlsx, .xls, .csv)", variant: "destructive" });
      }
    };
    reader.readAsArrayBuffer(file);
    // Reset input
    if (fileRef.current) fileRef.current.value = "";
  };

  const handleImport = async () => {
    const validRows = importRows.filter(r => r.valid);
    if (validRows.length === 0) return;

    setImporting(true);
    setImportProgress(10);

    const toInsert = validRows.filter(r => r.action === "insert");
    const toUpdate = validRows.filter(r => r.action === "update");

    let successCount = 0;
    let errorCount = 0;

    // Bulk insert new rows
    if (toInsert.length > 0) {
      const payloads = toInsert.map(r => ({
        nome: r.nome, cpf: r.cpf || null, matricula: r.matricula || null,
        setor: r.setor || null, cargo: r.cargo || null, data_admissao: r.data_admissao || null,
        unidade_id: r.unidade_id || null, contrato_id: r.contrato_id || null,
        empresa_id: empresaId,
      }));
      const { error, data: inserted } = await (supabase.from as any)("funcionarios").insert(payloads).select();
      if (!error) successCount += inserted?.length || toInsert.length;
      else errorCount += toInsert.length;
    }

    setImportProgress(50);

    // Update existing rows
    if (toUpdate.length > 0) {
      for (const r of toUpdate) {
        const { error } = await (supabase.from as any)("funcionarios")
          .update({ nome: r.nome, matricula: r.matricula || null, setor: r.setor || null, cargo: r.cargo || null, data_admissao: r.data_admissao || null, unidade_id: r.unidade_id || null, contrato_id: r.contrato_id || null })
          .eq("id", r.existingId);
        if (!error) successCount++;
        else errorCount++;
      }
    }

    setImportProgress(100);
    setImporting(false);
    setImportResult({ success: successCount, errors: errorCount });
    
    const msgs: string[] = [];
    const inserted = toInsert.length - (errorCount > 0 ? Math.min(errorCount, toInsert.length) : 0);
    const updated = toUpdate.length - Math.max(0, errorCount - toInsert.length);
    if (inserted > 0) msgs.push(`${inserted} novo(s)`);
    if (updated > 0) msgs.push(`${updated} atualizado(s)`);
    
    toast({ title: "Importação concluída", description: msgs.join(", ") + "." });
    await refetch();
  };

  const exportToExcel = () => {
    const rows = items.map(f => ({
      "Nome": f.nome,
      "CPF": f.cpf || "",
      "Matrícula": f.matricula || "",
      "Unidade": f.unidade_id ? unidadeMap.get(f.unidade_id) || "" : "",
      "Contrato": f.contrato_id ? contratoMap.get(f.contrato_id) || "" : "",
      "Setor": f.setor || "",
      "Cargo": f.cargo || "",
      "Data Admissão": f.data_admissao || "",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 30 }, { wch: 18 }, { wch: 12 }, { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 15 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Funcionários");
    XLSX.writeFile(wb, "funcionarios.xlsx");
  };

  const downloadTemplate = () => {
    // Main sheet with example row
    const exampleUnidade = unidades.length > 0 ? unidades[0].nome : "Nome da Unidade";
    const exampleContrato = contratos.length > 0 ? contratos[0].nome : "Nome do Contrato";
    const ws = XLSX.utils.aoa_to_sheet([
      ["Nome", "CPF", "Matrícula", "Setor", "Cargo", "Data Admissão", "Unidade", "Contrato"],
      ["João da Silva", "123.456.789-00", "001", "Produção", "Operador", "01/01/2024", exampleUnidade, exampleContrato],
    ]);
    ws["!cols"] = [{ wch: 30 }, { wch: 18 }, { wch: 12 }, { wch: 18 }, { wch: 18 }, { wch: 15 }, { wch: 25 }, { wch: 25 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Funcionários");

    // Reference sheet with list of valid Unidades and Contratos
    const refData: string[][] = [["Unidades Disponíveis", "", "Contratos Disponíveis", "Unidade do Contrato"]];
    const maxRows = Math.max(unidades.length, contratos.length, 1);
    for (let i = 0; i < maxRows; i++) {
      refData.push([
        unidades[i]?.nome || "",
        "",
        contratos[i]?.nome || "",
        contratos[i] ? (unidades.find(u => u.id === contratos[i].unidade_id)?.nome || "") : "",
      ]);
    }
    const wsRef = XLSX.utils.aoa_to_sheet(refData);
    wsRef["!cols"] = [{ wch: 30 }, { wch: 3 }, { wch: 30 }, { wch: 30 }];
    XLSX.utils.book_append_sheet(wb, wsRef, "Ref - Unidades e Contratos");

    XLSX.writeFile(wb, "modelo_funcionarios.xlsx");
  };

  const validCount = importRows.filter(r => r.valid).length;
  const insertCount = importRows.filter(r => r.valid && r.action === "insert").length;
  const updateCount = importRows.filter(r => r.valid && r.action === "update").length;
  const invalidCount = importRows.filter(r => !r.valid).length;

  // Search/filter state
  const [searchTerm, setSearchTerm] = useState("");
  const [filterSetor, setFilterSetor] = useState("");

  const normalize = (str: string) =>
    str.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

  // Extract unique setores
  const setores = useMemo(() => {
    const unique = [...new Set(items.map(f => f.setor).filter(Boolean))] as string[];
    return unique.sort((a, b) => a.localeCompare(b));
  }, [items]);

  // Filter strictly by active empresa to avoid mixing data from other companies
  // when switching tenants (cached query data may include previous empresa rows).
  const scopedItems = useMemo(
    () => empresaId ? items.filter(f => !f.empresa_id || f.empresa_id === empresaId) : items,
    [items, empresaId]
  );

  // Separate active vs dismissed
  const ativos = useMemo(() => scopedItems.filter(f => !f.data_demissao), [scopedItems]);
  const demitidos = useMemo(() => scopedItems.filter(f => !!f.data_demissao), [scopedItems]);

  const [activeTab, setActiveTab] = useState("ativos");

  const currentList = activeTab === "ativos" ? ativos : demitidos;

  const filteredItems = useMemo(() => {
    let result = currentList;
    
    // Apply setor filter
    if (filterSetor) {
      result = result.filter(f => f.setor === filterSetor);
    }
    
    // Apply search
    if (searchTerm.trim()) {
      const term = normalize(searchTerm);
      const termDigits = term.replace(/\D/g, "");
      result = result.filter((f: Funcionario) => {
        if (normalize(f.nome).includes(term)) return true;
        if (f.cpf && termDigits && f.cpf.replace(/\D/g, "").includes(termDigits)) return true;
        if (f.matricula && normalize(f.matricula).includes(term)) return true;
        if (f.setor && normalize(f.setor).includes(term)) return true;
        if (f.cargo && normalize(f.cargo).includes(term)) return true;
        return false;
      });
    }
    
    return result;
  }, [currentList, searchTerm, filterSetor]);

  /**
   * Colunas que somem quando ninguém na aba preencheu o campo.
   *
   * Matrícula, Unidade e Contrato ficam vazios em empresa que não usa
   * esses controles — três colunas de "—" empurravam as ações para fora
   * da tela e obrigavam a rolar de lado só para clicar em editar.
   *
   * A conta é sobre a aba inteira, não sobre o resultado da busca: assim
   * a coluna não pisca a cada letra digitada.
   */
  const colunas = useMemo(() => ({
    matricula: currentList.some(f => !!f.matricula),
    unidade: currentList.some(f => !!f.unidade_id),
    contrato: currentList.some(f => !!f.contrato_id),
    ghe: currentList.some(f => !!f.setor),
    cargo: currentList.some(f => !!f.cargo),
    admissao: currentList.some(f => !!f.data_admissao),
  }), [currentList]);

  const totalColunas = 2 // Nome + ações
    + Object.values(colunas).filter(Boolean).length
    + (activeTab === "demitidos" ? 1 : 0)
    + 1; // CPF, sempre visível

  // Paginação: 226 linhas de uma vez é rolagem sem fim, e joga a barra de
  // rolagem lateral da tabela para o fim da página.
  const [porPagina, setPorPagina] = useState(50);
  const [pagina, setPagina] = useState(1);

  // Conjunto mudou debaixo dos pés: volta para a primeira página.
  useEffect(() => { setPagina(1); }, [searchTerm, filterSetor, activeTab, porPagina]);

  const totalPaginas = Math.max(1, Math.ceil(filteredItems.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicio = (paginaAtual - 1) * porPagina;
  const itensPagina = useMemo(
    () => filteredItems.slice(inicio, inicio + porPagina),
    [filteredItems, inicio, porPagina]
  );

  /**
   * Coluna de ações grudada na direita: mesmo quando a tabela é larga
   * demais, Dossiê/Editar/Excluir continuam à vista, sem precisar puxar.
   * A sombra faz as vezes da borda — borda de célula não acompanha
   * `position: sticky` com `border-collapse: collapse`.
   */
  const acoesFixas = "sticky right-0 bg-card shadow-[inset_1px_0_0_hsl(var(--border))] group-hover:bg-muted/50";

  const rodapePaginacao = filteredItems.length > 0 && (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-muted-foreground">
        Mostrando {inicio + 1}–{Math.min(inicio + porPagina, filteredItems.length)} de {filteredItems.length}
      </p>
      <div className="flex items-center gap-2">
        <Select value={String(porPagina)} onValueChange={v => setPorPagina(Number(v))}>
          <SelectTrigger className="h-8 w-[130px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            {[25, 50, 100, 200].map(n => (
              <SelectItem key={n} value={String(n)}>{n} por página</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="icon" variant="outline" className="h-8 w-8" disabled={paginaAtual <= 1}
          onClick={() => setPagina(paginaAtual - 1)} title="Página anterior">
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <span className="text-xs tabular-nums text-muted-foreground whitespace-nowrap">
          {paginaAtual} / {totalPaginas}
        </span>
        <Button size="icon" variant="outline" className="h-8 w-8" disabled={paginaAtual >= totalPaginas}
          onClick={() => setPagina(paginaAtual + 1)} title="Próxima página">
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );

  return (
    <div className="tela-larga space-y-4 sm:space-y-6">
      <PageHeader
        title="Funcionários"
        subtitle="Cadastro e gestão dos colaboradores vinculados à empresa."
        actions={canCreate ? (
          <>
            <Button variant="outline" onClick={exportToExcel} disabled={items.length === 0}>
              <Download className="w-4 h-4 mr-2" />Exportar
            </Button>
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload className="w-4 h-4 mr-2" />Importar
            </Button>
            <Button variant="outline" onClick={downloadTemplate}>
              <FileSpreadsheet className="w-4 h-4 mr-2" />Modelo
            </Button>
            <Button variant="outline" onClick={() => setOneSafetyAberto(true)} title="Trazer trabalhadores exportados do OneSafety">
              <Upload className="w-4 h-4 mr-2" />OneSafety
            </Button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFileSelect} />
            <Button onClick={openNew} className="relative">
              <Plus className="w-4 h-4 mr-2" />Novo Funcionário
              {hasDraft() && <span className="absolute -top-1 -right-1 w-3 h-3 bg-orange-500 rounded-full animate-pulse" title="Rascunho salvo" />}
            </Button>
          </>
        ) : undefined}
      />

      {/* Search bar + Sector filter */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2">
        <div className="relative flex-1 max-w-md w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome, CPF, matrícula ou cargo..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        {setores.length > 0 && (
          <Select value={filterSetor} onValueChange={v => setFilterSetor(v === "all" ? "" : v)}>
            <SelectTrigger className="w-full sm:w-[200px]">
              <SelectValue placeholder="Filtrar por GHS..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os GHS</SelectItem>
              {setores.map(s => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
         <span className="text-sm text-muted-foreground whitespace-nowrap">
          {filteredItems.length} de {currentList.length}
        </span>
      </div>

      {/* Tabs Ativos / Demitidos */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="ativos" className="gap-1.5">
            <User className="w-4 h-4" />Ativos <span className="ml-1 text-xs bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">{ativos.length}</span>
          </TabsTrigger>
          <TabsTrigger value="demitidos" className="gap-1.5">
            <UserX className="w-4 h-4" />Demitidos <span className="ml-1 text-xs bg-destructive/10 text-destructive px-1.5 py-0.5 rounded-full">{demitidos.length}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value={activeTab} className="mt-4">
      {loading ? (
        <ListSkeleton rows={5} />
      ) : (
        <>
          {/* Mobile card layout */}
          <div className="space-y-3 lg:hidden">
            {filteredItems.length === 0 ? (
              <EmptyState
                icon={User}
                title={searchTerm ? "Nenhum resultado" : activeTab === "demitidos" ? "Nenhum funcionário demitido" : "Nenhum funcionário cadastrado"}
                description={searchTerm ? "Ajuste a busca ou os filtros para ver mais resultados." : activeTab === "demitidos" ? "Colaboradores desligados aparecerão aqui." : "Cadastre o primeiro colaborador para iniciar o controle de EPIs, exames e documentos."}
                action={!searchTerm && activeTab === "ativos" && canCreate ? (
                  <Button onClick={openNew}><Plus className="w-4 h-4 mr-2" />Novo Funcionário</Button>
                ) : undefined}
              />
            ) : itensPagina.map(f => (
              <Card key={f.id} className="overflow-hidden">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                        <User className="w-4 h-4 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm truncate">{f.nome}</p>
                        <p className="text-xs text-muted-foreground">{f.cargo || "Sem cargo"} • {f.setor || "Sem setor"}</p>
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {activeTab === "ativos" && canEdit && (
                        <Button size="sm" variant="outline" className="h-8 text-xs gap-1 text-destructive border-destructive/30 hover:bg-destructive/10" onClick={() => openDemissao(f)}>
                          <UserX className="w-3 h-3" />Demitir
                        </Button>
                      )}
                      {activeTab === "demitidos" && canEdit && (
                        <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => handleReativar(f)}>
                          <RotateCcw className="w-3 h-3" />Reativar
                        </Button>
                      )}
                      <Button size="icon" variant="ghost" className="h-8 w-8" title="Dossiê" onClick={() => navigate(`/arquivo-digital/dossie/${f.id}`)}><FolderOpen className="w-3.5 h-3.5" /></Button>
                      {canEdit && <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => openEdit(f)}><Pencil className="w-3.5 h-3.5" /></Button>}
                      {canDelete && <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove(f.id)}><Trash2 className="w-3.5 h-3.5 text-destructive" /></Button>}
                    </div>
                  </div>
                  {/* Só o que o colaborador realmente tem — campo vazio vira
                      linha de "—" que não informa nada e alonga o cartão. */}
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    {f.cpf && <div><span className="text-muted-foreground">CPF:</span> <span className="font-mono">{f.cpf}</span></div>}
                    {f.matricula && <div><span className="text-muted-foreground">Matrícula:</span> <span className="font-mono">{f.matricula}</span></div>}
                    {f.unidade_id && unidadeMap.get(f.unidade_id) && <div><span className="text-muted-foreground">Unidade:</span> <span>{unidadeMap.get(f.unidade_id)}</span></div>}
                    {f.contrato_id && contratoMap.get(f.contrato_id) && <div><span className="text-muted-foreground">Contrato:</span> <span>{contratoMap.get(f.contrato_id)}</span></div>}
                    {f.data_admissao && <div><span className="text-muted-foreground">Admissão:</span> <span className="font-mono">{f.data_admissao.split("-").reverse().join("/")}</span></div>}
                    {f.data_demissao && <div><span className="text-muted-foreground">Demissão:</span> <span className="font-mono text-destructive">{f.data_demissao.split("-").reverse().join("/")}</span></div>}
                  </div>
                </CardContent>
              </Card>
            ))}
            {rodapePaginacao}
          </div>

          {/* Desktop table layout */}
          <Card className="hidden lg:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[220px]">Nome</TableHead>
                    <TableHead className="whitespace-nowrap">CPF</TableHead>
                    {colunas.matricula && <TableHead className="whitespace-nowrap">Matrícula</TableHead>}
                    {colunas.unidade && <TableHead className="whitespace-nowrap">Unidade</TableHead>}
                    {colunas.contrato && <TableHead className="whitespace-nowrap">Contrato</TableHead>}
                    {colunas.ghe && <TableHead>GHS</TableHead>}
                    {colunas.cargo && <TableHead>Cargo</TableHead>}
                    {colunas.admissao && <TableHead className="whitespace-nowrap">Admissão</TableHead>}
                    {activeTab === "demitidos" && <TableHead className="whitespace-nowrap">Demissão</TableHead>}
                    <TableHead className={`w-36 ${acoesFixas}`}>Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredItems.length === 0 ? (
                    <TableRow><TableCell colSpan={totalColunas} className="p-0">
                      <EmptyState
                        icon={User}
                        title={searchTerm ? "Nenhum resultado" : activeTab === "demitidos" ? "Nenhum funcionário demitido" : "Nenhum funcionário cadastrado"}
                        description={searchTerm ? "Ajuste a busca ou os filtros para ver mais resultados." : activeTab === "demitidos" ? "Colaboradores desligados aparecerão aqui." : "Cadastre o primeiro colaborador para iniciar o controle de EPIs, exames e documentos."}
                        bare
                      />
                    </TableCell></TableRow>
                  ) : itensPagina.map(f => (
                    <TableRow key={f.id} className="group">
                      <TableCell className="font-medium min-w-[220px]">{f.nome}</TableCell>
                      <TableCell className="font-mono text-xs whitespace-nowrap">{f.cpf || "—"}</TableCell>
                      {colunas.matricula && <TableCell className="font-mono text-xs whitespace-nowrap">{f.matricula || "—"}</TableCell>}
                      {colunas.unidade && <TableCell>{(f.unidade_id && unidadeMap.get(f.unidade_id)) || "—"}</TableCell>}
                      {colunas.contrato && <TableCell>{(f.contrato_id && contratoMap.get(f.contrato_id)) || "—"}</TableCell>}
                      {colunas.ghe && <TableCell>{f.setor || "—"}</TableCell>}
                      {colunas.cargo && <TableCell>{f.cargo || "—"}</TableCell>}
                      {colunas.admissao && <TableCell className="font-mono text-xs">{f.data_admissao ? f.data_admissao.split("-").reverse().join("/") : "—"}</TableCell>}
                      {activeTab === "demitidos" && <TableCell className="font-mono text-xs text-destructive">{f.data_demissao ? f.data_demissao.split("-").reverse().join("/") : "—"}</TableCell>}
                      <TableCell className={acoesFixas}>
                        <div className="flex gap-1 justify-end">
                          {activeTab === "ativos" && canEdit && (
                            <Button size="sm" variant="outline" className="h-8 text-xs gap-1 text-destructive border-destructive/30 hover:bg-destructive/10" onClick={() => openDemissao(f)}>
                              <UserX className="w-3 h-3" />Demitir
                            </Button>
                          )}
                          {activeTab === "demitidos" && canEdit && (
                            <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => handleReativar(f)}>
                              <RotateCcw className="w-3 h-3" />Reativar
                            </Button>
                          )}
                          <Button size="icon" variant="ghost" title="Dossiê" onClick={() => navigate(`/arquivo-digital/dossie/${f.id}`)}><FolderOpen className="w-3.5 h-3.5" /></Button>
                          {canEdit && <Button size="icon" variant="ghost" onClick={() => openEdit(f)}><Pencil className="w-3.5 h-3.5" /></Button>}
                          {canDelete && <Button size="icon" variant="ghost" onClick={() => remove(f.id)}><Trash2 className="w-3.5 h-3.5 text-destructive" /></Button>}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {rodapePaginacao && <div className="border-t px-4 py-3">{rodapePaginacao}</div>}
            </CardContent>
          </Card>
        </>
      )}
        </TabsContent>
      </Tabs>

      {/* Dialog novo/editar */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Editar Funcionário" : "Novo Funcionário"}</DialogTitle></DialogHeader>
          <div className="grid gap-4 py-2">
            <div><Label>Nome</Label><Input value={form.nome} onChange={e => setForm({...form, nome: e.target.value})} placeholder="Nome completo" /></div>
            <div className="grid grid-cols-2 gap-4">
              <div><Label>CPF</Label><Input value={form.cpf} onChange={e => setForm({...form, cpf: formatCPF(e.target.value)})} placeholder="000.000.000-00" maxLength={14} /></div>
              <div><Label>Matrícula</Label><Input value={form.matricula} onChange={e => setForm({...form, matricula: e.target.value})} placeholder="Nº matrícula" /></div>
            </div>
            <div>
              <Label>Data Admissão</Label>
              <Input type="date" value={form.data_admissao} onChange={e => setForm({...form, data_admissao: e.target.value})} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Unidade</Label>
                <Select value={form.unidade_id} onValueChange={v => setForm({...form, unidade_id: v === "none" ? "" : v, contrato_id: ""})}>
                  <SelectTrigger><SelectValue placeholder="Selecione a unidade" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nenhuma</SelectItem>
                    {unidades.map(u => <SelectItem key={u.id} value={u.id}>{u.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Contrato</Label>
                <Select value={form.contrato_id} onValueChange={v => setForm({...form, contrato_id: v === "none" ? "" : v})} disabled={!form.unidade_id}>
                  <SelectTrigger><SelectValue placeholder={form.unidade_id ? "Selecione o contrato" : "Selecione a unidade primeiro"} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nenhum</SelectItem>
                    {contratosFiltrados.map(c => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>GHS/GES</Label>
              <Select value={form.ghe_id || "none"} onValueChange={v => setForm({...form, ghe_id: v === "none" ? "" : v, cargo: ""})}>
                <SelectTrigger><SelectValue placeholder="Selecione o GHS/GES do colaborador" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nenhum</SelectItem>
                  {ghes.map(g => <SelectItem key={g.id} value={g.id}>{g.codigo} — {g.nome}</SelectItem>)}
                </SelectContent>
              </Select>
              {selectedGhe?.setor ? (
                <p className="text-[11px] text-muted-foreground mt-1">Setor vinculado: <span className="font-medium text-foreground">{selectedGhe.setor}</span> · Define automaticamente os riscos e exames no ASO.</p>
              ) : (
                <p className="text-[11px] text-muted-foreground mt-1">Define automaticamente o setor, riscos e exames no ASO.</p>
              )}
            </div>
            <div>
              <Label>Cargo/Função</Label>
              {form.ghe_id && gheFuncoes.length > 0 ? (
                <Select value={form.cargo || ""} onValueChange={v => setForm({...form, cargo: v})}>
                  <SelectTrigger><SelectValue placeholder="Selecione a função do GHS" /></SelectTrigger>
                  <SelectContent>
                    {gheFuncoes.map(fn => <SelectItem key={fn.id} value={fn.nome_funcao}>{fn.nome_funcao}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : (
                <Input value={form.cargo} onChange={e => setForm({...form, cargo: e.target.value})} placeholder="Ex: Operador" />
              )}
            </div>


            {editing && (
              <div className="grid grid-cols-2 gap-4">
                <div><Label>Data Demissão</Label><Input type="date" value={form.data_demissao} onChange={e => setForm({...form, data_demissao: e.target.value})} /></div>
                <div></div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button onClick={handleSave} disabled={salvando} className="gap-2">
              {salvando && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
              {salvando ? "Gravando..." : editing ? "Salvar" : "Cadastrar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Baixa por Desligamento */}
      <BaixaDesligamento
        open={demissaoOpen}
        onOpenChange={setDemissaoOpen}
        funcionario={demissaoTarget}
        empresaNome={empresaInfo.nome}
        empresaCnpj={empresaInfo.cnpj}
        onComplete={handleDemissaoComplete}
      />

      {/* Dialog importação */}
      <Dialog open={importOpen} onOpenChange={(v) => { if (!importing) { setImportOpen(v); if (!v) { setImportRows([]); setImportResult(null); } } }}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-primary" />
              Importar Funcionários
            </DialogTitle>
          </DialogHeader>

          {importResult ? (
            <div className="flex flex-col items-center gap-4 py-8">
              <CheckCircle2 className="w-12 h-12 text-green-500" />
              <div className="text-center">
                <p className="text-lg font-semibold">{importResult.success} importado(s) com sucesso</p>
                {importResult.errors > 0 && <p className="text-sm text-destructive mt-1">{importResult.errors} erro(s)</p>}
              </div>
              <Button onClick={() => { setImportOpen(false); setImportRows([]); setImportResult(null); }}>Fechar</Button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 pb-2">
                <div className="flex items-center gap-4 text-sm">
                  {insertCount > 0 && (
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-green-500" />
                      <span className="font-medium">{insertCount}</span> novo(s)
                    </span>
                  )}
                  {updateCount > 0 && (
                    <span className="flex items-center gap-1.5">
                      <Pencil className="w-4 h-4 text-blue-500" />
                      <span className="font-medium">{updateCount}</span> atualização(ões)
                    </span>
                  )}
                  {invalidCount > 0 && (
                    <span className="flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-destructive" />
                      <span className="font-medium">{invalidCount}</span> com erro
                    </span>
                  )}
                  <span className="text-muted-foreground">Total: {importRows.length}</span>
                </div>
                <Button variant="ghost" size="sm" onClick={downloadTemplate} className="text-xs">
                  <Download className="w-3.5 h-3.5 mr-1" />Modelo
                </Button>
              </div>

              {importing && (
                <div className="space-y-2">
                  <Progress value={importProgress} className="h-2" />
                  <p className="text-xs text-muted-foreground text-center">Importando... {importProgress}%</p>
                </div>
              )}

              <div className="overflow-auto flex-1 border rounded-md">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8"></TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead>CPF</TableHead>
                      <TableHead>Matrícula</TableHead>
                      <TableHead>Setor</TableHead>
                      <TableHead>Cargo</TableHead>
                      <TableHead>Admissão</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {importRows.map((r, i) => (
                      <TableRow key={i} className={!r.valid ? "bg-destructive/5" : r.action === "update" ? "bg-blue-500/5" : ""}>
                        <TableCell className="px-2">
                          {!r.valid ? <AlertCircle className="w-4 h-4 text-destructive" /> : r.action === "update" ? <Pencil className="w-4 h-4 text-blue-500" /> : <CheckCircle2 className="w-4 h-4 text-green-500" />}
                        </TableCell>
                        <TableCell className="text-xs font-medium">{r.nome || <span className="text-destructive italic">vazio</span>}</TableCell>
                        <TableCell className="text-xs font-mono">{r.cpf || "—"}</TableCell>
                        <TableCell className="text-xs font-mono">{r.matricula || "—"}</TableCell>
                        <TableCell className="text-xs">{r.setor || "—"}</TableCell>
                        <TableCell className="text-xs">{r.cargo || "—"}</TableCell>
                        <TableCell className="text-xs font-mono">{r.data_admissao || "—"}</TableCell>
                        <TableCell className="text-xs">
                          {r.error ? <span className="text-destructive">{r.error}</span> : r.action === "update" ? <span className="text-blue-500">Atualizar</span> : <span className="text-green-600">Novo</span>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" onClick={() => { setImportOpen(false); setImportRows([]); }} disabled={importing}>Cancelar</Button>
                <Button onClick={handleImport} disabled={importing || validCount === 0}>
                  <Upload className="w-4 h-4 mr-2" />
                  Importar {validCount} ({insertCount > 0 ? `${insertCount} novo(s)` : ""}{insertCount > 0 && updateCount > 0 ? ", " : ""}{updateCount > 0 ? `${updateCount} atualização` : ""})
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      <ImportarOneSafetyDialog
        open={oneSafetyAberto}
        onOpenChange={(v) => { setOneSafetyAberto(v); if (!v) setArquivoOneSafety(null); }}
        arquivoInicial={arquivoOneSafety}
        empresaId={empresaId}
        existentes={items as any}
        onConcluido={refetch}
      />
    </div>
  );
}
