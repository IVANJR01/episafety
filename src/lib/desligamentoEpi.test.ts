import { describe, it, expect } from "vitest";
import { comSaldo, textoDoSaldo, itensDaBaixa, funcaoDoBancoAusente } from "./desligamentoEpi";
import { somarBaixas } from "./movimentacaoEpi";

/**
 * Baixa por desligamento depois de perdas e substituições parciais: só o
 * SALDO de cada entrega volta ao estoque. Antes voltava a quantidade original.
 */
describe("baixa por desligamento com perdas e substituições anteriores", () => {
  // Entrega de 3: 1 perdida e 1 substituída (a substituição é uma entrega nova, de 1).
  const ativas = [
    { id: "e", epi_id: "bota", quantidade: 3 },
    { id: "s", epi_id: "bota", quantidade: 1 },
    { id: "luva", epi_id: "luva", quantidade: 2 },
  ];
  const baixas = somarBaixas([
    { entrega_origem_id: "e", quantidade: 1, tipo: "perda" },
    { entrega_origem_id: "e", quantidade: 1, tipo: "substituicao" },
  ]);
  const itens = comSaldo(ativas, baixas);

  it("cada entrega ativa com o seu saldo", () => {
    expect(itens.map((i) => [i.id, i.saldo])).toEqual([["e", 1], ["s", 1], ["luva", 2]]);
  });

  it("a tela e o termo mostram '1 de 3' na entrega parcialmente baixada e só '2' na intacta", () => {
    expect(textoDoSaldo(itens[0])).toBe("1 de 3");
    expect(textoDoSaldo(itens[2])).toBe("2");
  });

  it("o retorno ao estoque leva o saldo (1 + 1 + 2 = 4), não a quantidade original (3 + 1 + 2 = 6)", () => {
    expect(itens.reduce((t, i) => t + i.saldo, 0)).toBe(4);
  });

  it("sem baixas (antes da migration), tudo como antes", () => {
    expect(comSaldo(ativas).map((i) => i.saldo)).toEqual([3, 1, 2]);
  });
});

describe("baixa por desligamento numa chamada só (revisão 4)", () => {
  const ent = (id: string) => ({ id });
  it("manda só os itens selecionados, cada entrega uma vez", () => {
    expect(itensDaBaixa([
      { entrega: ent("a"), selecionado: true, acao: "retorno" },
      { entrega: ent("b"), selecionado: false, acao: "descarte" },
      { entrega: ent("a"), selecionado: true, acao: "descarte" },
      { entrega: ent("c"), selecionado: true, acao: "nao_devolvido" },
    ])).toEqual([{ entrega_id: "a", acao: "retorno" }, { entrega_id: "c", acao: "nao_devolvido" }]);
  });
  it("só cai na gravação antiga quando a função do banco não existe", () => {
    expect(funcaoDoBancoAusente({ code: "PGRST202", message: "x" }, "baixar_epis_desligamento")).toBe(true);
    expect(funcaoDoBancoAusente({ code: "42883", message: "x" }, "baixar_epis_desligamento")).toBe(true);
    expect(funcaoDoBancoAusente({ message: "Could not find the function public.baixar_epis_desligamento(...)" }, "baixar_epis_desligamento")).toBe(true);
    expect(funcaoDoBancoAusente({ code: "P0001", message: "Um dos EPIs não está mais com o trabalhador" }, "baixar_epis_desligamento")).toBe(false);
    expect(funcaoDoBancoAusente({ code: "42501", message: "permission denied" }, "baixar_epis_desligamento")).toBe(false);
    expect(funcaoDoBancoAusente(null, "baixar_epis_desligamento")).toBe(false);
  });
});
