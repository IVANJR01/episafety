import { describe, it, expect } from "vitest";
import { lerCsv, ehArquivoOneSafety, linhasOneSafety, juntarPessoas, planejarImportacao, cpfValido } from "./importarOneSafety";

// Dados fictícios. CPFs gerados válidos só para o teste.
const CPF_A = "529.982.247-25";
const CPF_B = "111.444.777-35";
const cab = '"nome","projeto","empresa","codigoCategoria","escolaridade","dataAdmissao","casaPropria","codigoOcupacao","f.cpf","dataNascimento","nis","matricula","formacao","siglaOrgaoClasse","numeroOrgaoClasse","ufOrgaoClasse"';
// 18 campos por linha, cabeçalho com 16 — como o OneSafety exporta.
const linha = (nome: string, projeto: string, adm: string, cbo: string, cargo: string, cpf: string, nasc: string, pis: string, mat: string) =>
  `"${nome}","${projeto}","EMPRESA FICTICIA","101","null","${adm}","false","1","${cbo}","${cargo}","${cpf}","${nasc}","${pis}","${mat}","null","null","null","null"`;
const csv = [
  cab,
  linha("Ana Ficticia Souza", "PROJETO NORTE", "2022-05-03 12:00:00", "731125", "ELETRICISTA", CPF_A, "1990-01-02 00:00:00", "12345678901", "100"),
  linha("ANA FICTÍCIA SOUZA", "PROJETO SUL", "2024-02-05 10:00:00", "731125", "ENCARREGADA", CPF_A, "null", "null", "200"),
  linha("Ana Ficticia Souza", "PROJETO LESTE", "2023-01-01 10:00:00", "null", "null", "null", "null", "null", "null"),
  linha("Bruno Teste Lima", "PROJETO NORTE", "2021-01-01 10:00:00", "782515", "MOTORISTA, CAMINHÃO", CPF_B, "null", "null", "300"),
  linha("Carlos Sem Documento", "PROJETO SUL", "null", "null", "AJUDANTE", "null", "null", "null", "null"),
  linha("Carlos Sem  Documento", "PROJETO NORTE", "null", "null", "AJUDANTE", "null", "null", "null", "null"),
].join("\r\n");

describe("importação do OneSafety", () => {
  const linhas = lerCsv("﻿" + csv);
  const regs = linhasOneSafety(linhas);
  const pessoas = juntarPessoas(regs);

  it("reconhece o arquivo e lê pela posição certa, apesar do cabeçalho deslocado", () => {
    expect(ehArquivoOneSafety(linhas)).toBe(true);
    expect(regs[0]).toMatchObject({ cpf: "52998224725", cargo: "ELETRICISTA", cbo: "731125", dataNascimento: "1990-01-02", pis: "12345678901", matricula: "100", dataAdmissao: "2022-05-03" });
    expect(regs[3].cargo).toBe("MOTORISTA, CAMINHÃO"); // vírgula dentro de aspas
  });

  it("uma pessoa por CPF; linha sem CPF junta-se pelo nome; sem CPF agrupa pelo nome", () => {
    expect(pessoas).toHaveLength(3);
    const ana = pessoas.find((p) => p.cpf === CPF_A)!;
    expect(ana.linhas).toBe(3);
    expect(ana.projetos).toHaveLength(3);
    // dados da admissão mais recente; nascimento e PIS de onde existirem
    expect(ana).toMatchObject({ cargo: "ENCARREGADA", matricula: "200", data_admissao: "2024-02-05", data_nascimento: "1990-01-02", pis: "12345678901" });
    const carlos = pessoas.find((p) => !p.cpf)!;
    expect(carlos.linhas).toBe(2);
  });

  it("CPF com dígito verificador errado não é gravado", () => {
    expect(cpfValido("529.982.247-24")).toBe(false);
    expect(cpfValido(CPF_A)).toBe(true);
  });

  it("quem já existe não é duplicado nem sobrescrito: só completa o que falta", () => {
    const plano = planejarImportacao(pessoas, [
      { id: "1", nome: "Ana F. Souza", cpf: CPF_A, cargo: "TÉCNICA", matricula: null },
      { id: "2", nome: "carlos sem documento", cpf: null, cargo: "AJUDANTE" },
    ]);
    expect(plano.novos.map((p) => p.nome)).toEqual(["Bruno Teste Lima"]);
    const ana = plano.atualizar.find((a) => a.id === "1")!;
    expect(ana.campos.cargo).toBeUndefined(); // já tinha cargo: não troca
    expect(ana.campos).toMatchObject({ matricula: "200", data_nascimento: "1990-01-02", pis: "12345678901" });
    expect(plano.semCpf).toBe(1);
  });
});
