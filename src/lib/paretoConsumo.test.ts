import { describe, it, expect } from "vitest";
import { agruparParetoConsumo } from "./paretoConsumo";

describe("agruparParetoConsumo", () => {
  it("mantém todos os itens sem criar Outros quando dentro do limite", () => {
    const res = agruparParetoConsumo(
      [
        { nome: "Botina", qtd: 10, valor: 1000 },
        { nome: "Luva", qtd: 20, valor: 200 },
        { nome: "Capacete", qtd: 5, valor: 300 },
      ],
      10,
    );
    expect(res.agrupouOutros).toBe(false);
    expect(res.totalValor).toBe(1500);
    expect(res.dados.map((d) => d.nome)).toEqual(["Botina", "Capacete", "Luva"]);
    expect(res.dados[0].percentualIndividual).toBe(66.7);
    expect(res.dados[2].percentualAcumulado).toBe(100);
  });

  it("agrupa excedentes em Outros preservando valor total e quantidade", () => {
    const itens = Array.from({ length: 15 }, (_, i) => ({
      nome: `EPI ${i + 1}`,
      qtd: i + 1,
      valor: (15 - i) * 100,
    }));
    const res = agruparParetoConsumo(itens, 10);

    expect(res.agrupouOutros).toBe(true);
    expect(res.totalItensOriginais).toBe(15);
    expect(res.dados).toHaveLength(11);

    const outros = res.dados[10];
    expect(outros.nome).toBe("Outros (5 EPIs)");
    expect(outros.itensAgrupados).toBe(5);
    expect(outros.valor).toBe(500 + 400 + 300 + 200 + 100);
    expect(outros.qtd).toBe(11 + 12 + 13 + 14 + 15);
    expect(outros.percentualAcumulado).toBe(100);

    const somaValores = res.dados.reduce((s, d) => s + d.valor, 0);
    expect(somaValores).toBe(res.totalValor);
  });
});
