/*
 * Ficha de EPI assinada, emitida pelo sistema anterior (PDF), → assinaturas.
 *
 * O CSV de "controle de EPI" do sistema anterior não traz o link da
 * assinatura em NENHUMA entrega depois de 07/08/2024. As assinaturas
 * existem: saem impressas na Ficha de EPI em PDF que o próprio sistema
 * anterior emite. Aqui cada linha da tabela da ficha vira
 * { data da entrega, CA, qtd., motivo, assinado em, código } + a imagem da
 * assinatura daquela linha, para ligar à entrega importada certa.
 *
 * Esta parte é pura (texto e posições → linhas), testável com dados
 * fictícios. A leitura do PDF em si (pdf.js) fica em lerPdfFichaAnterior.ts.
 *
 * Coordenadas: origem no canto superior esquerdo, em pontos; `topo` é o alto
 * da caixa, `base` o baixo (para texto, a linha de base).
 */

export interface Caixa { x0: number; x1: number; topo: number; base: number }
export interface Palavra extends Caixa { texto: string }
export interface ImagemNaPagina extends Caixa { id: string }
export interface PaginaLida { palavras: Palavra[]; imagens: ImagemNaPagina[] }

export interface LinhaAssinada {
  entrega: string;        // AAAA-MM-DD
  devolucao: string | null;
  ca: string | null;
  qtd: number | null;
  motivo: string | null;
  assinadoEm: string | null; // ISO com fuso de Brasília
  codigo: string | null;
  imagemId: string;
}

export interface Trabalhador { nome: string; matricula: string | null }

const DATA = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/;
const HORA = /^\d{2}:\d{2}:\d{2}$/;
const CODIGO = /^[0-9a-f]{30,}$/i;
const meio = (c: Caixa) => ({ x: (c.x0 + c.x1) / 2, y: (c.topo + c.base) / 2 });
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function dataIso(texto: string): string | null {
  const m = texto.match(DATA);
  if (!m) return null;
  const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${ano}-${m[2]}-${m[1]}`;
}

type Coluna = "entrega" | "devolucao" | "ca" | "qtd" | "equipamento" | "motivo" | "assinatura";
const ROTULOS: [Coluna, (t: string) => boolean][] = [
  ["entrega", (t) => t === "entrega"],
  ["devolucao", (t) => t === "devolucao"],
  ["ca", (t) => t === "ca"],
  ["qtd", (t) => t.startsWith("qtd")],
  ["equipamento", (t) => t === "equipamento"],
  ["motivo", (t) => t === "motivo"],
  ["assinatura", (t) => t === "assinatura"],
];

/** O cabeçalho da tabela: a linha que tem "Devolução" e "Assinatura" juntos. */
function cabecalhoDaTabela(palavras: Palavra[]) {
  for (const assin of palavras.filter((p) => semAcento(p.texto) === "assinatura")) {
    const linha = palavras.filter((p) => Math.abs(meio(p).y - meio(assin).y) < 6);
    if (!linha.some((p) => semAcento(p.texto) === "devolucao")) continue;
    const colunas: { coluna: Coluna; x: number }[] = [];
    for (const [coluna, eh] of ROTULOS) {
      const p = linha.find((w) => eh(semAcento(w.texto).replace(/[^a-z]/g, "")));
      if (p) colunas.push({ coluna, x: meio(p).x });
    }
    colunas.sort((a, b) => a.x - b.x);
    return { y: meio(assin).y, base: Math.max(...linha.map((p) => p.base)), colunas };
  }
  return null;
}

function colunaDe(x: number, colunas: { coluna: Coluna; x: number }[]): Coluna | null {
  if (colunas.length === 0) return null;
  for (let i = 0; i < colunas.length; i++) {
    const esquerda = i === 0 ? -Infinity : (colunas[i - 1].x + colunas[i].x) / 2;
    const direita = i === colunas.length - 1 ? Infinity : (colunas[i].x + colunas[i + 1].x) / 2;
    if (x >= esquerda && x < direita) return colunas[i].coluna;
  }
  return null;
}

/** Nome e matrícula do trabalhador, do quadro do topo da ficha. */
export function trabalhadorDaPagina(palavras: Palavra[]): Trabalhador | null {
  const funcao = palavras.find((p) => semAcento(p.texto) === "funcao");
  if (!funcao) return null;
  const rotulos = palavras.filter((p) => Math.abs(meio(p).y - meio(funcao).y) < 4);
  const matricula = rotulos.find((p) => semAcento(p.texto) === "matricula");
  const admissao = rotulos.find((p) => semAcento(p.texto) === "data");
  const valores = palavras
    .filter((p) => p.topo > funcao.base && p.topo < funcao.base + 22)
    .sort((a, b) => a.x0 - b.x0);
  const nome = valores.filter((p) => p.x1 < funcao.x0 - 2).map((p) => p.texto).join(" ").trim();
  const mat = matricula
    ? valores.filter((p) => p.x0 >= matricula.x0 - 4 && (!admissao || p.x1 < admissao.x0 - 2)).map((p) => p.texto).join(" ").trim()
    : "";
  return nome ? { nome, matricula: mat || null } : null;
}

/** As linhas da tabela que têm imagem de assinatura. */
export function linhasAssinadasDaPagina(pagina: PaginaLida): LinhaAssinada[] {
  const cab = cabecalhoDaTabela(pagina.palavras);
  if (!cab) return [];
  const linhas: LinhaAssinada[] = [];
  for (const img of [...pagina.imagens].sort((a, b) => a.topo - b.topo)) {
    if (img.topo < cab.base) continue; // logotipo etc. acima da tabela
    if (colunaDe(meio(img).x, cab.colunas) !== "assinatura") continue;
    const naLinha = pagina.palavras.filter((p) => {
      const y = meio(p).y;
      return y >= img.topo - 3 && y <= img.base + 3;
    });
    // Data/hora e código impressos logo abaixo da imagem, na mesma coluna.
    const abaixo = pagina.palavras.filter((p) =>
      p.topo >= img.base - 3 && p.topo <= img.base + 16 && colunaDe(meio(p).x, cab.colunas) === "assinatura");
    const da = (c: Coluna) => naLinha.filter((p) => colunaDe(meio(p).x, cab.colunas) === c).sort((a, b) => a.x0 - b.x0);
    const entrega = da("entrega").map((p) => dataIso(p.texto)).find(Boolean);
    if (!entrega) continue;
    const devolucao = da("devolucao").map((p) => dataIso(p.texto)).find(Boolean) ?? null;
    const ca = da("ca").map((p) => p.texto).find((t) => /^\d+$/.test(t)) ?? null;
    const qtdTxt = da("qtd").map((p) => p.texto).find((t) => /^\d+$/.test(t));
    // Texto longo do equipamento às vezes invade a coluna: vale só o motivo conhecido.
    const motivo = da("motivo").map((p) => p.texto).find((t) => /^(entrega|substitui|perda|dano|troca|devolu)/i.test(semAcento(t))) ?? null;
    const naAssinatura = [...da("assinatura"), ...abaixo];
    const dia = naAssinatura.map((p) => p.texto).find((t) => DATA.test(t));
    const hora = naAssinatura.map((p) => p.texto).find((t) => HORA.test(t));
    const codigo = naAssinatura.map((p) => p.texto).find((t) => CODIGO.test(t)) ?? null;
    const diaIso = dia ? dataIso(dia) : null;
    linhas.push({
      entrega,
      devolucao,
      ca,
      qtd: qtdTxt ? Number(qtdTxt) : null,
      motivo,
      assinadoEm: diaIso && hora ? `${diaIso}T${hora}-03:00` : null,
      codigo,
      imagemId: img.id,
    });
  }
  return linhas;
}
