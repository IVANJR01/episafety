// Leitura da mensagem devolvida pelas Edge Functions (dados fictícios).
import { describe, expect, it } from "vitest";
import { mensagemDaFuncao } from "@/lib/respostaFuncao";

describe("mensagemDaFuncao", () => {
  it("usa o erro que veio em data", async () => {
    expect(await mensagemDaFuncao({ error: "Sem permissão" }, null)).toBe("Sem permissão");
  });
  it("sem erro nenhum devolve null", async () => {
    expect(await mensagemDaFuncao({}, null)).toBeNull();
  });
  it("lê o corpo da resposta de erro (409, 403...)", async () => {
    const erro = { message: "Edge Function returned a non-2xx status code", context: { json: async () => ({ error: "Este e-mail já tem conta" }) } };
    expect(await mensagemDaFuncao(null, erro)).toBe("Este e-mail já tem conta");
  });
  it("corpo ilegível: usa a mensagem do erro", async () => {
    const erro = { message: "genérica", context: { json: async () => { throw new Error("x"); } } };
    expect(await mensagemDaFuncao(null, erro)).toBe("genérica");
  });
});
