/**
 * Estrutura da Empresa — a visão única de Setores → Funções → GES → Colaboradores.
 *
 * Este arquivo só LÊ e ORGANIZA o que já está cadastrado. Não grava nada e não
 * decide nada técnico: monta a árvore, conta colaboradores dizendo de onde veio
 * cada número, lista o que está faltando e oferece sugestões — sempre como
 * sugestão, nunca como vínculo feito.
 *
 * Por que a origem da contagem importa: o cadastro de funcionários guarda o
 * setor e o cargo como TEXTO livre, sem ligação com o cadastro de setores e
 * funções. Só o GES tem ligação de verdade (`funcionarios.ghe_id`). Então:
 *
 *  - colaboradores do SETOR  → contados pelo nome do setor escrito no
 *    cadastro de cada pessoa (estimativa: "Costura" e "COSTURA " batem, mas
 *    "Costura 2" não);
 *  - colaboradores da FUNÇÃO → contados pelo cargo escrito (mesma ressalva);
 *  - colaboradores do GES    → os que têm o GES no cadastro (vínculo real),
 *    e, à parte, o número que alguém digitou no grupo (informado à mão).
 *
 * Misturar os três num número só escondia a diferença — era por isso que a
 * mesma COSTURA aparecia com 18 colaboradores no setor e "falta nº de
 * trabalhadores" no GES.
 */
import { agruparIguais, agruparParecidos, chaveDoNome, semelhanca, CORTE_PARECIDO } from "./duplicadosCadastro";

/* ─── Formas mínimas dos cadastros (o que este arquivo usa de cada um) ───── */

export interface SetorEstrutura { id: string; nome: string; descricao?: string | null; ambiente_id?: string | null }
export interface FuncaoEstrutura {
  id: string; nome: string; setor_id?: string | null; descricao_atividades?: string | null;
}
export interface GesEstrutura {
  id: string; codigo?: string | null; nome?: string | null;
  /** Número digitado no grupo. `null` = ninguém informou. */
  trabalhadoresInformados?: number | null;
}
export interface VinculoGesSetor { ghe_id: string; setor_id?: string | null }
export interface VinculoGesFuncao { ghe_id: string; funcao_id?: string | null }
export interface ColaboradorEstrutura {
  id: string; nome?: string | null; cargo?: string | null; setor?: string | null; ghe_id?: string | null;
}
export interface EstabelecimentoEstrutura { id: string; nome: string; tipo?: string | null }

export interface DadosEstrutura {
  estabelecimentos: EstabelecimentoEstrutura[];
  setores: SetorEstrutura[];
  funcoes: FuncaoEstrutura[];
  ges: GesEstrutura[];
  gesSetores: VinculoGesSetor[];
  gesFuncoes: VinculoGesFuncao[];
  /** Só colaboradores ativos (sem data de demissão). */
  colaboradores: ColaboradorEstrutura[];
}

/*
 * Textos que a própria tela inventava para preencher cadastro antigo
 * (useNucleoMestreSst, união com as tabelas legadas). Não foram escritos por
 * ninguém: para efeito de pendência, contam como "sem descrição".
 */
const TEXTOS_DE_PREENCHIMENTO = new Set([
  "atividades importadas da funcao existente",
  "setor importado do cadastro existente",
]);

/** Texto escrito por uma pessoa — nem vazio, nem preenchimento automático. */
export function textoReal(texto?: string | null): string {
  const t = String(texto ?? "").trim();
  if (!t) return "";
  return TEXTOS_DE_PREENCHIMENTO.has(chaveDoNome(t)) ? "" : t;
}

/* ─── Contagem de colaboradores, sempre com a origem ────────────────────── */

export type OrigemContagem = "texto_setor" | "texto_cargo" | "vinculo_ges" | "informado";

export interface Contagem {
  quantidade: number;
  origem: OrigemContagem;
  /** Quem entrou na conta (vazio para "informado", que é só um número). */
  colaboradores: ColaboradorEstrutura[];
}

export const EXPLICACAO_ORIGEM: Record<OrigemContagem, string> = {
  texto_setor: "Estimativa: pessoas cujo cadastro tem este setor escrito com o mesmo nome.",
  texto_cargo: "Estimativa: pessoas cujo cadastro tem este cargo escrito com o mesmo nome.",
  vinculo_ges: "Pessoas que têm este GES marcado no próprio cadastro.",
  informado: "Número digitado no grupo por quem cadastrou.",
};

function porTexto(
  colaboradores: ColaboradorEstrutura[], campo: "setor" | "cargo", nome: string,
): ColaboradorEstrutura[] {
  const alvo = chaveDoNome(nome);
  if (!alvo) return [];
  return colaboradores.filter((c) => chaveDoNome(c[campo]) === alvo);
}

export function colaboradoresDoSetor(dados: DadosEstrutura, setor: SetorEstrutura): Contagem {
  const lista = porTexto(dados.colaboradores, "setor", setor.nome);
  return { quantidade: lista.length, origem: "texto_setor", colaboradores: lista };
}

export function colaboradoresDaFuncao(dados: DadosEstrutura, funcao: FuncaoEstrutura): Contagem {
  const lista = porTexto(dados.colaboradores, "cargo", funcao.nome);
  return { quantidade: lista.length, origem: "texto_cargo", colaboradores: lista };
}

export interface ContagemGes {
  vinculados: Contagem;
  /** `null` quando ninguém digitou um número no grupo. */
  informado: number | null;
}

export function colaboradoresDoGes(dados: DadosEstrutura, ges: GesEstrutura): ContagemGes {
  const lista = dados.colaboradores.filter((c) => c.ghe_id === ges.id);
  const n = ges.trabalhadoresInformados;
  return {
    vinculados: { quantidade: lista.length, origem: "vinculo_ges", colaboradores: lista },
    informado: n === null || n === undefined || Number.isNaN(Number(n)) ? null : Number(n),
  };
}

/* ─── Quem está em qual GES ─────────────────────────────────────────────── */

/** GES de cada função, pelo vínculo `ghe_funcoes`. Uma função pode (por erro) estar em mais de um. */
export function gesPorFuncao(dados: DadosEstrutura): Map<string, GesEstrutura[]> {
  const porId = new Map(dados.ges.map((g) => [g.id, g]));
  const mapa = new Map<string, GesEstrutura[]>();
  for (const v of dados.gesFuncoes) {
    if (!v.funcao_id) continue;
    const g = porId.get(v.ghe_id);
    if (!g) continue;
    const atual = mapa.get(v.funcao_id) ?? [];
    if (!atual.some((x) => x.id === g.id)) atual.push(g);
    mapa.set(v.funcao_id, atual);
  }
  return mapa;
}

/** Ids das funções que estão em cada GES. */
export function funcoesPorGes(dados: DadosEstrutura): Map<string, string[]> {
  const existentes = new Set(dados.funcoes.map((f) => f.id));
  const mapa = new Map<string, string[]>();
  for (const v of dados.gesFuncoes) {
    if (!v.funcao_id || !existentes.has(v.funcao_id)) continue;
    const lista = mapa.get(v.ghe_id) ?? [];
    if (!lista.includes(v.funcao_id)) lista.push(v.funcao_id);
    mapa.set(v.ghe_id, lista);
  }
  return mapa;
}

/** Rótulo do GES: "GES-05 · COSTURA" (ou só o código, quando o nome é o próprio código). */
export function rotuloGes(g?: GesEstrutura | null): string {
  if (!g) return "";
  const codigo = String(g.codigo ?? "").trim();
  const nome = String(g.nome ?? "").trim();
  if (!nome || nome.toLowerCase() === codigo.toLowerCase()) return codigo || "GES sem código";
  return codigo ? `${codigo} · ${nome}` : nome;
}

/* ─── A árvore ──────────────────────────────────────────────────────────── */

export interface NoFuncao {
  funcao: FuncaoEstrutura;
  ges: GesEstrutura[];
  colaboradores: Contagem;
}

export interface NoSetor {
  setor: SetorEstrutura;
  funcoes: NoFuncao[];
  /** GES que aparecem neste setor (pelas funções ou pelo vínculo do setor), sem repetir. */
  ges: GesEstrutura[];
  colaboradores: Contagem;
}

export interface ArvoreEstrutura {
  setores: NoSetor[];
  /** Funções sem setor (ou com setor que não existe mais). */
  funcoesSemSetor: NoFuncao[];
  /** GES sem nenhuma função dentro. */
  gesSemFuncao: GesEstrutura[];
}

const porNome = (a: { nome?: string | null }, b: { nome?: string | null }) =>
  String(a.nome ?? "").trim().localeCompare(String(b.nome ?? "").trim(), "pt-BR");

export function montarArvore(dados: DadosEstrutura): ArvoreEstrutura {
  const gesDaFuncao = gesPorFuncao(dados);
  const setoresIds = new Set(dados.setores.map((s) => s.id));
  const porId = new Map(dados.ges.map((g) => [g.id, g]));

  const noFuncao = (f: FuncaoEstrutura): NoFuncao => ({
    funcao: f,
    ges: gesDaFuncao.get(f.id) ?? [],
    colaboradores: colaboradoresDaFuncao(dados, f),
  });

  const setores = [...dados.setores].sort(porNome).map((s): NoSetor => {
    const funcoes = dados.funcoes.filter((f) => f.setor_id === s.id).sort(porNome).map(noFuncao);
    const ges: GesEstrutura[] = [];
    const juntar = (g?: GesEstrutura) => { if (g && !ges.some((x) => x.id === g.id)) ges.push(g); };
    funcoes.forEach((nf) => nf.ges.forEach(juntar));
    dados.gesSetores.filter((v) => v.setor_id === s.id).forEach((v) => juntar(porId.get(v.ghe_id)));
    return { setor: s, funcoes, ges, colaboradores: colaboradoresDoSetor(dados, s) };
  });

  const funcoesSemSetor = dados.funcoes
    .filter((f) => !f.setor_id || !setoresIds.has(f.setor_id))
    .sort(porNome).map(noFuncao);

  const comFuncao = funcoesPorGes(dados);
  const gesSemFuncao = dados.ges.filter((g) => !(comFuncao.get(g.id)?.length));

  return { setores, funcoesSemSetor, gesSemFuncao };
}

/* ─── Pendências ────────────────────────────────────────────────────────── */

export type TipoPendencia =
  | "setor_sem_funcao"
  | "funcao_sem_setor"
  | "funcao_sem_ges"
  | "funcao_sem_descricao"
  | "funcao_em_varios_ges"
  | "ges_sem_funcao"
  | "ges_sem_trabalhadores"
  | "ges_trabalhadores_divergentes"
  | "nomes_iguais"
  | "nomes_parecidos"
  | "colaboradores_sem_ges"
  | "colaboradores_setor_desconhecido";

export type AlvoPendencia =
  | { tipo: "setor" | "funcao" | "ges"; id: string }
  | { tipo: "limpeza" }
  | { tipo: "colaboradores" };

export interface Pendencia {
  id: string;
  tipo: TipoPendencia;
  /** "atencao" pede correção; "confira" pede só um olhar. */
  nivel: "atencao" | "confira";
  titulo: string;
  detalhe: string;
  alvo: AlvoPendencia;
}

/*
 * As três categorias de pendência, da mais séria para a mais leve:
 *
 *  - impeditiva:   o dado está inconsistente — gravar por cima disso não é
 *                  seguro (vínculo duplicado, cadastro repetido);
 *  - tecnica:      decisão do responsável técnico, que precisa ser confirmada
 *                  (função sem GES, GES vazio, função fora de setor…);
 *  - complementar: informação que pode ser completada depois (descrição das
 *                  atividades, nº de trabalhadores informado).
 */
export type CategoriaPendencia = "impeditiva" | "tecnica" | "complementar";

export const CATEGORIA_DO_TIPO: Record<TipoPendencia, CategoriaPendencia> = {
  funcao_em_varios_ges: "impeditiva",
  nomes_iguais: "impeditiva",
  funcao_sem_ges: "tecnica",
  ges_sem_funcao: "tecnica",
  funcao_sem_setor: "tecnica",
  setor_sem_funcao: "tecnica",
  colaboradores_sem_ges: "tecnica",
  ges_trabalhadores_divergentes: "tecnica",
  nomes_parecidos: "tecnica",
  colaboradores_setor_desconhecido: "tecnica",
  funcao_sem_descricao: "complementar",
  ges_sem_trabalhadores: "complementar",
};

export const ROTULO_CATEGORIA: Record<CategoriaPendencia, { titulo: string; explicacao: string }> = {
  impeditiva: { titulo: "Impeditivas", explicacao: "Dado inconsistente. Corrija antes de usar no PGR." },
  tecnica: { titulo: "Técnicas", explicacao: "Pedem a decisão do responsável técnico." },
  complementar: { titulo: "Complementares", explicacao: "Podem ser completadas depois." },
};

export const ORDEM_CATEGORIAS: CategoriaPendencia[] = ["impeditiva", "tecnica", "complementar"];

/** Pendências separadas nas três categorias, sem perder nenhuma. */
export function pendenciasPorCategoria(pendencias: Pendencia[]): Record<CategoriaPendencia, Pendencia[]> {
  const saida: Record<CategoriaPendencia, Pendencia[]> = { impeditiva: [], tecnica: [], complementar: [] };
  for (const p of pendencias) saida[CATEGORIA_DO_TIPO[p.tipo]].push(p);
  return saida;
}

/** Título curto de cada tipo, para agrupar a lista na tela. */
export const GRUPO_PENDENCIA: Record<TipoPendencia, string> = {
  funcao_sem_ges: "Funções sem GES",
  funcao_sem_setor: "Funções sem setor",
  funcao_sem_descricao: "Funções sem descrição das atividades",
  funcao_em_varios_ges: "Funções em mais de um GES",
  setor_sem_funcao: "Setores sem função",
  ges_sem_funcao: "GES sem função",
  ges_sem_trabalhadores: "GES sem nº de trabalhadores",
  ges_trabalhadores_divergentes: "Nº de trabalhadores para conferir",
  nomes_iguais: "Cadastros repetidos",
  nomes_parecidos: "Nomes parecidos",
  colaboradores_sem_ges: "Colaboradores sem GES",
  colaboradores_setor_desconhecido: "Colaboradores com setor não cadastrado",
};

export function listarPendencias(dados: DadosEstrutura): Pendencia[] {
  const saida: Pendencia[] = [];
  const arvore = montarArvore(dados);
  const nomeSetor = new Map(dados.setores.map((s) => [s.id, s.nome]));

  for (const ns of arvore.setores) {
    if (ns.funcoes.length === 0) {
      saida.push({
        id: `setor_sem_funcao:${ns.setor.id}`, tipo: "setor_sem_funcao", nivel: "atencao",
        titulo: ns.setor.nome, detalhe: "Setor sem nenhuma função cadastrada.",
        alvo: { tipo: "setor", id: ns.setor.id },
      });
    }
  }

  const todas = [...arvore.setores.flatMap((s) => s.funcoes), ...arvore.funcoesSemSetor];
  for (const nf of todas) {
    const f = nf.funcao;
    const onde = f.setor_id && nomeSetor.get(f.setor_id) ? ` (${nomeSetor.get(f.setor_id)})` : "";
    if (!f.setor_id || !nomeSetor.has(f.setor_id)) {
      saida.push({
        id: `funcao_sem_setor:${f.id}`, tipo: "funcao_sem_setor", nivel: "atencao",
        titulo: f.nome, detalhe: "Função sem setor: não aparece dentro de nenhum setor da estrutura.",
        alvo: { tipo: "funcao", id: f.id },
      });
    }
    if (nf.ges.length === 0) {
      saida.push({
        id: `funcao_sem_ges:${f.id}`, tipo: "funcao_sem_ges", nivel: "atencao",
        titulo: `${f.nome}${onde}`,
        detalhe: "Sem grupo de exposição: os riscos e EPIs do PGR não chegam a esta função.",
        alvo: { tipo: "funcao", id: f.id },
      });
    }
    if (nf.ges.length > 1) {
      saida.push({
        id: `funcao_em_varios_ges:${f.id}`, tipo: "funcao_em_varios_ges", nivel: "atencao",
        titulo: `${f.nome}${onde}`,
        detalhe: `Está em ${nf.ges.length} grupos (${nf.ges.map(rotuloGes).join(", ")}). `
          + "O risco pode ser contado duas vezes no inventário.",
        alvo: { tipo: "funcao", id: f.id },
      });
    }
    if (!textoReal(f.descricao_atividades)) {
      saida.push({
        id: `funcao_sem_descricao:${f.id}`, tipo: "funcao_sem_descricao", nivel: "atencao",
        titulo: `${f.nome}${onde}`, detalhe: "Sem descrição das atividades.",
        alvo: { tipo: "funcao", id: f.id },
      });
    }
  }

  const comFuncao = funcoesPorGes(dados);
  for (const g of dados.ges) {
    const rotulo = rotuloGes(g);
    if (!(comFuncao.get(g.id)?.length)) {
      saida.push({
        id: `ges_sem_funcao:${g.id}`, tipo: "ges_sem_funcao", nivel: "atencao",
        titulo: rotulo, detalhe: "Grupo sem nenhuma função dentro.",
        alvo: { tipo: "ges", id: g.id },
      });
    }
    const c = colaboradoresDoGes(dados, g);
    if (c.informado === null && c.vinculados.quantidade === 0) {
      saida.push({
        id: `ges_sem_trabalhadores:${g.id}`, tipo: "ges_sem_trabalhadores", nivel: "atencao",
        titulo: rotulo,
        detalhe: "Nº de trabalhadores não informado e nenhum colaborador com este GES no cadastro.",
        alvo: { tipo: "ges", id: g.id },
      });
    } else if (c.informado !== null && c.vinculados.quantidade > 0 && c.informado !== c.vinculados.quantidade) {
      saida.push({
        id: `ges_trabalhadores_divergentes:${g.id}`, tipo: "ges_trabalhadores_divergentes", nivel: "confira",
        titulo: rotulo,
        detalhe: `Informado no grupo: ${c.informado}. Com este GES no cadastro: ${c.vinculados.quantidade}.`,
        alvo: { tipo: "ges", id: g.id },
      });
    }
  }

  const repetidos = (rotulo: string, itens: { id: string; nome?: string | null }[]) => {
    for (const grupo of agruparIguais(itens)) {
      saida.push({
        id: `nomes_iguais:${rotulo}:${grupo.itens.map((i) => i.id).join(",")}`,
        tipo: "nomes_iguais", nivel: "atencao",
        titulo: `${rotulo}: ${grupo.rotulo}`,
        detalhe: `Cadastrado ${grupo.itens.length} vezes.`,
        alvo: { tipo: "limpeza" },
      });
    }
    for (const grupo of agruparParecidos(itens)) {
      saida.push({
        id: `nomes_parecidos:${rotulo}:${grupo.itens.map((i) => i.id).join(",")}`,
        tipo: "nomes_parecidos", nivel: "confira",
        titulo: `${rotulo}: ${grupo.rotulo}`,
        detalhe: "Nomes parecidos — confira se são o mesmo cadastro.",
        alvo: { tipo: "limpeza" },
      });
    }
  };
  repetidos("Setor", dados.setores);
  repetidos("Função", dados.funcoes);
  repetidos("GES", dados.ges.map((g) => ({ id: g.id, nome: g.nome })));

  const semGes = dados.colaboradores.filter((c) => !c.ghe_id);
  if (semGes.length > 0) {
    saida.push({
      id: "colaboradores_sem_ges", tipo: "colaboradores_sem_ges", nivel: "atencao",
      titulo: `${semGes.length} colaborador(es) ativo(s)`,
      detalhe: "Sem GES marcado no cadastro do colaborador.",
      alvo: { tipo: "colaboradores" },
    });
  }

  const setoresConhecidos = new Set(dados.setores.map((s) => chaveDoNome(s.nome)));
  const desconhecidos = new Map<string, number>();
  for (const c of dados.colaboradores) {
    const k = chaveDoNome(c.setor);
    if (!k || setoresConhecidos.has(k)) continue;
    const rotulo = String(c.setor).trim();
    desconhecidos.set(rotulo, (desconhecidos.get(rotulo) ?? 0) + 1);
  }
  for (const [rotulo, n] of desconhecidos) {
    saida.push({
      id: `colaboradores_setor_desconhecido:${rotulo}`, tipo: "colaboradores_setor_desconhecido", nivel: "confira",
      titulo: `Setor "${rotulo}"`,
      detalhe: `${n} colaborador(es) com este setor escrito no cadastro, mas não há setor com esse nome na estrutura.`,
      alvo: { tipo: "colaboradores" },
    });
  }

  return saida;
}

/* ─── Indicadores do topo ───────────────────────────────────────────────── */

export interface Indicadores {
  estabelecimentos: number;
  setores: number;
  funcoes: number;
  ges: number;
  colaboradores: number;
  colaboradoresComGes: number;
  pendencias: number;
}

export function calcularIndicadores(dados: DadosEstrutura, pendencias = listarPendencias(dados)): Indicadores {
  return {
    estabelecimentos: dados.estabelecimentos.length,
    setores: dados.setores.length,
    funcoes: dados.funcoes.length,
    ges: dados.ges.length,
    colaboradores: dados.colaboradores.length,
    colaboradoresComGes: dados.colaboradores.filter((c) => !!c.ghe_id).length,
    pendencias: pendencias.length,
  };
}

/* ─── Sugestões (nunca aplicadas sozinhas) ──────────────────────────────── */

export interface SugestaoGes {
  ges: GesEstrutura;
  motivo: string;
}

/**
 * GES que podem servir para uma função — só para a pessoa olhar.
 *
 * O critério é organizacional (mesmo setor), e a NR-01 agrupa por EXPOSIÇÃO,
 * não por organograma. Por isso isto devolve uma lista com o motivo de cada
 * item, e quem chama não marca nada sozinho.
 */
export function sugerirGesParaFuncao(
  dados: DadosEstrutura, setorId: string | null | undefined, funcaoId?: string | null,
): SugestaoGes[] {
  if (!setorId) return [];
  const setor = dados.setores.find((s) => s.id === setorId);
  const porId = new Map(dados.ges.map((g) => [g.id, g]));
  const doSetor = new Set(dados.funcoes.filter((f) => f.setor_id === setorId && f.id !== funcaoId).map((f) => f.id));
  const contagem = new Map<string, number>();
  for (const v of dados.gesFuncoes) {
    if (v.funcao_id && doSetor.has(v.funcao_id)) contagem.set(v.ghe_id, (contagem.get(v.ghe_id) ?? 0) + 1);
  }
  const saida: SugestaoGes[] = [];
  for (const [gid, n] of contagem) {
    const g = porId.get(gid);
    if (g) saida.push({ ges: g, motivo: `já tem ${n} função(ões) do setor ${setor?.nome ?? ""}`.trim() });
  }
  for (const v of dados.gesSetores) {
    if (v.setor_id !== setorId || contagem.has(v.ghe_id)) continue;
    const g = porId.get(v.ghe_id);
    if (g && !saida.some((s) => s.ges.id === g.id)) {
      saida.push({ ges: g, motivo: `está ligado ao setor ${setor?.nome ?? ""}`.trim() });
    }
  }
  return saida;
}

/**
 * Descrições já escritas para funções com o mesmo nome — a única fonte de
 * sugestão de texto. Nada é inventado: se ninguém escreveu, não há sugestão.
 */
export function sugerirDescricoes(dados: DadosEstrutura, nomeFuncao: string, ignorarId?: string): string[] {
  const alvo = chaveDoNome(nomeFuncao);
  if (!alvo) return [];
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const f of dados.funcoes) {
    if (f.id === ignorarId || chaveDoNome(f.nome) !== alvo) continue;
    const t = textoReal(f.descricao_atividades);
    if (!t || vistos.has(t)) continue;
    vistos.add(t);
    saida.push(t);
  }
  return saida;
}

export interface NomeSemelhante<T> { item: T; tipo: "igual" | "parecido" }

/** Cadastros com nome igual ou parecido ao que está sendo digitado. */
export function nomesSemelhantes<T extends { id: string; nome?: string | null }>(
  nome: string, itens: T[], ignorarId?: string,
): NomeSemelhante<T>[] {
  const alvo = chaveDoNome(nome);
  if (!alvo) return [];
  const saida: NomeSemelhante<T>[] = [];
  for (const item of itens) {
    if (item.id === ignorarId) continue;
    const k = chaveDoNome(item.nome);
    if (!k) continue;
    if (k === alvo) saida.push({ item, tipo: "igual" });
    else if (alvo.length >= 5 && k.length >= 5 && semelhanca(alvo, k) >= CORTE_PARECIDO) {
      saida.push({ item, tipo: "parecido" });
    }
  }
  return saida.sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === "igual" ? -1 : 1));
}

export interface FuncaoSemelhante {
  funcao: FuncaoEstrutura;
  tipo: "igual" | "parecido";
  /** Nome do setor onde ela está (vazio = sem setor). */
  setorNome: string;
  /** GES atual dela (pode ser vazio ou, por erro, mais de um). */
  ges: GesEstrutura[];
}

/**
 * Funções já cadastradas com nome igual ou parecido, com o contexto de cada
 * uma (setor e GES atual) — para a pessoa decidir se é a mesma função.
 *
 * O nome é comparado normalizado: maiúsculas, acentos e espaços a mais não
 * contam ("Costureira", " COSTUREIRA  " e "costureira" são iguais).
 * Esta função só informa: não junta, não troca e não apaga nada.
 */
export function funcoesSemelhantes(dados: DadosEstrutura, nome: string, ignorarId?: string): FuncaoSemelhante[] {
  const nomeSetor = new Map(dados.setores.map((s) => [s.id, s.nome]));
  const gesDe = gesPorFuncao(dados);
  return nomesSemelhantes(nome, dados.funcoes, ignorarId).map(({ item, tipo }) => ({
    funcao: item,
    tipo,
    setorNome: (item.setor_id && nomeSetor.get(item.setor_id)) || "",
    ges: gesDe.get(item.id) ?? [],
  }));
}

/**
 * Como fica o GES de uma função se a escolha do painel for gravada.
 *
 *  - "manter":     nada muda (é o padrão; também quando a função está em mais
 *                  de um GES e a pessoa não mexeu);
 *  - "entrar":     não tinha GES e vai entrar em um;
 *  - "transferir": sai de um (ou mais) GES e vai para outro;
 *  - "sair":       sai de todo GES e fica sem.
 */
export type MudancaGes =
  | { tipo: "manter" }
  | { tipo: "entrar"; para: GesEstrutura }
  | { tipo: "transferir"; de: GesEstrutura[]; para: GesEstrutura }
  | { tipo: "sair"; de: GesEstrutura[] };

export function mudancaDeGes(atuais: GesEstrutura[], escolhido: GesEstrutura | null | "manter"): MudancaGes {
  if (escolhido === "manter") return { tipo: "manter" };
  if (escolhido === null) return atuais.length ? { tipo: "sair", de: atuais } : { tipo: "manter" };
  if (atuais.length === 1 && atuais[0].id === escolhido.id) return { tipo: "manter" };
  if (atuais.length === 0) return { tipo: "entrar", para: escolhido };
  return { tipo: "transferir", de: atuais.filter((g) => g.id !== escolhido.id), para: escolhido };
}

/**
 * O que gravar para mudar o GES de UMA função, a pedido da pessoa.
 *
 * Usa a operação que já existe ("definir as funções do GES"), que recebe a
 * lista COMPLETA de funções do grupo. Por isso a lista leva as funções que o
 * grupo já tem — senão elas sairiam do grupo junto. Ao entrar num grupo, a
 * própria operação tira a função do grupo antigo (uma função, um GES).
 *
 * `novoGesId = null` = tirar a função de todo GES ("decidir depois").
 */
export function trocaDeGes(
  dados: Pick<DadosEstrutura, "gesFuncoes">, funcaoId: string, novoGesId: string | null,
): { ges_id: string; funcao_ids: string[] }[] {
  const funcoesDe = (gesId: string) => [...new Set(
    dados.gesFuncoes.filter((v) => v.ghe_id === gesId && v.funcao_id).map((v) => v.funcao_id as string),
  )];
  const atuais = [...new Set(dados.gesFuncoes.filter((v) => v.funcao_id === funcaoId).map((v) => v.ghe_id))];
  if (novoGesId === null) {
    return atuais.map((g) => ({ ges_id: g, funcao_ids: funcoesDe(g).filter((f) => f !== funcaoId) }));
  }
  if (atuais.length === 1 && atuais[0] === novoGesId) return [];
  return [{ ges_id: novoGesId, funcao_ids: [...new Set([...funcoesDe(novoGesId), funcaoId])] }];
}

/** Filtro da árvore pela busca: setor que casa mostra tudo; senão, só as funções que casam. */
export function filtrarArvore(arvore: ArvoreEstrutura, busca: string): ArvoreEstrutura {
  const termo = chaveDoNome(busca);
  if (!termo) return arvore;
  const casa = (t?: string | null) => chaveDoNome(t).includes(termo);
  const casaFuncao = (nf: NoFuncao) => casa(nf.funcao.nome) || nf.ges.some((g) => casa(rotuloGes(g)));
  return {
    setores: arvore.setores
      .map((ns) => (casa(ns.setor.nome) ? ns : { ...ns, funcoes: ns.funcoes.filter(casaFuncao) }))
      .filter((ns) => casa(ns.setor.nome) || ns.funcoes.length > 0),
    funcoesSemSetor: arvore.funcoesSemSetor.filter(casaFuncao),
    gesSemFuncao: arvore.gesSemFuncao.filter((g) => casa(rotuloGes(g))),
  };
}
