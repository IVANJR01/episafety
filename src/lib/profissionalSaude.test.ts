// Dados fictícios: nomes e registros inventados para teste.
import { describe, expect, it } from "vitest";
import {
  acharMesmoRegistro,
  chaveNome,
  chaveRegistro,
  montarHabilitados,
  padronizarNome,
  rotuloProfissional,
  textoAtribuicoes,
  textoRegistro,
  unicosPorRegistro,
  type ProfissionalCadastro,
} from "./profissionalSaude";

const cad = (id: string, nome: string, crm: string, uf: string, created_at = "2026-01-01"): ProfissionalCadastro => ({
  id, nome, crm, uf_crm: uf, ativo: true, created_at,
});

describe("padronizarNome / chaveNome", () => {
  it("tira títulos, inclusive repetidos", () => {
    expect(padronizarNome("Dr(a). Dr. João Teste Fictício")).toBe("João Teste Fictício");
    expect(padronizarNome("  Dra.   Maria  Exemplo ")).toBe("Maria Exemplo");
    expect(padronizarNome("Doutor Pedro Modelo")).toBe("Pedro Modelo");
  });
  it("não corta nome que só começa com as mesmas letras", () => {
    expect(padronizarNome("Draúzio Fictício")).toBe("Draúzio Fictício");
  });
  it("compara sem acento, caixa, pontuação nem título", () => {
    expect(chaveNome("Dr. JOÃO  Teste-Fictício")).toBe(chaveNome("joao teste ficticio"));
  });
});

describe("registro profissional", () => {
  it("mesma chave com formatos diferentes de número e UF", () => {
    expect(chaveRegistro({ crm: "10.790", uf_crm: "ce" })).toBe("CRM|10790|CE");
    expect(chaveRegistro({ crm: "CRM 010790", uf_crm: "CRM-CE" })).toBe("CRM|10790|CE");
  });
  it("UF diferente é outro registro", () => {
    expect(chaveRegistro({ crm: "10790", uf_crm: "CE" })).not.toBe(chaveRegistro({ crm: "10790", uf_crm: "PI" }));
  });
  it("fonoaudiólogo não se confunde com médico de mesmo número", () => {
    expect(chaveRegistro({ crm: "10790", uf_crm: "CRFa-8" })).toBe("CRFA|10790|8");
    expect(textoRegistro({ crm: "10790", uf_crm: "CRFa-8" })).toBe("CRFa 10790/8");
  });
  it("sem número não inventa registro", () => {
    expect(chaveRegistro({ crm: "", uf_crm: "CE" })).toBeNull();
    expect(textoRegistro({ crm: null, uf_crm: "CE" })).toBe("Registro não informado");
  });
  it("rótulo sem Dr(a). duplicado", () => {
    expect(rotuloProfissional({ nome: "Dr. João Fictício", crm: "123", uf_crm: "CE" })).toBe("João Fictício — CRM 123/CE");
  });
});

describe("acharMesmoRegistro", () => {
  const lista = [cad("a", "Dr. João Fictício", "123", "CE")];
  it("acha pelo registro mesmo com nome escrito errado", () => {
    expect(acharMesmoRegistro(lista, { crm: "123", uf_crm: "ce" })?.id).toBe("a");
  });
  it("não junta só porque o nome é igual", () => {
    expect(acharMesmoRegistro(lista, { crm: "999", uf_crm: "CE" })).toBeNull();
  });
  it("ignora cadastro desativado", () => {
    expect(acharMesmoRegistro([{ ...lista[0], ativo: false }], { crm: "123", uf_crm: "CE" })).toBeNull();
  });
});

describe("unicosPorRegistro", () => {
  // Três cadastros do mesmo registro, como o caso real (dados fictícios).
  const tres = [
    cad("A", "Dr. João Fictício", "123", "CE", "2026-01-01T10:00"),
    cad("B", "João Fictíco", "123", "CE", "2026-01-01T10:01"),
    cad("C", "João Fictício", "123", "CE", "2026-01-01T10:02"),
    cad("D", "João Fictício", "456", "CE"),
  ];
  it("mostra cada registro uma vez", () => {
    const r = unicosPorRegistro(tres);
    expect(r.map((p) => p.id).sort()).toEqual(["A", "D"]);
  });
  it("cadastro desativado não aparece", () => {
    const r = unicosPorRegistro([{ ...tres[0], ativo: false }, tres[3]]);
    expect(r.map((p) => p.id)).toEqual(["D"]);
  });
  it("mantém o cadastro preferido (o coordenador já escolhido)", () => {
    expect(unicosPorRegistro(tres, ["C"]).map((p) => p.id).sort()).toEqual(["C", "D"]);
  });
});

describe("montarHabilitados", () => {
  const cads = [
    cad("C", "Dr(a). João Fictício", "123", "CE"),
    cad("B", "João Fictíco", "123", "CE"),
    cad("F", "Ana Exemplo", "77", "CRFa-8"),
    cad("X", "Pedro Modelo", "555", "CE"),
  ];
  it("coordenador que também é examinador sai uma vez, com as duas atribuições", () => {
    const r = montarHabilitados(cads, "C", [{ profissional_id: "C", atribuicao: "examinador" }]);
    expect(r).toHaveLength(1);
    expect(r[0].atribuicoes).toEqual(["coordenador", "examinador"]);
    expect(r[0].nome).toBe("João Fictício");
  });
  it("cadastro repetido do mesmo registro vira a mesma linha", () => {
    const r = montarHabilitados(cads, "C", [{ profissional_id: "B", atribuicao: "examinador" }]);
    expect(r).toHaveLength(1);
    expect(textoAtribuicoes(r[0].atribuicoes)).toBe("Médico Coordenador, Médico Examinador");
  });
  it("coordenador vem só do PCMSO, não da lista de atribuições", () => {
    const r = montarHabilitados(cads, "C", [{ profissional_id: "X", atribuicao: "coordenador" }]);
    expect(r.map((l) => l.id)).toEqual(["C"]);
  });
  it("ser coordenador não cria examinador automaticamente", () => {
    expect(montarHabilitados(cads, "C", [])[0].atribuicoes).toEqual(["coordenador"]);
  });
  it("só entra quem tem atribuição neste PCMSO", () => {
    const r = montarHabilitados(cads, "C", [{ profissional_id: "F", atribuicao: "fonoaudiologo" }]);
    expect(r.map((l) => l.id)).toEqual(["C", "F"]);
    expect(r[1].registro).toBe("CRFa 77/8");
  });
  it("sem coordenador e sem atribuição, lista vazia (nada presumido)", () => {
    expect(montarHabilitados(cads, null, [])).toEqual([]);
  });
});
