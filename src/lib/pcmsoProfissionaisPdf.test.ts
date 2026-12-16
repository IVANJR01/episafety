import { describe, expect, it } from "vitest";
import { renderPcmsoPdf } from "./pcmsoPdf";

/**
 * Seção 14 do PCMSO — Médicos examinadores e profissionais habilitados.
 * Antes, o mesmo médico cadastrado 3 vezes saía 3 vezes, e sem médico o
 * documento usava um médico fixo no código. Dados fictícios.
 */

function textoDo(pdf: { output: (t: "arraybuffer") => ArrayBuffer }): string[] {
  const bruto = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
  return [...bruto.matchAll(/\((?:\\.|[^\\)])*\) Tj/g)].map((m) => m[0].slice(1, -4).replace(/\\([()\\])/g, "$1"));
}

function contexto(coordenador: string, profissionais: { nome: string; registro: string; atribuicoes: string }[]) {
  return {
    pcmso: { id: "p1", versao: 1, status: "vigente", data_emissao: "2026-06-30", data_vigencia_inicio: "2026-06-30", data_vigencia_fim: "2027-06-30" },
    empresa: { id: "e1", nome: "EMPRESA FICTÍCIA", cnpj: "1", grau_risco: 1 },
    emissor: { nome: "SAFETY" },
    medicoCoordenador: { nome: coordenador, crm: "123", uf: "CE" },
    medicosExaminadores: profissionais,
    ambientes: [], cargos: [], fichasExame: [], quadroLaboral: [], atividadesLista: [], cronograma: [],
    relatorioAnaliticoTexto: "",
    estatisticasAsos: { total: 0, aptos: 0, restricoes: 0, inaptos: 0, admissional: 0, periodico: 0, demissional: 0, retorno: 0, mudanca: 0 },
  } as never;
}

describe("PCMSO — seção 14", () => {
  it("cada profissional sai uma vez, com registro e atribuições", async () => {
    const pdf = await renderPcmsoPdf(contexto("Joao Ficticio", [
      { nome: "Joao Ficticio", registro: "CRM 123/CE", atribuicoes: "Médico Coordenador, Médico Examinador" },
      { nome: "Ana Exemplo", registro: "CRFa 77/8", atribuicoes: "Fonoaudiólogo(a)" },
    ]));
    const t = textoDo(pdf);
    expect(t.filter((x) => x === "CRM 123/CE")).toHaveLength(1);
    expect(t).toContain("CRFa 77/8");
    expect(t.some((x) => x.startsWith("Médico Coordenador, Médico Examinador"))).toBe(true);
    expect(t.some((x) => x.startsWith("ATRIBUI"))).toBe(true);
  });

  it("sem profissionais, avisa em vez de inventar uma lista", async () => {
    const t = textoDo(await renderPcmsoPdf(contexto("Joao Ficticio", [])));
    expect(t).toContain("Nenhum profissional habilitado informado neste PCMSO.");
  });

  it("sem médico coordenador, não gera o documento", async () => {
    await expect(renderPcmsoPdf(contexto("  ", []))).rejects.toThrow(/Médico Coordenador/);
  });
});
