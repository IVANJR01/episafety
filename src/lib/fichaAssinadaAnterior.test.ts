import { describe, it, expect } from "vitest";
import { linhasAssinadasDaPagina, trabalhadorDaPagina, dataIso, type Palavra, type ImagemNaPagina } from "./fichaAssinadaAnterior";

// Página fictícia no leiaute da ficha do sistema anterior (pontos, origem no topo).
const P = (texto: string, x0: number, topo: number, larg = texto.length * 4): Palavra => ({ texto, x0, x1: x0 + larg, topo, base: topo + 8 });
const palavras: Palavra[] = [
  P("Nome", 100, 176), P("do", 122, 176), P("Trabalhador", 134, 176), P("Função", 448, 176), P("Matrícula", 774, 176), P("Data", 950, 176), P("de", 970, 176), P("admissão", 982, 176),
  P("FULANO", 100, 192), P("DE", 130, 192), P("TAL", 145, 192), P("ENCARREGADO", 448, 192), P("635", 774, 192), P("11/10/2024", 950, 192),
  // cabeçalho da tabela
  P("Entrega", 110, 345), P("Devolução", 200, 345), P("CA", 300, 345), P("nº", 312, 345), P("Qtde.", 365, 345), P("Equipamento", 610, 345), P("Motivo", 865, 345), P("Assinatura", 990, 345),
  // linha 1
  P("25/04/25", 110, 400), P("11/12/25", 200, 400), P("5061", 296, 400), P("1", 375, 400), P("PERNEIRA", 410, 380), P("Entrega", 860, 400),
  P("739df939f23ac71f5c38a57e45ab75759d7c76c6", 948, 413, 120), P("25/04/25", 960, 424), P("18:40:08", 1000, 424),
  // linha 2 (texto do equipamento longo, invadindo a coluna do motivo)
  P("25/04/25", 110, 470), P("11/12/25", 200, 470), P("45830", 294, 470), P("1", 375, 470), P("fibras", 820, 470), P("Substituição", 855, 470),
  P("fa9800769d5b53ae7833d94e4a0a0f5bf7b69ebc", 948, 483, 120), P("10/07/25", 960, 494), P("07:53:32", 1000, 494),
  // linha 3 sem assinatura (sem imagem)
  P("30/10/25", 110, 540), P("49244", 294, 540), P("1", 375, 540), P("Entrega", 860, 540),
];
const imagens: ImagemNaPagina[] = [
  { id: "logo", x0: 100, x1: 160, topo: 60, base: 100 },
  { id: "a1", x0: 950, x1: 1070, topo: 385, base: 412 },
  { id: "a2", x0: 990, x1: 1020, topo: 455, base: 482 },
];

describe("ficha de EPI assinada do sistema anterior (PDF)", () => {
  it("lê o trabalhador do quadro do topo", () => {
    expect(trabalhadorDaPagina(palavras)).toEqual({ nome: "FULANO DE TAL", matricula: "635" });
  });

  it("cada assinatura vira uma linha com data, CA, qtd., motivo, hora e código", () => {
    const l = linhasAssinadasDaPagina({ palavras, imagens });
    expect(l).toHaveLength(2); // logo e linha sem assinatura ficam fora
    expect(l[0]).toEqual({
      entrega: "2025-04-25", devolucao: "2025-12-11", ca: "5061", qtd: 1, motivo: "Entrega",
      assinadoEm: "2025-04-25T18:40:08-03:00", codigo: "739df939f23ac71f5c38a57e45ab75759d7c76c6", imagemId: "a1",
    });
    expect(l[1]).toMatchObject({ ca: "45830", motivo: "Substituição", assinadoEm: "2025-07-10T07:53:32-03:00", imagemId: "a2" });
  });

  it("datas de dois e quatro dígitos", () => {
    expect(dataIso("25/04/25")).toBe("2025-04-25");
    expect(dataIso("25/04/2025")).toBe("2025-04-25");
    expect(dataIso("xx")).toBeNull();
  });
});
