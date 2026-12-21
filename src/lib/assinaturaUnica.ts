/*
 * Um ato de assinatura cobre só a lista que o colaborador viu naquele momento.
 * Entrega futura não entra, e linha já assinada ou excluída também não.
 */

import { pendenteDeCiencia, type PendenteHistorico } from "@/lib/assinaturaComplementar";

export type OrigemLote = "atual" | "historico";

export interface EntregaNativaPendente {
  id: string;
  funcionario_id: string;
  epi_id: string;
  quantidade: number;
  data: string;
  tipo: string;
  assinatura_colaborador: string | null;
}

export interface ItemLote {
  chave: string;
  id: string;
  origem: OrigemLote;
  dataOriginal: string;
  equipamento: string;
  ca: string;
  quantidade: number;
  motivo: string;
}

export const ROTULO_ORIGEM: Record<OrigemLote, string> = {
  atual: "Entrega atual",
  historico: "Histórico — ciência complementar",
};

/** Data de calendário em São Paulo, a mesma que a ficha imprime. */
export function dataOriginalBr(iso: string): string {
  const bruto = iso || "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(bruto)) {
    const [ano, mes, dia] = bruto.split("-");
    return `${dia}/${mes}/${ano}`;
  }
  const data = new Date(bruto);
  if (Number.isNaN(data.getTime())) return bruto.slice(0, 10);
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(data);
  const [ano, mes, dia] = partes.split("-");
  return `${dia}/${mes}/${ano}`;
}

export function chaveDoItem(origem: OrigemLote, id: string): string {
  return `${origem}:${id}`;
}

export function loteDoColaborador(entrada: {
  funcionarioId: string;
  nativas: EntregaNativaPendente[];
  historico: PendenteHistorico[];
  nomeEpi: (epiId: string) => string;
  caEpi: (epiId: string) => string;
  rotuloMotivo: (tipo: string) => string;
}): ItemLote[] {
  const nativas = entrada.nativas
    .filter((e) => e.funcionario_id === entrada.funcionarioId && !e.assinatura_colaborador && e.tipo !== "devolucao")
    .map((e) => ({
      chave: chaveDoItem("atual", e.id),
      id: e.id,
      origem: "atual" as const,
      dataOriginal: dataOriginalBr(e.data),
      equipamento: entrada.nomeEpi(e.epi_id) || "EPI",
      ca: entrada.caEpi(e.epi_id) || "—",
      quantidade: e.quantidade,
      motivo: entrada.rotuloMotivo(e.tipo) || e.tipo,
    }));

  const historico = entrada.historico
    .filter((h) => h.funcionario_id === entrada.funcionarioId && pendenteDeCiencia(h))
    .map((h) => ({
      chave: chaveDoItem("historico", h.id),
      id: h.id,
      origem: "historico" as const,
      dataOriginal: dataOriginalBr(h.data_entrega),
      equipamento: h.epi_nome || "EPI",
      ca: h.ca || "—",
      quantidade: h.quantidade,
      motivo: h.motivo || "—",
    }));

  return [...nativas, ...historico];
}

export function preSelecionar(lote: ItemLote[]): string[] {
  return lote.map((item) => item.chave);
}

/** Só grava o que estava na lista exibida e continuou marcado. */
export function idsMarcados(lote: ItemLote[], marcadas: string[]): { nativas: string[]; historico: string[] } {
  const visiveis = new Set(lote.map((item) => item.chave));
  const escolhidas = new Set(marcadas.filter((chave) => visiveis.has(chave)));
  return {
    nativas: lote.filter((item) => item.origem === "atual" && escolhidas.has(item.chave)).map((item) => item.id),
    historico: lote.filter((item) => item.origem === "historico" && escolhidas.has(item.chave)).map((item) => item.id),
  };
}

export function contagemDoLote(lote: ItemLote[], marcadas: string[]): { atuais: number; historico: number; total: number } {
  const ids = idsMarcados(lote, marcadas);
  return { atuais: ids.nativas.length, historico: ids.historico.length, total: ids.nativas.length + ids.historico.length };
}

export function textoDaContagem(atuais: number, historico: number): string {
  const partes: string[] = [];
  if (atuais > 0) partes.push(`${atuais} entrega${atuais === 1 ? "" : "s"} atual${atuais === 1 ? "" : "is"}`);
  if (historico > 0) partes.push(`${historico} do histórico`);
  if (partes.length === 0) return "Nenhum item selecionado";
  return partes.join(" · ");
}
