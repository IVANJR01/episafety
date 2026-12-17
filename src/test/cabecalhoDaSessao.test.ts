// Login enviado às funções de IA chamadas com fetch (ALTO-04). Tokens fictícios.
import { describe, expect, it } from "vitest";
import { cabecalhoDaSessao } from "@/lib/cabecalhoDaSessao";

const cliente = (token: string | null) => ({
  auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null }, error: null }) },
}) as unknown as Parameters<typeof cabecalhoDaSessao>[0];

describe("cabecalhoDaSessao", () => {
  it("logado: manda o token da sessão, não a chave pública", async () => {
    expect(await cabecalhoDaSessao(cliente("token-do-usuario-ficticio"), "chave-publica-ficticia")).toEqual({
      apikey: "chave-publica-ficticia",
      Authorization: "Bearer token-do-usuario-ficticio",
    });
  });
  it("sem sessão: manda a chave pública (a função recusa com 'entre no sistema')", async () => {
    expect((await cabecalhoDaSessao(cliente(null), "chave-publica-ficticia")).Authorization).toBe("Bearer chave-publica-ficticia");
  });
});
