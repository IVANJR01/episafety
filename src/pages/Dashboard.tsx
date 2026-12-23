import { Package, Users, ClipboardList, AlertTriangle, DollarSign, TrendingUp, FileBarChart, ShieldCheck, ArrowUpRight, ArrowDownRight, Boxes, Building2, MapPin } from "lucide-react";
import { useSupabaseQuery } from "@/hooks/useSupabaseData";
import { supabase } from "@/integrations/supabase/client";
import { cachedQuery, getCachedData } from "@/lib/offlineStorage";
import { motion, useReducedMotion } from "framer-motion";
import { useAuth } from "@/contexts/AuthContext";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, colunaIdentificacao } from "@/components/ui/data-table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { useMemo, useState, useEffect } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell, Legend, AreaChart, Area, ComposedChart, Line, ReferenceLine } from "recharts";
import { useIsMobile } from "@/hooks/use-mobile";
import { EmptyState } from "@/components/ui/empty-state";
import { KpiCard } from "@/components/ui/kpi-card";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveResponsavelName } from "@/lib/userResolver";
import { agruparParetoConsumo } from "@/lib/paretoConsumo";
import AnaliseEpi from "@/components/dashboard/AnaliseEpi";

const cardSurface = "border-border shadow-[var(--shadow-card)]";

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
  const prefersReducedMotion = useReducedMotion();
  const { user, empresaId, empresaScopeIds } = useAuth();
  const [activeTab, setActiveTab] = useState("operacional");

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
    entregas.filter(e => saidaTypes.has(e.tipo) && !epiIdsInContracts.has(e.epi_id)).forEach(e => {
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
  }, [entregas, epis, valorEstoqueAtual, movimentacoes, contratoEpis]);

  // Pareto de Consumo (baseado em entregas reais + saídas genéricas)
  const { consumoChartData, totalConsumoValor, totalEpisConsumo, agrupouOutrosPareto } = useMemo(() => {
    const epiMap = new Map(epis.map(e => [e.id, e]));
    const consumoPorEpi: Record<string, { nome: string; qtd: number; valor: number }> = {};

    const addConsumo = (epi_id: string, quantidade: number) => {
      const epi = epiMap.get(epi_id);
      if (!epi) return;
      const custoUnit = Number(epi.valor) || 0;
      if (!consumoPorEpi[epi_id]) {
        const label = epi.tamanho ? `${epi.nome} (${epi.tamanho})` : epi.nome;
        consumoPorEpi[epi_id] = {
          nome: label.length > 26 ? label.substring(0, 23) + "..." : label,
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

    const limitePareto = isMobile ? 6 : 10;
    const resultado = agruparParetoConsumo(Object.values(consumoPorEpi), limitePareto);
    return {
      consumoChartData: resultado.dados,
      totalConsumoValor: resultado.totalValor,
      totalEpisConsumo: resultado.totalItensOriginais,
      agrupouOutrosPareto: resultado.agrupouOutros,
    };
  }, [epis, entregas, movimentacoes, isMobile]);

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

  const CHART_COLORS_ENTRADA = ["hsl(var(--success))", "hsl(var(--success) / 0.78)", "hsl(var(--success) / 0.58)", "hsl(var(--info))"];
  const CHART_COLORS_SAIDA = ["hsl(var(--destructive))", "hsl(var(--brand))", "hsl(var(--destructive) / 0.72)", "hsl(var(--warning))"];

  const { mediaMensalEPI, mesesOrdenados } = useMemo(() => {
    if (entregas.length === 0) return { mediaMensalEPI: [], mesesOrdenados: [] as string[] };

    const mesesSet = new Set<string>();
    const consumoPorEpi: Record<string, Record<string, number>> = {};

    entregas.forEach(e => {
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
  }, [entregas, epis, estoqueConsolidadoPorEpi]);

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
    entregas.filter(e => saidaTypes.has(e.tipo) && !epiIdsInContracts.has(e.epi_id)).forEach(e => {
      const epi = epis.find(ep => ep.id === e.epi_id);
      valorTotal += (epi?.valor || 0) * e.quantidade;
      directCount++;
    });

    return { valorSaida: valorTotal, totalTransferencias: entradasContratos.length + directCount };
  }, [movimentacoes, epis, entregas, contratoEpis]);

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
    { label: "EPIs Cadastrados", value: epis.length, icon: Package, tone: "neutral" as const },
    { label: "Funcionários Ativos", value: funcionariosAtivos.length, icon: Users, tone: "info" as const },
    { label: "Entregas Realizadas", value: entregas.length, icon: ClipboardList, tone: "neutral" as const },
    { label: "ASOs Emitidos", value: asos.length, icon: FileBarChart, tone: "info" as const },
    { label: "Treinamentos", value: treinamentos.length, icon: ShieldCheck, tone: "neutral" as const },
    {
      label: "Alertas de Estoque",
      value: alertasEstoque.length,
      icon: AlertTriangle,
      tone: (alertasEstoque.length > 0 ? "danger" : "success") as "danger" | "success",
    },
  ];
  const dashboardLoading = episLoading || funcionariosLoading || entregasLoading || asosLoading || treinamentosLoading;
  const dashboardError = episError || funcionariosError || entregasError || asosError || treinamentosError;

  const fadeProps = prefersReducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 6 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.18, ease: "easeOut" as const },
      };

  return (
    <motion.div className="space-y-6" {...fadeProps}>
      {/* Barra compacta: subtítulo + conformidade (o título "Visão Geral" já está no CabecalhoPagina) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Resumo de EPIs, entregas e vencimentos.
        </p>
        <div className="flex items-center gap-2">
          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium tabular-nums ${
            complianceScore >= 80 ? "bg-success/10 text-success" :
            complianceScore >= 50 ? "bg-warning/10 text-warning" :
            "bg-destructive/10 text-destructive"
          }`}>
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Conformidade: {dashboardLoading ? "—" : `${complianceScore}%`}
          </div>
        </div>
      </div>

      {dashboardError && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Não foi possível carregar todos os indicadores. Verifique a conexão e atualize a página.
        </div>
      )}

      {/* Hero Stats */}
      <div className="grid gap-3 sm:gap-4 grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {heroStats.map((s) => (
          <KpiCard
            key={s.label}
            label={s.label}
            value={s.value}
            icon={s.icon}
            tone={s.tone}
            loading={dashboardLoading}
          />
        ))}
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex h-10">
          <TabsTrigger value="operacional" className="text-xs sm:text-sm font-medium gap-1.5">
            <ClipboardList className="w-4 h-4" aria-hidden="true" />
            Resumo Operacional
          </TabsTrigger>
          <TabsTrigger value="custos" className="text-xs sm:text-sm font-medium gap-1.5">
            <TrendingUp className="w-4 h-4" aria-hidden="true" />
            Custos e Consumo
          </TabsTrigger>
        </TabsList>

        <TabsContent value="custos" className="space-y-6 mt-0">
      {/* Financial Overview — Two big cards */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className={cardSurface}>
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-md bg-primary/10 shrink-0">
                  <Boxes className="w-4 h-4 text-primary" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground font-medium">Valor em Estoque</p>
                  {dashboardLoading ? (
                    <Skeleton className="mt-1.5 h-7 w-36" aria-label="Carregando valor em estoque" />
                  ) : (
                    <p className="text-xl sm:text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                      R$ {valorEstoqueAtual.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                    </p>
                  )}
                </div>
              </div>
              <div className="inline-flex items-center gap-1 text-success bg-success/10 px-2.5 py-1 rounded-full text-xs font-medium shrink-0">
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                Ativo
              </div>
            </div>
            <Progress value={Math.min(100, (epis.filter(e => (estoqueConsolidadoPorEpi[e.id] || e.estoque) > 0).length / Math.max(epis.length, 1)) * 100)} className="h-2" />
            <p className="text-xs text-muted-foreground mt-2 tabular-nums">
              {epis.filter(e => (estoqueConsolidadoPorEpi[e.id] || e.estoque) > 0).length} de {epis.length} EPIs com estoque
            </p>
          </CardContent>
        </Card>

        <Card className={cardSurface}>
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-md bg-destructive/10 shrink-0">
                  <DollarSign className="w-4 h-4 text-destructive" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground font-medium">Total de Saídas</p>
                  {dashboardLoading ? (
                    <Skeleton className="mt-1.5 h-7 w-36" aria-label="Carregando total de saídas" />
                  ) : (
                    <p className="text-xl sm:text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                      R$ {valorSaida.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                    </p>
                  )}
                </div>
              </div>
              <div className="inline-flex items-center gap-1 text-destructive bg-destructive/10 px-2.5 py-1 rounded-full text-xs font-medium shrink-0">
                <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                Saída
              </div>
            </div>
            <Progress value={valorEstoqueAtual > 0 ? Math.min(100, (valorSaida / valorEstoqueAtual) * 100) : 0} className="h-2 [&>div]:bg-destructive" />
            <p className="text-xs text-muted-foreground mt-2">Valor total distribuído para unidades e contratos</p>
          </CardContent>
        </Card>
      </div>

      {/* Cost Evolution Chart — Area chart */}
      <Card className={cardSurface}>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-md bg-primary/10">
                <TrendingUp className="w-4 h-4 text-primary" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold">Evolução de Custos</CardTitle>
                <p className="text-xs text-muted-foreground">Saída mensal vs Valor em estoque</p>
              </div>
          </div>
        </CardHeader>
        <CardContent>
          {dashboardLoading ? (
            <Skeleton className="h-[300px] w-full rounded-md" aria-label="Carregando gráfico de evolução de custos" />
          ) : custoMensalData.length === 0 ? (
            <EmptyState icon={DollarSign} title="Sem dados de custo" description="Registre entregas com valor para visualizar a evolução mensal." bare />
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={custoMensalData}>
                <defs>
                  <linearGradient id="gradSaida" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--brand))" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="hsl(var(--brand))" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradEstoque" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--success))" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="hsl(var(--success))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="mes" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} />
                <YAxis tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} tickFormatter={v => `R$${v}`} />
                <Tooltip
                  formatter={(value: number, name: string) => [
                    `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
                    name === "saida" ? "Saída Mensal" : "Estoque Atual"
                  ]}
                  contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px', boxShadow: 'var(--shadow-card)', fontSize: '12px' }}
                />
                <Legend formatter={(value: string) => value === "saida" ? "Saída Mensal" : "Estoque Atual"} wrapperStyle={{ fontSize: '12px' }} />
                <Area type="monotone" dataKey="saida" stroke="hsl(var(--brand))" strokeWidth={2} fill="url(#gradSaida)" />
                <Area type="monotone" dataKey="estoque" stroke="hsl(var(--success))" strokeWidth={2} fill="url(#gradEstoque)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Per-unit entry/exit charts */}
      {perUnitChartData.size > 0 && (
        <div className="space-y-4">
          {Array.from(perUnitChartData.entries()).map(([uid, unitData]) => (
            <Card key={uid} className={cardSurface}>
              <CardHeader className="pb-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-2 rounded-md bg-info/10 shrink-0">
                    <Building2 className="w-4 h-4 text-info" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                     <CardTitle className="text-base font-semibold">Entradas e Saídas — {unitData.nome}</CardTitle>
                     <p className="text-xs text-muted-foreground">
                       Por contrato: {unitData.contratoNomes.join(", ")}
                     </p>
                     <div className="flex flex-wrap gap-2 mt-2">
                       <span className="text-xs px-2.5 py-0.5 rounded-full bg-success/10 text-success font-medium">
                         Maior Entrada: {unitData.maiorEntrada}
                       </span>
                       <span className="text-xs px-2.5 py-0.5 rounded-full bg-destructive/10 text-destructive font-medium">
                         Maior Saída: {unitData.maiorSaida}
                       </span>
                     </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={unitData.data} barGap={2}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="mes" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
                    <YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} tickFormatter={(v: number) => `R$${v}`} />
                    <Tooltip
                      formatter={(value: number, name: string) => [
                        `R$ ${Number(value).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
                        name
                      ]}
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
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
        </div>
      )}

      {/* Pareto Chart - Consumo por EPI */}
      <Card className={cardSurface}>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-md bg-primary/10">
                <TrendingUp className="w-4 h-4 text-primary" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold">Análise de Gasto por EPI (Pareto)</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Total consumido: <span className="font-semibold tabular-nums text-foreground">R$ {totalConsumoValor.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
                  <span className="ml-2 text-muted-foreground">• Regra 80/20</span>
                  {agrupouOutrosPareto && (
                    <span className="ml-2 text-muted-foreground">
                      • Top {isMobile ? 6 : 10} de {totalEpisConsumo} EPIs + Outros
                    </span>
                  )}
                </p>
              </div>
          </div>
        </CardHeader>
        <CardContent>
          {dashboardLoading ? (
            <Skeleton className="h-[340px] w-full rounded-md" aria-label="Carregando gráfico de Pareto" />
          ) : consumoChartData.length === 0 ? (
            <EmptyState icon={Package} title="Sem entregas com valor" description="Registre entregas com custo para visualizar a distribuição por EPI." bare />
          ) : (
            <ResponsiveContainer width="100%" height={isMobile ? 320 : 360}>
              <ComposedChart data={consumoChartData} margin={{ left: isMobile ? 0 : 8, right: isMobile ? 12 : 24, top: 16, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis
                  dataKey="nome"
                  tick={{ fill: 'hsl(var(--foreground))', fontSize: isMobile ? 10 : 11 }}
                  interval={0}
                  angle={-35}
                  textAnchor="end"
                  height={isMobile ? 88 : 96}
                />
                <YAxis
                  yAxisId="valor"
                  orientation="left"
                  tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                  tickFormatter={v => `R$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                />
                <YAxis
                  yAxisId="percent"
                  orientation="right"
                  domain={[0, 100]}
                  tick={{ fill: 'hsl(var(--brand))', fontSize: 11 }}
                  tickFormatter={v => `${v}%`}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0]?.payload;
                    return (
                      <div className="bg-card border border-border rounded-lg px-3 py-2 shadow-sm text-xs space-y-1">
                        <p className="font-semibold text-foreground">{d.nome}</p>
                        <p className="text-muted-foreground">
                          Qtd consumida: <span className="tabular-nums font-semibold text-foreground">{d.qtd}</span>
                        </p>
                        <p className="text-muted-foreground">
                          Gasto: <span className="tabular-nums font-semibold text-foreground">R$ {d.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
                        </p>
                        <p className="text-muted-foreground">
                          Individual: <span className="tabular-nums font-semibold text-foreground">{d.percentualIndividual}%</span>
                        </p>
                        <p className="text-muted-foreground">
                          Acumulado: <span className="tabular-nums font-semibold text-brand">{d.percentualAcumulado}%</span>
                        </p>
                      </div>
                    );
                  }}
                />
                <ReferenceLine
                  yAxisId="percent"
                  y={80}
                  stroke="hsl(var(--destructive))"
                  strokeDasharray="6 3"
                  strokeWidth={1.5}
                  label={{ value: "80%", position: "right", fill: "hsl(var(--destructive))", fontSize: 11, fontWeight: 600 }}
                />
                <Bar yAxisId="valor" dataKey="valor" radius={[4, 4, 0, 0]} barSize={isMobile ? 20 : 32}>
                  {consumoChartData.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={index < 3 ? "hsl(var(--primary))" : "hsl(var(--primary) / 0.55)"} />
                  ))}
                </Bar>
                <Line
                  yAxisId="percent"
                  type="monotone"
                  dataKey="percentualAcumulado"
                  stroke="hsl(var(--brand))"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "hsl(var(--brand))", stroke: "hsl(var(--card))", strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: "hsl(var(--brand))", stroke: "hsl(var(--card))", strokeWidth: 2 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Média Mensal de Consumo (desktop: tabela preservada; mobile: cards) */}
      <Card className={cardSurface}>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-md bg-primary/10">
              <TrendingUp className="w-4 h-4 text-primary" aria-hidden="true" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold">Média Mensal de Consumo por EPI</CardTitle>
              <p className="text-xs text-muted-foreground">Base para planejamento de compras</p>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {mediaMensalEPI.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={TrendingUp} title="Sem histórico de consumo" description="Nenhuma entrega registrada para calcular a média mensal." bare />
            </div>
          ) : isMobile ? (
            <div className="space-y-2 p-3">
              {mediaMensalEPI.map(e => (
                <div key={e.id} className="rounded-lg border border-border p-3 space-y-2 hover:bg-muted/30 transition-colors">
                  <div className="flex justify-between items-start gap-2">
                    <span className="font-semibold text-sm leading-tight">{e.nome}</span>
                    {e.diasEstoque !== null && (
                      <span className={`text-xs font-mono font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                        e.diasEstoque <= 30 ? "bg-destructive/10 text-destructive" :
                        e.diasEstoque <= 90 ? "bg-warning/10 text-warning" :
                        "bg-success/10 text-success"
                      }`}>
                        {e.diasEstoque}d
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
                    <span>Média: <strong className="text-foreground">{e.media}/mês</strong></span>
                    <span>Estoque: <strong className="text-foreground">{e.estoqueAtual}</strong></span>
                    <span>Total: <strong className="text-foreground">{e.totalEntregue}</strong></span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 pt-0">
              <DataTable maxHeightClass="max-h-[420px]">
                <Table>
                  <TableHeader className="sticky top-0 z-20 bg-card">
                    <TableRow>
                      <TableHead className={`${colunaIdentificacao} z-30 font-semibold min-w-[180px]`}>EPI</TableHead>
                      {mesesOrdenados.map(m => (
                        <TableHead key={m} className="text-center whitespace-nowrap tabular-nums">
                          {m.split("-").reverse().join("/")}
                        </TableHead>
                      ))}
                      <TableHead className="text-right font-semibold whitespace-nowrap">Média/Mês</TableHead>
                      <TableHead className="text-right font-semibold whitespace-nowrap">Estoque</TableHead>
                      <TableHead className="text-right font-semibold whitespace-nowrap">Duração</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mediaMensalEPI.map(e => (
                      <TableRow key={e.id} className="hover:bg-muted/30">
                        <TableCell
                          className={`${colunaIdentificacao} font-medium max-w-[200px] truncate`}
                          title={e.nome}
                        >
                          {e.nome}
                        </TableCell>
                        {mesesOrdenados.map(m => (
                          <TableCell key={m} className="text-center tabular-nums text-sm">
                            {e.porMes[m] || <span className="text-muted-foreground/40">0</span>}
                          </TableCell>
                        ))}
                        <TableCell className="text-right tabular-nums text-sm font-semibold text-primary">{e.media}</TableCell>
                        <TableCell className="text-right tabular-nums text-sm">{e.estoqueAtual}</TableCell>
                        <TableCell className="text-right">
                          {e.diasEstoque !== null ? (
                            <span className={`tabular-nums text-xs font-semibold px-2 py-0.5 rounded-full ${
                              e.diasEstoque <= 30 ? "bg-destructive/10 text-destructive" :
                              e.diasEstoque <= 90 ? "bg-warning/10 text-warning" :
                              "bg-success/10 text-success"
                            }`}>
                              {e.diasEstoque}d
                            </span>
                          ) : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </DataTable>
            </div>
          )}
        </CardContent>
      </Card>
        </TabsContent>

        <TabsContent value="operacional" className="space-y-6 mt-0">
      {/* Alertas, Últimas Entregas e Entregas por Responsável — sem Card aninhado */}
      {isMobile ? (
        <Tabs defaultValue="alertas" className="w-full">
          <TabsList className="w-full grid grid-cols-3 h-10">
            <TabsTrigger value="alertas" className="text-xs font-medium">
              <AlertTriangle className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Alertas
              {alertasEstoque.length > 0 && (
                <span className="ml-1 bg-destructive text-destructive-foreground text-xs rounded-full px-1.5 tabular-nums">{alertasEstoque.length}</span>
              )}
            </TabsTrigger>
            <TabsTrigger value="entregas" className="text-xs font-medium">
              <ClipboardList className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Entregas
            </TabsTrigger>
            <TabsTrigger value="responsaveis" className="text-xs font-medium">
              <Users className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Resp.
            </TabsTrigger>
          </TabsList>

          <TabsContent value="alertas">
            <Card className={`${cardSurface} ${alertasEstoque.length > 0 ? "border-destructive/30" : ""}`}>
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2">
                  <div className={`p-1.5 rounded-md ${alertasEstoque.length > 0 ? "bg-destructive/10" : "bg-success/10"}`}>
                    <AlertTriangle className={`w-4 h-4 ${alertasEstoque.length > 0 ? "text-destructive" : "text-success"}`} aria-hidden="true" />
                  </div>
                  <CardTitle className="text-sm font-semibold">Alertas de Estoque</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {alertasEstoque.length === 0 ? (
                  <EmptyState icon={ShieldCheck} title="Estoques em dia" description="Todos os EPIs estão acima do estoque mínimo." bare />
                ) : alertasEstoque.map(a => (
                  <div key={a.id} className="flex justify-between items-center text-sm p-3 rounded-lg bg-destructive/5 border border-destructive/15">
                    <span className="min-w-0 truncate mr-2"><span className="font-medium">{a.nome}</span> — estoque crítico</span>
                    <span className="text-destructive tabular-nums text-xs font-semibold bg-destructive/10 px-2 py-0.5 rounded-full shrink-0">{a.estoque} un.</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="entregas">
            <Card className={cardSurface}>
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-md bg-info/10">
                    <ClipboardList className="w-4 h-4 text-info" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-sm font-semibold">Últimas Entregas</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {recentEntregas.length === 0 ? (
                  <EmptyState icon={ClipboardList} title="Nenhuma entrega registrada" description="As entregas recentes aparecerão aqui." bare />
                ) : (
                  <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                    {recentEntregas.map(e => (
                      <div key={e.id} className="rounded-lg bg-muted/40 p-3 space-y-0.5 hover:bg-muted/60 transition-colors">
                        <div className="flex justify-between items-center gap-2">
                          <span className="font-medium text-sm truncate">{e.funcionarioNome}</span>
                          <span className="text-xs text-muted-foreground font-mono bg-muted px-2 py-0.5 rounded-full shrink-0">{e.data}</span>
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
            <Card className={cardSurface}>
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-md bg-primary/10">
                    <Users className="w-4 h-4 text-primary" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-sm font-semibold">Entregas por Responsável</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {entregasPorResponsavel.length === 0 ? (
                  <EmptyState icon={Users} title="Nenhuma entrega registrada" description="O ranking por responsável aparecerá após a primeira entrega." bare />
                ) : (
                  <div className="space-y-2">
                    {entregasPorResponsavel.map((r, idx) => (
                      <div key={r.nome} className="flex items-center justify-between text-sm p-3 rounded-lg bg-muted/40 hover:bg-muted/60 transition-colors">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold text-primary-foreground shrink-0 ${idx < 3 ? "bg-primary" : "bg-primary/50"}`}>
                            {idx + 1}
                          </span>
                          <span className="font-medium truncate">{r.nome}</span>
                        </div>
                        <span className="tabular-nums text-xs font-semibold bg-primary/10 text-primary px-2 py-0.5 rounded-full shrink-0">{r.quantidade} un.</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Alerts */}
            {(() => {
               const alertItems = alertasEstoque.map(a => ({ ...a, estoque: estoqueConsolidadoPorEpi[a.id] || a.estoque }));
               const semEstoque = alertItems.filter(a => a.estoque === 0);
               const baixoEstoque = alertItems.filter(a => a.estoque > 0);
              return (
                <Card className={`${cardSurface} ${alertasEstoque.length > 0 ? "border-destructive/30" : ""}`}>
                  <CardHeader className="pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className={`p-2 rounded-md ${alertasEstoque.length > 0 ? "bg-destructive/10" : "bg-success/10"}`}>
                        <AlertTriangle className={`w-4 h-4 ${alertasEstoque.length > 0 ? "text-destructive" : "text-success"}`} aria-hidden="true" />
                      </div>
                      <CardTitle className="text-base font-semibold">Alertas de Estoque</CardTitle>
                      {alertasEstoque.length > 0 && (
                        <span className="ml-auto bg-destructive text-destructive-foreground text-xs font-semibold tabular-nums rounded-full px-2 py-0.5">
                          {alertasEstoque.length}
                        </span>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    {alertasEstoque.length === 0 ? (
                      <EmptyState icon={ShieldCheck} title="Todos os estoques dentro do limite" description="Nenhum EPI está zerado ou abaixo do estoque mínimo." bare />
                    ) : (
                      <div className="space-y-3 max-h-[400px] overflow-y-auto pr-1">
                        {semEstoque.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 sticky top-0 bg-card py-1 z-10">
                              <span className="text-xs font-semibold uppercase tracking-wide text-destructive">Sem Estoque</span>
                              <span className="text-xs bg-destructive text-destructive-foreground font-semibold tabular-nums rounded-full px-1.5 py-0.2">{semEstoque.length}</span>
                              <div className="flex-1 border-t border-destructive/20" />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {semEstoque.map(a => (
                                <div key={a.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-destructive/5 border border-destructive/15 hover:bg-destructive/10 transition-colors">
                                  <span className="font-medium truncate mr-2" title={a.nome}>{a.nome}</span>
                                  <span className="text-destructive tabular-nums text-xs font-semibold bg-destructive/10 px-2 py-0.5 rounded-full shrink-0">0 un.</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {baixoEstoque.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 sticky top-0 bg-card py-1 z-10">
                              <span className="text-xs font-semibold uppercase tracking-wide text-warning">Estoque Baixo</span>
                              <span className="text-xs bg-warning text-warning-foreground font-semibold tabular-nums rounded-full px-1.5 py-0.2">{baixoEstoque.length}</span>
                              <div className="flex-1 border-t border-warning/30" />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {baixoEstoque.map(a => (
                                <div key={a.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-warning/5 border border-warning/20 hover:bg-warning/10 transition-colors">
                                  <span className="font-medium truncate mr-2" title={a.nome}>{a.nome}</span>
                                  <span className="text-warning tabular-nums text-xs font-semibold bg-warning/10 px-2 py-0.5 rounded-full shrink-0">{a.estoque} un.</span>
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
            <Card className={cardSurface}>
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-md bg-info/10">
                    <ClipboardList className="w-4 h-4 text-info" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base font-semibold">Últimas Entregas</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {recentEntregas.length === 0 ? (
                  <EmptyState icon={ClipboardList} title="Nenhuma entrega registrada" description="As 20 entregas mais recentes aparecerão aqui." bare />
                ) : (
                  <div className="space-y-2 max-h-[350px] overflow-y-auto pr-1">
                    {recentEntregas.map(e => (
                      <div key={e.id} className="flex justify-between items-center text-sm p-3 rounded-lg bg-muted/40 hover:bg-muted/60 transition-colors">
                        <div className="min-w-0 flex-1 mr-2">
                          <span className="font-medium">{e.funcionarioNome}</span>
                          <p className="text-xs text-muted-foreground truncate">{e.epiNome} ({e.quantidade}x)</p>
                        </div>
                        <span className="text-xs text-muted-foreground font-mono bg-muted px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">{e.data}</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Entregas por Responsável */}
          <Card className={cardSurface}>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-md bg-primary/10">
                  <Users className="w-4 h-4 text-primary" aria-hidden="true" />
                </div>
                <CardTitle className="text-base font-semibold">Entregas por Responsável</CardTitle>
                {entregasPorResponsavel.length > 0 && (
                  <span className="ml-auto text-xs text-muted-foreground font-medium tabular-nums">
                    {entregasPorResponsavel.reduce((s, r) => s + r.quantidade, 0)} entregas
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {entregasPorResponsavel.length === 0 ? (
                <EmptyState icon={Users} title="Nenhuma entrega registrada" description="Registre entregas para visualizar o volume por responsável." bare />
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
                    <Bar dataKey="quantidade" radius={[0, 4, 4, 0]} maxBarSize={28}>
                      {entregasPorResponsavel.map((_, idx) => (
                        <Cell key={idx} fill={idx < 3 ? "hsl(var(--primary))" : "hsl(var(--primary) / 0.5)"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Previsão de estoque, tempo de uso real e quando se entrega mais. */}
      <AnaliseEpi epis={epis} entregas={entregas} funcionarios={funcionarios} />
        </TabsContent>
      </Tabs>
    </motion.div>
  );
}
