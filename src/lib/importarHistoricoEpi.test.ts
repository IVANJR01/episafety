import { describe, it, expect } from "vitest";
import { lerControleEpi, resumirControleEpi } from "./importarHistoricoEpi";
import { medidasReduzidas, assinaturaEmArquivo, caminhoDaAssinatura } from "./assinaturasImportadas";

// Dados fictícios, no formato do arquivo do sistema anterior.
const cab = '"dataEntrega","nome","cpf","dataNascimento","matricula","projeto","empresa","excluidoEm","ca","nomeEquipamento","validade","quantidade","previsaoDevolucao","dataDevolucao","motivo","usuarioResponsavel","caminhoAssinatura","caminhoAssinaturaResponsavel","dedo"';
const L = (data: string, nome: string, cpf: string, ca: string, epi: string, motivo: string, assin: string, extra: Partial<{ excl: string; dev: string; val: string }> = {}) =>
  `"${data}","${nome}","${cpf}","null","10","PROJETO X","EMPRESA FICTICIA","${extra.excl ?? "null"}","${ca}","${epi}","${extra.val ?? "01/02/2027"}","1","2026-01-01 00:00:00","${extra.dev ?? "null"}","${motivo}","Responsavel Ficticio","${assin}","null","null"`;
const A1 = "https://storage.googleapis.com/bucket-ficticio/trabalhador-1/assinatura/1";

describe("histórico de EPI do sistema anterior", () => {
  const linhas = [
    cab,
    L("2022-05-03 12:00:00", "Ana Ficticia", "529.982.247-25", "12345", "LUVA FICTICIA", "Entrega", A1),
    L("2023-01-03 08:00:00", "Ana Ficticia", "null", "12345", "LUVA FICTICIA", "Substituição", A1, { dev: "2023-06-01 10:00:00" }),
    L("2024-01-03 09:00:00", "Bruno Teste", "111.444.777-35", "999", "CAPACETE", "Perda", "null", { excl: "2024-02-01 10:00:00" }),
    // duas entregas grudadas (faltou a quebra de linha na exportação)
    L("2025-01-01 07:00:00", "Bruno Teste", "111.444.777-35", "999", "CAPACETE", "Entrega", "null").replace(/"null"$/, '"null""2025-02-01 07:00:00"') + ',' +
      L("x", "Bruno Teste", "111.444.777-35", "999", "CAPACETE", "Dano", "null").split(",").slice(1).join(","),
  ].join("\r\n");
  const { entregas, linhasGrudadas } = lerControleEpi(linhas);

  it("lê todas as entregas, separando as linhas grudadas", () => {
    expect(linhasGrudadas).toBe(1);
    expect(entregas).toHaveLength(5);
    expect(entregas[4]).toMatchObject({ data_entrega: "2025-02-01T07:00:00-03:00", motivo: "Dano" });
  });

  it("separa também a linha com quatro entregas grudadas (73 campos)", () => {
    const cola = (data: string, motivo: string) =>
      L(data, "Carla Teste", "111.444.777-35", "555", "BOTINA", motivo, "null");
    // Três pontos de cola: o "dedo" de cada entrega sai junto com a data da seguinte.
    const quadrupla = [
      cola("2026-01-01 07:00:00", "Entrega").replace(/"null"$/, '"null""2026-02-02 08:00:00"'),
      ...["2026-03-03 09:00:00", "2026-04-04 10:00:00"].map((d, i) =>
        cola("x", ["Substituição", "Perda"][i]).split(",").slice(1).join(",").replace(/"null"$/, `"null""${d}"`)),
      cola("x", "Dano").split(",").slice(1).join(","),
    ].join(",");
    const r = lerControleEpi([cab, quadrupla].join("\r\n"));
    expect(r.linhasGrudadas).toBe(1);
    expect(r.entregas).toHaveLength(4);
    expect(r.entregas.map((e) => e.data_entrega)).toEqual([
      "2026-01-01T07:00:00-03:00", "2026-02-02T08:00:00-03:00",
      "2026-03-03T09:00:00-03:00", "2026-04-04T10:00:00-03:00",
    ]);
    expect(r.entregas.map((e) => e.motivo)).toEqual(["Entrega", "Substituição", "Perda", "Dano"]);
    // Referências distintas: nenhuma das quatro se perde por colisão.
    expect(new Set(r.entregas.map((e) => e.ref)).size).toBe(4);
  });

  it("datas com fuso de Brasília, validade, devolução, exclusão, 'null' como vazio", () => {
    expect(entregas[0]).toMatchObject({ data_entrega: "2022-05-03T12:00:00-03:00", cpf: "52998224725", validade_ca: "2027-02-01", assinatura_url: A1, excluido_em: "" });
    expect(entregas[1]).toMatchObject({ cpf: "", data_devolucao: "2023-06-01T10:00:00-03:00" });
    expect(entregas[2].excluido_em).toBe("2024-02-01T10:00:00-03:00");
  });

  it("impressão digital estável: o mesmo arquivo gera as mesmas referências (reimportar não duplica)", () => {
    const de_novo = lerControleEpi(linhas).entregas.map((e) => e.ref);
    expect(de_novo).toEqual(entregas.map((e) => e.ref));
    expect(new Set(de_novo).size).toBe(5);
  });

  it("resumo: excluídas à parte, pessoas juntadas pelo nome, corte das assinaturas", () => {
    const r = resumirControleEpi(entregas);
    expect(r).toMatchObject({ entregas: 4, excluidas: 1, pessoas: 2, comAssinatura: 2, assinaturasDistintas: 1 });
    expect(r.ultimaComAssinatura).toBe("2023-01-03T08:00:00-03:00");
    expect(r.semAssinaturaDepoisDaUltima).toBe(2);
  });

  it("assinatura guardada como arquivo e redução de tamanho", () => {
    expect(assinaturaEmArquivo("arquivo:assinaturas-entregas/e1/x.jpg")).toBe(true);
    expect(assinaturaEmArquivo("data:image/png;base64,xx")).toBe(false);
    expect(caminhoDaAssinatura("arquivo:assinaturas-entregas/e1/x.jpg")).toBe("e1/x.jpg");
    expect(medidasReduzidas(1197, 413)).toEqual({ w: 700, h: 242 });
    expect(medidasReduzidas(560, 558)).toEqual({ w: 351, h: 350 });
    expect(medidasReduzidas(300, 100)).toEqual({ w: 300, h: 100 }); // nunca aumenta
  });
});
