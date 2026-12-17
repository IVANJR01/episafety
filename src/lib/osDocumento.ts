/**
 * O conteúdo da Ordem de Serviço: o que entra em cada campo e como o texto
 * aparece no PDF.
 *
 * Por que existe (OS do GES-02 COSTURA, dezembro/2026):
 *   - A descrição da atividade não vinha sozinha. A tela só buscava a
 *     descrição da função no escopo "Por Função"; emitida "Por GES" ou
 *     "Por funcionário", o campo ficava vazio — mesmo com a função
 *     cadastrada e descrita — e o técnico colava o texto à mão.
 *   - O PDF mostrava a exposição como está no banco ("continua", sem
 *     acento), quebras de linha do texto colado no meio da frase e os
 *     riscos em texto corrido, sem os possíveis danos.
 *
 * Sem React, sem Supabase e sem jsPDF: só regra, para ser testada.
 */

/* ------------------------------------------------------------------ */
/* Descrição das atividades                                           */
/* ------------------------------------------------------------------ */

export type OrigemAtividades = "funcao" | "ges" | "manual" | "vazio";

/**
 * Qual texto vai no campo "Atividades desenvolvidas".
 *
 * Ordem de preferência: a descrição da FUNÇÃO (é o que a pessoa faz), a do
 * GES e, por último, nada. Vale para qualquer escopo — o escopo diz para
 * quem a OS é, não de onde vem a descrição.
 *
 * O que o técnico escreveu à mão não é apagado: só é trocado o texto que
 * está vazio ou que foi a própria tela que preencheu da última vez
 * (`ultimaAutomatica`).
 */
export function atividadesParaOs(entrada: {
  descricaoFuncao?: string | null;
  descricaoGes?: string | null;
  atual?: string | null;
  ultimaAutomatica?: string | null;
}): { texto: string; origem: OrigemAtividades } {
  const atual = (entrada.atual || "").trim();
  const ultima = (entrada.ultimaAutomatica || "").trim();
  const escritoAMao = atual !== "" && atual !== ultima;
  if (escritoAMao) return { texto: entrada.atual as string, origem: "manual" };

  const funcao = textoCorrido(entrada.descricaoFuncao);
  if (funcao) return { texto: funcao, origem: "funcao" };
  const ges = textoCorrido(entrada.descricaoGes);
  if (ges) return { texto: ges, origem: "ges" };
  return { texto: "", origem: "vazio" };
}

/* ------------------------------------------------------------------ */
/* Texto                                                              */
/* ------------------------------------------------------------------ */

/**
 * Junta as quebras de linha que caem no meio da frase.
 *
 * Texto colado de PDF ou de e-mail chega com uma quebra a cada linha
 * visual ("apoio às operações\nprodutivas"). Quebra depois de ponto final,
 * dois-pontos ou ponto e vírgula, ou linha que começa com marcador de
 * lista, é de propósito e fica. Linha em branco separa parágrafo e fica.
 */
export function textoCorrido(texto: string | null | undefined): string {
  const linhas = (texto || "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim());
  const saida: string[] = [];
  for (const linha of linhas) {
    if (!linha) {
      if (saida.length && saida[saida.length - 1] !== "") saida.push("");
      continue;
    }
    const anterior = saida[saida.length - 1];
    const comecaLista = /^([-•*–—]|\d+[.)])\s/.test(linha);
    const fimDeFrase = anterior !== undefined && /[.:;!?]$/.test(anterior);
    if (anterior && !comecaLista && !fimDeFrase) {
      saida[saida.length - 1] = `${anterior} ${linha}`;
    } else {
      saida.push(linha);
    }
  }
  while (saida.length && saida[saida.length - 1] === "") saida.pop();
  return saida.join("\n");
}

/** Exposição como gente escreve: o banco guarda o valor do enum. */
/*
 * "continua" sai "Permanente", a palavra do PGR (ver exposicaoDoInventario):
 * OS emitidas antes da correção guardaram o valor cru do banco.
 */
const EXPOSICAO: Record<string, string> = {
  continua: "Permanente",
  "contínua": "Contínua",
  intermitente: "Intermitente",
  eventual: "Eventual",
  ocasional: "Ocasional",
  habitual: "Habitual",
  nao_aplicavel: "Não se aplica",
};

export function rotuloExposicao(valor: string | null | undefined): string {
  const v = (valor || "").trim();
  if (!v) return "—";
  const conhecido = EXPOSICAO[v.toLowerCase()];
  if (conhecido) return conhecido;
  const comEspaco = v.replace(/_/g, " ");
  return comEspaco.charAt(0).toUpperCase() + comEspaco.slice(1);
}

/** Data do banco ("2026-12-15" ou com hora) em dd/mm/aaaa, sem o fuso puxar para o dia anterior. */
export function dataBr(valor: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((valor || "").trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}

/** CNPJ com pontuação; o que não for CNPJ volta como veio. */
export function cnpjFormatado(valor: string | null | undefined): string {
  const d = (valor || "").replace(/\D/g, "");
  if (d.length !== 14) return (valor || "").trim() || "—";
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/* ------------------------------------------------------------------ */
/* Riscos                                                             */
/* ------------------------------------------------------------------ */

export interface RiscoParaTabela {
  grupo?: string | null;
  descricao: string;
  fonte?: string | null;
  exposicao?: string | null;
  lesoes?: string | null;
}

/** Ordem da NR-01/eSocial: físico, químico, biológico, ergonômico, acidente. */
const ORDEM_GRUPO = ["fisico", "quimico", "biologico", "ergonomico", "acidente", "outro"];

/** Tipo de agente no singular, como o técnico escreve na OS ("Ergonômico: ..."). */
export const TIPO_DE_AGENTE: Record<string, string> = {
  fisico: "Físico",
  quimico: "Químico",
  biologico: "Biológico",
  ergonomico: "Ergonômico",
  acidente: "Acidente",
  outro: "Outro",
};

export interface AgentesDoTipo {
  tipo: string;
  agentes: string[];
}

/**
 * Riscos da OS do jeito que o trabalhador lê: um tipo de agente por linha,
 * com os agentes daquele tipo juntos — "Ergonômico: Psicossociais, Postura
 * inadequada". Decisão do técnico em dezembro/2026: a OS informa o agente e
 * o tipo; fonte, exposição e danos continuam no inventário do PGR.
 * Na ordem físico → acidente; agente repetido (mesmo nome) aparece uma vez.
 */
export function agentesPorTipo(riscos: RiscoParaTabela[]): AgentesDoTipo[] {
  const pos = (g: string) => {
    const i = ORDEM_GRUPO.indexOf(g);
    return i === -1 ? ORDEM_GRUPO.length : i;
  };
  const porGrupo = new Map<string, string[]>();
  for (const r of riscos || []) {
    const agente = textoCorrido(r?.descricao);
    if (!agente) continue;
    const g = (r.grupo || "outro").trim().toLowerCase() || "outro";
    const lista = porGrupo.get(g) || [];
    if (!lista.some((a) => a.toLowerCase() === agente.toLowerCase())) lista.push(agente);
    porGrupo.set(g, lista);
  }
  return [...porGrupo.entries()]
    .map(([g, agentes], i) => ({ g, i, agentes }))
    .sort((a, b) => pos(a.g) - pos(b.g) || a.i - b.i)
    .map(({ g, agentes }) => ({ tipo: TIPO_DE_AGENTE[g] || rotuloExposicao(g), agentes }));
}

/* ------------------------------------------------------------------ */
/* Título                                                             */
/* ------------------------------------------------------------------ */

const PREFIXO_TITULO = "Ordem de Serviço — ";

/**
 * Título da OS ao escolher o GES. Antes ele só era preenchido se estivesse
 * vazio: quem escolhia o GES-01 e depois trocava para o GES-02 ficava com
 * "GES-01 — ADMINISTRATIVO" no rodapé de uma OS do GES-02. Agora o título
 * automático acompanha o GES; o que o técnico escreveu à mão fica.
 */
export function tituloParaOs(rotuloDoGes: string, atual?: string | null): string {
  const escrito = (atual || "").trim();
  // Começa com "Ordem de Serviço — ": foi o sistema que escreveu.
  if (!escrito || escrito.startsWith(PREFIXO_TITULO)) return `${PREFIXO_TITULO}${rotuloDoGes}`;
  return escrito;
}

/* ------------------------------------------------------------------ */
/* Textos-padrão genéricos (consultoria)                              */
/* ------------------------------------------------------------------ */

/*
 * A OS deve servir a qualquer cliente: o que muda de uma OS para outra é a
 * atividade, os riscos e os EPIs (que vêm do PGR). O resto é texto fixo,
 * baseado no modelo de OS de obra do técnico, sem termos de obra.
 *
 * "Proibições" saiu: o texto dizia "É proibido executar...", forte demais
 * para um documento que o trabalhador assina. Virou "Procedimentos
 * específicos", no tom do modelo ("deve", e não "é proibido").
 */
export const PROCEDIMENTOS_ESPECIFICOS_PADRAO = [
  "• Toda atividade deve ser iniciada somente depois de identificados os perigos e os riscos e de feita a análise de risco aplicável (APR ou equivalente);",
  "• Os envolvidos devem estar treinados nos procedimentos da atividade e nos riscos informados nesta Ordem de Serviço;",
  "• O trabalho com produtos químicos exige a FDS (Ficha com Dados de Segurança) do produto;",
  "• Máquinas, ferramentas e equipamentos devem ser operados por trabalhadores treinados e autorizados;",
  "• Em caso de dúvida, procure o responsável pela segurança do trabalho.",
].join("\n");

export const OBRIGACOES_DO_TRABALHADOR_PADRAO = [
  "• Cumprir as disposições legais e regulamentares sobre segurança e saúde no trabalho, inclusive as Ordens de Serviço expedidas pelo empregador;",
  "• Usar corretamente o EPI fornecido e colaborar com a empresa na aplicação das Normas Regulamentadoras;",
  "• Submeter-se aos exames médicos previstos nas Normas Regulamentadoras (NR-07);",
  "• Não executar atividade para a qual não tenha sido treinado, orientado e autorizado;",
  "• Se constatar irregularidade ou risco de acidente, suspender a atividade e comunicar de imediato ao responsável pelo serviço ou à Segurança do Trabalho.",
].join("\n");

/** Texto fixo da OS (não é campo do formulário). */
export const EMERGENCIA_PADRAO =
  "Em caso de emergência, acione imediatamente o responsável pelo serviço ou o SESMT, por rádio, celular ou pessoalmente. " +
  "Qualquer trabalhador que presenciar a emergência deve comunicá-la. Os trabalhadores devem conhecer o plano de atendimento a emergências da empresa.";

/** Texto fixo da OS (não é campo do formulário). */
export const DIREITO_DE_RECUSA_PADRAO =
  "Conforme a NR-01, o trabalhador pode interromper suas atividades quando constatar situação de trabalho que, a seu ver, " +
  "envolva risco grave e iminente para a sua vida e saúde, informando imediatamente ao seu superior hierárquico.";

/* Textos que as OS emitidas até dezembro/2026 gravaram. */
const PROIBICOES_ANTIGO =
  "É proibido executar a atividade sem os EPIs indicados, sem treinamento, sob efeito de álcool ou substâncias entorpecentes, ou fora dos procedimentos operacionais estabelecidos.";
const RESPONSABILIDADES_ANTIGO =
  "Cumprir integralmente as medidas de segurança; usar corretamente os EPIs fornecidos; comunicar imediatamente ao superior qualquer condição insegura; não realizar atividade para a qual não tenha sido treinado.";

function eIgual(a: string | null | undefined, b: string): boolean {
  return textoCorrido(a).trim() === textoCorrido(b).trim();
}

/**
 * Texto da seção "Procedimentos específicos". Vazio ou igual ao texto antigo
 * de "Proibições" (que o sistema gravava sozinho) vira o texto-padrão novo;
 * o que o técnico escreveu à mão fica como está.
 */
export function procedimentosEspecificos(texto: string | null | undefined): string {
  if (!(texto || "").trim() || eIgual(texto, PROIBICOES_ANTIGO)) return PROCEDIMENTOS_ESPECIFICOS_PADRAO;
  return texto as string;
}

/** Idem, para "Obrigações do trabalhador" (antes "Responsabilidades"). */
export function obrigacoesDoTrabalhador(texto: string | null | undefined): string {
  if (!(texto || "").trim() || eIgual(texto, RESPONSABILIDADES_ANTIGO)) return OBRIGACOES_DO_TRABALHADOR_PADRAO;
  return texto as string;
}

/* ------------------------------------------------------------------ */
/* Ciência do trabalhador                                             */
/* ------------------------------------------------------------------ */

/**
 * A declaração que dá valor à OS: sem ela, a assinatura não diz o que foi
 * recebido. NR-01, 1.4.1 "b" (o empregador informa por ordem de serviço) e
 * CLT, art. 158 (o empregado cumpre as normas e as instruções recebidas).
 */
export const DECLARACAO_CIENCIA =
  "Declaro que recebi, li e compreendi esta Ordem de Serviço, que fui informado(a) dos riscos " +
  "da minha atividade, das medidas de prevenção e dos EPIs que devo usar, e que me comprometo a " +
  "cumpri-la. Estou ciente de que a recusa injustificada em observar as instruções de segurança " +
  "constitui ato faltoso (CLT, art. 158, parágrafo único).";

/** "Fortaleza/CE, ____/____/______" — a data fica em branco para o trabalhador preencher ao assinar. */
export function linhaLocalEData(cidade?: string | null, uf?: string | null): string {
  const c = (cidade || "").trim();
  const u = (uf || "").trim().toUpperCase();
  const local = c && u ? `${c}/${u}` : c || "________________________";
  return `${local}, ____/____/________`;
}
