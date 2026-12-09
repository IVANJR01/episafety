/*
 * Lê a Ficha de EPI em PDF do sistema anterior com o pdf.js: palavras com
 * posição, imagens com posição e os pixels de cada imagem. A interpretação
 * (qual imagem é a assinatura de qual entrega) fica em fichaAssinadaAnterior.ts.
 *
 * Carregado só quando alguém abre a importação (import dinâmico): o pdf.js é
 * grande e ninguém mais precisa dele.
 */
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  linhasAssinadasDaPagina, trabalhadorDaPagina,
  type ImagemNaPagina, type LinhaAssinada, type Palavra, type Trabalhador,
} from "./fichaAssinadaAnterior";
import { medidasReduzidas } from "./assinaturasImportadas";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface AssinaturaDaFicha {
  trabalhador: Trabalhador;
  linha: LinhaAssinada;
  imagem: Blob; // JPEG reduzido, fundo branco
}

type Matriz = [number, number, number, number, number, number];
const multiplicar = (m: Matriz, n: Matriz): Matriz => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Pixels de uma imagem do pdf.js → JPEG reduzido com fundo branco. */
async function paraJpeg(obj: any): Promise<Blob | null> {
  if (!obj?.width || !obj?.height) return null;
  const origem = document.createElement("canvas");
  origem.width = obj.width;
  origem.height = obj.height;
  const oc = origem.getContext("2d")!;
  if (obj.bitmap) {
    oc.drawImage(obj.bitmap, 0, 0);
  } else if (obj.data) {
    const rgba = new Uint8ClampedArray(obj.width * obj.height * 4);
    const d = obj.data as Uint8ClampedArray;
    if (d.length === rgba.length) rgba.set(d);
    else if (d.length === obj.width * obj.height * 3) {
      for (let i = 0, j = 0; i < d.length; i += 3, j += 4) { rgba[j] = d[i]; rgba[j + 1] = d[i + 1]; rgba[j + 2] = d[i + 2]; rgba[j + 3] = 255; }
    } else return null;
    oc.putImageData(new ImageData(rgba, obj.width, obj.height), 0, 0);
  } else return null;
  const { w, h } = medidasReduzidas(obj.width, obj.height);
  const final = document.createElement("canvas");
  final.width = w;
  final.height = h;
  const fc = final.getContext("2d")!;
  fc.fillStyle = "#fff";
  fc.fillRect(0, 0, w, h);
  fc.imageSmoothingQuality = "high";
  fc.drawImage(origem, 0, 0, w, h);
  return await new Promise<Blob | null>((ok) => final.toBlob((b) => ok(b), "image/jpeg", 0.85));
}

export async function lerFichasAssinadas(arquivo: ArrayBuffer, aoAvancar?: (pag: number, total: number) => void): Promise<{
  assinaturas: AssinaturaDaFicha[];
  paginas: number;
  paginasSemTrabalhador: number;
}> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(arquivo), isEvalSupported: false }).promise;
  const assinaturas: AssinaturaDaFicha[] = [];
  let paginasSemTrabalhador = 0;
  let trabalhadorAnterior: Trabalhador | null = null;
  for (let n = 1; n <= doc.numPages; n++) {
    aoAvancar?.(n, doc.numPages);
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });

    const palavras: Palavra[] = [];
    const texto = await page.getTextContent();
    for (const item of texto.items as any[]) {
      const str: string = item.str || "";
      if (!str.trim()) continue;
      const [, , c, d, e, f] = item.transform as Matriz;
      const altura = Math.hypot(c, d) || 8;
      const [xi, yb] = vp.convertToViewportPoint(e, f);
      const [xf] = vp.convertToViewportPoint(e + (item.width || 0), f);
      const largura = (xf - xi) || 0;
      // O pdf.js entrega trechos; aqui viram palavras com a largura proporcional.
      let pos = 0;
      for (const parte of str.split(/(\s+)/)) {
        const ini = pos;
        pos += parte.length;
        if (!parte.trim()) continue;
        palavras.push({
          texto: parte,
          x0: xi + (largura * ini) / str.length,
          x1: xi + (largura * pos) / str.length,
          topo: yb - altura * 0.8,
          base: yb,
        });
      }
    }

    const imagens: ImagemNaPagina[] = [];
    const ops = await page.getOperatorList();
    let ctm: Matriz = [1, 0, 0, 1, 0, 0];
    const pilha: Matriz[] = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i];
      if (fn === pdfjs.OPS.save) pilha.push(ctm);
      else if (fn === pdfjs.OPS.restore) ctm = pilha.pop() || [1, 0, 0, 1, 0, 0];
      else if (fn === pdfjs.OPS.transform) ctm = multiplicar(ctm, args as Matriz);
      else if (fn === pdfjs.OPS.paintImageXObject) {
        const [x0, y0] = vp.convertToViewportPoint(ctm[4], ctm[5]);
        const [x1, y1] = vp.convertToViewportPoint(ctm[4] + ctm[0] + ctm[2], ctm[5] + ctm[1] + ctm[3]);
        imagens.push({ id: `${n}:${args[0]}`, x0: Math.min(x0, x1), x1: Math.max(x0, x1), topo: Math.min(y0, y1), base: Math.max(y0, y1) });
      }
    }

    // Ficha com várias páginas: o quadro do trabalhador se repete; se faltar, vale o da página anterior.
    const trabalhador = trabalhadorDaPagina(palavras) || trabalhadorAnterior;
    if (!trabalhador) { paginasSemTrabalhador++; continue; }
    trabalhadorAnterior = trabalhador;

    const pixels = new Map<string, Blob | null>();
    for (const linha of linhasAssinadasDaPagina({ palavras, imagens })) {
      if (!pixels.has(linha.imagemId)) {
        const objId = linha.imagemId.split(":").slice(1).join(":");
        const fonte = objId.startsWith("g_") ? page.commonObjs : page.objs;
        const obj = await new Promise<any>((ok) => {
          try { fonte.get(objId, ok); } catch { ok(null); }
        });
        pixels.set(linha.imagemId, await paraJpeg(obj));
      }
      const imagem = pixels.get(linha.imagemId);
      if (imagem) assinaturas.push({ trabalhador, linha, imagem });
    }
    page.cleanup();
  }
  await doc.destroy();
  return { assinaturas, paginas: doc.numPages, paginasSemTrabalhador };
}
