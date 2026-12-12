import { describe, it, expect } from "vitest";
import { CAMPOS_DO_LOCAL, GRUPOS_DO_MAPA, formularioDoProximoAgente, localJaUsadoNoGes, resumoDeAgentesPorGes } from "./inventarioAgentes";

/** Dados fictícios. */
const ges = [
  { id: "g2", codigo: "GES-2", nome: "COSTURA", status: "ativo" },
  { id: "g10", codigo: "GES-10", nome: "EXPEDIÇÃO", status: "ativo" },
  { id: "g1", codigo: "GES-1", nome: "ADMINISTRATIVO", status: "ativo" },
  { id: "g9", codigo: "GES-9", nome: "ANTIGO", status: "inativo" },
  { id: "g8", codigo: "GES-8", nome: "DESATIVADO COM ITEM", status: "inativo" },
];
const itens = [
  { ghe_id: "g2", grupo: "acidente" },
  { ghe_id: "g2", grupo: "ergonomico" },
  { ghe_id: "g2", grupo: "ergonomico" },
  { ghe_id: "g1", grupo: "ergonomico" },
  { ghe_id: "g1", grupo: "psicossocial" },
  { ghe_id: "g8", grupo: "fisico" },
  { ghe_id: null, grupo: "quimico" },
];

describe("resumo de agentes por GES", () => {
  const resumo = resumoDeAgentesPorGes(ges, itens);
  const de = (id: string) => resumo.find((r) => r.id === id)!;

  it("ordena pelo código como número (GES-10 depois do GES-2, não antes)", () => {
    expect(resumo.map((r) => r.codigo)).toEqual(["GES-1", "GES-2", "GES-8", "GES-10"]);
  });

  it("conta os itens de cada um dos cinco grupos", () => {
    expect(de("g2").agentes.map((a) => [a.grupo, a.itens])).toEqual([
      ["fisico", 0], ["quimico", 0], ["biologico", 0], ["ergonomico", 2], ["acidente", 1],
    ]);
    expect(de("g2").itens).toBe(3);
  });

  it("mostra GES ativo sem item nenhum — é o que mais precisa aparecer", () => {
    expect(de("g10").itens).toBe(0);
    expect(de("g10").agentes.every((a) => a.itens === 0)).toBe(true);
  });

  it("GES inativo só aparece se ainda tiver item", () => {
    expect(resumo.find((r) => r.id === "g9")).toBeUndefined();
    expect(de("g8").agentes.find((a) => a.grupo === "fisico")!.itens).toBe(1);
  });

  it("grupo fora do mapa (psicossocial de cadastro antigo) é contado à parte", () => {
    expect(de("g1").itens).toBe(2);
    expect(de("g1").outros).toBe(1);
  });

  it("item sem GES não entra em grupo nenhum", () => {
    const total = resumo.reduce((n, r) => n + r.itens, 0);
    expect(total).toBe(6);
  });

  it("rótulos em português, na ordem do mapa de riscos", () => {
    expect(GRUPOS_DO_MAPA).toEqual(["fisico", "quimico", "biologico", "ergonomico", "acidente"]);
    expect(de("g2").agentes.map((a) => a.rotulo)).toEqual(["Físico", "Químico", "Biológico", "Ergonômico", "Acidente"]);
  });
});

describe("formulário do próximo agente", () => {
  const padrao = {
    ghe_id: "", descricao_ambiente: "", setor: "", processo: "", funcoes_text: "",
    grupo: "fisico", tipo_agente: "", perigo_descricao: "", lesoes: "", epi: "",
    severidade: 3, probabilidade: 3,
  };
  const anterior = {
    ghe_id: "g2", descricao_ambiente: "Galpão fictício", setor: "COSTURA", processo: "Costura de peças",
    funcoes_text: "COSTUREIRA", grupo: "acidente", tipo_agente: "Perfuração",
    perigo_descricao: "Máquina de costura", lesoes: "Perfuração nos dedos", epi: "Dedeira",
    severidade: 4, probabilidade: 2,
  };

  it("mantém o GES e o local", () => {
    const p = formularioDoProximoAgente(anterior, padrao);
    for (const c of CAMPOS_DO_LOCAL) expect(p[c]).toBe(anterior[c]);
  });

  it("não leva nada do agente anterior", () => {
    const p = formularioDoProximoAgente(anterior, padrao);
    expect(p).toMatchObject({
      grupo: "fisico", tipo_agente: "", perigo_descricao: "", lesoes: "", epi: "",
      severidade: 3, probabilidade: 3,
    });
  });

  it("não altera os objetos recebidos", () => {
    const copiaPadrao = { ...padrao };
    formularioDoProximoAgente(anterior, padrao);
    expect(padrao).toEqual(copiaPadrao);
  });
});

describe("localJaUsadoNoGes", () => {
  /** Dados fictícios. */
  const doInventario = [
    { ghe_id: "g2", processo: "Costura de peças", descricao_ambiente: "Galpão com máquinas" },
    { ghe_id: "g2", processo: "  Costura de peças ", descricao_ambiente: "N.A" },
    { ghe_id: "g2", processo: "Outro texto", descricao_ambiente: null },
    { ghe_id: "g1", processo: "Atendimento", descricao_ambiente: "Escritório" },
  ];

  it("traz o processo e o ambiente já escritos nos agentes do mesmo GES", () => {
    expect(localJaUsadoNoGes("g2", doInventario)).toEqual({
      processo: "Costura de peças",
      descricao_ambiente: "Galpão com máquinas",
    });
  });

  it("não mistura o texto de outro GES", () => {
    expect(localJaUsadoNoGes("g1", doInventario)).toEqual({
      processo: "Atendimento", descricao_ambiente: "Escritório",
    });
  });

  it("fica vazio para GES sem agente e sem GES escolhido", () => {
    expect(localJaUsadoNoGes("g9", doInventario)).toEqual({ processo: "", descricao_ambiente: "" });
    expect(localJaUsadoNoGes("", doInventario)).toEqual({ processo: "", descricao_ambiente: "" });
  });

  it("no desacordo entre agentes, fica com o texto mais usado", () => {
    const lista = [
      { ghe_id: "g2", processo: "A" },
      { ghe_id: "g2", processo: "B" },
      { ghe_id: "g2", processo: "B" },
    ];
    expect(localJaUsadoNoGes("g2", lista).processo).toBe("B");
  });
});
