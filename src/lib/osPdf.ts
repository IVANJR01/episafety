// Gerador do PDF da Ordem de Serviço de SST (NR-01, 1.4.1 "b").
//
// Refeito em dezembro/2026. A versão anterior saía em texto corrido: riscos
// numa frase só, sem os possíveis danos, "exposição: continua" sem acento,
// quebras de linha do texto colado no meio da frase, e as assinaturas
// sozinhas numa segunda página — sem nenhuma declaração do que o
// trabalhador estava assinando. O conteúdo de cada campo vem de
// `osDocumento.ts`, que é testado; aqui é só a diagramação.
import jsPDF from "jspdf";
import autoTable, { UserOptions } from "jspdf-autotable";
import { OrdemServicoSst, OsEpiSnapshot } from "@/lib/osTypes";
import {
  textoCorrido, agentesPorTipo, dataBr, cnpjFormatado,
  DECLARACAO_CIENCIA, linhaLocalEData,
  procedimentosEspecificos, obrigacoesDoTrabalhador, EMERGENCIA_PADRAO, DIREITO_DE_RECUSA_PADRAO,
} from "@/lib/osDocumento";

export interface OsPdfContext {
  os: OrdemServicoSst;
  empresaNome: string | null;
  empresaCnpj: string | null;
  /** Para "Local e data" da ciência. Opcionais: sem eles a linha fica em branco. */
  empresaCidade?: string | null;
  empresaUf?: string | null;
  gheNome: string | null;
  funcaoNome: string | null;
  funcionarioNome: string | null;
  funcionarioMatricula: string | null;
}

const M = 14;               // margem
const PAGE_W = 210;
const PAGE_H = 297;
const W = PAGE_W - M * 2;   // largura útil
const RODAPE = 285;         // nada passa daqui
const AZUL: [number, number, number] = [30, 41, 59];
const CINZA_CLARO: [number, number, number] = [241, 245, 249];

const ESCOPO: Record<string, string> = {
  funcionario: "Por funcionário",
  funcao: "Por função",
  ghe: "Por GES",
};

function cabe(doc: jsPDF, y: number, altura: number): number {
  if (y + altura > RODAPE) {
    doc.addPage();
    return 18;
  }
  return y;
}

function titulo(doc: jsPDF, texto: string, y: number): number {
  y = cabe(doc, y, 16);
  doc.setFillColor(...AZUL);
  doc.rect(M, y, W, 5.6, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(texto, M + 2, y + 4);
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "normal");
  return y + 7.6;
}

/** Parágrafos com as quebras de linha arrumadas (ver textoCorrido). */
function paragrafo(doc: jsPDF, texto: string | null | undefined, y: number, vazio = "—"): number {
  const limpo = textoCorrido(texto) || vazio;
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  for (const bloco of limpo.split("\n")) {
    if (!bloco) { y += 2; continue; }
    for (const linha of doc.splitTextToSize(bloco, W)) {
      y = cabe(doc, y, 5);
      doc.text(linha, M, y + 3);
      y += 4.2;
    }
  }
  return y + 2.5;
}

const TABELA: Partial<UserOptions> = {
  theme: "grid",
  margin: { left: M, right: M, bottom: PAGE_H - RODAPE },
  styles: { font: "helvetica", fontSize: 8.5, cellPadding: 1.3, lineColor: [203, 213, 225], lineWidth: 0.2, textColor: 20, valign: "middle" },
  headStyles: { fillColor: CINZA_CLARO, textColor: 20, fontStyle: "bold" },
};

function fimDaTabela(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
}

function identificacao(doc: jsPDF, ctx: OsPdfContext, y: number): number {
  const { os } = ctx;
  const rot = (t: string) => ({ content: t, styles: { fontStyle: "bold" as const, fillColor: CINZA_CLARO, cellWidth: 26 } });
  const funcionario = ctx.funcionarioNome
    ? `${ctx.funcionarioNome}${ctx.funcionarioMatricula ? ` (matr. ${ctx.funcionarioMatricula})` : ""}`
    : "—";
  autoTable(doc, {
    ...TABELA,
    startY: y,
    body: [
      [rot("Empresa"), { content: ctx.empresaNome || "—", colSpan: 3 }],
      [rot("CNPJ"), cnpjFormatado(ctx.empresaCnpj), rot("Emissão"), dataBr(os.data_emissao)],
      [rot("GES"), ctx.gheNome || "—", rot("Escopo"), ESCOPO[os.escopo] || "—"],
      [rot("Função"), ctx.funcaoNome || "—", rot("Versão"), String(os.versao ?? 1)],
      [rot("Funcionário"), { content: funcionario, colSpan: 3 }],
    ],
  });
  return fimDaTabela(doc);
}

/** "Ergonômico: Psicossociais, Postura inadequada" — um tipo de agente por linha. */
function riscos(doc: jsPDF, os: OrdemServicoSst, y: number): number {
  const tipos = agentesPorTipo(os.riscos_snapshot || []);
  if (!tipos.length) {
    return paragrafo(doc, "Nenhum risco cadastrado no inventário do PGR para este GES.", y);
  }
  autoTable(doc, {
    ...TABELA,
    theme: "plain",
    startY: y,
    styles: { ...TABELA.styles, fontSize: 9, cellPadding: { top: 0.8, bottom: 0.8, left: 0, right: 1 }, lineWidth: 0 },
    body: tipos.map((t) => [`${t.tipo}:`, t.agentes.join(", ")]),
    columnStyles: { 0: { cellWidth: 26, fontStyle: "bold" } },
  });
  return fimDaTabela(doc);
}

function epis(doc: jsPDF, lista: OsEpiSnapshot[], y: number): number {
  const validos = (lista || []).filter((e) => (e?.nome || "").trim());
  if (!validos.length) {
    return paragrafo(doc, "Nenhum EPI vinculado a esta atividade no inventário de riscos do PGR.", y);
  }
  autoTable(doc, {
    ...TABELA,
    startY: y,
    head: [["EPI", "CA"]],
    body: validos.map((e) => [e.nome.trim(), (e.ca || "").trim() || "—"]),
    columnStyles: { 1: { cellWidth: 30, halign: "center" } },
  });
  return fimDaTabela(doc);
}

/** Altura que um parágrafo ocupa (mesma conta de `paragrafo`). */
function alturaDeParagrafo(doc: jsPDF, texto: string): number {
  doc.setFontSize(9);
  let h = 0;
  for (const bloco of textoCorrido(texto).split("\n")) {
    h += bloco ? doc.splitTextToSize(bloco, W).length * 4.2 : 2;
  }
  return h + 2.5;
}

/** Altura do bloco de ciência + assinaturas, para não deixá-lo partido. */
function alturaDaCiencia(doc: jsPDF): number {
  doc.setFontSize(9);
  const linhas = doc.splitTextToSize(DECLARACAO_CIENCIA, W - 6).length;
  // título + caixa da declaração + "Local e data" + espaço para assinar + nomes
  return 7.6 + (linhas * 4.2 + 4) + 6 + 14 + 10;
}

function cienciaEAssinaturas(doc: jsPDF, ctx: OsPdfContext, y: number): number {
  // O bloco vai inteiro para a página: declaração e assinatura juntas.
  y = cabe(doc, y, alturaDaCiencia(doc));
  y = titulo(doc, "11. CIÊNCIA DO TRABALHADOR E ASSINATURAS", y);

  doc.setFontSize(9);
  const linhas = doc.splitTextToSize(DECLARACAO_CIENCIA, W - 6);
  const alturaCaixa = linhas.length * 4.2 + 4;
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(...CINZA_CLARO);
  doc.rect(M, y, W, alturaCaixa, "FD");
  doc.text(linhas, M + 3, y + 5);
  y += alturaCaixa + 6;

  doc.text(`Local e data: ${linhaLocalEData(ctx.empresaCidade, ctx.empresaUf)}`, M, y);
  y += 14;

  // Assinam o trabalhador e a empresa (quem emite a OS é o empregador,
  // NR-01 1.4.1 "b"). O responsável técnico não assina a OS.
  const larg = 82;
  const xEmp = PAGE_W - M - larg;
  doc.setDrawColor(0, 0, 0);
  doc.line(M, y, M + larg, y);
  doc.line(xEmp, y, xEmp + larg, y);

  doc.setFont("helvetica", "bold");
  doc.text(ctx.funcionarioNome || " ", M, y + 4.5);
  doc.text(doc.splitTextToSize(ctx.empresaNome || " ", larg)[0], xEmp, y + 4.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(`Trabalhador${ctx.funcionarioMatricula ? ` — matr. ${ctx.funcionarioMatricula}` : ""}`, M, y + 8.5);
  const cnpj = (ctx.empresaCnpj || "").trim();
  doc.text(`Empregador${cnpj ? ` — CNPJ ${cnpjFormatado(cnpj)}` : ""}`, xEmp, y + 8.5);
  return y + 12;
}

export function gerarOsPdf(ctx: OsPdfContext): jsPDF {
  const { os } = ctx;
  const doc = new jsPDF({ unit: "mm", format: "a4" });

  // Cabeçalho
  doc.setFillColor(...AZUL);
  doc.rect(0, 0, PAGE_W, 18, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13.5);
  doc.text("ORDEM DE SERVIÇO DE SEGURANÇA E SAÚDE NO TRABALHO", PAGE_W / 2, 8.5, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("NR-01, item 1.4.1, alínea \"b\"  •  CLT, art. 157, inciso II", PAGE_W / 2, 14, { align: "center" });
  doc.setTextColor(0, 0, 0);

  let y = 23;
  y = titulo(doc, "1. IDENTIFICAÇÃO", y);
  y = identificacao(doc, ctx, y);

  y = titulo(doc, "2. ATIVIDADES DESENVOLVIDAS", y);
  y = paragrafo(doc, os.atividades, y, "Descrição das atividades não informada.");

  y = titulo(doc, "3. RISCOS OCUPACIONAIS", y);
  y = riscos(doc, os, y);

  y = titulo(doc, "4. EPIs OBRIGATÓRIOS", y);
  y = epis(doc, os.epis_snapshot || [], y);

  y = titulo(doc, "5. MEDIDAS DE PREVENÇÃO E CONTROLE", y);
  y = paragrafo(doc, os.medidas_preventivas, y);

  y = titulo(doc, "6. PROCEDIMENTOS ESPECÍFICOS", y);
  y = paragrafo(doc, procedimentosEspecificos(os.proibicoes), y);

  y = titulo(doc, "7. OBRIGAÇÕES DO TRABALHADOR", y);
  y = paragrafo(doc, obrigacoesDoTrabalhador(os.responsabilidades), y);

  y = titulo(doc, "8. PROCEDIMENTOS EM CASO DE ACIDENTE", y);
  y = paragrafo(doc, os.procedimentos_acidente, y);

  // Emergência, direito de recusa e ciência vão juntos: se não couberem na
  // página, passam todos para a seguinte. Assim a assinatura nunca fica
  // sozinha numa página, longe do texto que o trabalhador está assinando.
  y = cabe(doc, y, 7.6 + alturaDeParagrafo(doc, EMERGENCIA_PADRAO) + 7.6 + alturaDeParagrafo(doc, DIREITO_DE_RECUSA_PADRAO) + alturaDaCiencia(doc));
  y = titulo(doc, "9. EM CASO DE EMERGÊNCIA", y);
  y = paragrafo(doc, EMERGENCIA_PADRAO, y);

  y = titulo(doc, "10. DIREITO DE RECUSA", y);
  y = paragrafo(doc, DIREITO_DE_RECUSA_PADRAO, y);

  cienciaEAssinaturas(doc, ctx, y);

  // Rodapé
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setDrawColor(203, 213, 225);
    doc.line(M, 288, PAGE_W - M, 288);
    doc.setFontSize(7);
    doc.setTextColor(110, 110, 110);
    doc.text(`${os.titulo} • versão ${os.versao}`, M, 292);
    doc.text(`Página ${i} de ${paginas}`, PAGE_W - M, 292, { align: "right" });
    doc.setTextColor(0, 0, 0);
  }

  return doc;
}
