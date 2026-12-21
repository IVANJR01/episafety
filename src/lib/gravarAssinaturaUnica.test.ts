import { describe, expect, it } from "vitest";
import { gravarAssinaturaUnica, resultadoCompleto, textoDoResultado } from "./gravarAssinaturaUnica";

describe("gravação da assinatura única", () => {
  it("quando as nativas entram e o histórico falha, só o histórico continua pendente", async () => {
    const r = await gravarAssinaturaUnica({
      idsNativas: ["n1", "n2"],
      idsHistorico: ["h1"],
      online: true,
      gravarNativa: async () => true,
      gravarHistorico: async () => { throw new Error("rpc"); },
    });
    expect(r.nativasGravadas).toBe(2);
    expect(r.historicoGravadas).toBe(0);
    expect(r.nativasPendentes).toEqual([]);
    expect(r.historicoPendentes).toEqual(["h1"]);
    expect(resultadoCompleto(r)).toBe(false);
    expect(textoDoResultado(r)).toContain("2 de 2 entregas atuais");
    expect(textoDoResultado(r)).toContain("0 de 1 do histórico");
  });

  it("quando o histórico entra e parte das nativas falha, só as nativas falhas continuam pendentes", async () => {
    const r = await gravarAssinaturaUnica({
      idsNativas: ["n1", "n2"],
      idsHistorico: ["h1", "h2"],
      online: true,
      gravarNativa: async (id) => id === "n1",
      gravarHistorico: async (ids) => ids,
    });
    expect(r.nativasGravadas).toBe(1);
    expect(r.historicoGravadas).toBe(2);
    expect(r.nativasPendentes).toEqual(["n2"]);
    expect(r.historicoPendentes).toEqual([]);
    expect(textoDoResultado(r)).toContain("1 de 2 entregas atuais");
    expect(textoDoResultado(r)).toContain("2 de 2 do histórico");
  });

  it("não considera gravado um id que o histórico não devolveu", async () => {
    const r = await gravarAssinaturaUnica({
      idsNativas: [],
      idsHistorico: ["h1", "h2"],
      online: true,
      gravarNativa: async () => true,
      gravarHistorico: async () => ["h1", "fora-da-lista"],
    });
    expect(r.historicoGravadas).toBe(1);
    expect(r.historicoPendentes).toEqual(["h2"]);
  });
});
