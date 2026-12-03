import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: () => ({}) } } }));
import { enderecoDaFoto, enderecoGuardado, __limparEnderecos } from "./inspecoesStorage";

const assinador = () => vi.fn(async (paths: string[]) => new Map(paths.map((p) => [p, `https://x/${p}?token=${Math.random()}`])));

describe("fotos da lista de inspeções", () => {
  beforeEach(() => { __limparEnderecos(); sessionStorage.clear(); });

  it("muitas fotos ao mesmo tempo viram um pedido só ao servidor", async () => {
    const assinar = assinador();
    const urls = await Promise.all(["a", "b", "c", "a"].map((p) => enderecoDaFoto(p, assinar)));
    expect(assinar).toHaveBeenCalledTimes(1);
    expect(assinar.mock.calls[0][0]).toEqual(["a", "b", "c"]);
    expect(urls[0]).toBe(urls[3]);
  });

  it("abrir de novo reaproveita o mesmo endereço (o celular não baixa a foto outra vez)", async () => {
    const assinar = assinador();
    const primeira = await enderecoDaFoto("a", assinar);
    const segunda = await enderecoDaFoto("a", assinar);
    expect(segunda).toBe(primeira);
    expect(assinar).toHaveBeenCalledTimes(1);
    expect(enderecoGuardado("a")).toBe(primeira);
  });

  it("foto que o servidor não assinou volta sem endereço, sem travar as outras", async () => {
    const assinar = vi.fn(async () => new Map([["b", "https://x/b"]]));
    const [a, b] = await Promise.all([enderecoDaFoto("a", assinar), enderecoDaFoto("b", assinar)]);
    expect(a).toBeNull();
    expect(b).toBe("https://x/b");
  });
});
