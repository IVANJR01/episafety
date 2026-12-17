import { describe, expect, it } from "vitest";
import { episParaEscolher, mostrarLocalDeBaixa, rotuloSalvarEntrega, normalizar } from "./entregaSimples";

/* EPIs fictícios. */
const EPIS = [
  { id: "1", nome: "PROTETOR FACIAL", ca: "31752", descricao: "Kit protetor facial fictício" },
  { id: "2", nome: "CAPACETE CLASSE E", ca: "365", descricao: "Aba total" },
  { id: "3", nome: "Luva de proteção", ca: "13650", descricao: null },
  { id: "4", nome: "Botina", ca: null, descricao: "Couro, bico de proteção" },
];

describe("lista de EPIs da entrega", () => {
  it("campo vazio mostra todos, em ordem de nome", () => {
    expect(episParaEscolher(EPIS, "").map((e) => e.id)).toEqual(["4", "2", "3", "1"]);
  });

  it("CA digitado inteiro vem primeiro, depois CA que começa igual", () => {
    expect(episParaEscolher(EPIS, "365").map((e) => e.id)).toEqual(["2", "3"]);
  });

  it("acha pelo nome sem acento e sem diferenciar maiúscula", () => {
    expect(episParaEscolher(EPIS, "protecao").map((e) => e.id)).toEqual(["3", "4"]);
    expect(episParaEscolher(EPIS, "capacete").map((e) => e.id)).toEqual(["2"]);
  });

  it("respeita o limite da lista aberta", () => {
    const muitos = Array.from({ length: 100 }, (_, i) => ({ id: String(i), nome: `EPI fictício ${i}` }));
    expect(episParaEscolher(muitos, "")).toHaveLength(60);
  });

  it("nada encontrado devolve lista vazia", () => {
    expect(episParaEscolher(EPIS, "xyz")).toEqual([]);
  });
});

describe("campos da tela", () => {
  it("local de baixa só aparece com mais de uma unidade", () => {
    expect(mostrarLocalDeBaixa([])).toBe(false);
    expect(mostrarLocalDeBaixa([{ id: "a" }])).toBe(false);
    expect(mostrarLocalDeBaixa([{ id: "a" }, { id: "b" }])).toBe(true);
  });

  it("botão diz o que vai acontecer", () => {
    expect(rotuloSalvarEntrega(0)).toBe("Adicione um EPI");
    expect(rotuloSalvarEntrega(1)).toBe("Salvar e assinar (1 EPI)");
    expect(rotuloSalvarEntrega(3)).toBe("Salvar e assinar (3 EPIs)");
    expect(rotuloSalvarEntrega(3, true)).toBe("Salvando...");
  });

  it("normalizar tira acento e espaço", () => {
    expect(normalizar("  Proteção ")).toBe("protecao");
  });
});
