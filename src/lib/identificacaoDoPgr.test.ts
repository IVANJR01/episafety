import { describe, it, expect } from "vitest";
import { empresaComDadosDoPgr, formatarCnae, formatarCnpj, linhasPreenchidas } from "./identificacaoDoPgr";

/** Dados fictícios. */
const cadastro = { id: "e1", nome: "EMPRESA FICTÍCIA LTDA", cnpj: "11222333000144", cnae_principal: null, grau_risco: 2 };

describe("empresaComDadosDoPgr", () => {
  it("o CNAE e o grau digitados no PGR valem por cima do cadastro", () => {
    const e = empresaComDadosDoPgr(cadastro, { cnae_principal: "1412603", grau_risco: 1 });
    expect(e.cnae_principal).toBe("1412603");
    expect(e.grau_risco).toBe(1);
    expect(e.nome).toBe("EMPRESA FICTÍCIA LTDA");
  });

  it("com os dois preenchidos, vale o do PGR", () => {
    const e = empresaComDadosDoPgr({ ...cadastro, cnae_principal: "4781400" }, { cnae_principal: "1412603" });
    expect(e.cnae_principal).toBe("1412603");
  });

  it("o que o PGR deixou em branco continua vindo do cadastro", () => {
    const e = empresaComDadosDoPgr({ ...cadastro, cnae_principal: "4781400" }, { cnae_principal: "  ", grau_risco: null });
    expect(e.cnae_principal).toBe("4781400");
    expect(e.grau_risco).toBe(2);
    expect(e.cnpj).toBe("11222333000144");
  });

  it("PGR de outra unidade não muda a empresa principal", () => {
    const e = empresaComDadosDoPgr(cadastro, { unidade_id: "filial-1", cnae_principal: "1412603" });
    expect(e.cnae_principal).toBeNull();
  });

  it("PGR da própria unidade aplica", () => {
    const e = empresaComDadosDoPgr(cadastro, { unidade_id: "e1", cnpj_snapshot: "99888777000166" });
    expect(e.cnpj).toBe("99888777000166");
  });
});

describe("formatação", () => {
  it("CNPJ com pontuação", () => {
    expect(formatarCnpj("37791119000130")).toBe("37.791.119/0001-30");
    expect(formatarCnpj("37.791.119/0001-30")).toBe("37.791.119/0001-30");
    expect(formatarCnpj("")).toBe("");
  });
  it("CNAE com pontuação", () => {
    expect(formatarCnae("1412603")).toBe("1412-6/03");
    expect(formatarCnae("1412-6/03")).toBe("1412-6/03");
    expect(formatarCnae("abc")).toBe("abc");
  });
});

describe("linhasPreenchidas", () => {
  it("tira as linhas vazias ou com traço e mantém a ordem", () => {
    expect(linhasPreenchidas([
      ["Razão Social", "EMPRESA FICTÍCIA"], ["Nome Fantasia", ""], ["CNPJ", "11.222.333/0001-44"],
      ["Bairro", "  "], ["CEP", "—"], ["Telefone", "(00) 0000-0000"],
    ])).toEqual([
      ["Razão Social", "EMPRESA FICTÍCIA"], ["CNPJ", "11.222.333/0001-44"], ["Telefone", "(00) 0000-0000"],
    ]);
  });
  it("a Razão Social fica mesmo vazia, para a ficha não sumir", () => {
    expect(linhasPreenchidas([["Razão Social", ""], ["CNPJ", ""]])).toEqual([["Razão Social", ""]]);
  });
});
