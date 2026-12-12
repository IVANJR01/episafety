import { useMemo } from "react";
import { contarColaboradoresPorSetor } from "@/lib/sstEstrutura";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSupabaseQuery } from "@/hooks/useSupabaseData";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { getCachedData, setCachedData } from "@/lib/offlineStorage";
import { mensagemErro } from "@/lib/erroSupabase";
import { unirPorId, unirPorIdENome } from "@/lib/unirCadastros";
import { conferirExclusao, type EtapaExclusao } from "@/lib/estruturaAvancada";
import {
  SstEstabelecimento,
  SstAmbiente,
  SstSetor,
  SstProcesso,
  SstFuncao,
  SstGes,
  SstExposicao,
  SstPerigoCatalogo,
  SstAtividade,
  formatarEndereco,
} from "@/types/sst";

/**
 * Traduz um estabelecimento do Núcleo Mestre para o formato de empresa_config.
 *
 * Não é uma cópia campo-a-campo: os dois cadastros usam vocabulários diferentes.
 *  - `tipo` em sst_estabelecimentos é proprio|terceiro|obra|administrativo;
 *    em empresa_config é matriz|filial. Copiar direto corromperia o cadastro
 *    de empresas e a árvore usada pela RLS.
 *  - `endereco` é jsonb de um lado e colunas decompostas + texto legado do outro.
 *  - `empresa_id`, `cno` e `qtd_trabalhadores` não existem em empresa_config e
 *    precisam ser removidos, sob pena de o upsert falhar por coluna inexistente.
 */
function mapEstabelecimentoParaEmpresaConfig(activeEmpresaId: string) {
  return (payload: any) => {
    const ehMatriz = payload.id === activeEmpresaId;
    const end = payload.endereco || {};
    const resp = payload.responsavel_legal || {};
    return {
      id: payload.id,
      nome: payload.nome,
      nome_fantasia: payload.nome_fantasia ?? null,
      cnpj: payload.cnpj ?? null,
      cnae_principal: payload.cnae_principal ?? null,
      cnae_secundario: payload.cnae_secundario ?? null,
      grau_risco: payload.grau_risco ?? null,
      telefone: payload.telefone ?? null,
      email: payload.email ?? null,
      // Endereço decomposto + texto corrido mantido para leitores legados.
      logradouro: end.logradouro ?? null,
      numero: end.numero ?? null,
      complemento: end.complemento ?? null,
      bairro: end.bairro ?? null,
      cidade: end.cidade ?? null,
      uf: end.uf ?? null,
      cep: end.cep ?? null,
      endereco: formatarEndereco(end) || null,
      nome_representante_legal: resp.nome ?? null,
      cpf_representante_legal: resp.cpf ?? null,
      // A matriz nunca vira filial de si mesma.
      tipo: ehMatriz ? "matriz" : "filial",
      empresa_pai_id: ehMatriz ? null : activeEmpresaId,
    };
  };
}

export async function resilientSaveItem<T extends { id?: string }>(
  tableName: string,
  legacyTableName: string | null,
  item: Partial<T>,
  empresaId: string,
  legacyFieldMap?: (item: any) => any,
  // Quando true, o registro é sempre replicado (upsert) na tabela legada,
  // mesmo quando o salvamento na tabela primária (Núcleo Mestre) tem sucesso.
  // Necessário para GES: outros módulos (ex.: ASO/RH) ainda leem da
  // tabela legada via FK (funcionarios.ghe_id -> ghe_ges.id), então o
  // registro precisa existir com o MESMO id nas duas tabelas.
  alwaysMirrorToLegacy = false,
  // Quando true, o cache local NÃO conta como sucesso: se nem a tabela primária
  // nem a legada aceitaram o registro, a função lança. Usado onde o fallback de
  // localStorage seria enganoso — a tela diria "Salvo com sucesso" e o dado
  // sumiria no próximo navegador. Ver saveAtividadeMutation.
  exigirPersistencia = false,
): Promise<T> {
  const itemId = item.id || crypto.randomUUID();
  const payload: any = {
    ...item,
    id: itemId,
    empresa_id: empresaId,
  };

  let result: T | null = null;
  let primarySucceeded = false;
  let ultimoErro: any = null;

  // 1. Tabela primária (Núcleo Mestre): UPSERT, nunca update-ou-insert.
  //
  // Antes, um item COM id virava UPDATE ... WHERE id = <id>. As listas da tela
  // são a união da tabela do Núcleo Mestre com as tabelas legadas (aso_funcoes,
  // aso_setores, ghe_ges, empresa_config), então um registro legado aparece na
  // lista COM id — mas esse id não existe em sst_funcoes/sst_setores. O UPDATE
  // acertava 0 linhas, o .single() devolvia erro, e a gravação caía na tabela
  // legada; lá o payload novo (processo_id, atividades_criticas, setor_id
  // apontando para sst_setores) não encaixa no schema antigo, então também
  // falhava — e a edição terminava só no localStorage, sem nunca chegar ao
  // banco. Sintoma: escolher o Setor Principal de uma função e, depois de
  // "salvar com sucesso", a coluna Setor continuar mostrando "-".
  //
  // Com upsert, editar um registro legado o materializa no Núcleo Mestre com o
  // MESMO id. unionById prioriza a tabela primária, então a edição aparece.
  try {
    const res = await supabase
      .from(tableName as any)
      .upsert(payload, { onConflict: "id" })
      .select()
      .single();
    if (!res.error && res.data) {
      result = res.data as T;
      primarySucceeded = true;
    } else {
      ultimoErro = res.error;
      console.warn(`Primary save to ${tableName} notice:`, res.error?.message);
    }
  } catch (e: any) {
    ultimoErro = e;
    console.warn(`Primary save to ${tableName} failed:`, e?.message);
  }

  // 2. Legacy table: fallback (se a primária falhou) ou espelhamento (se alwaysMirrorToLegacy)
  if (legacyTableName && (!primarySucceeded || alwaysMirrorToLegacy)) {
    try {
      const legacyPayload = legacyFieldMap ? legacyFieldMap(payload) : payload;
      const res = await supabase
        .from(legacyTableName as any)
        .upsert(legacyPayload, { onConflict: "id" })
        .select()
        .single();
      if (!res.error && res.data) {
        if (!primarySucceeded) {
          result = res.data as T;
          primarySucceeded = true;
        }
      } else if (res.error) {
        console.warn(`Legacy save to ${legacyTableName} failed:`, res.error.message);
        ultimoErro = res.error;
      }
    } catch (e: any) {
      console.warn(`Legacy save to ${legacyTableName} failed:`, e?.message);
      ultimoErro = e;
    }
  }

  if (primarySucceeded && result) return result;

  // Nada foi aceito pelo banco. Onde o cache local não serve como resposta,
  // propaga o erro real em vez de deixar a tela dizer "Salvo com sucesso".
  if (exigirPersistencia) {
    throw ultimoErro || new Error("Não foi possível gravar no banco.");
  }

  // 3. Fallback: Save to Local Storage Cache
  try {
    const currentCached = getCachedData<any>(tableName) || [];
    const existingIndex = currentCached.findIndex((c: any) => c.id === itemId);
    let updatedList;
    if (existingIndex >= 0) {
      updatedList = [...currentCached];
      updatedList[existingIndex] = { ...updatedList[existingIndex], ...payload };
    } else {
      updatedList = [payload, ...currentCached];
    }
    setCachedData(tableName, updatedList);
  } catch (e) {
    console.warn("Local View Cache save warning:", e);
  }

  return payload as T;
}

/**
 * Apaga pelo id e devolve quantas linhas o banco confirmou ter apagado.
 * `.select("id")` faz o PostgREST devolver as linhas apagadas: zero linhas
 * sem erro quer dizer que a regra de acesso escondeu o registro (ou que ele
 * não existe nesta tabela).
 */
async function apagarComConferencia(tabela: string, id: string): Promise<EtapaExclusao> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- nome de tabela dinâmico
    const { data, error } = await (supabase.from as any)(tabela).delete().eq("id", id).select("id");
    return { tabela, error: error ?? null, linhas: Array.isArray(data) ? data.length : 0 };
  } catch (e) {
    return { tabela, error: { message: e instanceof Error ? e.message : String(e) }, linhas: 0 };
  }
}

/** Une duas listas de mesmo formato por `id`, priorizando o registro da fonte primária em caso de conflito. */
const unionById = unirPorId;

/**
 * `exigirPersistencia`: quando true, as gravações de estabelecimento,
 * ambiente, setor, processo, função e GES só dão sucesso se o BANCO aceitou.
 * Sem isso, uma recusa do banco (ou queda de conexão) terminava só no cache
 * do navegador e a tela dizia "salvo" — o dado sumia na próxima atualização e
 * nunca chegava ao PGR/PCMSO. A tela antiga do Modo avançado liga esta opção.
 * As demais telas continuam como estavam até serem revisadas uma a uma (o
 * levantamento de campo, por exemplo, pode depender do modo sem internet).
 */
export type OpcoesNucleoMestre = { exigirPersistencia?: boolean };

export function useNucleoMestreSst(opcoes: OpcoesNucleoMestre = {}) {
  const exigirBanco = opcoes.exigirPersistencia === true;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { empresaId: authEmpresaId, empresasIds, isSuperAdmin } = useAuth();
  const searchEmpresaId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("empresa_id") : null;
  // ISOLAMENTO POR EMPRESA: só aceita o empresa_id da URL se o usuário for
  // realmente autorizado para essa empresa (super_admin ou empresa vinculada).
  // Sem essa checagem, um empresa_id arbitrário na URL seria usado como
  // empresa_id de gravação — o RLS bloquearia a escrita, mas é melhor nunca
  // deixar o cliente nem tentar montar esse payload.
  const searchEmpresaAutorizada = !!searchEmpresaId && (isSuperAdmin || (empresasIds || []).includes(searchEmpresaId));
  const activeEmpresaId = searchEmpresaAutorizada ? searchEmpresaId : authEmpresaId;

  // READ QUERIES
  const { data: estabelecimentos = [], isLoading: loadingEstabelecimentos, error: erroEstabelecimentos } =
    useSupabaseQuery<SstEstabelecimento>("sst_estabelecimentos", "nome", true);

  const { data: ambientes = [], isLoading: loadingAmbientes, error: erroAmbientes } =
    useSupabaseQuery<SstAmbiente>("sst_ambientes", "nome", true);

  const { data: setores = [], isLoading: loadingSetores, error: erroSetores } =
    useSupabaseQuery<SstSetor>("sst_setores", "nome", true);

  const { data: processos = [], isLoading: loadingProcessos, error: erroProcessos } =
    useSupabaseQuery<SstProcesso>("sst_processos", "nome", true);

  const { data: funcoes = [], isLoading: loadingFuncoes, error: erroFuncoes } =
    useSupabaseQuery<SstFuncao>("sst_funcoes", "nome", true);

  const { data: gesList = [], isLoading: loadingGes, error: erroGes } =
    useSupabaseQuery<SstGes>("sst_ges", "nome", true);

  // Vínculo real de GES com Setor/Função — vive nas tabelas da tela "Estrutura
  // do GES" (ghe_setores/ghe_funcoes), não em sst_ges_vinculos: essa nunca
  // chegou a ter uma tela que a escrevesse, então ficava sempre vazia.
  const { data: gheSetores = [], isLoading: loadingGheSetores } =
    useSupabaseQuery<any>("ghe_setores");

  const { data: gheFuncoes = [], isLoading: loadingGheFuncoes } =
    useSupabaseQuery<any>("ghe_funcoes");

  const { data: perigosCatalogo = [], isLoading: loadingPerigos } =
    useSupabaseQuery<SstPerigoCatalogo>("sst_perigos_catalogo", "nome_agente", true);

  const { data: exposicoes = [], isLoading: loadingExposicoes } =
    useSupabaseQuery<SstExposicao>("sst_exposicoes");

  const { data: atividades = [], isLoading: loadingAtividades } =
    useSupabaseQuery<SstAtividade>("sst_atividades", "nome", true);

  // LEGACY FALLBACK QUERIES (Sincronização Automática de Unidades, CNO/CNPJ e GES Existentes)
  const { data: legacyEmpresasConfig = [] } = useQuery({
    queryKey: ["sst-legacy-empresa-config", activeEmpresaId],
    enabled: !!activeEmpresaId,
    queryFn: async () => {
      if (!activeEmpresaId) return [];
      const { data, error } = await supabase
        .from("empresa_config")
        .select("*")
        .or(`id.eq.${activeEmpresaId},empresa_pai_id.eq.${activeEmpresaId}`);
      if (error) {
        console.error("Error fetching empresa_config for SST:", error);
        return [];
      }
      return data || [];
    },
  });
  const { data: legacyGhe = [] } = useSupabaseQuery<any>("ghe_ges", "nome", true);
  const { data: legacySetores = [] } = useSupabaseQuery<any>("aso_setores", "nome", true);
  const { data: legacyFuncoes = [] } = useSupabaseQuery<any>("aso_funcoes", "nome", true);
  const { data: legacyInventario = [] } = useSupabaseQuery<any>("pgr_inventario_itens");

  // empresa_config projetada como estabelecimento tipo='proprio'. Como o
  // espelhamento usa o MESMO id nas duas tabelas, a união por id converge:
  // o registro do Núcleo Mestre tem precedência e o de empresa_config só
  // aparece enquanto ainda não foi espelhado.
  //
  // Campos ausentes ficam null de propósito — não se inventa CNPJ, CNAE nem
  // cidade para preencher tela: dado ausente precisa aparecer como ausente.
  const legacyEmpresasAsSst: SstEstabelecimento[] = legacyEmpresasConfig.map((ec: any) => ({
    id: ec.id,
    empresa_id: activeEmpresaId || ec.id,
    nome: ec.nome,
    tipo: "proprio",
    nome_fantasia: ec.nome_fantasia ?? null,
    cnpj: ec.cnpj ?? null,
    cno: null,
    cnae_principal: ec.cnae_principal ?? null,
    cnae_secundario: ec.cnae_secundario ?? null,
    grau_risco: ec.grau_risco ?? null,
    telefone: ec.telefone ?? null,
    email: ec.email ?? null,
    endereco: {
      logradouro: ec.logradouro ?? null,
      numero: ec.numero ?? null,
      complemento: ec.complemento ?? null,
      bairro: ec.bairro ?? null,
      cidade: ec.cidade ?? null,
      uf: ec.uf ?? null,
      cep: ec.cep ?? null,
    },
    responsavel_legal: {
      nome: ec.nome_representante_legal ?? null,
      cpf: ec.cpf_representante_legal ?? null,
    },
  }));
  const effectiveEstabelecimentos = unionById(estabelecimentos, legacyEmpresasAsSst);

  // Contagem de colaboradores ativos por GES a partir do cadastro de funcionários
  const { data: activeFuncionarios = [] } = useQuery({
    queryKey: ["sst-funcionarios-ativos", activeEmpresaId],
    enabled: !!activeEmpresaId,
    // Sempre busca de novo ao abrir a tela: quem acabou de salvar um
    // funcionário precisa ver a contagem já atualizada, não a de 30 s atrás.
    refetchOnMount: "always",
    queryFn: async () => {
      if (!activeEmpresaId) return [];
      const { data, error } = await supabase
        .from("funcionarios")
        .select("id, nome, cargo, setor, ghe_id")
        .eq("empresa_id", activeEmpresaId)
        .is("data_demissao", null);
      if (error) {
        console.error("Error fetching active funcionarios for SST GES count:", error);
        return [];
      }
      return data || [];
    },
  });

  const contagemTrabalhadoresPorGes = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const f of activeFuncionarios as any[]) {
      if (f.ghe_id) {
        mapa.set(f.ghe_id, (mapa.get(f.ghe_id) || 0) + 1);
      }
    }
    return mapa;
  }, [activeFuncionarios]);


  const legacyGesAsSst = legacyGhe.map((g: any) => ({
    id: g.id,
    empresa_id: g.empresa_id,
    codigo: g.codigo || `GES-${g.nome.substring(0, 5).toUpperCase()}`,
    nome: g.nome,
    descricao: g.descricao || g.descricao_ambiente || "GES importado da base legada",
    criterio_agrupamento: g.processo ? `Processo: ${g.processo}` : "Importado automaticamente do cadastro de GES existente",
    validade_inicio: g.created_at ? g.created_at.substring(0, 10) : new Date().toISOString().substring(0, 10),
    trabalhadores: g.trabalhadores_expostos ?? g.trabalhadores ?? g.quantidade_trabalhadores ?? null,
    trabalhadores_expostos: g.trabalhadores_expostos ?? null,
  }));
  const uniaoGes = unionById(gesList, legacyGesAsSst);
  const effectiveGesList = useMemo(() => {
    return uniaoGes.map((g: any) => {
      const doCadastro = contagemTrabalhadoresPorGes.get(g.id);
      const manual = g.trabalhadores ?? g.quantidade_trabalhadores ?? g.trabalhadores_expostos ?? g.qtd_trabalhadores;
      const numTrabalhadores = (manual !== undefined && manual !== null && manual !== "")
        ? Number(manual)
        : (doCadastro !== undefined ? doCadastro : null);
      return {
        ...g,
        trabalhadores: numTrabalhadores,
        quantidade_trabalhadores: numTrabalhadores,
        qtd_trabalhadores: numTrabalhadores,
        trabalhadores_cadastrados: doCadastro ?? 0,
        // O número DIGITADO no grupo, sem a contagem do cadastro por cima.
        // `trabalhadores` acima mistura os dois; a tela Estrutura da Empresa
        // precisa mostrá-los separados (informado × vinculado).
        trabalhadores_informados: (manual !== undefined && manual !== null && manual !== "") ? Number(manual) : null,
      };
    });
  }, [uniaoGes, contagemTrabalhadoresPorGes]);

  const legacySetoresAsSst = legacySetores.map((s: any) => ({
    id: s.id,
    empresa_id: s.empresa_id,
    nome: s.nome,
    descricao: s.descricao || "Setor importado do cadastro existente",
  }));
  const effectiveSetores = unirPorIdENome(setores, legacySetoresAsSst);

  const legacyFuncoesAsSst = legacyFuncoes.map((f: any) => ({
    id: f.id,
    empresa_id: f.empresa_id,
    nome: f.nome,
    cbo: f.cbo || "-",
    descricao_atividades: f.descricao_atividades || "Atividades importadas da função existente",
    exige_nr10: !!f.exige_nr10,
    exige_nr33: !!f.exige_nr33,
    exige_nr35: !!f.exige_nr35,
  }));
  // Por nome também: a mesma função cadastrada nas duas tabelas tem ids
  // diferentes e aparecia duas vezes na lista — a linha legada, sem setor
  // nenhum, ao lado da linha certa. Ver unirCadastros.ts.
  const effectiveFuncoes = unirPorIdENome(funcoes, legacyFuncoesAsSst);

  /**
   * Colaboradores ativos por setor (chave: `chaveDoSetor`). O setor de cada
   * pessoa sai do GES dela na estrutura; o texto do cadastro só quando o GES
   * não leva a setor. Ver contarColaboradoresPorSetor.
   */
  const contagemTrabalhadoresPorSetor = contarColaboradoresPorSetor(
    activeFuncionarios as { setor?: string | null; ghe_id?: string | null }[],
    {
      gheFuncoes: gheFuncoes as { ghe_id: string; funcao_id?: string | null }[],
      funcoes: effectiveFuncoes as { id: string; setor_id?: string | null }[],
      gheSetores: gheSetores as { ghe_id: string; setor_id?: string | null }[],
      setores: effectiveSetores as { id: string; nome: string }[],
    },
  );

  const legacyExposicoesAsSst = legacyInventario.map((inv: any) => ({
    id: inv.id,
    empresa_id: inv.empresa_id,
    nivel_origem: inv.ghe_id ? "ges" : "funcao",
    ges_id: inv.ghe_id || null,
    fonte_geradora: inv.perigo_descricao || inv.fonte_geradora || "Perigo Mapeado",
    tipo_exposicao: inv.tipo_exposicao || "habitual_permanente",
    severidade: inv.severidade || 3,
    probabilidade: inv.probabilidade || 2,
    epi_eficacia_conclusao: inv.epi ? "eficaz" : "nao_avaliada",
  }));
  const effectiveExposicoes = unionById(exposicoes, legacyExposicoesAsSst);

  // SAVE ESTABELECIMENTO MUTATION
  //
  // FONTE ÚNICA: empresa_config é a tabela de identidade da empresa — é dela que
  // o PGR, o LTCAT, o PPP, o dashboard e as políticas de RLS já leem. Um
  // estabelecimento tipo='proprio' (matriz ou filial) é, portanto, espelhado em
  // empresa_config com o MESMO id, para que o usuário digite uma única vez.
  //
  // Os demais tipos (terceiro, obra, administrativo) NÃO são espelhados: eles não
  // são pessoas jurídicas do tenant e criariam empresas fantasma no cadastro,
  // poluindo seletores de empresa e a árvore usada pela RLS.
  const saveEstabelecimentoMutation = useMutation({
    mutationFn: async (estabelecimento: Partial<SstEstabelecimento>) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      const ehProprio = (estabelecimento.tipo || "proprio") === "proprio";
      return resilientSaveItem(
        "sst_estabelecimentos",
        ehProprio ? "empresa_config" : null,
        estabelecimento,
        activeEmpresaId,
        mapEstabelecimentoParaEmpresaConfig(activeEmpresaId),
        ehProprio,
        exigirBanco,
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_estabelecimentos"] });
      queryClient.invalidateQueries({ queryKey: ["sst-legacy-empresa-config"] });
      toast({ title: "Sucesso", description: "Estabelecimento salvo no Núcleo Mestre!" });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar estabelecimento", description: err.message, variant: "destructive" });
    },
  });

  // SAVE AMBIENTE MUTATION
  const saveAmbienteMutation = useMutation({
    mutationFn: async (ambiente: Partial<SstAmbiente>) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      return resilientSaveItem("sst_ambientes", null, ambiente, activeEmpresaId, undefined, false, exigirBanco);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_ambientes"] });
      toast({ title: "Sucesso", description: "Ambiente de trabalho salvo com sucesso!" });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar ambiente", description: err.message, variant: "destructive" });
    },
  });

  // SAVE SETOR MUTATION
  const saveSetorMutation = useMutation({
    mutationFn: async (setor: Partial<SstSetor>) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      return resilientSaveItem("sst_setores", "aso_setores", setor, activeEmpresaId, undefined, false, exigirBanco);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_setores"] });
      toast({ title: "Sucesso", description: "Setor salvo no Núcleo Mestre!" });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar setor", description: err.message, variant: "destructive" });
    },
  });

  // SAVE PROCESSO MUTATION
  const saveProcessoMutation = useMutation({
    mutationFn: async (processo: Partial<SstProcesso>) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      return resilientSaveItem("sst_processos", null, processo, activeEmpresaId, undefined, false, exigirBanco);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_processos"] });
      toast({ title: "Sucesso", description: "Processo/Atividade salvo com sucesso!" });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar processo", description: err.message, variant: "destructive" });
    },
  });

  // SAVE FUNCAO MUTATION
  const saveFuncaoMutation = useMutation({
    // `_silencioso`: usado pelo cadastro em lote, que salva uma função por vez
    // e daria uma pilha de toasts idênticos — lá o aviso é um só, no fim.
    mutationFn: async ({ _silencioso, ...funcao }: Partial<SstFuncao> & { _silencioso?: boolean }) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      return resilientSaveItem("sst_funcoes", "aso_funcoes", funcao, activeEmpresaId, undefined, false, exigirBanco);
    },
    onSuccess: (_data, variaveis) => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_funcoes"] });
      if (!variaveis?._silencioso) {
        toast({ title: "Sucesso", description: "Função/Cargo cadastrado no Núcleo Mestre!" });
      }
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar função", description: err.message, variant: "destructive" });
    },
  });

  // SAVE GES MUTATION
  const saveGesMutation = useMutation({
    // `_silencioso`: o GES criado junto com o Setor não é uma ação que a pessoa
    // pediu conscientemente — dois toasts seguidos ("Setor salvo" + "GES
    // salvo") só confundem quem nem abriu a tela de GES.
    mutationFn: async ({ _silencioso, ...ges }: Partial<SstGes> & { _silencioso?: boolean }) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      return resilientSaveItem(
        "sst_ges",
        "ghe_ges",
        ges,
        activeEmpresaId,
        (g: any) => ({
          // Mesmo id do registro em sst_ges — evita duplicar o GES na lista
          // (união por id) e mantém os dois registros como a MESMA entidade.
          id: g.id,
          empresa_id: g.empresa_id,
          codigo: g.codigo || `GES-${Math.floor(100 + Math.random() * 900)}`,
          nome: g.nome || "Novo GES",
          descricao: g.criterio_agrupamento || g.descricao || null,
          // ghe_ges chama a coluna de `trabalhadores_expostos`. Mandar
          // `quantidade_trabalhadores` (que ela não tem) fazia o espelho falhar
          // calado, e as funções do grupo davam erro de chave estrangeira.
          trabalhadores_expostos: g.trabalhadores ?? g.quantidade_trabalhadores ?? g.qtd_trabalhadores ?? null,
          status: "ativo",
        }),
        // Sempre espelha em ghe_ges: o módulo ASO/RH (funcionarios.ghe_id -> ghe_ges)
        // precisa enxergar imediatamente todo GES criado/editado aqui no Inventário.
        true,
        exigirBanco,
      );
    },
    onSuccess: (_data, variaveis) => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_ges"] });
      queryClient.invalidateQueries({ queryKey: ["supabase", "ghe_ges"] });
      queryClient.invalidateQueries({ queryKey: ["cad-ghe-list"] });
      if (!variaveis?._silencioso) {
        toast({ title: "Sucesso", description: "GES salvo com sucesso no Núcleo Mestre!" });
      }
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar GES", description: err.message, variant: "destructive" });
    },
  });

  /**
   * Liga um GES a um Setor (tabela ghe_setores).
   *
   * É por aqui que o Setor cria o seu próprio GES sem a pessoa abrir a tela de
   * GES: cada Setor vira um grupo de exposição com o mesmo nome. A NR-01 trata
   * os dois como coisas diferentes — GES agrupa por exposição, não por
   * organograma — e continua sendo possível criar um GES à mão para o caso de
   * um mesmo setor ter exposições distintas. Mas exigir o cadastro separado
   * como regra só produzia GES sem critério nenhum, batizados com nome de setor.
   */
  const vincularGesSetorMutation = useMutation({
    mutationFn: async ({ ges_id, setor_id, nome }: { ges_id: string; setor_id: string; nome: string }) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      const { data: existente } = await (supabase.from as any)("ghe_setores")
        .select("id").eq("ghe_id", ges_id).eq("setor_id", setor_id).maybeSingle();
      const payload = { ghe_id: ges_id, setor_id, empresa_id: activeEmpresaId, nome };
      const res = existente?.id
        ? await (supabase.from as any)("ghe_setores").update(payload).eq("id", existente.id)
        : await (supabase.from as any)("ghe_setores").insert(payload);
      if (res.error) throw res.error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "ghe_setores"] });
    },
  });

  /**
   * Liga uma Função a um GES (tabela ghe_funcoes).
   *
   * É `ghe_funcoes` que o "Quadro sinóptico de EPIs" do PDF do PGR lê para
   * dizer quem usa cada equipamento. Quem chama decide o GES: a tela antiga
   * só liga a função ao GES que a pessoa escolheu — nunca ao GES do setor por
   * conta própria. Não tira a função de outro GES.
   */
  const vincularGesFuncaoMutation = useMutation({
    mutationFn: async (
      { ges_id, funcao_id, nome_funcao, setor_nome }:
      { ges_id: string; funcao_id: string; nome_funcao: string; setor_nome?: string | null },
    ) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      const { data: existente } = await (supabase.from as any)("ghe_funcoes")
        .select("id").eq("ghe_id", ges_id).eq("funcao_id", funcao_id).maybeSingle();
      const payload = {
        ghe_id: ges_id, funcao_id, empresa_id: activeEmpresaId,
        nome_funcao, setor: setor_nome || null,
      };
      const res = existente?.id
        ? await (supabase.from as any)("ghe_funcoes").update(payload).eq("id", existente.id)
        : await (supabase.from as any)("ghe_funcoes").insert(payload);
      if (res.error) throw res.error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "ghe_funcoes"] });
    },
  });

  /**
   * Define exatamente quais funções compõem um GES.
   *
   * Um setor nem sempre é um GES só: no PCP, os administrativos ficam sentados
   * ao computador e o Ajudante de Confecção movimenta material — mesma
   * lotação, exposições diferentes, dois grupos. É por aqui que essa separação
   * é feita.
   *
   * A função é EXCLUSIVA de um grupo: marcar aqui a tira de onde estava. Deixar
   * a mesma função em dois GES faria o risco dela ser contado duas vezes no
   * inventário e no quadro de EPIs.
   */
  const definirFuncoesDoGesMutation = useMutation({
    mutationFn: async (
      { ges_id, funcao_ids }: { ges_id: string; funcao_ids: string[]; _silencioso?: boolean },
    ) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      // `supabase.from(...)` sempre chamado como método: guardar a função numa
      // variável (`const de = supabase.from`) a desprende do cliente, e lá
      // dentro o `this.rest` vira undefined — "Cannot read properties of
      // undefined (reading 'rest')" ao salvar as funções do grupo.

      // Sai quem foi desmarcado. Linhas antigas sem funcao_id (texto solto do
      // cadastro anterior) não entram no filtro e sobrevivem de propósito: são
      // as que o PDF ainda lê pelo nome.
      const remover = (supabase.from as any)("ghe_funcoes")
        .delete().eq("ghe_id", ges_id).eq("empresa_id", activeEmpresaId);
      const { error: erroRemover } = funcao_ids.length
        ? await remover.not("funcao_id", "in", `(${funcao_ids.join(",")})`)
        : await remover;
      if (erroRemover) throw erroRemover;

      if (!funcao_ids.length) return;

      // Entram os marcados, saindo antes de qualquer outro grupo.
      const { error: erroExclusividade } = await (supabase.from as any)("ghe_funcoes")
        .delete().in("funcao_id", funcao_ids).neq("ghe_id", ges_id).eq("empresa_id", activeEmpresaId);
      if (erroExclusividade) throw erroExclusividade;

      const { data: jaLigadas } = await (supabase.from as any)("ghe_funcoes")
        .select("funcao_id").eq("ghe_id", ges_id).in("funcao_id", funcao_ids);
      const existentes = new Set((jaLigadas || []).map((f: any) => f.funcao_id));
      const novas = funcao_ids.filter((id) => !existentes.has(id));
      if (!novas.length) return;

      const setorNomePorFuncao = new Map(
        funcoes.map((f: any) => [f.id, setores.find((s: any) => s.id === f.setor_id)?.nome || null]),
      );
      const { error } = await (supabase.from as any)("ghe_funcoes").insert(novas.map((id) => {
        const f: any = funcoes.find((x: any) => x.id === id);
        return {
          ghe_id: ges_id, funcao_id: id, empresa_id: activeEmpresaId,
          nome_funcao: f?.nome || "Função", setor: setorNomePorFuncao.get(id) || null,
        };
      }));
      if (error) throw error;
    },
    onSuccess: (_data, variaveis) => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "ghe_funcoes"] });
      // O formulário de grupo dá um aviso só, no fim; três toasts seguidos
      // ("GES salvo", "Funções atualizadas"…) eram ruído.
      if (!variaveis?._silencioso) {
        toast({ title: "Sucesso", description: "Funções do grupo atualizadas." });
      }
    },
    onError: (err: any) => {
      toast({ title: "Erro ao atualizar funções do grupo", description: err.message, variant: "destructive" });
    },
  });

  // SAVE EXPOSICAO MUTATION
  const saveExposicaoMutation = useMutation({
    mutationFn: async (exposicao: Partial<SstExposicao>) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      return resilientSaveItem("sst_exposicoes", "pgr_inventario_itens", exposicao, activeEmpresaId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_exposicoes"] });
      toast({ title: "Sucesso", description: "Exposição/Agente cadastrado no Núcleo Mestre!" });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar exposição", description: err.message, variant: "destructive" });
    },
  });

  // SAVE ATIVIDADE MUTATION
  // Sem tabela legada: a atividade não existia antes como entidade, então não há
  // nada para espelhar — o texto solto em sst_funcoes.descricao_atividades
  // continua onde está, servindo de resumo da função.
  const saveAtividadeMutation = useMutation({
    mutationFn: async (atividade: Partial<SstAtividade>) => {
      if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
      if (!(atividade.nome || "").trim()) throw new Error("Informe o nome da atividade.");
      // exigirPersistencia: a tabela sst_atividades só existe depois da migration
      // pendente. Sem isto, a gravação caía no cache do navegador e a tela dizia
      // "Atividade salva no Núcleo Mestre!" — o cadastro sumia em outro
      // dispositivo e o PGR nunca via a atividade.
      return resilientSaveItem("sst_atividades", null, atividade, activeEmpresaId, undefined, false, true);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_atividades"] });
      toast({ title: "Sucesso", description: "Atividade salva no Núcleo Mestre!" });
    },
    onError: (err: any) => {
      toast({
        title: "Erro ao salvar atividade",
        description: mensagemErro(err, "Atividade"),
        variant: "destructive",
      });
    },
  });

  // DELETE MUTATIONS
  const deleteAtividadeMutation = useMutation({
    mutationFn: async (id: string) => {
      await supabase.from("sst_atividades").delete().eq("id", id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_atividades"] });
      toast({ title: "Sucesso", description: "Atividade removida." });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao remover", description: err.message, variant: "destructive" });
    },
  });

  const deleteEstabelecimentoMutation = useMutation({
    mutationFn: async (id: string) => {
      const ehProprio = estabelecimentos.find((e) => e.id === id)?.tipo === "proprio";
      // Lê o erro de cada etapa: antes, se a primeira falhasse, a segunda
      // (empresa_config) era tentada mesmo assim e a tela dizia "removido".
      const etapas: EtapaExclusao[] = [];
      etapas.push(await apagarComConferencia("sst_estabelecimentos", id));
      if (ehProprio && !etapas[0].error) {
        etapas.push(await apagarComConferencia("empresa_config", id));
      }
      conferirExclusao(etapas, "o estabelecimento");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_estabelecimentos"] });
      queryClient.invalidateQueries({ queryKey: ["sst-legacy-empresa-config"] });
      toast({ title: "Sucesso", description: "Estabelecimento removido." });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao remover", description: err.message, variant: "destructive" });
    },
  });

  const deleteAmbienteMutation = useMutation({
    mutationFn: async (id: string) => {
      conferirExclusao([await apagarComConferencia("sst_ambientes", id)], "o ambiente");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_ambientes"] });
      toast({ title: "Sucesso", description: "Ambiente removido." });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao remover", description: err.message, variant: "destructive" });
    },
  });

  const deleteSetorMutation = useMutation({
    mutationFn: async (id: string) => {
      // O setor pode existir só na tabela nova, só na antiga (aso_setores, mesmo
      // id) ou nas duas. Basta uma ter apagado; qualquer erro interrompe.
      const etapas: EtapaExclusao[] = [await apagarComConferencia("sst_setores", id)];
      if (!etapas[0].error) etapas.push(await apagarComConferencia("aso_setores", id));
      conferirExclusao(etapas, "o setor");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_setores"] });
      toast({ title: "Sucesso", description: "Setor removido." });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao remover", description: err.message, variant: "destructive" });
    },
  });

  const deleteProcessoMutation = useMutation({
    mutationFn: async (id: string) => {
      conferirExclusao([await apagarComConferencia("sst_processos", id)], "o processo");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_processos"] });
      toast({ title: "Sucesso", description: "Processo removido." });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao remover", description: err.message, variant: "destructive" });
    },
  });

  const deleteFuncaoMutation = useMutation({
    mutationFn: async (id: string) => {
      const etapas: EtapaExclusao[] = [await apagarComConferencia("sst_funcoes", id)];
      if (!etapas[0].error) etapas.push(await apagarComConferencia("aso_funcoes", id));
      conferirExclusao(etapas, "a função");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_funcoes"] });
      toast({ title: "Sucesso", description: "Função removida." });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao remover", description: err.message, variant: "destructive" });
    },
  });

  const deleteGesMutation = useMutation({
    mutationFn: async (id: string) => {
      // O .delete() do supabase-js NÃO lança: devolve { error }. Ignorar isso
      // fazia a tela dizer "GES removido." com a linha ainda no banco.
      //
      // A ordem importa. funcionarios.ghe_id referencia ghe_ges.id, então a
      // chave estrangeira barra a exclusão de um GES com gente vinculada — mas
      // só em ghe_ges. Apagando sst_ges primeiro, o caso "tem trabalhador"
      // apagava metade: o registro sumia de sst_ges (levando junto o critério
      // de agrupamento) e continuava em ghe_ges, de onde a lista o traz de
      // volta pelo espelho legado. Para o usuário, nada acontecia — e o
      // critério tinha sido destruído em silêncio.
      //
      // Começando pela tabela restrita, o caso bloqueado para antes de tocar
      // em qualquer coisa.
      const legado = await supabase.from("ghe_ges").delete().eq("id", id);
      if (legado.error) {
        if (String(legado.error.code) === "23503") {
          throw new Error(
            "Este GES não pode ser excluído porque há trabalhadores vinculados a ele. "
            + "Mova essas pessoas para outro grupo antes de excluir.",
          );
        }
        throw legado.error;
      }
      const principal = await supabase.from("sst_ges").delete().eq("id", id);
      if (principal.error) throw principal.error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_ges"] });
      queryClient.invalidateQueries({ queryKey: ["supabase", "ghe_ges"] });
      queryClient.invalidateQueries({ queryKey: ["cad-ghe-list"] });
      toast({ title: "Sucesso", description: "GES removido." });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao remover", description: err.message, variant: "destructive" });
    },
  });

  const deleteExposicaoMutation = useMutation({
    mutationFn: async (id: string) => {
      await supabase.from("sst_exposicoes").delete().eq("id", id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supabase", "sst_exposicoes"] });
      toast({ title: "Sucesso", description: "Exposição removida." });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao remover", description: err.message, variant: "destructive" });
    },
  });

  /*
   * GRAVAÇÕES CONFIRMADAS (usadas pela tela "Estrutura da Empresa").
   *
   * As mutations acima, quando o banco recusa, guardam o registro só no
   * navegador e dizem "salvo com sucesso" — o dado some no próximo aparelho.
   * Estas exigem que o banco aceite: se recusar, lançam o erro real para a
   * tela mostrar. Setor e função não caem na tabela legada por baixo: ou
   * gravam no Núcleo Mestre, ou falham. GES continua espelhado em ghe_ges,
   * como sempre (o ASO/RH lê de lá).
   *
   * Não emitem toast: quem chama diz o resultado no lugar certo da tela.
   */
  const exigirEmpresa = () => {
    if (!activeEmpresaId) throw new Error("Nenhuma empresa ativa selecionada.");
    return activeEmpresaId;
  };
  const salvarAmbienteNoBanco = async (ambiente: Partial<SstAmbiente>) => {
    const salvo = await resilientSaveItem("sst_ambientes", null, ambiente, exigirEmpresa(), undefined, false, true);
    queryClient.invalidateQueries({ queryKey: ["supabase", "sst_ambientes"] });
    return salvo;
  };
  const salvarSetorNoBanco = async (setor: Partial<SstSetor>) => {
    const salvo = await resilientSaveItem("sst_setores", null, setor, exigirEmpresa(), undefined, false, true);
    queryClient.invalidateQueries({ queryKey: ["supabase", "sst_setores"] });
    return salvo;
  };
  const salvarFuncaoNoBanco = async (funcao: Partial<SstFuncao>) => {
    const salva = await resilientSaveItem("sst_funcoes", null, funcao, exigirEmpresa(), undefined, false, true);
    queryClient.invalidateQueries({ queryKey: ["supabase", "sst_funcoes"] });
    return salva;
  };
  const salvarGesNoBanco = async (ges: Partial<SstGes>) => {
    const salvo = await resilientSaveItem(
      "sst_ges", "ghe_ges", ges, exigirEmpresa(),
      (g: any) => ({
        id: g.id,
        empresa_id: g.empresa_id,
        codigo: g.codigo,
        nome: g.nome || g.codigo,
        descricao: g.criterio_agrupamento || g.descricao || null,
        trabalhadores_expostos: g.trabalhadores ?? null,
        status: "ativo",
      }),
      true,
      true,
    );
    queryClient.invalidateQueries({ queryKey: ["supabase", "sst_ges"] });
    queryClient.invalidateQueries({ queryKey: ["supabase", "ghe_ges"] });
    queryClient.invalidateQueries({ queryKey: ["cad-ghe-list"] });
    return salvo;
  };

  return {
    salvarAmbienteNoBanco,
    salvarSetorNoBanco,
    salvarFuncaoNoBanco,
    salvarGesNoBanco,
    estabelecimentos: effectiveEstabelecimentos,
    ambientes,
    setores: effectiveSetores,
    processos,
    funcoes: effectiveFuncoes,
    atividades,
    gesList: effectiveGesList,
    gheSetores,
    gheFuncoes,
    perigosCatalogo,
    exposicoes: effectiveExposicoes,
    activeEmpresaId,
    /**
     * Falha ao CARREGAR a estrutura (não ao salvar).
     *
     * Sem isto, uma consulta que falha sem cache local devolve lista vazia
     * (useSupabaseData: `data: query.data || []`) e a tela mostra "Nenhum setor
     * cadastrado" — a mesma coisa que apareceria se o cadastro estivesse
     * realmente vazio. No celular, com sinal instável, dá a impressão de que o
     * cadastro sumiu.
     */
    erroCarregamento:
      erroEstabelecimentos || erroAmbientes || erroSetores
      || erroProcessos || erroFuncoes || erroGes || null,
    recarregar: () => queryClient.invalidateQueries({ queryKey: ["supabase"] }),
    isLoading:
      loadingEstabelecimentos ||
      loadingAmbientes ||
      loadingSetores ||
      loadingProcessos ||
      loadingFuncoes ||
      loadingAtividades ||
      loadingGes ||
      loadingGheSetores ||
      loadingGheFuncoes ||
      loadingPerigos ||
      loadingExposicoes,
    activeFuncionarios,
    contagemTrabalhadoresPorSetor,
    contagemTrabalhadoresPorGes,
    saveAtividade: saveAtividadeMutation.mutateAsync,
    deleteAtividade: deleteAtividadeMutation.mutateAsync,
    saveEstabelecimento: saveEstabelecimentoMutation.mutateAsync,
    saveAmbiente: saveAmbienteMutation.mutateAsync,
    saveSetor: saveSetorMutation.mutateAsync,
    saveProcesso: saveProcessoMutation.mutateAsync,
    saveFuncao: saveFuncaoMutation.mutateAsync,
    saveGes: saveGesMutation.mutateAsync,
    vincularGesSetor: vincularGesSetorMutation.mutateAsync,
    vincularGesFuncao: vincularGesFuncaoMutation.mutateAsync,
    definirFuncoesDoGes: definirFuncoesDoGesMutation.mutateAsync,
    saveExposicao: saveExposicaoMutation.mutateAsync,
    deleteEstabelecimento: deleteEstabelecimentoMutation.mutateAsync,
    deleteAmbiente: deleteAmbienteMutation.mutateAsync,
    deleteSetor: deleteSetorMutation.mutateAsync,
    deleteProcesso: deleteProcessoMutation.mutateAsync,
    deleteFuncao: deleteFuncaoMutation.mutateAsync,
    deleteGes: deleteGesMutation.mutateAsync,
    deleteExposicao: deleteExposicaoMutation.mutateAsync,
  };
}
