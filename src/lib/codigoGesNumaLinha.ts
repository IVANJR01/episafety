/**
 * Código do GES ("GES-01") numa linha só, nos documentos do inventário.
 *
 * A coluna GES era estreita demais e o código saía partido em duas linhas
 * ("GES" / "-01") ou passava por cima da coluna vizinha no PDF. O código é
 * curto e é a chave de leitura da tabela: tem de caber inteiro.
 */

/** Larguras da coluna GES (mm no PDF, caracteres no Excel). */
export const LARGURA_GES_PDF_MM = 9;
export const LARGURA_GES_EXCEL = 9;

/**
 * O maior tamanho de fonte, entre `maximo` e `minimo`, em que o texto cabe
 * na largura dada. `medir(tamanho)` devolve a largura do texto naquele
 * tamanho (no PDF, `pdf.getTextWidth` depois de `setFontSize`).
 *
 * Se nem no mínimo couber, devolve o mínimo: o código nunca é cortado nem
 * quebrado, só fica menor.
 */
export function fonteQueCabe(
  medir: (tamanho: number) => number,
  largura: number,
  maximo: number,
  minimo: number,
): number {
  for (let t = maximo; t > minimo; t = Math.round((t - 0.2) * 10) / 10) {
    if (medir(t) <= largura) return t;
  }
  return minimo;
}

/**
 * Só o número do GES, para a coluna da tabela na tela: o cabeçalho já diz
 * "GES", então repetir "GES-" em cada linha só ocupa espaço.
 * "GES-01" → "01"; "GES 3.1" → "3.1". Código sem o prefixo fica como está.
 */
export function numeroDoGes(codigo: string | null | undefined): string {
  const c = (codigo ?? "").trim();
  const numero = c.replace(/^GES[\s\-_.:]*/i, "").trim();
  return numero || c;
}
