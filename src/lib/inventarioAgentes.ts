/**
 * Agentes de risco por GES no inventário do PGR.
 *
 * Um GES costuma ter vários agentes — na costura, o ergonômico (postura) e o
 * de acidente (agulha da máquina), às vezes químico e físico também. O banco
 * sempre aceitou isso (uma linha por agente), mas a tela obrigava a começar
 * do zero a cada agente: "Novo item", escolher o GES de novo, preencher tudo
 * de novo. E não havia onde ver, de uma vez, quais agentes cada GES já tem.
 *
 * Aqui ficam as duas regras que a tela usa para isso:
 *  - o resumo de agentes por GES (o que já tem e o que falta olhar);
 *  - o que o formulário mantém ao passar para o próximo agente do mesmo GES.
 */
import { GRUPO_LABEL } from "@/lib/pgrMatriz";

/** Os cinco grupos do mapa de riscos, na ordem em que o técnico lê. */
export const GRUPOS_DO_MAPA = ["fisico", "quimico", "biologico", "ergonomico", "acidente"] as const;
export type GrupoDoMapa = (typeof GRUPOS_DO_MAPA)[number];

type ItemInventario = { ghe_id?: string | null; grupo?: string | null };
type Ges = { id: string; codigo?: string | null; nome?: string | null; status?: string | null };

export type AgenteDoResumo = { grupo: GrupoDoMapa; rotulo: string; itens: number };

export type ResumoDoGes = {
  id: string;
  codigo: string;
  nome: string;
  /** Total de itens do inventário neste GES. */
  itens: number;
  /** Os cinco grupos, com quantos itens cada um tem (0 = ainda não cadastrado). */
  agentes: AgenteDoResumo[];
  /** Itens de grupos fora do mapa (psicossocial/outros, de cadastros antigos). */
  outros: number;
};

/**
 * Quantos itens de cada grupo cada GES tem.
 *
 * Entram todos os GES ativos da empresa — inclusive os que ainda não têm item
 * nenhum, que são justamente os que mais precisam aparecer. GES inativo só
 * entra se ainda tiver item no inventário.
 */
export function resumoDeAgentesPorGes(ges: Ges[], itens: ItemInventario[]): ResumoDoGes[] {
  const contagem = new Map<string, Map<string, number>>();
  for (const i of itens) {
    if (!i.ghe_id) continue;
    const grupo = (i.grupo || "").trim().toLowerCase();
    const porGrupo = contagem.get(i.ghe_id) ?? new Map<string, number>();
    porGrupo.set(grupo, (porGrupo.get(grupo) ?? 0) + 1);
    contagem.set(i.ghe_id, porGrupo);
  }
  return ges
    .filter((g) => (g.status ?? "ativo") === "ativo" || contagem.has(g.id))
    .map((g) => {
      const porGrupo = contagem.get(g.id) ?? new Map<string, number>();
      const agentes = GRUPOS_DO_MAPA.map((grupo) => ({
        grupo, rotulo: GRUPO_LABEL[grupo], itens: porGrupo.get(grupo) ?? 0,
      }));
      const total = [...porGrupo.values()].reduce((a, b) => a + b, 0);
      const doMapa = agentes.reduce((a, b) => a + b.itens, 0);
      return {
        id: g.id,
        codigo: (g.codigo || "").trim() || "GES",
        nome: (g.nome || "").trim(),
        itens: total,
        agentes,
        outros: total - doMapa,
      };
    })
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
}

/**
 * Campos que pertencem ao LOCAL (o GES e o que vem com ele). Passando para o
 * próximo agente do mesmo GES, eles ficam; o resto é do agente e recomeça.
 */
export const CAMPOS_DO_LOCAL = ["ghe_id", "descricao_ambiente", "setor", "processo", "funcoes_text"] as const;

type ItemComLocal = { ghe_id?: string | null; processo?: string | null; descricao_ambiente?: string | null };

/** "N.A" e variações eram gravados como se fossem texto — não servem de local. */
function textoUtil(v?: string | null): string {
  const s = (v ?? "").trim();
  const up = s.toUpperCase();
  return !s || up === "N.A" || up === "N.A." || up === "N/A" || up === "NA" ? "" : s;
}

/** O texto que mais se repete; no empate, o que apareceu primeiro. */
function maisUsado(textos: string[]): string {
  const conta = new Map<string, number>();
  for (const t of textos) conta.set(t, (conta.get(t) ?? 0) + 1);
  let melhor = "";
  let max = 0;
  for (const [t, n] of conta) if (n > max) { melhor = t; max = n; }
  return melhor;
}

/**
 * Processo e ambiente que o técnico JÁ escreveu nos outros agentes do GES.
 *
 * Quando o cadastro da estrutura não tem a descrição do processo ou do
 * ambiente, a tela abria esses campos vazios a cada agente novo — e o técnico
 * redigitava o mesmo texto do agente anterior. O local é do GES, não do
 * agente: o que já foi escrito para ele vale para o próximo.
 */
export function localJaUsadoNoGes(
  gesId: string | null | undefined,
  itens: ItemComLocal[],
): { processo: string; descricao_ambiente: string } {
  if (!gesId) return { processo: "", descricao_ambiente: "" };
  const doGes = itens.filter((i) => i.ghe_id === gesId);
  return {
    processo: maisUsado(doGes.map((i) => textoUtil(i.processo)).filter(Boolean)),
    descricao_ambiente: maisUsado(doGes.map((i) => textoUtil(i.descricao_ambiente)).filter(Boolean)),
  };
}

/**
 * O formulário pronto para o próximo agente do mesmo GES: mantém o local e
 * volta todo o resto ao padrão de um item novo. Nada do agente anterior
 * (perigo, lesões, EPI, classificação) passa para o próximo — copiar isso
 * em silêncio seria pior do que redigitar.
 */
export function formularioDoProximoAgente<T extends Record<string, unknown>>(atual: T, padrao: T): T {
  const proximo = { ...padrao };
  for (const campo of CAMPOS_DO_LOCAL) {
    if (campo in atual) (proximo as Record<string, unknown>)[campo] = atual[campo];
  }
  return proximo;
}
