import { describe, it, expect } from "vitest";
import { campoDoCabecalho, csvEmLinhas, prepararPlanilha, textoDoCsv, valorLimpo, dataLimpa } from "./importarPlanilhaFuncionarios";

// Dados fictícios; CPFs válidos gerados para teste.
const CPF_A = "529.982.247-25";
const CPF_B = "111.444.777-35";

describe("Importar funcionários: planilha de qualquer sistema", () => {
  it("reconhece cabeçalhos de outros sistemas", () => {
    expect(campoDoCabecalho("f.cpf")).toBe("cpf");
    expect(campoDoCabecalho("dataAdmissao")).toBe("data_admissao");
    expect(campoDoCabecalho("Data de Admissão")).toBe("data_admissao");
    expect(campoDoCabecalho("dataNascimento")).toBe("data_nascimento");
    expect(campoDoCabecalho("NIS")).toBe("pis");
    expect(campoDoCabecalho("Função/Cargo")).toBe("cargo");
    expect(campoDoCabecalho("codigoCategoria")).toBeNull();
  });

  it('"null" escrito no arquivo é vazio — não vira matrícula repetida', () => {
    expect(valorLimpo("null")).toBe("");
    expect(valorLimpo(" NULL ")).toBe("");
    const r = prepararPlanilha([
      { nome: "Ana Ficticia", matricula: "null" },
      { nome: "Bruno Teste", matricula: "null" },
      { nome: "Carla Exemplo", matricula: "null" },
    ], []);
    expect(r.linhas.every((l) => l.valid && l.action === "insert")).toBe(true);
    expect(r.linhas.every((l) => l.matricula === "")).toBe(true);
  });

  it("mesma pessoa repetida em vários projetos vira UMA linha, não erro", () => {
    const r = prepararPlanilha([
      { nome: "Ana Ficticia", "f.cpf": CPF_A, cargo: "ELETRICISTA", dataAdmissao: "2022-05-03 12:00:00" },
      { nome: "ANA FICTÍCIA", "f.cpf": CPF_A, cargo: "ENCARREGADA", dataAdmissao: "2024-02-05 10:00:00" },
      { nome: "Ana Ficticia", "f.cpf": "null", cargo: "null", dataAdmissao: "null" },
      { nome: "Bruno Teste", "f.cpf": CPF_B, cargo: "MOTORISTA", dataAdmissao: "05/03/2021" },
    ], []);
    expect(r.linhasNoArquivo).toBe(4);
    expect(r.linhas).toHaveLength(2);
    const ana = r.linhas.find((l) => l.cpf === CPF_A)!;
    expect(ana).toMatchObject({ valid: true, juntadas: 3, cargo: "ENCARREGADA", data_admissao: "2024-02-05" });
    expect(r.linhas.find((l) => l.cpf === CPF_B)!.data_admissao).toBe("2021-03-05");
    expect(r.linhas.filter((l) => !l.valid)).toHaveLength(0);
  });

  it("já cadastrado não é erro nem sobrescrito: só completa o que falta", () => {
    const r = prepararPlanilha(
      [{ nome: "Ana Ficticia", cpf: CPF_A, cargo: "OUTRO CARGO", matricula: "77" },
       { nome: "Bruno Teste", cpf: CPF_B, cargo: "MOTORISTA" }],
      [{ id: "1", nome: "Ana F.", cpf: CPF_A, cargo: "TÉCNICA", matricula: null },
       { id: "2", nome: "Bruno Teste", cpf: CPF_B, cargo: "MOTORISTA" }],
    );
    const ana = r.linhas.find((l) => l.cpf === CPF_A)!;
    expect(ana.action).toBe("update");
    expect(ana.campos).toEqual({ matricula: "77" }); // cargo não é trocado
    expect(r.linhas.find((l) => l.cpf === CPF_B)!.action).toBe("igual");
  });

  it("CPF com dígito errado não é gravado, mas a pessoa entra com aviso", () => {
    const r = prepararPlanilha([{ nome: "Dora Ficticia", cpf: "529.982.247-24" }], []);
    expect(r.linhas[0]).toMatchObject({ valid: true, cpf: "", action: "insert" });
    expect(r.linhas[0].aviso).toMatch(/CPF inválido/);
  });

  it("CSV com ponto e vírgula e acentos do Excel (Windows-1252)", () => {
    const texto = "Nome;CPF;Função;Data Admissão\r\nJoão Ficticio;" + CPF_A + ";Técnico;01/02/2024\r\n";
    const bytes = new Uint8Array([...texto].map((c) => c.charCodeAt(0))).buffer; // latin1
    const lido = textoDoCsv(bytes);
    expect(lido).toContain("João");
    const { linhas } = csvEmLinhas(lido);
    const r = prepararPlanilha(linhas, []);
    expect(r.linhas[0]).toMatchObject({ nome: "João Ficticio", cpf: CPF_A, cargo: "Técnico", data_admissao: "2024-02-01" });
  });

  it("data do Excel em número de série", () => {
    expect(dataLimpa(45323)).toBe("2024-02-01");
  });
});
