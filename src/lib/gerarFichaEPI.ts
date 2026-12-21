import jsPDF from "jspdf";
import { encaixar } from "@/lib/assinaturaDeitada";
import { dataHoraComSegundos } from "./codigoAssinatura";
import { imagemSoNoServidor } from "./cacheOfflineLeve";
import { assinaturaEmArquivo } from "./assinaturasImportadas";

interface EmpresaData {
  nome: string;
  cnpj: string | null;
  endereco: string | null;
  logo_url: string | null;
}

interface FuncionarioData {
  nome: string;
  cargo: string | null;
  setor: string | null;
  cpf: string | null;
  matricula: string | null;
  data_admissao: string | null;
}

interface EntregaItem {
  /** Id da entrega — entra no código de verificação da assinatura. */
  id?: string | null;
  data: string;
  created_at: string;
  quantidade: number;
  epi_nome: string;
  epi_ca: string | null;
  epi_descricao: string | null;
  epi_validade: string | null;
  observacao: string | null;
  tipo: string;
  status: string;
  data_devolucao: string | null;
  assinatura_colaborador: string | null;
  foto_reconhecimento?: string | null;
  /** Entrega trazida do sistema anterior (histórico importado). */
  importada?: boolean;
  /** Quando foi assinada lá (se diferente do registro da entrega). */
  assinado_em?: string | null;
  /** 'complementar' quando a ciência foi colhida agora no SafetySoluções. */
  assinatura_fonte?: string | null;
}

interface FichaData {
  empresa: EmpresaData;
  funcionario: FuncionarioData;
  entregas: EntregaItem[];
  fotosBase64?: Map<string, string>;
  /**
   * Código de verificação de cada assinatura, na ordem das entregas.
   * Vem pronto de fora porque é calculado com `crypto.subtle`, que é
   * assíncrono, e montar o PDF é síncrono.
   */
  codigosAssinatura?: (string | null)[];
  /**
   * A imagem de cada assinatura já recortada e deitada, na ordem das
   * entregas (src/lib/assinaturaDeitada.ts). Vem pronta de fora porque
   * carregar imagem é assíncrono. Sem ela, usa a imagem gravada.
   */
  assinaturasDeitadas?: (string | null)[];
}

const MARGIN = 15;
const PAGE_W = 297;
const PAGE_H = 210;
const CONTENT_W = PAGE_W - MARGIN * 2;

const DECLARACAO = `DECLARO ter recebido o(s) Equipamento(s) de Proteção Individual - EPI's., abaixo especificado(s) nos termos do artigo 166 e 167 da CLT, com redação dada pela Lei Federal nº 6.514/77, objetivando a proteção da incolumidade física, bem como a neutralização de possíveis agentes insalubres conforme o art. 191, inciso II, da norma jurídica mencionada, e ainda, o treinamento para o uso correto do(s) mesmo(s). COMPROMETO-ME a utilizá-los sempre para os fins a que se destinam, estando ciente que o não uso incorrerá contra a minha pessoa em ato faltoso, sujeitando-me as penalidades legais. RESPONSABILIZO-ME por sua guarda, conservação, uso correto, e a devolução ao SESMT em qualquer estado que se encontre o equipamento, indenizando a empresa no caso de perda, extravio ou danos por uso incorreto (art. 462, parágrafo 1º, da CLT), e, a comunicação ao superior hierárquico ou Técnico em Segurança do Trabalho caso ocorra qualquer alteração que o torne impróprio para o uso, sendo possível a retirada ou troca de EPI sempre que necessário.`;

function formatDate(dateStr: string): string {
  if (!dateStr) return "—";
  const parts = dateStr.split("-");
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return dateStr;
}

/**
 * Só a data de uma marcação ISO, no fuso de quem lê.
 *
 * `formatDate` não serve para isto: ela divide a string em "-", e num ISO
 * completo a hora vem grudada no terceiro pedaço — "2026-09-08T14:07:27Z"
 * sairia como "08T14:07:27.000Z/09/2026".
 *
 * A conversão passa por `new Date`, e não por corte de string, para a data
 * da coluna Entrega não divergir da que aparece no código de conferência da
 * assinatura quando a entrega cai perto da virada do dia.
 */
/**
 * Alturas do rodapé da célula de assinatura, medidas para cima a partir do
 * fim da linha da tabela.
 *
 * Ficam nomeadas e exportadas porque o risco aqui é geométrico: o separador
 * precisa passar no vão entre o código e a data, e um ajuste distraído em
 * qualquer um dos três números faz a linha cortar texto — coisa que só
 * apareceria imprimindo. O teste guarda a ordem e a folga entre eles.
 */
/**
 * Onde conferir o código impresso na ficha.
 *
 * Sem esta linha o código de 40 caracteres é enfeite: quem recebe o papel
 * não tem como adivinhar que existe uma página para digitá-lo. A prova só
 * vale se o caminho até ela estiver no próprio documento.
 */
const ENDERECO_CONFIGURADO: string =
  import.meta.env?.VITE_URL_VERIFICACAO || "https://safetysolucoes.com/verificar";

/**
 * Garante o `https://` no endereço impresso.
 *
 * Sem o esquema, "safetysolucoes.com/verificar" não é um endereço para o
 * navegador: é um caminho relativo. Clicando no PDF ou colando na barra, o
 * Edge procurou o arquivo dentro da pasta de downloads e devolveu
 * ERR_FILE_NOT_FOUND. Quem for conferir a ficha bate nisso e desiste.
 */
export function enderecoComEsquema(bruto: string): string {
  const limpo = (bruto || "").trim();
  if (!limpo) return "";
  return /^https?:\/\//i.test(limpo) ? limpo : `https://${limpo}`;
}

export const ENDERECO_VERIFICACAO: string = enderecoComEsquema(ENDERECO_CONFIGURADO);

export const RODAPE_ASSINATURA = {
  /** Linha de base do código de conferência (4,5 pt). */
  codigo: 4.6,
  /** Traço separador. */
  separador: 3.6,
  /** Linha de base da data e hora (5 pt). */
  data: 1.6,
} as const;

export function formatDataDeIso(isoStr: string): string {
  if (!isoStr) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) {
    const [ano, mes, dia] = isoStr.split("-");
    return `${dia}/${mes}/${ano}`;
  }
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return formatDate(isoStr);
    return d.toLocaleDateString("pt-BR");
  } catch {
    return formatDate(isoStr);
  }
}

function drawPageHeader(doc: jsPDF, data: FichaData) {
  let y = 10;

  // Top info line
  doc.setFontSize(7);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(80);
  const now = new Date();
  doc.text(`Documento gerado em: ${now.toLocaleDateString("pt-BR")}`, MARGIN, y);

  y = 18;

  // --- Centered company header ---
  doc.setTextColor(0);
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text(data.empresa.nome || "EMPRESA", PAGE_W / 2, y, { align: "center" });

  y += 6;
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  if (data.empresa.cnpj) {
    doc.text(`CNPJ: ${data.empresa.cnpj}`, PAGE_W / 2, y, { align: "center" });
    y += 5;
  }

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("Ficha de EPI - Trabalhadores", PAGE_W / 2, y, { align: "center" });

  y += 8;

  // Employee info table
  const colWidths = [0.40, 0.30, 0.12, 0.18]; // proportions
  const headers = ["Nome do Trabalhador", "Função", "Matrícula", "Data de admissão"];
  const values = [
    data.funcionario.nome,
    data.funcionario.cargo || "—",
    data.funcionario.matricula || "—",
    formatDate(data.funcionario.data_admissao || ""),
  ];

  const rowH = 7;
  let x = MARGIN;

  // Header row
  doc.setFillColor(230, 230, 230);
  doc.rect(MARGIN, y, CONTENT_W, rowH, "FD");
  doc.setDrawColor(0);
  doc.setLineWidth(0.3);
  doc.setFontSize(7);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(0);

  for (let i = 0; i < headers.length; i++) {
    const w = CONTENT_W * colWidths[i];
    doc.rect(x, y, w, rowH, "S");
    doc.text(headers[i], x + 2, y + 5);
    x += w;
  }

  y += rowH;
  x = MARGIN;

  // Values row
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  for (let i = 0; i < values.length; i++) {
    const w = CONTENT_W * colWidths[i];
    doc.rect(x, y, w, rowH, "S");
    doc.text(values[i], x + 2, y + 5);
    x += w;
  }

  y += rowH + 3;

  // Declaration text
  doc.setFontSize(6.5);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(0);
  const lines = doc.splitTextToSize(DECLARACAO, CONTENT_W);
  doc.text(lines, MARGIN, y);
  y += lines.length * 3 + 4;

  return y;
}

function drawTableHeader(doc: jsPDF, y: number, colWidths: number[]): number {
  const headers = ["Entrega", "Devolução", "Qtde.", "Equipamento", "CA nº", "Motivo", "Assinatura"];

  doc.setFillColor(230, 230, 230);
  doc.rect(MARGIN, y, CONTENT_W, 7, "FD");
  doc.setDrawColor(0);
  doc.setLineWidth(0.3);
  doc.setFontSize(7.5);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(0);

  let x = MARGIN;
  for (let i = 0; i < headers.length; i++) {
    doc.rect(x, y, colWidths[i], 7, "S");
    doc.text(headers[i], x + colWidths[i] / 2, y + 5, { align: "center" });
    x += colWidths[i];
  }

  return y + 7;
}

/**
 * Uma entrega só conta como assinada quando há assinatura registrada.
 *
 * Devolução é a exceção: o EPI está voltando, não há o que o trabalhador
 * ateste receber — a tela de entregas usa a mesma regra para não cobrar
 * assinatura dela.
 */
function pendenteDeAssinatura(e: EntregaItem): boolean {
  return !e.assinatura_colaborador && e.tipo !== "devolucao";
}

/**
 * O rodapé afirmava "Documento assinado eletronicamente" em toda ficha,
 * independentemente de existir uma assinatura sequer.
 *
 * A ficha de EPI é a prova de entrega exigida pela NR-6. Declarar assinatura
 * eletrônica sobre entregas que ninguém assinou torna o documento falso
 * justamente onde ele precisa valer — e quem lia não tinha como perceber,
 * porque a linha sem assinatura saía apenas com a caixa vazia.
 *
 * Agora a afirmação só aparece quando ela é verdadeira para a ficha inteira;
 * havendo pendência, o rodapé diz quantas são.
 */
function drawFooter(doc: jsPDF, pendentes: number) {
  // Três linhas de 3,6 mm a partir daqui terminam a 3 mm da borda inferior.
  const footerY = PAGE_H - 13.4;
  const LINHA = 3.6;
  doc.setFontSize(6);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(100);
  /*
   * O endereço sai como link de verdade, e não só como texto: o leitor de
   * PDF passa a abrir no clique, sem depender de a pessoa selecionar e
   * colar certo. Por isso as duas partes são desenhadas separadas — o
   * `textWithLink` não aceita alinhamento centralizado, então a largura é
   * medida e a centralização, feita na mão.
   */
  const chamada = "Gerado no sistema SafetySoluções — confira o código de cada assinatura em ";
  const larguraChamada = doc.getTextWidth(chamada);
  const inicio = PAGE_W / 2 - (larguraChamada + doc.getTextWidth(ENDERECO_VERIFICACAO)) / 2;
  doc.text(chamada, inicio, footerY);
  doc.textWithLink(ENDERECO_VERIFICACAO, inicio + larguraChamada, footerY, { url: ENDERECO_VERIFICACAO });

  const yBase = footerY + LINHA;

  if (pendentes === 0) {
    doc.text("Documento assinado eletronicamente, conforme MP 2.200-2/01, Art. 10º, §2.", PAGE_W / 2, yBase, { align: "center" });
    doc.setTextColor(0);
    return;
  }

  doc.text(
    "Entregas com assinatura registrada valem como assinadas eletronicamente, conforme MP 2.200-2/01, Art. 10º, §2.",
    PAGE_W / 2, yBase, { align: "center" },
  );
  doc.setFont("helvetica", "bold");
  doc.setTextColor(180, 0, 0);
  doc.text(
    pendentes === 1
      ? "ATENÇÃO: 1 entrega desta ficha está SEM ASSINATURA."
      : `ATENÇÃO: ${pendentes} entregas desta ficha estão SEM ASSINATURA.`,
    PAGE_W / 2, yBase + LINHA, { align: "center" },
  );
  doc.setFont("helvetica", "normal");
  doc.setTextColor(0);
}

/** Convert an image URL to a base64 data URL via canvas */
export async function urlToBase64(url: string): Promise<string | null> {
  try {
    return await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) { resolve(null); return; }
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL("image/jpeg", 0.8));
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  } catch {
    return null;
  }
}

/** Pre-load all foto_reconhecimento URLs as base64 for PDF embedding */
export async function preloadFotosReconhecimento(entregas: EntregaItem[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const promises = entregas
    .filter(e => e.foto_reconhecimento && !e.foto_reconhecimento.startsWith("data:") && !imagemSoNoServidor(e.foto_reconhecimento))
    .map(async (e) => {
      const b64 = await urlToBase64(e.foto_reconhecimento!);
      if (b64) map.set(e.foto_reconhecimento!, b64);
    });
  await Promise.all(promises);
  return map;
}

export function gerarFichaEPI(data: FichaData) {
  const doc = new jsPDF("l", "mm", "a4");
  const colWidths = [32, 24, 16, 78, 24, 33, 60];
  const ROW_H = 18;
  const MAX_Y = PAGE_H - 30;

  const pendentes = data.entregas.filter(pendenteDeAssinatura).length;

  let y = drawPageHeader(doc, data);
  y = drawTableHeader(doc, y, colWidths);

  const tipoLabels: Record<string, string> = { entrega: "Entrega", substituicao: "Substituição", perda: "Perda", dano: "Dano", troca: "Troca", devolucao: "Devolução" };

  data.entregas.forEach((entrega, idx) => {
    if (y + ROW_H > MAX_Y) {
      drawFooter(doc, pendentes);
      doc.addPage();
      y = drawPageHeader(doc, data);
      y = drawTableHeader(doc, y, colWidths);
    }

    doc.setDrawColor(0);
    doc.setLineWidth(0.3);

    let x = MARGIN;
    for (let i = 0; i < colWidths.length; i++) {
      doc.rect(x, y, colWidths[i], ROW_H, "S");
      x += colWidths[i];
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(0);

    x = MARGIN;

    // Entrega: só a data. A hora continua no bloco de conferência da
    // assinatura, com segundos, que é onde ela tem valor de prova.
    doc.text(formatDataDeIso(entrega.created_at), x + colWidths[0] / 2, y + ROW_H / 2, { align: "center" });
    x += colWidths[0];

    // Devolução date
    if (entrega.data_devolucao) {
      doc.text(formatDate(entrega.data_devolucao), x + colWidths[1] / 2, y + ROW_H / 2 + 1, { align: "center" });
    }
    x += colWidths[1];

    // Qtde
    doc.text(String(entrega.quantidade), x + colWidths[2] / 2, y + ROW_H / 2 + 1, { align: "center" });
    x += colWidths[2];

    // Equipamento
    const eqX = x + 2;
    const eqMaxW = colWidths[3] - 4;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    let epiNome = entrega.epi_nome || "—";
    while (doc.getTextWidth(epiNome) > eqMaxW && epiNome.length > 3) {
      epiNome = epiNome.substring(0, epiNome.length - 4) + "...";
    }
    doc.text(epiNome, eqX, y + 5);
    
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.5);
    if (entrega.epi_descricao) {
      const descLines = doc.splitTextToSize(entrega.epi_descricao, eqMaxW);
      doc.text(descLines.slice(0, 2), eqX, y + 9);
    }

    doc.setFontSize(5.5);
    doc.setTextColor(80);
    const validadeText = entrega.epi_validade ? `Val. C.A: ${formatDate(entrega.epi_validade)}` : "";
    if (validadeText) {
      doc.text(validadeText, eqX, y + (entrega.epi_descricao ? 14 : 9));
    }
    doc.setTextColor(0);
    x += colWidths[3];

    // CA nº
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text(entrega.epi_ca || "—", x + colWidths[4] / 2, y + ROW_H / 2 + 1, { align: "center" });
    x += colWidths[4];

    // Motivo
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    const motivo = tipoLabels[entrega.tipo] || entrega.tipo;
    doc.text(motivo, x + colWidths[5] / 2, y + ROW_H / 2 + 1, { align: "center" });
    x += colWidths[5];

    // Assinatura column - now includes foto_reconhecimento
    const sigX = x;
    const sigW = colWidths[6];

    if (entrega.assinatura_colaborador) {
      if (entrega.assinatura_colaborador === "BIOMETRIA_DIGITAL" || entrega.assinatura_colaborador === "RECONHECIMENTO_FACIAL") {
        // Try to render the photo
        let fotoRendered = false;
        const fotoSrc = entrega.foto_reconhecimento;
        if (fotoSrc) {
          try {
            // Use pre-loaded base64 if available, otherwise try direct
            const base64 = data.fotosBase64?.get(fotoSrc) || fotoSrc;
            if (base64.startsWith("data:")) {
              const photoW = 14;
              const photoH = 14;
              const photoX = sigX + 2;
              const photoY = y + 1;
              doc.addImage(base64, "JPEG", photoX, photoY, photoW, photoH);
              fotoRendered = true;

              // Text next to photo
              const textX = photoX + photoW + 2;
              doc.setFontSize(6.5);
              doc.setFont("helvetica", "bold");
              doc.setTextColor(0, 100, 0);
              const label = entrega.assinatura_colaborador === "RECONHECIMENTO_FACIAL" ? "REC. FACIAL" : "BIOMETRIA";
              doc.text(label, textX, y + 5);
              doc.setFontSize(5);
              doc.setFont("helvetica", "normal");
              doc.text("Portaria 2.175/2022", textX, y + 9);
              doc.text("NR-6", textX, y + 12);
              doc.setTextColor(0);
            }
          } catch (e) {
            // Photo failed, fall through to text-only
          }
        }

        if (!fotoRendered) {
          // Text-only fallback (no photo available)
          const cx = sigX + sigW / 2;
          const cy = y + ROW_H / 2 - 2;
          doc.setFontSize(8);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(0, 100, 0);
          const label = entrega.assinatura_colaborador === "RECONHECIMENTO_FACIAL" ? "REC. FACIAL" : "BIOMETRIA DIGITAL";
          doc.text(label, cx, cy, { align: "center" });
          doc.setFontSize(5.5);
          doc.setFont("helvetica", "normal");
          const desc = entrega.assinatura_colaborador === "RECONHECIMENTO_FACIAL"
            ? "Portaria Nº 2.175/2022 - NR-6"
            : "Impressão digital coletada";
          doc.text(desc, cx, cy + 4, { align: "center" });
          doc.setTextColor(0);
        }
      } else if ((imagemSoNoServidor(entrega.assinatura_colaborador) || assinaturaEmArquivo(entrega.assinatura_colaborador))
        && !data.assinaturasDeitadas?.[idx]) {
        /*
         * Ficha gerada sem internet: a cópia do aparelho não guarda a
         * imagem da assinatura (não cabia). Caixa em branco seria lida como
         * "não assinou" — então o papel diz o que é.
         */
        const cx = sigX + sigW / 2;
        doc.setFontSize(6.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(0, 100, 0);
        doc.text("ASSINADO", cx, y + 4, { align: "center" });
        doc.setFontSize(5);
        doc.setFont("helvetica", "normal");
        doc.text("imagem no servidor - gere", cx, y + 7, { align: "center" });
        doc.text("com internet para exibir", cx, y + 9.5, { align: "center" });
        doc.setTextColor(0);
      } else {
        try {
          /*
           * Antes a imagem era esticada para ocupar a caixa inteira: uma
           * assinatura feita com o celular em pé (alta) saía espremida e
           * de lado. Agora entra deitada e com a proporção original.
           */
          const imagem = data.assinaturasDeitadas?.[idx] || entrega.assinatura_colaborador;
          const props = doc.getImageProperties(imagem);
          const caixaW = sigW - 4, caixaH = entrega.assinatura_fonte === "complementar" ? ROW_H * 0.42 : ROW_H * 0.55;
          const e = encaixar(props.width, props.height, caixaW, caixaH);
          doc.addImage(imagem, props.fileType, sigX + 2 + e.dx, y + 1 + e.dy, e.w, e.h);
        } catch (e) { /* ignore */ }
      }
      if (entrega.assinatura_fonte === "complementar") {
        // A data da coluna Entrega continua sendo a original. O texto diz
        // que a ciência foi dada agora, neste sistema, na hora da coleta.
        // Várias linhas com a mesma hora de coleta saíram do mesmo ato.
        const emLote = !!entrega.assinado_em && data.entregas.filter((outra) =>
          outra.assinatura_fonte === "complementar" && outra.assinado_em === entrega.assinado_em,
        ).length > 1;
        doc.setFontSize(4.5);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(0, 80, 0);
        doc.text(emLote ? "Ciência complementar em lote" : "Ciência dada no SafetySoluções", sigX + sigW / 2, y + 10.6, { align: "center" });
        doc.setTextColor(0);
      }
    } else if (pendenteDeAssinatura(entrega)) {
      // Sem isto a linha saía como caixa vazia com uma data embaixo — que
      // qualquer um lê como registro de assinatura. Falta de assinatura
      // precisa estar escrita, não subentendida num espaço em branco.
      const cx = sigX + sigW / 2;
      doc.setFontSize(8);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(180, 0, 0);
      if (entrega.importada) {
        // Histórico do sistema anterior: lá ela já veio sem assinatura.
        // "PENDENTE" sugeriria que ainda dá para colher no SafetySoluções.
        doc.setFontSize(6.5);
        doc.text("SEM ASSINATURA", cx, y + ROW_H / 2 - 1, { align: "center" });
        doc.setFontSize(5);
        doc.setFont("helvetica", "normal");
        doc.text("no sistema anterior", cx, y + ROW_H / 2 + 3, { align: "center" });
      } else {
        doc.text("PENDENTE", cx, y + ROW_H / 2 - 1, { align: "center" });
        doc.setFontSize(5.5);
        doc.setFont("helvetica", "normal");
        doc.text("entrega sem assinatura do trabalhador", cx, y + ROW_H / 2 + 3, { align: "center" });
      }
      doc.setTextColor(0);
    }

    /*
     * Código de verificação e data/hora, embaixo da assinatura.
     *
     * A ficha trazia só a data e a hora (sem segundos), e nada ligava aquele
     * desenho àquele registro: duas linhas com assinaturas parecidas eram
     * indistinguíveis no papel. O código é derivado do próprio registro, então
     * a mesma entrega dá sempre o mesmo código e trocar a assinatura muda o
     * código.
     *
     * Só sai onde há assinatura: embaixo de uma caixa vazia, código e hora
     * seriam lidos como registro de uma assinatura que não existe.
     */
    if (entrega.assinatura_colaborador) {
      const cx = sigX + sigW / 2;
      const codigo = data.codigosAssinatura?.[idx] || null;
      doc.setTextColor(120);
      if (codigo) {
        // 4,5 pt em Courier: o código de 40 caracteres ocupa 38 mm dos 60 mm da
        // coluna — medido com getTextWidth, não estimado. Courier porque em
        // fonte proporcional "l", "1" e "I" ficam parecidos demais para quem
        // vai conferir caractere a caractere.
        doc.setFontSize(4.5);
        doc.setFont("courier", "normal");
        doc.text(codigo, cx, y + ROW_H - RODAPE_ASSINATURA.codigo, { align: "center" });
        doc.setFont("helvetica", "normal");
      }

      /*
       * Traço separando o registro da assinatura da data em que ela foi
       * colhida. Sem ele, código e hora encostam num bloco só de texto
       * cinza e quem lê não distingue o que é identificador do que é
       * carimbo de tempo.
       *
       * Mais fino e mais claro do que a borda da célula, de propósito: é
       * divisão interna, não fim de campo.
       */
      doc.setDrawColor(150);
      doc.setLineWidth(0.15);
      doc.line(sigX, y + ROW_H - RODAPE_ASSINATURA.separador, sigX + sigW, y + ROW_H - RODAPE_ASSINATURA.separador);
      doc.setDrawColor(0);
      doc.setLineWidth(0.3);

      doc.setFontSize(5);
      doc.setTextColor(100);
      doc.text(dataHoraComSegundos(entrega.assinado_em || entrega.created_at), cx, y + ROW_H - RODAPE_ASSINATURA.data, { align: "center" });
      doc.setTextColor(0);
    }

    y += ROW_H;
  });

  // Fill empty rows
  const minRows = 5;
  for (let i = data.entregas.length; i < minRows; i++) {
    if (y + ROW_H > MAX_Y) break;
    let x = MARGIN;
    doc.setDrawColor(0);
    doc.setLineWidth(0.3);
    for (let j = 0; j < colWidths.length; j++) {
      doc.rect(x, y, colWidths[j], ROW_H, "S");
      x += colWidths[j];
    }
    y += ROW_H;
  }

  drawFooter(doc, pendentes);

  // "Pág. X de N" só no fim, com o total real de páginas. Antes o total era
  // estimado com um cabeçalho maior que o de verdade e saía "de 9" numa
  // ficha de 5 páginas.
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setFontSize(7);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(80);
    doc.text(`Pág. ${p} de ${total}`, PAGE_W - MARGIN, 10, { align: "right" });
  }
  doc.setPage(total);
  return doc;
}
