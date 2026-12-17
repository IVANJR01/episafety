/*
 * Regras da tela "Nova entrega de EPI" no formato simples (dezembro/2026):
 * Trabalhador → Data → Adicionar EPI → Salvar → assinatura em tela cheia,
 * como o técnico usa em campo no celular.
 *
 * Antes a tela abria com dois campos que quase nunca mudam (tipo de
 * movimentação e unidade de origem) e a lista de EPIs só aparecia depois
 * de digitar duas letras. Aqui fica só a regra, testada; a tela usa.
 */

export interface EpiParaEscolha {
  id: string;
  nome: string;
  ca?: string | null;
  descricao?: string | null;
}

/** Limite de itens na lista aberta sem filtro, para o celular não travar. */
export const LIMITE_LISTA = 60;

/** Sem acento e minúsculo, para "luva" achar "LUVA" e "proteção" achar "protecao". */
export function normalizar(texto: string | null | undefined): string {
  return (texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Lista de EPIs ao tocar em "Adicionar EPI".
 * - Campo vazio: todos, em ordem de nome (até LIMITE_LISTA).
 * - Com texto: procura no CA, no nome e na descrição. O CA digitado
 *   inteiro vem primeiro, depois CA que começa com o texto, depois o resto.
 */
export function episParaEscolher<T extends EpiParaEscolha>(lista: T[], termo: string, limite = LIMITE_LISTA): T[] {
  const t = normalizar(termo);
  const porNome = (a: T, b: T) => normalizar(a.nome).localeCompare(normalizar(b.nome), "pt-BR");
  if (!t) return [...(lista || [])].sort(porNome).slice(0, limite);

  const peso = (e: T): number => {
    const ca = normalizar(e.ca);
    if (ca && ca === t) return 0;
    if (ca && ca.startsWith(t)) return 1;
    if (normalizar(e.nome).includes(t)) return 2;
    if (ca.includes(t) || normalizar(e.descricao).includes(t)) return 3;
    return -1;
  };
  return (lista || [])
    .map((e) => ({ e, p: peso(e) }))
    .filter((x) => x.p >= 0)
    .sort((a, b) => a.p - b.p || porNome(a.e, b.e))
    .slice(0, limite)
    .map((x) => x.e);
}

/** Com uma unidade só não há o que escolher: o campo "Local de baixa" some. */
export function mostrarLocalDeBaixa(unidades: unknown[] | null | undefined): boolean {
  return (unidades || []).length > 1;
}

/** Texto do botão final, no lugar de "Continuar p/ Assinatura (0 EPIs)". */
export function rotuloSalvarEntrega(qtdEpis: number, salvando = false): string {
  if (salvando) return "Salvando...";
  if (qtdEpis <= 0) return "Adicione um EPI";
  return `Salvar e assinar (${qtdEpis} EPI${qtdEpis === 1 ? "" : "s"})`;
}
