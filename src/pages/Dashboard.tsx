import { Package, Users, ClipboardList, AlertTriangle, DollarSign, TrendingUp, FileBarChart, ShieldCheck, ArrowUpRight, ArrowDownRight, Boxes, Building2, MapPin } from "lucide-react";
import { useSupabaseQuery } from "@/hooks/useSupabaseData";
import { supabase } from "@/integrations/supabase/client";
import { cachedQuery, getCachedData } from "@/lib/offlineStorage";
import { motion } from "framer-motion";
import { useAuth } from "@/contexts/AuthContext";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { useMemo, useState, useEffect } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell, Legend, AreaChart, Area, ComposedChart, Line, ReferenceLine } from "recharts";
import { useIsMobile } from "@/hooks/use-mobile";
import { EmptyState } from "@/components/ui/empty-state";
import { resolveResponsavelName } from "@/lib/userResolver";
import AnaliseEpi from "@/components/dashboard/AnaliseEpi";
import { lerOcorrenciasSemSaida } from "@/lib/movimentacoesLigadas";
import { semOcorrencias } from "@/lib/analiseEpi";

const MotionCard = motion.create(Card);

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.08, duration: 0.5, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] },
  }),
};

const staggerContainer = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.08 } },
};

interface EPI { id: string; nome: string; estoque: number; estoque_minimo: number; valor: number | null; empresa_id: string | null; tamanho?: string | null; }
interface Funcionario { id: string; nome: string; empresa_id?: string | null; data_demissao?: string | null; ghe_id?: string | null; setor?: string | null; }
interface Entrega { id: string; funcionario_id: string; epi_id: string; quantidade: number; data: string; created_at: string; tipo: string; created_by?: string | null; empresa_id?: string | null; }
interface Profile { id: string; user_id: string; nome: string; email: string | null; empresa_id?: string | null; }
interface ContratoMovimentacao {
  id: string;
  contrato_id: string;
  epi_id: string;
  tipo: string;
  quantidade: number;
  created_at: string;
  empresa_id?: string | null;
}
interface EstoqueMovimentacao {
  id: string;
  epi_id: string;
  quantidade: number;
  valor_unitario: number;
  tipo: string;
  created_at: string;
  empresa_id?: string | null;
}
interface Contrato { id: string; nome: string; unidade_id: string; }
interface ContratoEpi { id: string; contrato_id: string; epi_id: string; estoque: number; empresa_id: string | null; }
interface Unidade { id: string; nome: string; tipo: string; empresa_pai_id: string | null; }
interface Aso { id: string; status: string; data_emissao: string; created_at: string; empresa_id: string; }
interface Treinamento { id: string; status: string; data: string; created_at: string; empresa_id: string; }

interface UsuarioLiberado {
  id: string;
  email?: string;
  nome?: string;
  empresa_id?: string;
}

export default function Dashboard() {
  const isMobile = useIsMobile();
  const { user, empresaId, empresaScopeIds } = useAuth();
  const [activeTab, setActiveTab] = useState("overview");

  const { data: allEpis = [], loading: episLoading, error: episError } = useSupabaseQuery<EPI>("epis", undefined, undefined, "id, nome, estoque, estoque_minimo, valor, empresa_id, tamanho");
  const { data: allFuncionarios = [], loading: funcionariosLoading, error: funcionariosError } = useSupabaseQuery<Funcionario>("funcionarios", undefined, undefined, "id, nome, empresa_id, data_demissao, ghe_id, setor");
  const { data: allEntregas = [], loading: entregasLoading, error: entregasError } = useSupabaseQuery<Entrega>("entregas", "created_at", undefined, "id, funcionario_id, epi_id, quantidade, data, created_at, tipo, created_by, empresa_id");

  const { data: allAsos = [], loading: asosLoading, error: asosError } = useSupabaseQuery<Aso>("asos", "created_at", undefined, "id, status, data_emissao, created_at, empresa_id");
  const { data: allTreinamentos = [], loading: treinamentosLoading, error: treinamentosError } = useSupabaseQuery<Treinamento>("treinamentos", "created_at", undefined, "id, status, data, created_at, empresa_id");
  const { data: usuariosLiberados = [] } = useSupabaseQuery<UsuarioLiberado>("usuarios_liberados", undefined, undefined, "id, email, nome, empresa_id");

  const [allMovimentacoes, setAllMovimentacoes] = useState<ContratoMovimentacao[]>([]);
  const [allContratos, setAllContratos] = useState<Contrato[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [allContratoEpis, setAllContratoEpis] = useState<ContratoEpi[]>([]);
  const [allUnidades, setAllUnidades] = useState<Unidade[]>([]);
  const [allEstoqueMovimentacoes, setAllEstoqueMovimentacoes] = useState<EstoqueMovimentacao[]>([]);
  const empresaScopeKey = empresaScopeIds.join(",");

  useEffect(() => {
    let cancelled = false;
    const scopeIds = empresaScopeKey ? empresaScopeKey.split(",") : [];
    const scopeSuffix = scopeIds.length > 0 ? scopeIds.join("_") : "global";
    const cacheKey = (name: string) => `dashboard_${scopeSuffix}_${name}`;
    const applyScope = (query: any, column = "empresa_id") =>
      scopeIds.length > 0 ? query.in(column, scopeIds) : query;

    const hydrateFromCache = () => {
      const cachedMovimentacoes = getCachedData<ContratoMovimentacao>(cacheKey("movimentacoes"));
      const cachedContratos = getCachedData<Contrato>(cacheKey("contratos"));
      const cachedContratoEpis = getCachedData<ContratoEpi>(cacheKey("contrato_epis"));
      const cachedUnidades = getCachedData<Unidade>(cacheKey("unidades"));
      const cachedEstoqueMovimentacoes = getCachedData<EstoqueMovimentacao>(cacheKey("estoque_mov"));

      if (cachedMovimentacoes) setAllMovimentacoes(cachedMovimentacoes);
      if (cachedContratos) setAllContratos(cachedContratos);
      if (cachedContratoEpis) setAllContratoEpis(cachedContratoEpis);
      if (cachedUnidades) setAllUnidades(cachedUnidades);
      if (cachedEstoqueMovimentacoes) setAllEstoqueMovimentacoes(cachedEstoqueMovimentacoes);
    };

    async function fetchContractData() {
      const [movResult, contResult, ceResult, uniResult, emResult] = await Promise.all([
        cachedQuery<ContratoMovimentacao>(cacheKey("movimentacoes"), () =>
          applyScope((supabase.from as any)("contrato_epis_movimentacoes")
            .select("id, contrato_id, epi_id, tipo, quantidade, created_at, empresa_id")
            .order("created_at", { ascending: true }))
        ),
        cachedQuery<Contrato>(cacheKey("contratos"), () =>
          applyScope((supabase.from as any)("contratos").select("id, nome, unidade_id"), "unidade_id")
        ),
        cachedQuery<ContratoEpi>(cacheKey("contrato_epis"), () =>
          applyScope((supabase.from as any)("contrato_epis").select("id, contrato_id, epi_id, estoque, empresa_id"))
        ),
        cachedQuery<Unidade>(cacheKey("unidades"), () =>
          scopeIds.length > 0
            ? (supabase.from as any)("empresa_config").select("id, nome, tipo, empresa_pai_id").in("id", scopeIds)
            : (supabase.from as any)("empresa_config").select("id, nome, tipo, empresa_pai_id")
        ),
        cachedQuery<EstoqueMovimentacao>(cacheKey("estoque_mov"), () =>
          applyScope((supabase.from as any)("estoque_movimentacoes")
            .select("id, epi_id, quantidade, valor_unitario, tipo, created_at, empresa_id")
            .order("created_at", { ascending: true }))
        ),
      ]);
      if (cancelled) return;
      setAllMovimentacoes(movResult.data || []);
      setAllContratos(contResult.data || []);
      setAllContratoEpis(ceResult.data || []);
      setAllUnidades(uniResult.data || []);
      setAllEstoqueMovimentacoes(emResult.data || []);
    }

    hydrateFromCache();
    void fetchContractData();

    const handleOnline = () => {
      void fetchContractData();
    };

    window.addEventListener("online", handleOnline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
    };
  }, [empresaScopeKey]);

  // Build the set of empresa IDs in the user's company tree (empresa + filiais)
  const companyTreeIds = useMemo(() => {
    if (!empresaId) return new Set<string>();
    const ids = new Set<string>([empresaId]);
    (allUnidades || []).forEach(u => {
      if (u && u.empresa_pai_id === empresaId) ids.add(u.id);
    });
    return ids;
  }, [empresaId, allUnidades]);

  // Filter all data by the user's company tree
  const epis = useMemo(() => {
    const list = allEpis || [];
    if (!empresaId) return list;
    return list.filter(e => e && (!e.empresa_id || companyTreeIds.has(e.empresa_id)));
  }, [allEpis, empresaId, companyTreeIds]);

  const unidades = useMemo(() => {
    const list = allUnidades || [];
    if (!empresaId) return list;
    return list.filter(u => u && companyTreeIds.has(u.id));
  }, [allUnidades, empresaId, companyTreeIds]);

  const funcionarios = useMemo(() => {
    const list = allFuncionarios || [];
    if (!empresaId) return list;
    return list.filter(f => f && (!f.empresa_id || companyTreeIds.has(f.empresa_id)));
  }, [allFuncionarios, empresaId, companyTreeIds]);

  const funcionariosAtivos = useMemo(() => {
    return funcionarios.filter(f => !f.data_demissao);
  }, [funcionarios]);

  const contratos = useMemo(() => {
    const list = allContratos || [];
    if (!empresaId) return list;
    const unidadeIds = new Set((unidades || []).map(u => u.id));
    return list.filter(c => c && unidadeIds.has(c.unidade_id));
  }, [allContratos, empresaId, unidades]);

  const contratoEpis = useMemo(() => {
    const list = allContratoEpis || [];
    if (!empresaId) return list;
    const contratoIds = new Set((contratos || []).map(c => c.id));
    return list.filter(ce => ce && contratoIds.has(ce.contrato_id));
  }, [allContratoEpis, empresaId, contratos]);

  const movimentacoes = useMemo(() => {
    const list = allMovimentacoes || [];
    if (!empresaId) return list;
    const contratoIds = new Set((contratos || []).map(c => c.id));
    return list.filter(m => 
      m && (contratoIds.has(m.contrato_id) || (m.empresa_id && companyTreeIds.has(m.empresa_id)))
    );
  }, [allMovimentacoes, empresaId, contratos, companyTreeIds]);

  const entregas = useMemo(() => {
    const list = allEntregas || [];
    if (!empresaId) return list;
    return list.filter(e => e && e.empresa_id && companyTreeIds.has(e.empresa_id));
  }, [allEntregas, empresaId, companyTreeIds]);

  /*
   * Perdas e danos da movimentação de EPI (ligados a uma entrega anterior)
   * não tiram nada do estoque: o EPI já estava com o trabalhador. Nas contas
   * de saída e consumo eles saem, senão a mesma peça conta duas vezes. Antes
   * da migration (ou sem internet) a lista vem vazia e tudo fica como era.
   */
  const [ocorrenciasSemSaida, setOcorrenciasSemSaida] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let vivo = true;
    void lerOcorrenciasSemSaida().then((ids) => { if (vivo) setOcorrenciasSemSaida(ids); });
    return () => { vivo = false; };
  }, [empresaScopeKey]);
  const saidas = useMemo(() => semOcorrencias(entregas, ocorrenciasSemSaida), [entregas, ocorrenciasSemSaida]);

  useEffect(() => {
    let cancelled = false;
    const creatorIds = Array.from(new Set(
      entregas.map((entrega) => entrega.created_by).filter((id): id is string => Boolean(id)),
    )).sort();

    if (creatorIds.length === 0) {
      setProfiles([]);
      return;
    }

    const key = `dashboard_${empresaScopeKey || "global"}_delivery_creators_${creatorIds.join("_")}`;
    const cached = getCachedData<Profile>(key);
    if (cached) setProfiles(cached);

    void cachedQuery<Profile>(key, () =>
      supabase
        .from("profiles")
        .select("id, user_id, nome, email")
        .in("user_id", creatorIds) as any
    ).then((result) => {
      if (!cancelled) setProfiles(result.data || []);
    });

    return () => {
      cancelled = true;
    };
  }, [entregas, empresaScopeKey]);

  const estoqueMovimentacoes = useMemo(() => {
    const list = allEstoqueMovimentacoes || [];
    if (!empresaId) return list;
    return list.filter(m => m && m.empresa_id && companyTreeIds.has(m.empresa_id));
  }, [allEstoqueMovimentacoes, empresaId, companyTreeIds]);

  const asos = useMemo(() => {
    const list = allAsos || [];
    if (!empresaId) return list;
    return list.filter(a => a && a.empresa_id && companyTreeIds.has(a.empresa_id));
  }, [allAsos, empresaId, companyTreeIds]);

  const treinamentos = useMemo(() => {
    const list = allTreinamentos || [];
    if (!empresaId) return list;
    return list.filter(t => t && t.empresa_id && companyTreeIds.has(t.empresa_id));
  }, [allTreinamentos, empresaId, companyTreeIds]);

  // Consolidated stock: epis.estoque (geral) + contrato_epis.estoque per EPI
  const { valorEstoqueConsolidado, estoqueConsolidadoPorEpi, valorEstoqueMatriz, valorDistribuido } = useMemo(() => {
    // Sum contract stock per epi_id
    const contratoStockByEpi: Record<string, number> = {};
    contratoEpis.forEach(ce => {
      contratoStockByEpi[ce.epi_id] = (contratoStockByEpi[ce.epi_id] || 0) + ce.estoque;
    });

    // Identify which empresa_ids are filiais (have empresa_pai_id)
    const filialIds = new Set(unidades.filter(u => u.empresa_pai_id).map(u => u.id));

    let total = 0;
    let matrizTotal = 0;
    let distribuidoTotal = 0;
    const porEpi: Record<string, number> = {};
    epis.forEach(e => {
      const contratoStock = contratoStockByEpi[e.id] || 0;
      const estoqueTotal = e.estoque + contratoStock;
      const valor = (e.valor || 0) * estoqueTotal;
      total += valor;
      porEpi[e.id] = estoqueTotal;

      // Separate: if EPI belongs to a filial or has contract stock, it's "distributed"
      if (e.empresa_id && filialIds.has(e.empresa_id)) {
        distribuidoTotal += (e.valor || 0) * e.estoque;
      } else {
        matrizTotal += (e.valor || 0) * e.estoque;
      }
      // Contract stock is always "distributed"
      distribuidoTotal += (e.valor || 0) * contratoStock;
    });
    return { valorEstoqueConsolidado: total, estoqueConsolidadoPorEpi: porEpi, valorEstoqueMatriz: matrizTotal, valorDistribuido: distribuidoTotal };
  }, [epis, contratoEpis, unidades]);

  // "Valor em Estoque" shows only Matriz remaining stock
  const valorEstoqueAtual = valorEstoqueMatriz;

  const alertasEstoque = epis.filter(e => {
    const estoqueTotal = estoqueConsolidadoPorEpi[e.id] || e.estoque;
    return estoqueTotal <= e.estoque_minimo;
  });

  // Stock breakdown by unit (filiais) and contracts
  const estoqueUnidades = useMemo(() => {
    // Find which unidades have contracts with stock
    const contratoToUnidade = new Map(contratos.map(c => [c.id, c.unidade_id]));
    
    // Group contract stock by unidade
    const porUnidade: Record<string, { nome: string; tipo: string; estoqueGeral: number; valorGeral: number; contratos: Record<string, { nome: string; estoque: number; valor: number }> }> = {};
    
    // Add filial-level EPI stock (epis table)
    const filiais = unidades.filter(u => u.empresa_pai_id);
    filiais.forEach(f => {
      const episFilial = epis.filter(e => e.empresa_id === f.id);
      const estoqueGeral = episFilial.reduce((s, e) => s + e.estoque, 0);
      const valorGeral = episFilial.reduce((s, e) => s + (e.valor || 0) * e.estoque, 0);
      if (estoqueGeral > 0 || contratoEpis.some(ce => {
        const unidadeId = contratoToUnidade.get(ce.contrato_id);
        return unidadeId === f.id && ce.estoque > 0;
      })) {
        porUnidade[f.id] = { nome: f.nome, tipo: f.tipo, estoqueGeral, valorGeral, contratos: {} };
      }
    });

    // Also check matriz-level
    const matrizes = unidades.filter(u => !u.empresa_pai_id);
    matrizes.forEach(m => {
      const episMatriz = epis.filter(e => e.empresa_id === m.id);
      const estoqueGeral = episMatriz.reduce((s, e) => s + e.estoque, 0);
      const valorGeral = episMatriz.reduce((s, e) => s + (e.valor || 0) * e.estoque, 0);
      // Check if any contracts belong to this entity
      const hasContratoStock = contratoEpis.some(ce => {
        const unidadeId = contratoToUnidade.get(ce.contrato_id);
        return unidadeId === m.id && ce.estoque > 0;
      });
      if (estoqueGeral > 0 || hasContratoStock) {
        porUnidade[m.id] = { nome: m.nome, tipo: m.tipo, estoqueGeral, valorGeral, contratos: {} };
      }
    });

    // Add contract-level stock
    contratoEpis.forEach(ce => {
      if (ce.estoque <= 0) return;
      const contrato = contratos.find(c => c.id === ce.contrato_id);
      if (!contrato) return;
      const unidadeId = contrato.unidade_id;
      if (!porUnidade[unidadeId]) {
        const uni = unidades.find(u => u.id === unidadeId);
        porUnidade[unidadeId] = { nome: uni?.nome || "Sem unidade", tipo: uni?.tipo || "filial", estoqueGeral: 0, valorGeral: 0, contratos: {} };
      }
      const epi = epis.find(e => e.id === ce.epi_id);
      const valorItem = (epi?.valor || 0) * ce.estoque;
      if (!porUnidade[unidadeId].contratos[contrato.id]) {
        porUnidade[unidadeId].contratos[contrato.id] = { nome: contrato.nome, estoque: 0, valor: 0 };
      }
      porUnidade[unidadeId].contratos[contrato.id].estoque += ce.estoque;
      porUnidade[unidadeId].contratos[contrato.id].valor += valorItem;
    });

    return Object.entries(porUnidade)
      .map(([id, data]) => ({
        id,
        ...data,
        estoqueTotal: data.estoqueGeral + Object.values(data.contratos).reduce((s, c) => s + c.estoque, 0),
        valorTotal: data.valorGeral + Object.values(data.contratos).reduce((s, c) => s + c.valor, 0),
      }))
      .filter(u => u.estoqueTotal > 0)
      .sort((a, b) => b.valorTotal - a.valorTotal);
  }, [epis, contratoEpis, contratos, unidades]);

  const custoMensalData = useMemo(() => {
    const mesesSaida: Record<string, number> = {};
    const epiIdsInContracts = new Set(contratoEpis.map(ce => ce.epi_id));
    const saidaTypes = new Set(["entrega", "troca", "substituicao", "perda", "dano", "saida"]);

    // 1) Contract-based exits: "entrada" into contracts = exits from matriz
    movimentacoes.filter(m => m.tipo === "entrada").forEach(m => {
      const epi = epis.find(e => e.id === m.epi_id);
      const valor = (Number(epi?.valor) || 0) * m.quantidade;
      const mes = m.created_at?.substring(0, 7);
      if (mes && valor > 0) {
        mesesSaida[mes] = (mesesSaida[mes] || 0) + valor;
      }
    });

    // 2) Direct deliveries for EPIs NOT managed through contracts
    saidas.filter(e => saidaTypes.has(e.tipo) && !epiIdsInContracts.has(e.epi_id)).forEach(e => {
      const epi = epis.find(ep => ep.id === e.epi_id);
      const valor = (Number(epi?.valor) || 0) * e.quantidade;
      const mes = e.data?.substring(0, 7);
      if (mes && valor > 0) {
        mesesSaida[mes] = (mesesSaida[mes] || 0) + valor;
      }
    });

    // 3) General stock exits (saida, perda, dano) not captured by entregas
    movimentacoes.filter(m => ["saida", "perda", "dano"].includes(m.tipo)).forEach(m => {
      const epi = epis.find(e => e.id === m.epi_id);
      const valor = (Number(epi?.valor) || 0) * m.quantidade;
      const mes = m.created_at?.substring(0, 7);
      if (mes && valor > 0) {
        mesesSaida[mes] = (mesesSaida[mes] || 0) + valor;
      }
    });

    const meses = Object.keys(mesesSaida).sort().slice(-6);
    return meses.map(mes => ({
      mes: mes.split("-").reverse().join("/"),
      saida: Number(mesesSaida[mes].toFixed(2)),
      estoque: Number(valorEstoqueAtual.toFixed(2)),
    }));
  }, [saidas, epis, valorEstoqueAtual, movimentacoes, contratoEpis]);

  // Pareto de Consumo (baseado em entregas reais + saídas genéricas)
  const { consumoChartData, totalConsumoValor } = useMemo(() => {
    const epiMap = new Map(epis.map(e => [e.id, e]));
    // Aggregate consumption by EPI from entregas (only outgoing types)
    const consumoPorEpi: Record<string, { nome: string; qtd: number; valor: number }> = {};
    
    const addConsumo = (epi_id: string, quantidade: number) => {
      const epi = epiMap.get(epi_id);
      if (!epi) return;
      const custoUnit = Number(epi.valor) || 0;
      if (!consumoPorEpi[epi_id]) {
        const label = epi.tamanho ? `${epi.nome} (${epi.tamanho})` : epi.nome;
        consumoPorEpi[epi_id] = {
          nome: label.length > 30 ? label.substring(0, 27) + "..." : label,
          qtd: 0,
          valor: 0,
        };
      }
      consumoPorEpi[epi_id].qtd += quantidade;
      consumoPorEpi[epi_id].valor += custoUnit * quantidade;
    };

    entregas
      .filter(ent => ["entrega", "substituicao", "troca"].includes(ent.tipo))
      .forEach(ent => addConsumo(ent.epi_id, ent.quantidade));

    movimentacoes
      .filter(m => ["saida", "perda", "dano"].includes(m.tipo))
      .forEach(m => addConsumo(m.epi_id, m.quantidade));

    const items = Object.values(consumoPorEpi)
      .filter(i => i.valor > 0)
      .map(i => ({ ...i, valor: Number(i.valor.toFixed(2)) }))
      .sort((a, b) => b.valor - a.valor);

    const totalValor = items.reduce((s, d) => s + d.valor, 0);
    let acumulado = 0;
    const data = items.map(item => {
      acumulado += item.valor;
      const percentualIndividual = totalValor > 0 ? Number(((item.valor / totalValor) * 100).toFixed(1)) : 0;
      const percentualAcumulado = totalValor > 0 ? Number(((acumulado / totalValor) * 100).toFixed(1)) : 0;
      return { ...item, percentualIndividual, percentualAcumulado };
    });
    return { consumoChartData: data, totalConsumoValor: totalValor };
  }, [epis, entregas]);

  const CHART_COLORS = [
    "hsl(24, 95%, 53%)",
    "hsl(199, 89%, 48%)",
    "hsl(142, 71%, 45%)",
    "hsl(262, 83%, 58%)",
    "hsl(346, 77%, 50%)",
    "hsl(47, 95%, 53%)",
    "hsl(173, 80%, 40%)",
    "hsl(25, 95%, 53%)",
  ];

  // Per-unit monthly entry/exit chart data, broken down by contract
  const perUnitChartData = useMemo(() => {
    if (movimentacoes.length === 0 || contratos.length === 0) return new Map<string, { nome: string; contratoNomes: string[]; maiorEntrada: string; maiorSaida: string; data: Record<string, any>[] }>();

    const contratoToUnidade = new Map(contratos.map(c => [c.id, c.unidade_id]));
    const contratoMap = new Map(contratos.map(c => [c.id, c.nome]));
    const unidadeMap = new Map(unidades.map(u => [u.id, u.nome]));

    // Group by unidade > mes > contrato > tipo
    const saidaTypes = new Set(["entrega", "troca", "substituicao", "perda", "dano", "saida"]);
    const porUnidade: Record<string, Record<string, Record<string, { entrada: number; saida: number }>>> = {};
    movimentacoes.forEach(m => {
      const unidadeId = contratoToUnidade.get(m.contrato_id);
      if (!unidadeId) return;
      const mes = m.created_at?.substring(0, 7);
      if (!mes) return;
      const contratoNome = contratoMap.get(m.contrato_id) || "Sem contrato";
      if (!porUnidade[unidadeId]) porUnidade[unidadeId] = {};
      if (!porUnidade[unidadeId][mes]) porUnidade[unidadeId][mes] = {};
      if (!porUnidade[unidadeId][mes][contratoNome]) porUnidade[unidadeId][mes][contratoNome] = { entrada: 0, saida: 0 };
      const epi = epis.find(e => e.id === m.epi_id);
      const valor = (epi?.valor || 0) * m.quantidade;
      if (m.tipo === "entrada") porUnidade[unidadeId][mes][contratoNome].entrada += valor;
      else if (saidaTypes.has(m.tipo)) porUnidade[unidadeId][mes][contratoNome].saida += valor;
    });

    const result = new Map<string, { nome: string; contratoNomes: string[]; maiorEntrada: string; maiorSaida: string; data: Record<string, any>[] }>();
    Object.entries(porUnidade).forEach(([uid, meses]) => {
      const mesesSorted = Object.keys(meses).sort().slice(-12);
      if (mesesSorted.length === 0) return;
      // Collect all contract names for this unit
      const allContratos = new Set<string>();
      Object.values(meses).forEach(mesData => Object.keys(mesData).forEach(c => allContratos.add(c)));
      const contratoNomes = Array.from(allContratos).sort();

      // Calculate totals per contract for ranking
      const totalEntradaPorContrato: Record<string, number> = {};
      const totalSaidaPorContrato: Record<string, number> = {};
      Object.values(meses).forEach(mesData => {
        Object.entries(mesData).forEach(([c, vals]) => {
          totalEntradaPorContrato[c] = (totalEntradaPorContrato[c] || 0) + vals.entrada;
          totalSaidaPorContrato[c] = (totalSaidaPorContrato[c] || 0) + vals.saida;
        });
      });

      const maiorEntrada = contratoNomes.reduce((best, c) => (totalEntradaPorContrato[c] || 0) > (totalEntradaPorContrato[best] || 0) ? c : best, contratoNomes[0]);
      const maiorSaida = contratoNomes.reduce((best, c) => (totalSaidaPorContrato[c] || 0) > (totalSaidaPorContrato[best] || 0) ? c : best, contratoNomes[0]);

      const data = mesesSorted.map(mes => {
        const row: Record<string, any> = { mes: mes.split("-").reverse().join("/") };
        contratoNomes.forEach(c => {
          row[`${c} (Entrada)`] = Number((meses[mes]?.[c]?.entrada || 0).toFixed(2));
          row[`${c} (Saída)`] = Number((meses[mes]?.[c]?.saida || 0).toFixed(2));
        });
        return row;
      });

      result.set(uid, { nome: unidadeMap.get(uid) || "Unidade", contratoNomes, maiorEntrada, maiorSaida, data });
    });
    return result;
  }, [movimentacoes, contratos, unidades, epis]);

  const CHART_COLORS_ENTRADA = ["hsl(142, 71%, 45%)", "hsl(142, 71%, 60%)", "hsl(142, 71%, 35%)", "hsl(173, 80%, 40%)"];
  const CHART_COLORS_SAIDA = ["hsl(0, 72%, 51%)", "hsl(24, 95%, 53%)", "hsl(346, 77%, 50%)", "hsl(0, 72%, 65%)"];

  const { mediaMensalEPI, mesesOrdenados } = useMemo(() => {
    if (saidas.length === 0) return { mediaMensalEPI: [], mesesOrdenados: [] as string[] };

    const mesesSet = new Set<string>();
    const consumoPorEpi: Record<string, Record<string, number>> = {};

    saidas.forEach(e => {
      const mes = e.data?.substring(0, 7);
      if (!mes) return;
      mesesSet.add(mes);
      if (!consumoPorEpi[e.epi_id]) consumoPorEpi[e.epi_id] = {};
      consumoPorEpi[e.epi_id][mes] = (consumoPorEpi[e.epi_id][mes] || 0) + e.quantidade;
    });

    const mesesOrdenados = Array.from(mesesSet).sort().slice(-12);
    const totalMeses = mesesOrdenados.length || 1;

    const items = epis
      .map(epi => {
        const mesesEpi = consumoPorEpi[epi.id] || {};
        const totalEntregue = Object.values(mesesEpi).reduce((s, v) => s + v, 0);
        const media = totalEntregue / totalMeses;
        const estoqueTotal = estoqueConsolidadoPorEpi[epi.id] || epi.estoque;
        const mesesEstoque = media > 0 ? estoqueTotal / media : null;
        const diasEstoque = mesesEstoque !== null ? mesesEstoque * 30 : null;

        return {
          id: epi.id,
          nome: epi.tamanho ? `${epi.nome} (${epi.tamanho})` : epi.nome,
          totalEntregue,
          media: Number(media.toFixed(1)),
          estoqueAtual: estoqueTotal,
          diasEstoque: diasEstoque !== null ? Math.round(diasEstoque) : null,
          porMes: mesesEpi,
        };
      })
      .filter(e => e.totalEntregue > 0)
      .sort((a, b) => b.media - a.media);

    return { mediaMensalEPI: items, mesesOrdenados };
  }, [saidas, epis, estoqueConsolidadoPorEpi]);

  const { valorSaida, totalTransferencias } = useMemo(() => {
    // 1) Contract-based exits: entries into contracts = exits from matriz
    const entradasContratos = movimentacoes.filter(m => m.tipo === "entrada");
    let valorTotal = entradasContratos.reduce((sum, m) => {
      const epi = epis.find(e => e.id === m.epi_id);
      return sum + (epi?.valor || 0) * m.quantidade;
    }, 0);

    // 2) Direct deliveries for EPIs NOT managed through contracts (e.g. G91)
    const epiIdsInContracts = new Set(contratoEpis.map(ce => ce.epi_id));
    const saidaTypes = new Set(["entrega", "troca", "substituicao", "perda", "dano"]);
    let directCount = 0;
    saidas.filter(e => saidaTypes.has(e.tipo) && !epiIdsInContracts.has(e.epi_id)).forEach(e => {
      const epi = epis.find(ep => ep.id === e.epi_id);
      valorTotal += (epi?.valor || 0) * e.quantidade;
      directCount++;
    });

    return { valorSaida: valorTotal, totalTransferencias: entradasContratos.length + directCount };
  }, [movimentacoes, epis, saidas, contratoEpis]);

  // Entregas por responsável (usuário que registrou a entrega)
  const entregasPorResponsavel = useMemo(() => {
    const contagem: Record<string, number> = {};
    entregas.forEach(e => {
      const userId = (e as any).created_by || (e as any).usuario_id || (e as any).responsavel_id;
      const empId = e.empresa_id || empresaId;
      const nome = resolveResponsavelName(userId, empId, profiles, usuariosLiberados);
      contagem[nome] = (contagem[nome] || 0) + (e.quantidade || 1);
    });
    return Object.entries(contagem)
      .map(([nome, quantidade]) => ({ nome: nome.length > 20 ? nome.substring(0, 18) + "..." : nome, quantidade }))
      .sort((a, b) => b.quantidade - a.quantidade);
  }, [entregas, profiles, usuariosLiberados, empresaId]);

  const recentEntregas = entregas.slice(0, 20).map(e => ({
    ...e,
    funcionarioNome: funcionarios.find(f => f.id === e.funcionario_id)?.nome || "—",
    epiNome: epis.find(ep => ep.id === e.epi_id)?.nome || "—",
  }));

  // Compliance score (items in stock / total items)
  const complianceScore = epis.length > 0
    ? Math.round((epis.filter(e => e.estoque > e.estoque_minimo).length / epis.length) * 100)
    : 100;

  const heroStats = [
    {
      label: "EPIs Cadastrados",
      value: epis.length,
      icon: Package,
      gradient: "from-[hsl(24,95%,53%)] to-[hsl(24,95%,40%)]",
      iconBg: "bg-white/20",
      textColor: "text-white",
    },
    {
      label: "Funcionários Ativos",
      value: funcionariosAtivos.length,
      icon: Users,
      gradient: "from-[hsl(199,89%,48%)] to-[hsl(199,89%,35%)]",
      iconBg: "bg-white/20",
      textColor: "text-white",
    },
    {
      label: "Entregas Realizadas",
      value: entregas.length,
      icon: ClipboardList,
      gradient: "from-[hsl(142,71%,45%)] to-[hsl(142,71%,32%)]",
      iconBg: "bg-white/20",
      textColor: "text-white",
    },
    {
      label: "ASOs Emitidos",
      value: asos.length,
      icon: FileBarChart,
      gradient: "from-blue-600 to-blue-800",
      iconBg: "bg-white/20",
      textColor: "text-white",
    },
    {
      label: "Treinamentos",
      value: treinamentos.length,
      icon: ShieldCheck,
      gradient: "from-purple-600 to-purple-800",
      iconBg: "bg-white/20",
      textColor: "text-white",
    },
    {
      label: "Alertas de Estoque",
      value: alertasEstoque.length,
      icon: AlertTriangle,
      gradient: alertasEstoque.length > 0
        ? "from-[hsl(0,72%,51%)] to-[hsl(0,72%,38%)]"
        : "from-[hsl(142,71%,45%)] to-[hsl(142,71%,32%)]",
      iconBg: "bg-white/20",
      textColor: "text-white",
    },
  ];
  const dashboardLoading = episLoading || funcionariosLoading || entregasLoading || asosLoading || treinamentosLoading;
  const dashboardError = episError || funcionariosError || entregasError || asosError || treinamentosError;

  return (
    <motion.div
      className="space-y-6 sm:space-y-8"
      initial="hidden"
      animate="visible"
      variants={staggerContainer}
    >
      {/* Header */}
      <motion.div variants={fadeUp} custom={0} className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <motion.div
              className="w-1.5 h-8 rounded-full bg-primary"
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ duration: 0.4, ease: "easeOut" }}
            />
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Visão Geral
            </h1>
          </div>
          <p className="text-muted-foreground text-sm ml-3.5">
            Resumo de EPIs, entregas e vencimentos.
          </p>
        </div>
        <div className="flex items-center gap-2 ml-3.5 sm:ml-0">
          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold ${
            complianceScore >= 80 ? "bg-[hsl(142,71%,45%)]/10 text-[hsl(142,71%,32%)]" :
            complianceScore >= 50 ? "bg-warning/10 text-warning" :
            "bg-destructive/10 text-destructive"
          }`}>
            <ShieldCheck className="w-3.5 h-3.5" />
            Conformidade: {complianceScore}%
          </div>
        </div>
      </motion.div>

      {dashboardError && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Não foi possível carregar todos os indicadores. Verifique a conexão e atualize a página.
        </div>
      )}

      {/* Hero Stats */}
      <motion.div className="grid gap-3 sm:gap-4 grid-cols-2 lg:grid-cols-3 xl:grid-cols-6" variants={staggerContainer}>
        {heroStats.map((s, i) => (
          <MotionCard
            key={s.label}
            variants={fadeUp}
            custom={i + 1}
            initial="hidden"
            animate="visible"
            className={`bg-gradient-to-br ${s.gradient} border-0 shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-[1.02] group overflow-hidden relative`}
          >
            <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent" />
            <CardContent className="relative flex items-center gap-3 p-4 sm:p-5">
              <div className={`${s.iconBg} p-2.5 sm:p-3 rounded-xl backdrop-blur-sm group-hover:scale-110 transition-transform duration-300`}>
                <s.icon className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-extrabold text-white drop-shadow-sm">{dashboardLoading ? "…" : s.value}</p>
                <p className="text-[10px] sm:text-xs text-white/80 leading-tight font-medium">{s.label}</p>
              </div>
            </CardContent>
          </MotionCard>
        ))}
      </motion.div>

      {/* Financial Overview — Two big cards */}
      <motion.div variants={fadeUp} custom={5} className="grid gap-4 lg:grid-cols-2">
        <Card className="shadow-md border-border/50 hover:shadow-lg transition-shadow">
          <CardContent className="p-5 sm:p-6">
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Boxes className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground font-medium">Valor em Estoque</p>
                  <p className="text-xl sm:text-2xl font-extrabold font-mono tracking-tight">
                    R$ {valorEstoqueAtual.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 text-[hsl(142,71%,45%)] bg-[hsl(142,71%,45%)]/10 px-2 py-1 rounded-full text-xs font-semibold">
                <ArrowUpRight className="w-3 h-3" />
                Ativo
              </div>
            </div>
            <Progress value={Math.min(100, (epis.filter(e => (estoqueConsolidadoPorEpi[e.id] || e.estoque) > 0).length / Math.max(epis.length, 1)) * 100)} className="h-2" />
            <p className="text-[10px] text-muted-foreground mt-1.5">{epis.filter(e => (estoqueConsolidadoPorEpi[e.id] || e.estoque) > 0).length} de {epis.length} EPIs com estoque</p>
          </CardContent>
        </Card>

        <Card className="shadow-md border-border/50 hover:shadow-lg transition-shadow">
          <CardContent className="p-5 sm:p-6">
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-destructive/10">
                  <DollarSign className="w-4 h-4 text-destructive" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground font-medium">Total de Saídas</p>
                  <p className="text-xl sm:text-2xl font-extrabold font-mono tracking-tight">
                    R$ {valorSaida.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 text-destructive bg-destructive/10 px-2 py-1 rounded-full text-xs font-semibold">
                <ArrowDownRight className="w-3 h-3" />
                Saída
              </div>
            </div>
            <Progress value={valorEstoqueAtual > 0 ? Math.min(100, (valorSaida / valorEstoqueAtual) * 100) : 0} className="h-2 [&>div]:bg-destructive" />
            <p className="text-[10px] text-muted-foreground mt-1.5">Valor total distribuído para unidades e contratos</p>
          </CardContent>
        </Card>
      </motion.div>




      {/* Cost Evolution Chart — Area chart */}
      <motion.div variants={fadeUp} custom={6}>
      <Card className="shadow-md border-border/50">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-primary/10">
                <TrendingUp className="w-4 h-4 text-primary" />
              </div>
              <div>
                <CardTitle className="text-base font-bold">Evolução de Custos</CardTitle>
                <p className="text-xs text-muted-foreground">Saída mensal vs Valor em estoque</p>
              </div>
          </div>
        </CardHeader>
        <CardContent>
          {custoMensalData.length === 0 ? (
            <EmptyState icon={DollarSign} title="Sem dados de custo" description="Registre entregas com valor para visualizar a evolução mensal." bare />
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={custoMensalData}>
                <defs>
                  <linearGradient id="gradSaida" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(24, 95%, 53%)" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="hsl(24, 95%, 53%)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradEstoque" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(142, 71%, 45%)" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="hsl(142, 71%, 45%)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="mes" tick={{ fill: 'hsl(220, 10%, 45%)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'hsl(220, 10%, 45%)', fontSize: 11 }} tickFormatter={v => `R$${v}`} />
                <Tooltip
                  formatter={(value: number, name: string) => [
                    `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
                    name === "saida" ? "Saída Mensal" : "Estoque Atual"
                  ]}
                  contentStyle={{ background: 'hsl(0, 0%, 100%)', border: '1px solid hsl(220, 15%, 88%)', borderRadius: '12px', boxShadow: '0 4px 20px rgba(0,0,0,0.08)' }}
                />
                <Legend formatter={(value: string) => value === "saida" ? "Saída Mensal" : "Estoque Atual"} wrapperStyle={{ fontSize: '12px' }} />
                <Area type="monotone" dataKey="saida" stroke="hsl(24, 95%, 53%)" strokeWidth={2.5} fill="url(#gradSaida)" />
                <Area type="monotone" dataKey="estoque" stroke="hsl(142, 71%, 45%)" strokeWidth={2.5} fill="url(#gradEstoque)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
      </motion.div>

      {/* Per-unit entry/exit charts */}
      {perUnitChartData.size > 0 && (
        <motion.div variants={fadeUp} custom={7} className="space-y-4">
          {Array.from(perUnitChartData.entries()).map(([uid, unitData]) => (
            <Card key={uid} className="shadow-md border-border/50">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-[hsl(199,89%,48%)]/10">
                    <Building2 className="w-4 h-4 text-[hsl(199,89%,48%)]" />
                  </div>
                  <div>
                     <CardTitle className="text-base font-bold">Entradas e Saídas — {unitData.nome}</CardTitle>
                     <p className="text-xs text-muted-foreground">
                       Por contrato: {unitData.contratoNomes.join(", ")}
                     </p>
                     <div className="flex flex-wrap gap-3 mt-1.5">
                       <span className="text-[10px] px-2 py-0.5 rounded-full bg-[hsl(142,71%,45%)]/10 text-[hsl(142,71%,45%)] font-semibold">
                         Maior Entrada: {unitData.maiorEntrada}
                       </span>
                       <span className="text-[10px] px-2 py-0.5 rounded-full bg-destructive/10 text-destructive font-semibold">
                         Maior Saída: {unitData.maiorSaida}
                       </span>
                     </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={unitData.data} barGap={2}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="mes" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
                    <YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} tickFormatter={(v: number) => `R$${v}`} />
                    <Tooltip
                      formatter={(value: number, name: string) => [
                        `R$ ${Number(value).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
                        name
                      ]}
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 12, fontSize: 11 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {unitData.contratoNomes.map((c, i) => (
                      <Bar
                        key={`${c}-entrada`}
                        dataKey={`${c} (Entrada)`}
                        stackId="entrada"
                        fill={CHART_COLORS_ENTRADA[i % CHART_COLORS_ENTRADA.length]}
                        radius={i === unitData.contratoNomes.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                        maxBarSize={36}
                      />
                    ))}
                    {unitData.contratoNomes.map((c, i) => (
                      <Bar
                        key={`${c}-saida`}
                        dataKey={`${c} (Saída)`}
                        stackId="saida"
                        fill={CHART_COLORS_SAIDA[i % CHART_COLORS_SAIDA.length]}
                        radius={i === unitData.contratoNomes.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                        maxBarSize={36}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          ))}
        </motion.div>
      )}

      {/* Pareto Chart - Consumo por EPI */}
      <motion.div variants={fadeUp} custom={8}>
      <Card className="shadow-md border-border/50">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-primary/10">
                <TrendingUp className="w-4 h-4 text-primary" />
              </div>
              <div>
                <CardTitle className="text-base font-bold">Análise de Gasto por EPI (Pareto)</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Total consumido: <span className="font-bold font-mono text-foreground">R$ {totalConsumoValor.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
                  <span className="ml-2 text-muted-foreground/70">• Regra 80/20</span>
                </p>
              </div>
          </div>
        </CardHeader>
        <CardContent>
          {consumoChartData.length === 0 ? (
            <EmptyState icon={Package} title="Sem entregas com valor" description="Registre entregas com custo para visualizar a distribuição por EPI." bare />
          ) : (
            <ResponsiveContainer width="100%" height={Math.max(320, consumoChartData.length * 44)}>
              <ComposedChart data={consumoChartData} margin={{ left: isMobile ? 8 : 8, right: 24, top: 20, bottom: 40 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                <XAxis
                  dataKey="nome"
                  tick={{ fill: 'hsl(220, 25%, 10%)', fontSize: isMobile ? 9 : 10 }}
                  interval={0}
                  angle={-45}
                  textAnchor="end"
                  height={140}
                />
                <YAxis
                  yAxisId="valor"
                  orientation="left"
                  tick={{ fill: 'hsl(220, 10%, 45%)', fontSize: 11 }}
                  tickFormatter={v => `R$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                />
                <YAxis
                  yAxisId="percent"
                  orientation="right"
                  domain={[0, 100]}
                  tick={{ fill: 'hsl(24, 95%, 53%)', fontSize: 11 }}
                  tickFormatter={v => `${v}%`}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0]?.payload;
                    return (
                      <div className="bg-background border border-border/50 rounded-xl px-3 py-2 shadow-xl text-xs space-y-1">
                        <p className="font-semibold text-foreground">{d.nome}</p>
                        <p className="text-muted-foreground">
                          Qtd consumida: <span className="font-mono font-bold text-foreground">{d.qtd}</span>
                        </p>
                        <p className="text-muted-foreground">
                          Gasto: <span className="font-mono font-bold text-foreground">R$ {d.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
                        </p>
                        <p className="text-muted-foreground">
                          Individual: <span className="font-mono font-bold text-foreground">{d.percentualIndividual}%</span>
                        </p>
                        <p className="text-muted-foreground">
                          Acumulado: <span className="font-mono font-bold" style={{ color: 'hsl(24, 95%, 53%)' }}>{d.percentualAcumulado}%</span>
                        </p>
                      </div>
                    );
                  }}
                />
                <ReferenceLine
                  yAxisId="percent"
                  y={80}
                  stroke="hsl(0, 72%, 51%)"
                  strokeDasharray="6 3"
                  strokeWidth={2}
                  label={{ value: "80%", position: "right", fill: "hsl(0, 72%, 51%)", fontSize: 12, fontWeight: 700 }}
                />
                <Bar yAxisId="valor" dataKey="valor" radius={[6, 6, 0, 0]} barSize={isMobile ? 20 : 32}>
                  {consumoChartData.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Bar>
                <Line
                  yAxisId="percent"
                  type="monotone"
                  dataKey="percentualAcumulado"
                  stroke="hsl(24, 95%, 53%)"
                  strokeWidth={3}
                  dot={{ r: 5, fill: "hsl(24, 95%, 53%)", stroke: "hsl(0, 0%, 100%)", strokeWidth: 2 }}
                  activeDot={{ r: 7, fill: "hsl(24, 95%, 53%)", stroke: "hsl(0, 0%, 100%)", strokeWidth: 2 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
      </motion.div>

      {/* Mobile: Tabs | Desktop: stacked */}
      <motion.div variants={fadeUp} custom={9}>
      {isMobile ? (
        <Tabs defaultValue="consumo" className="w-full">
          <TabsList className="w-full grid grid-cols-4 h-11">
            <TabsTrigger value="consumo" className="text-xs font-semibold">
              <TrendingUp className="w-3.5 h-3.5 mr-1" /> Consumo
            </TabsTrigger>
            <TabsTrigger value="alertas" className="text-xs font-semibold">
              <AlertTriangle className="w-3.5 h-3.5 mr-1" /> Alertas
              {alertasEstoque.length > 0 && (
                <span className="ml-1 bg-destructive text-destructive-foreground text-[10px] rounded-full px-1.5 animate-pulse">{alertasEstoque.length}</span>
              )}
            </TabsTrigger>
            <TabsTrigger value="entregas" className="text-xs font-semibold">
              <ClipboardList className="w-3.5 h-3.5 mr-1" /> Entregas
            </TabsTrigger>
            <TabsTrigger value="responsaveis" className="text-xs font-semibold">
              <Users className="w-3.5 h-3.5 mr-1" /> Resp.
            </TabsTrigger>
          </TabsList>

          <TabsContent value="consumo">
            <Card className="shadow-md border-border/50">
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-primary/10">
                    <TrendingUp className="w-3.5 h-3.5 text-primary" />
                  </div>
                  <div>
                    <CardTitle className="text-sm font-bold">Média Mensal de Consumo</CardTitle>
                    <p className="text-[10px] text-muted-foreground">Planejamento de compras</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {mediaMensalEPI.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">Nenhuma entrega registrada</p>
                ) : (
                  <div className="space-y-2 p-3">
                    {mediaMensalEPI.map(e => (
                      <div key={e.id} className="rounded-xl border border-border/60 p-3 space-y-2 hover:bg-muted/30 transition-colors">
                        <div className="flex justify-between items-start">
                          <span className="font-semibold text-sm leading-tight">{e.nome}</span>
                          {e.diasEstoque !== null && (
                            <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded-full ${
                              e.diasEstoque <= 30 ? "bg-destructive/10 text-destructive animate-pulse" :
                              e.diasEstoque <= 90 ? "bg-warning/10 text-warning" :
                              "bg-[hsl(142,71%,45%)]/10 text-[hsl(142,71%,32%)]"
                            }`}>
                              {e.diasEstoque}d
                            </span>
                          )}
                        </div>
                        <div className="flex gap-4 text-xs text-muted-foreground">
                          <span>Média: <strong className="text-foreground">{e.media}/mês</strong></span>
                          <span>Estoque: <strong className="text-foreground">{e.estoqueAtual}</strong></span>
                          <span>Total: <strong className="text-foreground">{e.totalEntregue}</strong></span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="alertas">
            <Card className={`shadow-md border-border/50 ${alertasEstoque.length > 0 ? "border-destructive/30" : ""}`}>
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2">
                  <div className={`p-1.5 rounded-lg ${alertasEstoque.length > 0 ? "bg-destructive/10" : "bg-[hsl(142,71%,45%)]/10"}`}>
                    <AlertTriangle className={`w-3.5 h-3.5 ${alertasEstoque.length > 0 ? "text-destructive" : "text-[hsl(142,71%,45%)]"}`} />
                  </div>
                  <CardTitle className="text-sm font-bold">Alertas de Estoque</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {alertasEstoque.length === 0 ? (
                  <div className="flex flex-col items-center py-6 gap-2">
                    <ShieldCheck className="w-10 h-10 text-[hsl(142,71%,45%)]" />
                    <p className="text-sm font-medium text-[hsl(142,71%,32%)]">Todos os estoques estão OK!</p>
                  </div>
                ) : alertasEstoque.map(a => (
                  <div key={a.id} className="flex justify-between items-center text-sm p-3 rounded-xl bg-destructive/5 border border-destructive/10">
                    <span><span className="font-semibold">{a.nome}</span> — estoque crítico</span>
                    <span className="text-destructive font-mono text-xs font-bold bg-destructive/10 px-2 py-0.5 rounded-full">{a.estoque} un.</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="entregas">
            <Card className="shadow-md border-border/50">
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-[hsl(199,89%,48%)]/10">
                    <ClipboardList className="w-3.5 h-3.5 text-[hsl(199,89%,48%)]" />
                  </div>
                  <CardTitle className="text-sm font-bold">Últimas Entregas</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {recentEntregas.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">Nenhuma entrega registrada</p>
                ) : (
                  <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                    {recentEntregas.map(e => (
                      <div key={e.id} className="rounded-xl bg-muted/40 p-3 space-y-0.5 hover:bg-muted/60 transition-colors">
                        <div className="flex justify-between items-center">
                          <span className="font-semibold text-sm">{e.funcionarioNome}</span>
                          <span className="text-[10px] text-muted-foreground font-mono bg-muted px-2 py-0.5 rounded-full">{e.data}</span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">{e.epiNome} ({e.quantidade}x)</p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="responsaveis">
            <Card className="shadow-md border-border/50">
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-primary/10">
                    <Users className="w-3.5 h-3.5 text-primary" />
                  </div>
                  <CardTitle className="text-sm font-bold">Entregas por Responsável</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {entregasPorResponsavel.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">Nenhuma entrega registrada</p>
                ) : (
                  <div className="space-y-2">
                    {entregasPorResponsavel.map((r, idx) => (
                      <div key={r.nome} className="flex items-center justify-between text-sm p-3 rounded-xl bg-muted/40 hover:bg-muted/60 transition-colors">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0 ${idx < 3 ? "bg-primary" : "bg-primary/50"}`}>
                            {idx + 1}
                          </span>
                          <span className="font-semibold truncate">{r.nome}</span>
                        </div>
                        <span className="font-mono text-xs font-bold bg-primary/10 text-primary px-2 py-0.5 rounded-full shrink-0">{r.quantidade} un.</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        <>
          <Card className="shadow-md border-border/50">
              <CardHeader className="pb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-lg bg-primary/10">
                      <TrendingUp className="w-4 h-4 text-primary" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-bold">Média Mensal de Consumo por EPI</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        Base para planejamento de compras
                      </p>
                    </div>
                  </div>
              </CardHeader>
            <CardContent className="p-0">
              {mediaMensalEPI.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">Nenhuma entrega registrada para calcular média</p>
              ) : (
                <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                  <Table>
                    <TableHeader className="sticky top-0 z-20 bg-card">
                      <TableRow>
                        <TableHead className="sticky left-0 bg-card z-30 font-bold">EPI</TableHead>
                        {mesesOrdenados.map(m => (
                          <TableHead key={m} className="text-center whitespace-nowrap">
                            {m.split("-").reverse().join("/")}
                          </TableHead>
                        ))}
                        <TableHead className="text-right font-bold">Média/Mês</TableHead>
                        <TableHead className="text-right font-bold">Estoque</TableHead>
                        <TableHead className="text-right font-bold">Duração</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {mediaMensalEPI.map(e => (
                        <TableRow key={e.id} className="hover:bg-muted/30">
                          <TableCell className="font-semibold sticky left-0 bg-card z-10 max-w-[180px] truncate">{e.nome}</TableCell>
                          {mesesOrdenados.map(m => (
                            <TableCell key={m} className="text-center font-mono text-sm">
                              {e.porMes[m] || <span className="text-muted-foreground/40">0</span>}
                            </TableCell>
                          ))}
                          <TableCell className="text-right font-mono text-sm font-bold text-primary">{e.media}</TableCell>
                          <TableCell className="text-right font-mono text-sm">{e.estoqueAtual}</TableCell>
                          <TableCell className="text-right">
                            {e.diasEstoque !== null ? (
                              <span className={`font-mono text-sm font-bold px-2 py-0.5 rounded-full ${
                                e.diasEstoque <= 30 ? "bg-destructive/10 text-destructive" :
                                e.diasEstoque <= 90 ? "bg-warning/10 text-warning" :
                                "bg-[hsl(142,71%,45%)]/10 text-[hsl(142,71%,32%)]"
                              }`}>
                                {e.diasEstoque}d
                              </span>
                            ) : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="shadow-md border-border/50">
              <CardHeader className="pb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-lg bg-muted">
                      <AlertTriangle className="w-4 h-4 text-muted-foreground" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-bold">Alertas, Entregas e Responsáveis</CardTitle>
                      <p className="text-xs text-muted-foreground">Detalhamento operacional</p>
                    </div>
                  </div>
              </CardHeader>
            <CardContent>
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Alerts */}
            {(() => {
               const alertItems = alertasEstoque.map(a => ({ ...a, estoque: estoqueConsolidadoPorEpi[a.id] || a.estoque }));
               const semEstoque = alertItems.filter(a => a.estoque === 0);
               const baixoEstoque = alertItems.filter(a => a.estoque > 0);
              return (
                <Card className={`shadow-md border-border/50 ${alertasEstoque.length > 0 ? "border-destructive/30" : ""}`}>
                  <CardHeader className="pb-3">
                    <div className="flex items-center gap-2">
                      <div className={`p-2 rounded-lg ${alertasEstoque.length > 0 ? "bg-destructive/10" : "bg-[hsl(142,71%,45%)]/10"}`}>
                        <AlertTriangle className={`w-4 h-4 ${alertasEstoque.length > 0 ? "text-destructive" : "text-[hsl(142,71%,45%)]"}`} />
                      </div>
                      <CardTitle className="text-base font-bold">Alertas de Estoque</CardTitle>
                      {alertasEstoque.length > 0 && (
                        <span className="ml-auto bg-destructive text-destructive-foreground text-xs font-bold rounded-full px-2 py-0.5 animate-pulse">
                          {alertasEstoque.length}
                        </span>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    {alertasEstoque.length === 0 ? (
                      <div className="flex flex-col items-center py-6 gap-2">
                        <ShieldCheck className="w-12 h-12 text-[hsl(142,71%,45%)]" />
                        <p className="text-sm font-medium text-[hsl(142,71%,32%)]">Todos os estoques dentro do limite!</p>
                      </div>
                    ) : (
                      <div className="space-y-3 max-h-[400px] overflow-y-auto pr-1">
                        {semEstoque.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 sticky top-0 bg-card py-1 z-10">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-destructive">Sem Estoque</span>
                              <span className="text-[10px] bg-destructive text-destructive-foreground font-bold rounded-full px-1.5 py-0.5">{semEstoque.length}</span>
                              <div className="flex-1 border-t border-destructive/20" />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {semEstoque.map(a => (
                                <div key={a.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-destructive/5 border border-destructive/15 hover:bg-destructive/10 transition-colors">
                                  <span className="font-medium truncate mr-2">{a.nome}</span>
                                  <span className="text-destructive font-mono text-[11px] font-bold bg-destructive/10 px-2 py-0.5 rounded-full shrink-0">0 un.</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {baixoEstoque.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 sticky top-0 bg-card py-1 z-10">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">Estoque Baixo</span>
                              <span className="text-[10px] bg-amber-500 text-white font-bold rounded-full px-1.5 py-0.5">{baixoEstoque.length}</span>
                              <div className="flex-1 border-t border-amber-300/40" />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {baixoEstoque.map(a => (
                                <div key={a.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-800/30 hover:bg-amber-100 dark:hover:bg-amber-950/30 transition-colors">
                                  <span className="font-medium truncate mr-2">{a.nome}</span>
                                  <span className="text-amber-700 dark:text-amber-300 font-mono text-[11px] font-bold bg-amber-100 dark:bg-amber-900/30 px-2 py-0.5 rounded-full shrink-0">{a.estoque} un.</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })()}

            {/* Recent deliveries */}
            <Card className="shadow-md border-border/50">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-[hsl(199,89%,48%)]/10">
                    <ClipboardList className="w-4 h-4 text-[hsl(199,89%,48%)]" />
                  </div>
                  <CardTitle className="text-base font-bold">Últimas Entregas</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {recentEntregas.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">Nenhuma entrega registrada</p>
                ) : (
                  <div className="space-y-2 max-h-[350px] overflow-y-auto pr-1">
                    {recentEntregas.map(e => (
                      <div key={e.id} className="flex justify-between items-center text-sm p-3 rounded-xl bg-muted/40 hover:bg-muted/60 transition-colors">
                        <div className="min-w-0 flex-1 mr-2">
                          <span className="font-semibold">{e.funcionarioNome}</span>
                          <p className="text-xs text-muted-foreground truncate">{e.epiNome} ({e.quantidade}x)</p>
                        </div>
                        <span className="text-[10px] text-muted-foreground font-mono bg-muted px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">{e.data}</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Entregas por Colaborador */}
          <Card className="shadow-md border-border/50 mt-4">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Users className="w-4 h-4 text-primary" />
                </div>
                <CardTitle className="text-base font-bold">Entregas por Responsável</CardTitle>
                {entregasPorResponsavel.length > 0 && (
                  <span className="ml-auto text-xs text-muted-foreground font-medium">{entregasPorResponsavel.reduce((s, r) => s + r.quantidade, 0)} entregas</span>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {entregasPorResponsavel.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">Nenhuma entrega registrada</p>
              ) : (
                <ResponsiveContainer width="100%" height={Math.max(250, entregasPorResponsavel.length * 40)}>
                  <BarChart data={entregasPorResponsavel} layout="vertical" margin={{ left: 10, right: 40, top: 5, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                    <YAxis dataKey="nome" type="category" width={130} tick={{ fontSize: 11, fill: "hsl(var(--foreground))" }} />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                      formatter={(value: number) => [`${value} un.`, "Quantidade"]}
                    />
                    <Bar dataKey="quantidade" radius={[0, 6, 6, 0]} maxBarSize={28}>
                      {entregasPorResponsavel.map((_, idx) => (
                        <Cell key={idx} fill={idx < 3 ? "hsl(var(--primary))" : "hsl(var(--primary) / 0.5)"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
          </CardContent>
          </Card>
        </>
      )}
      </motion.div>

      {/* Previsão de estoque, tempo de uso real e quando se entrega mais. */}
      <motion.div variants={fadeUp} custom={10}>
        <AnaliseEpi epis={epis} entregas={saidas} funcionarios={funcionarios} />
      </motion.div>
    </motion.div>
  );
}
