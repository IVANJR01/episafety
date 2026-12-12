import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { montarPlanilha, nomePlanilha, type DadosPlanilha } from "./gerarPlanilha";
import { compararPlanilha, type AbaComparada } from "./comparaPlanilha";

/*
 * A planilha gerada tem de ser a MESMA que veio no pacote.
 *
 * O exemplo `exemplo/Inventario_Exemplo.xlsx` foi gerado pelo script Python
 * original a partir de `exemplo/dados_exemplo.json`. Aqui geramos a mesma
 * planilha pelo porte em TypeScript e comparamos as duas com o MESMO leitor,
 * para que diferença de biblioteca não se confunda com diferença de conteúdo.
 */
const PACOTE = path.resolve(__dirname, "../../../ferramentas/documentos");
const DADOS: DadosPlanilha = JSON.parse(
  fs.readFileSync(path.join(PACOTE, "exemplo/dados_exemplo.json"), "utf8"),
);

/*
 * Diferença PROPOSITAL na coluna A (descrição do ambiente) do inventário,
 * a partir da linha 6: o porte mescla setores seguidos com o mesmo ambiente
 * numa célula só (pedido do cliente: o mesmo parágrafo repetido em cada
 * setor poluía o documento). O resto da aba continua idêntico ao pacote.
 */
const ehAmbienteDoInventario = (endereco: string) => {
  const m = /^A(\d+)(?::A\d+)?$/.exec(endereco);
  return !!m && Number(m[1]) >= 6;
};

async function doExemplo(): Promise<AbaComparada[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(PACOTE, "exemplo/Inventario_Exemplo.xlsx"));
  return compararPlanilha(wb);
}

async function doPorte(dados = DADOS): Promise<AbaComparada[]> {
  /* Escrita e relida, para passar pelo mesmo caminho do arquivo do pacote. */
  const buffer = await montarPlanilha(dados).xlsx.writeBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return compararPlanilha(wb);
}

describe("planilha gerada x planilha do pacote", () => {
  it("tem as mesmas três abas, na mesma ordem", async () => {
    const [exemplo, porte] = await Promise.all([doExemplo(), doPorte()]);
    expect(porte.map((a) => a.nome)).toEqual(exemplo.map((a) => a.nome));
    expect(porte.map((a) => a.nome)).toEqual([
      "INVENTÁRIO DE RISCOS", "PLANO DE AÇÃO 5W2H", "MATRIZ DE RISCO 5X5",
    ]);
  }, 60_000);

  it.each([0, 1, 2])("a aba %i sai com as mesmas células, cores e fórmulas", async (i) => {
    const [exemplo, porte] = await Promise.all([doExemplo(), doPorte()]);
    const a = exemplo[i];
    const b = porte[i];
    /* Endereço a endereço, para a falha dizer QUAL célula divergiu. */
    const fora = (e: string) => i === 0 && ehAmbienteDoInventario(e);
    expect(Object.keys(b.celulas).filter((e) => !fora(e)).sort())
      .toEqual(Object.keys(a.celulas).filter((e) => !fora(e)).sort());
    for (const endereco of Object.keys(a.celulas).filter((e) => !fora(e))) {
      expect(b.celulas[endereco], `${a.nome}!${endereco}`).toEqual(a.celulas[endereco]);
    }
  }, 60_000);

  it.each([0, 1, 2])("a aba %i sai com a mesma estrutura", async (i) => {
    const [exemplo, porte] = await Promise.all([doExemplo(), doPorte()]);
    const a = exemplo[i];
    const b = porte[i];
    const semAmbiente = (l: string[]) => (i === 0 ? l.filter((e) => !ehAmbienteDoInventario(e)) : l);
    expect(semAmbiente(b.mescladas), `${a.nome}: mescladas`).toEqual(semAmbiente(a.mescladas));
    /*
     * Única diferença PROPOSITAL: a coluna GES do inventário passou de 7 para
     * 9, para o código "GES-01" caber numa linha (pedido do cliente). Todas as
     * outras larguras continuam iguais às do pacote.
     */
    const larguraEsperada = i === 0 ? { ...a.larguras, C: 9 } : a.larguras;
    expect(b.larguras, `${a.nome}: larguras`).toEqual(larguraEsperada);
    expect(b.alturas, `${a.nome}: alturas`).toEqual(a.alturas);
    expect(b.congelado, `${a.nome}: painel congelado`).toEqual(a.congelado);
    expect(b.cf, `${a.nome}: formatação condicional`).toEqual(a.cf);
    expect(b.dv, `${a.nome}: listas suspensas`).toEqual(a.dv);
  }, 60_000);

  it("nomeia o arquivo como o pacote", () => {
    expect(nomePlanilha(DADOS)).toBe("Inventario_Exemplo.xlsx");
    expect(nomePlanilha({})).toBe("Inventario_Modelo.xlsx");
  });
});

describe("coluna GES do inventário", () => {
  it("mostra só o número do GES (01), no inventário e no plano de ação", async () => {
    const dados: DadosPlanilha = {
      ...DADOS,
      inventario: [{ ...(DADOS.inventario?.[0] ?? {}), ghe: "GES-01" }],
      plano: [{ ...(DADOS.plano?.[0] ?? {}), ghe: "GES-02" }],
    };
    const buffer = await montarPlanilha(dados).xlsx.writeBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    expect(wb.getWorksheet("INVENTÁRIO DE RISCOS")!.getCell(6, 3).value).toBe("01");
    expect(wb.getWorksheet("PLANO DE AÇÃO 5W2H")!.getCell(6, 2).value).toBe("02");
  }, 60_000);

  it("cabe o código numa linha: largura 9, centralizado e sem quebra", async () => {
    const buffer = await montarPlanilha(DADOS).xlsx.writeBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet("INVENTÁRIO DE RISCOS")!;
    expect(ws.getColumn(3).width).toBe(9);
    const cel = ws.getCell(6, 3);
    expect(cel.value).toBeTruthy();
    expect(cel.alignment?.horizontal).toBe("center");
    expect(cel.alignment?.wrapText).toBeFalsy();
    // A vizinha (Setor) continua quebrando linha normalmente.
    expect(ws.getCell(6, 2).alignment?.wrapText).toBe(true);
  }, 60_000);
});

describe("descrição do ambiente no inventário", () => {
  it("setores seguidos com o mesmo ambiente viram uma célula só na coluna A", async () => {
    const amb = "Ambiente fictício único";
    const dados: DadosPlanilha = {
      ...DADOS,
      inventario: ["ADM", "COSTURA", "LIMPEZA"].map((setor, k) => ({
        ...(DADOS.inventario?.[0] ?? {}), ambiente: amb, setor, ghe: String(k + 1), funcao: `F${k}`,
      })),
    };
    const buffer = await montarPlanilha(dados).xlsx.writeBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet("INVENTÁRIO DE RISCOS")!;
    expect(ws.getCell("A6").value).toBe(amb);
    expect(ws.getCell("A8").isMerged).toBe(true);
    expect(ws.getCell("A8").master.address).toBe("A6");
    // O setor continua um por linha.
    expect(ws.getCell("B7").master.address).toBe("B7");
  }, 60_000);
});
