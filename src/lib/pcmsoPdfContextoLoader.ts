import { supabase } from "@/integrations/supabase/client";
import { periodicidadeEmTexto } from "@/lib/examesDoGes";
import { examesSugeridosCompletos, riscosDoInventario } from "@/lib/matrizSaudeDoGes";
import { carregarLogoDataUrl } from "@/lib/logoParaPdf";
import { carregarEmissor } from "@/lib/emissorDocumentos";
import {
  montarHabilitados,
  padronizarNome,
  textoAtribuicoes,
  textoRegistro,
  unicosPorRegistro,
  type AtribuicaoPcmso,
  type ProfissionalCadastro,
} from "@/lib/profissionalSaude";

export interface PcmsoCargoItem {
  id: string;
  nome: string;
  setor?: string | null;
  ambientes: string[];
  atividades: string;
  exameClinicoPeriodicidade: string;
  examesComplementares: {
    nome: string;
    codigoEsocial: string;
    periodicidade: string;
    fazerAdmissional?: boolean;
    fazerPeriodico?: boolean;
    fazerDemissional?: boolean;
    fazerRetorno?: boolean;
    fazerMudanca?: boolean;
  }[];
  riscosAcidentes: {
    agente: string;
    fonte: string;
    metodologia: string;
    medidas: string;
    danos: string;
  }[];
  riscosErgonomicos: {
    agente: string;
    fonte: string;
    metodologia: string;
    medidas: string;
    danos: string;
  }[];
  riscosQuimicos: {
    agente: string;
    fonte: string;
    metodologia: string;
    medidas: string;
    danos: string;
  }[];
  riscosFisicos: {
    agente: string;
    fonte: string;
    metodologia: string;
    medidas: string;
    danos: string;
  }[];
  riscosBiologicos: {
    agente: string;
    fonte: string;
    metodologia: string;
    medidas: string;
    danos: string;
  }[];
}

export interface PcmsoAmbienteItem {
  id: string;
  nome: string;
  descricao: string;
}

export interface PcmsoMedicoExaminadorItem {
  nome: string;
  /** Registro já formatado: "CRM 10790/CE", "CRFa 1234/8". */
  registro: string;
  /** Atribuições no PCMSO: "Médico Coordenador, Médico Examinador". */
  atribuicoes: string;
}

/**
 * Lista da seção "Médicos examinadores e profissionais habilitados".
 *
 * Fonte: coordenador do PCMSO + atribuições gravadas em
 * `pcmso_profissionais`. Enquanto essa tabela não existir no banco, usa os
 * médicos ativos da empresa como examinadores — mas sem repetir registro e
 * sem repetir o coordenador. Nunca preenche com médicos fixos no código.
 */
async function carregarProfissionaisHabilitados(
  pcmso: any,
  empresaId: string,
  coordenadorDigitado: { nome: string; crm: string; uf: string },
): Promise<PcmsoMedicoExaminadorItem[]> {
  const { data: cadastrosRaw } = await (supabase.from as any)("aso_medicos")
    .select("id, nome, crm, uf_crm, ativo, created_at")
    .or(`empresa_id.eq.${empresaId},empresa_id.is.null`);
  const cadastros: ProfissionalCadastro[] = cadastrosRaw || [];
  const coordId: string | null = pcmso.medico_coordenador_id || null;

  // O coordenador escolhido entra mesmo se for de outra empresa ou desativado.
  if (coordId && !cadastros.some((c) => c.id === coordId)) {
    const { data: coord } = await (supabase.from as any)("aso_medicos")
      .select("id, nome, crm, uf_crm, ativo, created_at")
      .eq("id", coordId)
      .maybeSingle();
    if (coord) cadastros.push(coord);
  }

  let atribuicoes: AtribuicaoPcmso[] = [];
  const res = pcmso.id
    ? await (supabase.from as any)("pcmso_profissionais")
        .select("profissional_id, atribuicao")
        .eq("pcmso_id", pcmso.id)
    : { data: [], error: null };
  if (res.error) {
    // Tabela ainda não criada: comportamento antigo, sem as repetições.
    const coord = cadastros.find((c) => c.id === coordId);
    const unicos = unicosPorRegistro(cadastros, [coordId]);
    atribuicoes = unicos
      .filter((c) => c.id !== coordId && (!coord || textoRegistro(c) !== textoRegistro(coord)))
      .map((c) => ({ profissional_id: c.id, atribuicao: "examinador" as const }));
  } else {
    atribuicoes = res.data || [];
  }

  const linhas: PcmsoMedicoExaminadorItem[] = montarHabilitados(cadastros, coordId, atribuicoes).map((h) => ({
    nome: h.nome,
    registro: h.registro,
    atribuicoes: textoAtribuicoes(h.atribuicoes),
  }));

  // Coordenador digitado à mão (sem cadastro): entra no topo, uma vez.
  if (!coordId && coordenadorDigitado.nome) {
    linhas.unshift({
      nome: coordenadorDigitado.nome,
      registro: textoRegistro({ crm: coordenadorDigitado.crm, uf_crm: coordenadorDigitado.uf }),
      atribuicoes: "Médico Coordenador",
    });
  }
  return linhas;
}

export interface PcmsoAcaoCronogramaItem {
  id: string;
  acao: string;
  responsavel: string | null;
  data_planejada: string | null;
  status: string;
  observacoes: string | null;
}

export interface PcmsoRiscoTabelaG91 {
  agente: string;
  fonte: string;
  danos: string;
  meioPropagacao: string;
  formaExposicao: string;
}

export interface PcmsoFichaExameG91 {
  numero: string;
  setor: string;
  funcoes: string[];
  riscosFisicos: PcmsoRiscoTabelaG91[];
  riscosQuimicos: PcmsoRiscoTabelaG91[];
  riscosBiologicos: PcmsoRiscoTabelaG91[];
  riscosErgonomicos: PcmsoRiscoTabelaG91[];
  riscosAcidentes: PcmsoRiscoTabelaG91[];
  exames: {
    codigo: string;
    nome: string;
    adm: string;
    periodico: string;
    rt: string;
    mdf: string;
    dem: string;
  }[];
}

export interface PcmsoQuadroLaboralItem {
  fichaNumero: string;
  setor: string;
  funcoes: string[];
}

export interface PcmsoAtividadeItem {
  setor: string;
  funcao: string;
  descricao: string;
}

export interface PcmsoPdfContext {
  pcmso: any;
  empresa: {
    id: string;
    nome: string;
    nome_fantasia?: string | null;
    cnpj?: string | null;
    cnae_principal?: string | null;
    /** Os CNAE secundários, já em texto. O nome é herdado; o conteúdo é este. */
    cnae_descricao?: string | null;
    cnae_secundario?: string | null;
    grau_risco?: number | string | null;
    telefone?: string | null;
    email?: string | null;
    endereco_completo?: string | null;
    logradouro?: string | null;
    numero?: string | null;
    bairro?: string | null;
    cidade?: string | null;
    uf?: string | null;
    cep?: string | null;
    logo_url?: string | null;
  };
  emissor: any;
  emissorLogoDataUrl?: string | null;
  empresaLogoDataUrl?: string | null;
  medicoCoordenador: {
    nome: string;
    crm: string;
    uf: string;
  };
  medicosExaminadores: PcmsoMedicoExaminadorItem[];
  ambientes: PcmsoAmbienteItem[];
  cargos: PcmsoCargoItem[];
  fichasExame: PcmsoFichaExameG91[];
  quadroLaboral: PcmsoQuadroLaboralItem[];
  atividadesLista: PcmsoAtividadeItem[];
  cronograma: PcmsoAcaoCronogramaItem[];
  relatorioAnaliticoTexto: string;
  estatisticasAsos: {
    total: number;
    aptos: number;
    restricoes: number;
    inaptos: number;
    admissional: number;
    periodico: number;
    demissional: number;
    retorno: number;
    mudanca: number;
  };
}

/**
 * Texto de célula: sem quebra de linha e sem espaço sobrando. A quebra
 * vinda do cadastro empurrava a linha da tabela para uma altura que o
 * cálculo da página não previa.
 */
const textoCurto = (v: unknown): string =>
  v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim();

export async function carregarPcmsoPdfContexto(pcmsoId: string): Promise<PcmsoPdfContext> {
  // 1. Busca documento PCMSO
  const { data: pcmso, error: errPcmso } = await (supabase.from as any)("pcmso_documentos")
    .select("*")
    .eq("id", pcmsoId)
    .single();

  if (errPcmso || !pcmso) {
    throw new Error("Documento PCMSO não encontrado: " + (errPcmso?.message || ""));
  }

  const empresaId = pcmso.empresa_id;

  // 2. Busca dados da empresa e emissor
  const [empRes, emissor] = await Promise.all([
    (supabase.from as any)("empresa_config")
      .select("*")
      .eq("id", empresaId)
      .maybeSingle(),
    carregarEmissor(),
  ]);

  const empData = empRes.data || {};
  const enderecoParts = [
    empData.logradouro ? `${empData.logradouro}, nº ${empData.numero || "S/N"}` : empData.endereco,
    empData.bairro ? `Bairro ${empData.bairro}` : null,
    empData.cidade && empData.uf ? `${empData.cidade} - ${empData.uf}` : (empData.cidade || empData.uf),
    empData.cep ? `CEP: ${empData.cep}` : null,
  ].filter(Boolean);

  const empresaFormatada = {
    id: empresaId,
    nome: empData.nome || "Empresa",
    nome_fantasia: empData.nome_fantasia,
    cnpj: empData.cnpj,
    cnae_principal: empData.cnae_principal,
    /*
     * Secundários separados do principal. Juntos no mesmo campo, o documento
     * saía "14.12-6-01 - 14.12-6-03;47.55-5-01;47.55-5-02" — e quem lê não tem
     * como saber onde termina um e começa o outro.
     */
    cnae_descricao: empData.cnae_secundario || null,
    cnae_secundario: Array.isArray(empData.cnae_secundario)
      ? empData.cnae_secundario.filter(Boolean).join("; ")
      : (empData.cnae_secundario || null),
    grau_risco: empData.grau_risco || 2,
    telefone: empData.telefone,
    email: empData.email,
    endereco_completo: enderecoParts.join(", ") || empData.endereco || "Endereço não informado",
    logradouro: empData.logradouro,
    numero: empData.numero,
    bairro: empData.bairro,
    cidade: empData.cidade,
    uf: empData.uf,
    cep: empData.cep,
    logo_url: empData.logo_url,
  };

  // 3. Médico Coordenador — vem do próprio PCMSO. Sem valor presumido:
  // antes, sem médico, o PDF saía com um médico fixo no código.
  let medicoCoord = {
    nome: padronizarNome(pcmso.medico_nome),
    crm: pcmso.medico_crm || "",
    uf: pcmso.medico_uf || "",
  };

  if (pcmso.medico_coordenador_id) {
    const { data: medData } = await (supabase.from as any)("aso_medicos")
      .select("nome, crm, uf_crm")
      .eq("id", pcmso.medico_coordenador_id)
      .maybeSingle();

    if (medData) {
      medicoCoord = {
        nome: padronizarNome(medData.nome) || medicoCoord.nome,
        crm: medData.crm || medicoCoord.crm,
        uf: medData.uf_crm || medicoCoord.uf,
      };
    }
  }

  // 4. Profissionais habilitados DESTE PCMSO (uma linha por registro).
  const medicosExaminadores = await carregarProfissionaisHabilitados(pcmso, empresaId, medicoCoord);

  // 5. Ambientes
  const { data: ambientesRaw } = await (supabase.from as any)("sst_ambientes")
    .select("id, nome, descricao")
    .eq("empresa_id", empresaId)
    .order("nome");

  const ambientes: PcmsoAmbienteItem[] = (ambientesRaw && ambientesRaw.length > 0)
    ? ambientesRaw.map((a: any) => ({
        id: a.id,
        nome: a.nome,
        descricao: a.descricao || `Ambiente operacional destinado às atividades de ${a.nome.toLowerCase()}.`,
      }))
    : [
        { id: "1", nome: "ALMOXARIFADO", descricao: "Depósito para armazenagem de insumos e materiais; prateleiras altas, circulação constante, movimentação de cargas." },
        { id: "2", nome: "ATELIER", descricao: "Atelier de moda, com mesas de modelagem, máquinas de costura, iluminação artificial e ventilação natural/forçada." },
        { id: "3", nome: "COMERCIAL", descricao: "Atendimento em loja e/ou escritório; ambiente com fluxo de clientes e uso de sistemas de venda." },
        { id: "4", nome: "CORTE", descricao: "Área ampla de corte de tecidos; ambiente com mesas de corte, movimentação de materiais e ruído de máquinas." },
        { id: "5", nome: "COSTURA", descricao: "Processo de confecção em máquinas de costura industriais; ambiente fechado, com iluminação artificial, ruído moderado e ventilação natural/forçada." },
        { id: "6", nome: "COZINHA", descricao: "Preparo e manipulação de alimentos, higienização de utensílios e equipamentos, utilização de fogões, fornos e panelas em ambiente interno com ventilação e iluminação artificial." },
        { id: "7", nome: "EMBALAGEM / EXPEDIÇÃO", descricao: "Área de embalagem e estocagem; movimentação manual de volumes e caixas; risco de quedas e escorregões." },
        { id: "8", nome: "ESCRITÓRIO", descricao: "Escritório administrativo; ambiente climatizado, iluminação artificial, mesas e computadores." },
        { id: "9", nome: "LIMPEZA", descricao: "Limpeza e higienização de áreas internas, banheiros, copa e setores produtivos; varrição, lavagem e desinfecção de pisos; manuseio de produtos de limpeza." },
        { id: "10", nome: "LOJA", descricao: "Loja de varejo e atacado, ambiente climatizado, com exposição a clientes e movimentação de mercadorias leves." },
        { id: "11", nome: "MARKETING", descricao: "Estúdio fotográfico e escritório de criação; iluminação artificial, computadores e equipamentos audiovisuais." },
        { id: "12", nome: "PCP", descricao: "Planejamento e controle da produção em escritório; ambiente climatizado, iluminação artificial, uso de computadores." },
        { id: "13", nome: "SEPARAÇÃO", descricao: "Área destinada à separação de peças; iluminação artificial, movimentação de pilhas de tecidos." },
      ];

  // 6. Cargos, Atividades e Riscos (Integrado com PGR Base)
  const pgrBaseId = pcmso.pgr_base_id;
  const [funcoesRaw, ghesData, gheFuncoesData, inventarioRaw, setoresRaw, gheExamesRaw] =
    await Promise.all([
    (supabase.from as any)("sst_funcoes")
      .select("id, nome, setor_id, cbo, descricao_atividades")
      .eq("empresa_id", empresaId)
      .order("nome"),
    (supabase.from as any)("ghe_ges")
      .select("id, codigo, nome, setor")
      .eq("empresa_id", empresaId),
    (supabase.from as any)("ghe_funcoes")
      .select("ghe_id, nome_funcao, funcao_id")
      .eq("empresa_id", empresaId),
    pgrBaseId
      ? (supabase.from as any)("pgr_inventario_itens")
          .select("*")
          .eq("pgr_id", pgrBaseId)
      : Promise.resolve({ data: [] }),
    /*
     * Os setores, para traduzir o `setor_id` da função em NOME.
     *
     * A função guarda o id; sem esta consulta, o documento imprimia o id como
     * se fosse o nome do setor — saiu assim de verdade: "01 — SETOR:
     * 04F209F2-F0FF-4264-AC84-4E80AA1C57A2".
     */
    (supabase.from as any)("sst_setores")
      .select("id, nome")
      .eq("empresa_id", empresaId),
    (supabase.from as any)("ghe_exames")
      .select("*")
      .eq("empresa_id", empresaId),
  ]);

  const gheExamesList = (gheExamesRaw?.data || []) as any[];

  /** setor_id -> nome do setor. */
  const nomeDoSetor = new Map<string, string>();
  const mapaSetoresPorId = new Map<string, string>();
  for (const st of (setoresRaw?.data || []) as any[]) {
    if (st?.id && (st.nome || "").trim()) {
      const n = String(st.nome).trim();
      nomeDoSetor.set(st.id, n);
      mapaSetoresPorId.set(st.id, n.toUpperCase());
    }
  }

  const funcoesList = (funcoesRaw.data || []) as any[];
  const invItens = (inventarioRaw.data || []) as any[];

  // Montagem estruturada dos cargos com base no inventário e funções cadastradas
  let cargos: PcmsoCargoItem[] = [];

  if (funcoesList.length > 0) {
    /*
     * Um cargo por NOME **E SETOR**, não por nome.
     *
     * "Ajudante de Confecção" está cadastrado sete vezes nesta empresa — uma
     * em cada setor: SEPARAÇÃO, ALMOXARIFADO, COMERCIAL, CORTE, COSTURA,
     * EMBALAGEM/EXPEDIÇÃO e PCP. Agrupando só pelo nome, os sete viravam um
     * cargo só, que recolhia os riscos dos SETE setores e caía numa ficha
     * única: a ficha do CORTE saía com seis riscos ergonômicos e quatro de
     * acidentes, enquanto o PGR dá ao CORTE um único risco de acidente.
     *
     * Mesma função em setores diferentes é exposição diferente — é o que o
     * GES do PGR separa, e o PCMSO tem de separar igual.
     */
    const mapaCargos = new Map<string, any[]>();
    for (const fn of funcoesList) {
      const nomeNorm = (fn.nome || "").trim().toUpperCase().replace(/\s+/g, " ");
      if (!nomeNorm) continue;
      const setorDaFuncao = (nomeDoSetor.get(fn.setor_id) || "").trim().toUpperCase();
      const chave = `${nomeNorm}@@${setorDaFuncao}`;
      const arr = mapaCargos.get(chave) || [];
      arr.push(fn);
      mapaCargos.set(chave, arr);
    }

    cargos = Array.from(mapaCargos.entries()).map(([chaveCargo, funcoesDoGrupo]) => {
      const [nomeCargo, setorDoCargo] = chaveCargo.split("@@");
      const nomeNorm = nomeCargo.toLowerCase();
      const setorNorm = (setorDoCargo || "").toLowerCase();

      // Ambientes consolidados de todas as variações do cargo
      const ambSet = new Set<string>();
      funcoesDoGrupo.forEach((fn) => {
        const matches = ambientes.filter((a) =>
          nomeNorm.includes(a.nome.toLowerCase()) ||
          (fn.descricao_atividades || "").toLowerCase().includes(a.nome.toLowerCase())
        );
        matches.forEach((m) => ambSet.add(m.nome));
      });
      const ambNomes = ambSet.size > 0 ? Array.from(ambSet) : [ambientes[0]?.nome || "GERAL"];

      // Atividades consolidadas (escolhe a mais detalhada cadastrada)
      let atividades = "";
      for (const fn of funcoesDoGrupo) {
        if (fn.descricao_atividades && fn.descricao_atividades.length > atividades.length) {
          atividades = fn.descricao_atividades.trim();
        }
      }

      /*
       * Sem descrição cadastrada, a descrição fica VAZIA.
       *
       * Havia aqui um texto por palavra no nome do cargo: quem não cadastrasse
       * a rotina da costureira recebia "Operar máquinas de costura, acabamento
       * de peças, movimentação manual de tecidos" — uma descrição do trabalho
       * de outra pessoa, impressa como se fosse o da empresa dela. E a
       * descrição das atividades é o que fundamenta o enquadramento de risco.
       *
       * Vazio aparece como "Não informado" e mostra o que falta cadastrar.
       */


      // Mapear riscos do inventário do PGR correspondentes à função
      /*
       * Os itens do inventário DESTE cargo.
       *
       * A comparação é exata, nome por nome. Era por "contém" sobre a lista
       * inteira de funções juntas num texto só, e aí "AJUDANTE" casava com
       * "AJUDANTE DE CONFECÇÃO": o cargo herdava riscos de outro cargo e o
       * PCMSO somava exposições que o PGR não dá àquela função.
       *
       * A reserva pelo SETOR também é exata: antes "COSTURA" casava com
       * "COSTURA E ACABAMENTO" e com qualquer setor que a contivesse.
       */
      const igual = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
      const riscosDoCargo = invItens.filter((it: any) => {
        const funcoesDoItem = Array.isArray(it.funcoes_snapshot)
          ? it.funcoes_snapshot.map(igual)
          : [];
        const temAFuncao = funcoesDoItem.includes(nomeNorm);
        /*
         * E o item tem de ser DO MESMO SETOR do cargo. Sem esta parte, o
         * "Ajudante de Confecção do CORTE" levava para a ficha do corte os
         * riscos que o PGR deu ao ajudante da COSTURA, do PCP e dos outros
         * cinco setores onde a mesma função existe.
         *
         * Cargo sem setor cadastrado não tem com que comparar: aí vale só a
         * função, como antes.
         */
        if (!setorNorm) return temAFuncao || igual(it.setor) === nomeNorm;
        return temAFuncao && igual(it.setor) === setorNorm;
      });

      // Deduplicação de riscos por agente
      const deduplicarRiscos = (itens: any[]) => {
        const vistos = new Set<string>();
        return itens.filter((i) => {
          const k = i.agente.toLowerCase().trim();
          if (vistos.has(k)) return false;
          vistos.add(k);
          return true;
        });
      };

      const riscosAcidentesRaw: any[] = [];
      /*
       * Texto de célula: sem quebra de linha e sem espaço sobrando. A quebra
       * vinda do cadastro empurrava a linha da tabela para uma altura que o
       * cálculo da página não previa.
       */
      const textoCurto = (v: unknown): string =>
        v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim();

      const riscosErgonomicosRaw: any[] = [];
      const riscosQuimicosRaw: any[] = [];
      const riscosFisicosRaw: any[] = [];
      const riscosBiologicosRaw: any[] = [];

      riscosDoCargo.forEach((r: any) => {
        const grupo = (r.grupo || "").toLowerCase();
        const obj = {
          agente: r.tipo_agente || r.perigo_descricao || "Agente identificado",
          /*
           * Fonte geradora é "máquina de costura", "produto de limpeza" — o que
           * ORIGINA o risco. Faltando o campo, o código caía no texto do
           * processo, e a coluna recebia o parágrafo inteiro da atividade: no
           * PCMSO emitido em 10/2026 havia células de quinze linhas descrevendo
           * a rotina de limpeza como "fonte geradora" do piso molhado.
           *
           * Sem o dado, a coluna diz que falta. Encher com o texto errado é
           * pior: esconde a lacuna e ainda compromete a leitura do documento.
           */
          fonte: textoCurto(r.fonte_geradora) || "Não informado",
          metodologia: "Critério Qualitativo.",
          /* Vem como lista no banco; juntar evita o "a,b,c" grudado. */
          medidas: Array.isArray(r.controles_existentes)
            ? r.controles_existentes.filter(Boolean).join("; ") || "Treinamento e medidas administrativas"
            : (textoCurto(r.controles_existentes) || "Treinamento e medidas administrativas"),
          danos: textoCurto(r.lesoes) || "Possíveis danos à saúde e integridade física",
        };
        if (grupo.includes("acid") || grupo.includes("mecan")) riscosAcidentesRaw.push(obj);
        else if (grupo.includes("ergo")) riscosErgonomicosRaw.push(obj);
        else if (grupo.includes("quim")) riscosQuimicosRaw.push(obj);
        else if (grupo.includes("fisi")) riscosFisicosRaw.push(obj);
        else if (grupo.includes("biol")) riscosBiologicosRaw.push(obj);
      });

      /*
       * O PGR é a fonte. O PCMSO não acrescenta risco nenhum.
       *
       * Havia aqui três blocos que INJETAVAM riscos quando o inventário não
       * trazia nenhum daquele grupo, escolhidos por palavra no nome do cargo:
       * "costureira" ganhava "Cortes / Perfurações — Máquinas de costura",
       * "escritório" ganhava "Sobrecarga / Pressão por prazos", "limpeza"
       * ganhava "Produtos de limpeza". Nenhum deles existia no PGR da empresa.
       *
       * Era por isso que o PCMSO saía com MAIS riscos que o PGR da mesma
       * empresa — e um documento médico que afirma exposição que o inventário
       * não reconhece contradiz o documento que deveria refletir.
       *
       * Grupo sem risco no inventário sai como "Ausência de Fator de Risco",
       * que é o que a tabela já escreve quando a lista vem vazia. Se o risco
       * existe e não está no PGR, o lugar de corrigir é o inventário.
       */

      /*
       * Exame complementar sai do RISCO, não do nome do cargo.
       *
       * Antes era por palavra: "cozinh" ganhava Glicemia e Hemograma,
       * "limpeza" ganhava Hemograma, "corte" ganhava Audiometria. Prescrever
       * exame pelo texto do cargo não é critério médico — e o cargo CORTADOR
       * recebia audiometria mesmo sem ruído nenhum no inventário, enquanto
       * quem tem ruído e não se chama "corte" não recebia.
       *
       * Fica só a regra que a norma amarra ao risco: exposição a RUÍDO exige
       * audiometria (NR-07, Anexo II). Ela sai do inventário do PGR, que é a
       * fonte — mesma regra do resto do documento.
       *
       * Qualquer outro exame é decisão do médico coordenador. Se a consultoria
       * quiser um protocolo fixo por função, o lugar dele é o cadastro, não o
       * código: assim o médico vê, revisa e assina o que prescreveu.
       */
      const examesComp: PcmsoCargoItem["examesComplementares"] = [];
      const temRuido = riscosDoCargo.some((it: any) => {
        const texto = `${it.tipo_agente || ""} ${it.perigo_descricao || ""}`
          .toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return texto.includes("ruido");
      });
      if (temRuido) {
        examesComp.push({
          nome: "Audiometria Tonal e Vocal",
          codigoEsocial: "0281",
          /* Anexo II, item 4.1: na admissão, anualmente e na demissão. */
          periodicidade: "Admissional, anual e demissional (NR-07, Anexo II, item 4.1)",
          fazerAdmissional: true,
          fazerPeriodico: true,
          /*
           * A demissional faltava. O Anexo II a exige na alínea "c", e a 4.1.1
           * ainda aceita exame feito até 120 dias antes do fim do contrato.
           */
          fazerDemissional: true,
        });
      }

      // Resolve o nome do setor pelo mapa de setores cadastrados
      let setorResolvido = "";
      for (const fn of funcoesDoGrupo) {
        if (fn.setor_id) {
          const nomeMapeado = mapaSetoresPorId.get(fn.setor_id);
          if (nomeMapeado) {
            setorResolvido = nomeMapeado;
            break;
          }
        }
      }
      if (!setorResolvido) {
        setorResolvido = funcoesDoGrupo[0].setor_id || "Operacional";
      }

      return {
        id: funcoesDoGrupo[0].id,
        nome: nomeCargo,
        /*
         * NOME do setor, nunca o id. A função guarda `setor_id`; passar o id
         * adiante fazia o PCMSO imprimir um UUID no cabeçalho da ficha.
         * Sem setor cadastrado fica vazio, e as palavras-chave de
         * `mapearSetorCanonico` decidem — que é o caso em que elas servem.
         */
        setor: setorResolvido && !/^[0-9a-f-]{36}$/i.test(setorResolvido)
          ? setorResolvido
          : (setorDoCargo && !/^[0-9a-f-]{36}$/i.test(setorDoCargo) ? setorDoCargo : ""),
        ambientes: ambNomes,
        atividades,
        exameClinicoPeriodicidade: "O periódico será feito a cada 12 meses.",
        examesComplementares: examesComp,
        riscosAcidentes: deduplicarRiscos(riscosAcidentesRaw),
        riscosErgonomicos: deduplicarRiscos(riscosErgonomicosRaw),
        riscosQuimicos: deduplicarRiscos(riscosQuimicosRaw),
        riscosFisicos: deduplicarRiscos(riscosFisicosRaw),
        riscosBiologicos: deduplicarRiscos(riscosBiologicosRaw),
      };
    });
  }

  /*
   * Empresa sem função cadastrada gera um PCMSO SEM fichas.
   *
   * Havia aqui uma lista fixa de cargos e riscos, copiada de um documento
   * modelo: AJUDANTE, COSTUREIRA, CORTADOR, com "Cortes / Partes móveis —
   * Máquinas de corte" e companhia. Qualquer empresa sem cadastro recebia um
   * PCMSO descrevendo uma confecção que não é a dela — assinado por um médico
   * e entregue a uma fiscalização.
   *
   * Documento vazio mostra que falta cadastrar. Documento inventado parece
   * pronto, e é o erro que ninguém percebe a tempo.
   */

  // 7. Cronograma de Ações
  const { data: acoesCronRaw } = await (supabase.from as any)("pcmso_cronograma_acoes")
    .select("*")
    .eq("pcmso_id", pcmsoId)
    .order("data_planejada", { ascending: true });

  const cronograma: PcmsoAcaoCronogramaItem[] = (acoesCronRaw && acoesCronRaw.length > 0)
    ? acoesCronRaw.map((a: any) => ({
        id: a.id,
        acao: a.acao,
        responsavel: a.responsavel || "Direção da empresa",
        data_planejada: a.data_planejada,
        status: a.status || "Planejado",
        observacoes: a.observacoes,
      }))
    : [
        {
          id: "cr1",
          acao: "Aprovação do Programa",
          responsavel: "Direção da empresa",
          data_planejada: pcmso.data_vigencia_inicio,
          status: "Concluído",
          observacoes: "Verificar condições de exequibilidade do Programa.",
        },
        {
          id: "cr2",
          acao: "Contratar empresa para elaboração e gestão do Programa",
          responsavel: "Direção da empresa",
          data_planejada: pcmso.data_vigencia_inicio,
          status: "Concluído",
          observacoes: "Atendimento às determinações da Norma Regulamentadora NR-07.",
        },
        {
          id: "cr3",
          acao: "Realizar o Atestado de Saúde Ocupacional (ASO) periódico",
          responsavel: "Clínica de Medicina do Trabalho / Direção",
          data_planejada: pcmso.data_vigencia_fim,
          status: "Em andamento",
          observacoes: "Direcionar colaboradores aos exames periódicos em clínica credenciada.",
        },
        {
          id: "cr4",
          acao: "Levantar as informações para elaboração do Relatório Anual",
          responsavel: "Médico Coordenador / Direção",
          data_planejada: pcmso.data_vigencia_fim,
          status: "Planejado",
          observacoes: "Balanço estatístico das avaliações e emissões de ASO.",
        },
      ];

  // 8. Estatísticas dos ASOs da empresa para o Relatório Analítico
  const { data: asosData } = await (supabase.from as any)("asos")
    .select("tipo_exame, status_aptidao, status")
    .eq("empresa_id", empresaId)
    .neq("status", "cancelado");

  const asosList = (asosData || []) as any[];
  const estatisticasAsos = {
    total: asosList.length,
    aptos: asosList.filter((a) => a.status_aptidao === "apto").length,
    restricoes: asosList.filter((a) => a.status_aptidao === "apto_restricao").length,
    inaptos: asosList.filter((a) => a.status_aptidao === "inapto").length,
    admissional: asosList.filter((a) => a.tipo_exame === "admissional").length,
    periodico: asosList.filter((a) => a.tipo_exame === "periodico").length,
    demissional: asosList.filter((a) => a.tipo_exame === "demissional").length,
    retorno: asosList.filter((a) => a.tipo_exame === "retorno").length,
    mudanca: asosList.filter((a) => a.tipo_exame === "mudanca_risco").length,
  };

  // 9. Logos
  const [emissorLogoDataUrl, empresaLogoDataUrl] = await Promise.all([
    emissor?.logo_url ? carregarLogoDataUrl(emissor.logo_url) : Promise.resolve(null),
    empresaFormatada.logo_url ? carregarLogoDataUrl(empresaFormatada.logo_url) : Promise.resolve(null),
  ]);

  // 10. Geração das Fichas de Exame no padrão da G91
  /*
   * Em que ficha cada cargo entra.
   *
   * REGRA: manda o SETOR CADASTRADO. Antes mandava uma lista de palavras-chave
   * e tudo que não casasse caía em "ADMINISTRAÇÃO E GESTÃO" — o PCMSO saía com
   * 6 setores inventados pelo código enquanto o PGR da mesma empresa tinha 13
   * GES cadastrados. Dois documentos contando histórias diferentes da mesma
   * empresa é o que uma fiscalização encontra primeiro.
   *
   * O estrago era concreto: CORTADOR não ia para CORTE porque a palavra
   * procurada era "corte" e o cargo é "cortador" — ia para a Administração,
   * levando junto o risco "Cortes / Perfurações — Máquinas de costura". O
   * setor administrativo aparecia com máquina de costura e amputação.
   *
   * As palavras-chave ficam só para o cargo SEM setor cadastrado: aí não há de
   * onde tirar a resposta, e um palpite declarado é melhor que jogar tudo no
   * administrativo.
   */
  const mapearSetorCanonico = (nome: string, setorOriginal?: string | null): string => {
    const cadastrado = (setorOriginal || "").trim();
    /*
     * Id nunca é nome.
     *
     * O PCMSO v1_4 saiu com "01 — SETOR: 04F209F2-F0FF-4264-AC84-..." porque o
     * campo trazia o `setor_id` e esta função o aceitou como nome. A tradução
     * para nome foi corrigida na origem; esta trava fica porque o documento
     * NÃO PODE imprimir um identificador interno, venha ele de onde vier.
     */
    const PARECE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (cadastrado && !PARECE_ID.test(cadastrado)) return cadastrado.toUpperCase();

    const s = ((setorOriginal || "") + " " + nome).toLowerCase();
    if (s.includes("cozinh") || s.includes("alimento") || s.includes("refei")) return "COZINHA";
    if (s.includes("limpeza") || s.includes("serviços gerais") || s.includes("faxin") || s.includes("higien")) return "LIMPEZA E HIGIENIZAÇÃO";
    if (s.includes("corte") || s.includes("enfesto")) return "CORTE";
    if (s.includes("costur") || s.includes("pilotag") || s.includes("acabamento")) return "COSTURA";
    if (s.includes("embal") || s.includes("expedi") || s.includes("almoxarif") || s.includes("separ")) return "SEPARAÇÃO, ALMOXARIFADO E EXPEDIÇÃO";
    if (s.includes("loja") || s.includes("comercial") || s.includes("venda") || s.includes("atend") || s.includes("caixa") || s.includes("market") || s.includes("foto") || s.includes("design")) return "COMERCIAL E ATENDIMENTO";
    return "ADMINISTRAÇÃO E GESTÃO";
  };

  const gruposFichas = new Map<string, PcmsoCargoItem[]>();
  cargos.forEach((c) => {
    const setorCan = mapearSetorCanonico(c.nome, c.setor);
    const arr = gruposFichas.get(setorCan) || [];
    arr.push(c);
    gruposFichas.set(setorCan, arr);
  });

  const ausenteObj = {
    agente: "Ausência de Fator de Risco",
    fonte: "Não se aplica",
    danos: "Não se aplica",
    meioPropagacao: "Não se aplica",
    formaExposicao: "Não se aplica",
  };

  const extrairNumGes = (cod?: string | null): number => {
    if (!cod) return 9999;
    const num = String(cod).replace(/\D/g, "");
    return num ? parseInt(num, 10) : 9999;
  };

  const ghesList = (ghesData?.data || []) as any[];
  let fichasExame: PcmsoFichaExameG91[] = [];

  if (ghesList.length > 0) {
    /*
     * ORDEM ESTRITA DO GES (NR-07 / NR-01 articulados):
     * As Fichas de Exame e o Quadro Laboral DEVEM seguir rigorosamente
     * a ordem numérica dos Grupos Homogêneos de Exposição (GES 01, 02, 03... N).
     */
    const ghesOrdenados = [...ghesList].sort((a, b) => {
      const na = extrairNumGes(a.codigo);
      const nb = extrairNumGes(b.codigo);
      if (na !== nb) return na - nb;
      return String(a.codigo || "").localeCompare(String(b.codigo || ""));
    });

    fichasExame = ghesOrdenados.map((ges, idx) => {
      const numGes = extrairNumGes(ges.codigo);
      const numFicha = numGes < 9999 ? String(numGes).padStart(2, "0") : String(idx + 1).padStart(2, "0");

      // 1. Identifica o Setor Oficial do GES
      const itemPgr = invItens.find((it: any) => it.ghe_id === ges.id && it.setor);
      let setorNome = itemPgr ? itemPgr.setor.trim() : "";
      if (!setorNome && ges.setor) setorNome = ges.setor.trim();
      if (!setorNome && ges.nome && !/^\d+$/.test(ges.nome.trim())) setorNome = ges.nome.trim();
      if (setorNome && mapaSetoresPorId.has(setorNome)) {
        setorNome = mapaSetoresPorId.get(setorNome)!;
      }
      if (!setorNome) {
        setorNome = `GES ${numFicha}`;
      }
      setorNome = setorNome.toUpperCase().trim();

      // 2. Funções pertencentes a este GES
      const normalizarNomeFuncao = (s: string) =>
        (s || "").replace(/[,;]+$/, "").replace(/\s+/g, " ").trim().toUpperCase();

      const fnsGhe = (gheFuncoesData?.data || [])
        .filter((f: any) => f.ghe_id === ges.id)
        .map((f: any) => normalizarNomeFuncao(f.nome_funcao))
        .filter(Boolean);

      const fnsSnapshot = invItens
        .filter((it: any) => it.ghe_id === ges.id)
        .flatMap((it: any) => (Array.isArray(it.funcoes_snapshot) ? it.funcoes_snapshot : [it.funcoes_snapshot]))
        .map((f: any) => normalizarNomeFuncao(f))
        .filter(Boolean);

      const fnsCargos = cargos
        .filter((c: any) => c.setor && c.setor.toUpperCase().trim() === setorNome)
        .map((c: any) => normalizarNomeFuncao(c.nome));

      const funcoesSet = new Set<string>([...fnsGhe, ...fnsSnapshot, ...fnsCargos]);
      const funcoesNomes = Array.from(funcoesSet).sort((a, b) => a.localeCompare(b));

      // 3. Riscos do GES
      const riscosDoGes = invItens.filter((it: any) => {
        if (it.ghe_id === ges.id) return true;
        if (it.setor && it.setor.toUpperCase().trim() === setorNome) return true;
        return false;
      });

      const consolidarGrupo = (
        grupoFiltro: string,
        tipo: "riscosFisicos" | "riscosQuimicos" | "riscosBiologicos" | "riscosErgonomicos" | "riscosAcidentes"
      ): PcmsoRiscoTabelaG91[] => {
        const itensGrupo = riscosDoGes.filter((r: any) => (r.grupo || "").toLowerCase().includes(grupoFiltro));
        const vistos = new Set<string>();
        const resultado: PcmsoRiscoTabelaG91[] = [];

        itensGrupo.forEach((r: any) => {
          const agente = (r.tipo_agente || r.perigo_descricao || "Agente identificado").trim();
          const k = agente.toLowerCase();
          if (!vistos.has(k)) {
            vistos.add(k);
            resultado.push({
              agente,
              fonte: textoCurto(r.fonte_geradora) || textoCurto(r.perigo_descricao) || "Não informado",
              danos: textoCurto(r.lesoes) || "Possíveis danos à saúde e integridade física",
              meioPropagacao: grupoFiltro.includes("quim") || grupoFiltro.includes("biol") ? "Ar / Contato dérmico" : "Não se aplica",
              formaExposicao: "Habitual / Intermitente",
            });
          }
        });

        if (resultado.length === 0) {
          const cargosDoSetor = cargos.filter((c: any) => c.setor && c.setor.toUpperCase().trim() === setorNome);
          const todos = cargosDoSetor.flatMap((c) => c[tipo] || []);
          todos.forEach((r) => {
            const k = (r.agente || "").toLowerCase().trim();
            if (!vistos.has(k)) {
              vistos.add(k);
              resultado.push({
                agente: r.agente,
                fonte: r.fonte,
                danos: r.danos,
                meioPropagacao: tipo === "riscosQuimicos" || tipo === "riscosBiologicos" ? "Ar / Contato dérmico" : "Não se aplica",
                formaExposicao: "Habitual / Intermitente",
              });
            }
          });
        }

        return resultado.length > 0 ? resultado : [ausenteObj];
      };

      const rf = consolidarGrupo("fisi", "riscosFisicos");
      const rq = consolidarGrupo("quim", "riscosQuimicos");
      const rb = consolidarGrupo("biol", "riscosBiologicos");
      const re = consolidarGrupo("ergo", "riscosErgonomicos");
      const ra = consolidarGrupo("acid", "riscosAcidentes");

      /*
       * Periodicidade do exame clínico — NR-07, item 7.5.8, inciso II.
       * Exame bienal para setores sem nenhum risco ocupacional inventariado.
       */
      const temRiscoReal = [rf, rq, rb, re, ra].some((grupo) =>
        grupo.some((r) => r.agente !== ausenteObj.agente)
      );

      /*
       * EXAMES OCUPACIONAIS DA FICHA DO GES:
       * 1. Prioridade: Exames prescritos/customizados salvos na tabela `ghe_exames`
       * 2. Fallback: Base normativa da NR-07 baseada nos riscos reais do inventário
       */
      const temCustomizacaoExplicita = gheExamesList.some((e: any) => e.ghe_id === ges.id);
      const examesDoGesCustomizados = gheExamesList.filter(
        (e: any) => e.ghe_id === ges.id && e.codigo_exame !== "NENHUM"
      );
      let examesFicha: any[] = [];

      if (temCustomizacaoExplicita) {
        examesFicha = examesDoGesCustomizados.map((ex: any) => {
          let periodicidadeStr = "—";
          if (ex.periodico) {
            if (ex.periodicidade_meses === 6) periodicidadeStr = "Semestral";
            else if (ex.periodicidade_meses === 24) periodicidadeStr = "Bienal";
            else periodicidadeStr = "Anual";
          }

          return {
            codigo: ex.codigo_exame || "0295",
            nome: ex.nome_exame || "Avaliação Clínica Ocupacional",
            adm: ex.admissional ? "Sim" : "—",
            periodico: periodicidadeStr,
            rt: ex.retorno_trabalho ? "Sim" : "—",
            mdf: ex.mudanca_risco || ex.mudanca_funcao ? "Sim" : "—",
            dem: ex.demissional ? "Sim" : "—",
          };
        });
      } else {
        /*
         * Mesma sugestão que a Matriz de Saúde mostra, e que o Portal de
         * ASO usa — ver matrizSaudeDoGes.ts. A regra morava aqui dentro,
         * e o ASO lia outra tabela: o PCMSO saía com a lista cheia e o
         * ASO do mesmo colaborador saía sem exame nenhum.
         */
        const riscosParaSugestao = temRiscoReal
          ? riscosDoInventario(riscosDoGes)
          : [];
        examesFicha = examesSugeridosCompletos(riscosParaSugestao).map((e) => ({
          codigo: e.codigo,
          nome: e.nome,
          adm: e.admissional ? "Sim" : "—",
          periodico: e.periodico
            ? periodicidadeEmTexto(temRiscoReal ? e.periodicidadeMeses : 24)
            : "—",
          rt: e.retornoTrabalho ? "Sim" : "—",
          /*
           * O asterisco do exame clínico: a NR-07 só o exige na mudança
           * quando ela leva a risco diferente do atual (7.5.10).
           */
          mdf: e.codigo === "0295" ? "*" : (e.mudancaRisco ? "Sim" : "—"),
          dem: e.demissional ? "Sim" : "—",
        }));

        // Exames complementares dos cargos deste GES
        const cargosDoGes = cargos.filter((c: any) =>
          (c.setor && c.setor.toUpperCase().trim() === setorNome) ||
          funcoesNomes.includes(c.nome.toUpperCase().trim())
        );
        const vistosExames = new Set<string>(examesFicha.map((e) => e.codigo));
        cargosDoGes.forEach((c) => {
          (c.examesComplementares || []).forEach((ex) => {
            if (vistosExames.has(ex.codigoEsocial)) return;
            vistosExames.add(ex.codigoEsocial);
            examesFicha.push({
              codigo: ex.codigoEsocial,
              nome: ex.nome,
              adm: ex.fazerAdmissional ? "Sim" : "—",
              periodico: ex.periodicidade?.toLowerCase().includes("anual") ? "Anual" : "—",
              rt: ex.fazerRetorno ? "Sim" : "—",
              mdf: ex.fazerMudanca ? "Sim" : "—",
              dem: ex.fazerDemissional ? "Sim" : "—",
            });
          });
        });
      }

      return {
        numero: numFicha,
        setor: setorNome,
        funcoes: funcoesNomes,
        riscosFisicos: rf,
        riscosQuimicos: rq,
        riscosBiologicos: rb,
        riscosErgonomicos: re,
        riscosAcidentes: ra,
        exames: examesFicha,
      };
    });
  } else {
    // Fallback puro para caso a empresa não possua nenhum GES cadastrado
    const ordemSetores = [
      "ADMINISTRAÇÃO E GESTÃO",
      "COMERCIAL E ATENDIMENTO",
      "CORTE",
      "COSTURA",
      "SEPARAÇÃO, ALMOXARIFADO E EXPEDIÇÃO",
      "COZINHA",
      "LIMPEZA E HIGIENIZAÇÃO",
    ];

    const setoresOrdenados = Array.from(gruposFichas.keys()).sort((a, b) => {
      const ia = ordemSetores.indexOf(a);
      const ib = ordemSetores.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });

    fichasExame = setoresOrdenados.map((nomeSetor, idx) => {
      const numFicha = String(idx + 1).padStart(2, "0");
      const cargosDoGrupo = gruposFichas.get(nomeSetor) || [];
      const funcoesNomes = Array.from(new Set(cargosDoGrupo.map((c) => c.nome.toUpperCase())));

      const consolidar = (tipo: "riscosFisicos" | "riscosQuimicos" | "riscosBiologicos" | "riscosErgonomicos" | "riscosAcidentes") => {
        const todos = cargosDoGrupo.flatMap((c) => c[tipo] || []);
        const vistos = new Set<string>();
        const resultado: PcmsoRiscoTabelaG91[] = [];
        todos.forEach((r) => {
          const k = (r.agente || "").toLowerCase().trim();
          if (!vistos.has(k)) {
            vistos.add(k);
            resultado.push({
              agente: r.agente,
              fonte: r.fonte,
              danos: r.danos,
              meioPropagacao: tipo === "riscosQuimicos" || tipo === "riscosBiologicos" ? "Ar / Contato dérmico" : "Não se aplica",
              formaExposicao: "Habitual / Intermitente",
            });
          }
        });
        return resultado.length > 0 ? resultado : [ausenteObj];
      };

      const temRiscoReal = (["riscosFisicos", "riscosQuimicos", "riscosBiologicos",
        "riscosErgonomicos", "riscosAcidentes"] as const)
        .some((t) => consolidar(t).some((r) => r.agente !== ausenteObj.agente));

      const examesFicha = [
        {
          codigo: "0295",
          nome: "Avaliação Clínica Ocupacional (Anamnese e Exame físico)",
          adm: "Sim",
          periodico: temRiscoReal ? "Anual" : "Bienal",
          rt: "Sim",
          mdf: "*",
          dem: "Sim",
        },
      ];

      const vistosExames = new Set<string>();
      cargosDoGrupo.forEach((c) => {
        (c.examesComplementares || []).forEach((ex) => {
          if (vistosExames.has(ex.codigoEsocial)) return;
          vistosExames.add(ex.codigoEsocial);
          examesFicha.push({
            codigo: ex.codigoEsocial,
            nome: ex.nome,
            adm: ex.fazerAdmissional ? "Sim" : "—",
            periodico: ex.periodicidade?.toLowerCase().includes("anual") ? "Anual" : "—",
            rt: ex.fazerRetorno ? "Sim" : "—",
            mdf: ex.fazerMudanca ? "Sim" : "—",
            dem: ex.fazerDemissional ? "Sim" : "—",
          });
        });
      });

      return {
        numero: numFicha,
        setor: nomeSetor,
        funcoes: funcoesNomes,
        riscosFisicos: consolidar("riscosFisicos"),
        riscosQuimicos: consolidar("riscosQuimicos"),
        riscosBiologicos: consolidar("riscosBiologicos"),
        riscosErgonomicos: consolidar("riscosErgonomicos"),
        riscosAcidentes: consolidar("riscosAcidentes"),
        exames: examesFicha,
      };
    });
  }

  const quadroLaboral: PcmsoQuadroLaboralItem[] = fichasExame.map((f) => ({
    fichaNumero: f.numero,
    setor: f.setor,
    funcoes: f.funcoes,
  }));

  const ordemSetoresGes = fichasExame.map((f) => f.setor);

  const atividadesLista: PcmsoAtividadeItem[] = cargos.map((c) => {
    const nomeNorm = (c.nome || "").replace(/[,;]+$/, "").replace(/\s+/g, " ").trim().toUpperCase();
    const setorDoCargo = (c.setor && !/^[0-9a-f-]{36}$/i.test(c.setor))
      ? c.setor.toUpperCase().trim()
      : mapearSetorCanonico(c.nome, c.setor);

    return {
      setor: setorDoCargo,
      funcao: nomeNorm,
      descricao: c.atividades,
    };
  }).sort((a, b) => {
    const ia = ordemSetoresGes.indexOf(a.setor);
    const ib = ordemSetoresGes.indexOf(b.setor);
    if (ia !== -1 && ib !== -1) {
      if (ia !== ib) return ia - ib;
    } else if (ia !== -1) return -1;
    else if (ib !== -1) return 1;
    return a.setor.localeCompare(b.setor) || a.funcao.localeCompare(b.funcao);
  });

  return {
    pcmso,
    empresa: empresaFormatada,
    emissor,
    emissorLogoDataUrl,
    empresaLogoDataUrl,
    medicoCoordenador: medicoCoord,
    medicosExaminadores,
    ambientes,
    cargos,
    fichasExame,
    quadroLaboral,
    atividadesLista,
    cronograma,
    relatorioAnaliticoTexto: pcmso.relatorio_analitico || "",
    estatisticasAsos,
  };
}
