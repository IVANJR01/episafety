import { describe, it, expect } from "vitest";
import { jsPDF } from "jspdf";
import { LARGURA_GES_PDF_MM, fonteQueCabe, numeroDoGes } from "./codigoGesNumaLinha";

describe("fonteQueCabe", () => {
  const medidaLinear = (porPonto: number) => (t: number) => t * porPonto;

  it("mantém o tamanho máximo quando o texto já cabe", () => {
    expect(fonteQueCabe(medidaLinear(1), 10, 7, 4.8)).toBe(7);
  });

  it("diminui até caber", () => {
    // Cabe com 6 ou menos.
    expect(fonteQueCabe(medidaLinear(1), 6, 7, 4.8)).toBe(6);
  });

  it("nunca passa do mínimo", () => {
    expect(fonteQueCabe(medidaLinear(10), 1, 7, 4.8)).toBe(4.8);
  });

  it("no PDF real, 'GES-01' em negrito cabe inteiro na coluna GES sem ficar miúdo", () => {
    const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    pdf.setFont("helvetica", "bold");
    const util = LARGURA_GES_PDF_MM - 1.2;
    const t = fonteQueCabe((tam) => { pdf.setFontSize(tam); return pdf.getTextWidth("GES-01"); }, util, 7, 4.8);
    pdf.setFontSize(t);
    expect(pdf.getTextWidth("GES-01")).toBeLessThanOrEqual(util);
    expect(t).toBeGreaterThan(5.5);
  });
});

describe("numeroDoGes", () => {
  it("tira o prefixo GES e deixa só o número", () => {
    expect(numeroDoGes("GES-01")).toBe("01");
    expect(numeroDoGes("ges 02")).toBe("02");
    expect(numeroDoGes("GES 3.1")).toBe("3.1");
    expect(numeroDoGes("GES_04")).toBe("04");
  });
  it("código sem prefixo, ou só 'GES', fica como está", () => {
    expect(numeroDoGes("01")).toBe("01");
    expect(numeroDoGes("GES")).toBe("GES");
    expect(numeroDoGes("")).toBe("");
    expect(numeroDoGes(null)).toBe("");
  });
});
