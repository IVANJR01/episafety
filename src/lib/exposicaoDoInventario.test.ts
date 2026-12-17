import { describe, expect, it } from "vitest";
import { exposicaoDoInventario } from "./exposicaoDoInventario";

/*
 * Caso real (dados do risco, sem pessoa): "Psicossociais" do GES-02 com
 * tipo_exposicao "continua" e tempo_exposicao "Ocasional" saía "Ocasional"
 * na tela e "Contínua" na Ordem de Serviço.
 */
describe("exposição do risco, a mesma em todo lugar", () => {
  it("o que o técnico escolheu vale mais que o tipo do banco", () => {
    expect(exposicaoDoInventario({ tipo_exposicao: "continua", tempo_exposicao: "Ocasional" })).toBe("Ocasional");
    expect(exposicaoDoInventario({ tipo_exposicao: "continua", tempo_exposicao: "Habitual" })).toBe("Habitual");
  });

  it("sem o que o técnico escreveu, o rótulo do PGR — nunca o valor cru", () => {
    expect(exposicaoDoInventario({ tipo_exposicao: "continua", tempo_exposicao: null })).toBe("Permanente");
    expect(exposicaoDoInventario({ tipo_exposicao: "intermitente" })).toBe("Intermitente");
    expect(exposicaoDoInventario({ tipo_exposicao: "nao_aplicavel", tempo_exposicao: "  " })).toBe("");
  });

  it("nada informado fica vazio", () => {
    expect(exposicaoDoInventario({})).toBe("");
  });
});
