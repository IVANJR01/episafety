/*
 * Quem pode pedir assinatura ICP-Brasil (achado CRIT-01 da auditoria).
 *
 * Usuários e empresas FICTÍCIOS. O verificador é simulado: aqui se testa a
 * regra; a conversa com o Supabase é testada à parte, no banco local.
 */
import { describe, expect, it } from "vitest";
import {
  autorizarAssinatura,
  extrairToken,
  PERMISSAO_ASSINAR,
  type VerificadorDeAcesso,
} from "../../supabase/functions/assinar-pdf/autorizacao";

const EMP_ALFA = "11111111-1111-4111-8111-111111111111";
const EMP_BETA = "22222222-2222-4222-8222-222222222222";

/** Mundo fictício: token → usuário, usuário → empresas e permissões. */
function verificador(opcoes: { falhaNoBanco?: boolean } = {}): VerificadorDeAcesso {
  const tokens: Record<string, string> = { "tok-alfa": "u-alfa", "tok-leitor": "u-leitor", "tok-super": "u-super" };
  const empresas: Record<string, string[]> = { "u-alfa": [EMP_ALFA], "u-leitor": [EMP_ALFA] };
  const permissoes: Record<string, string[]> = { "u-alfa": ["entregas:edit"], "u-leitor": ["entregas:view"] };
  return {
    async usuarioDoToken(t) { return tokens[t] ?? null; },
    async empresaAutorizada(u, e) {
      if (opcoes.falhaNoBanco) throw new Error("banco fora");
      return u === "u-super" || (empresas[u] ?? []).includes(e);
    },
    async temPermissao(u, p) {
      if (opcoes.falhaNoBanco) throw new Error("banco fora");
      return u === "u-super" || (permissoes[u] ?? []).includes(p);
    },
  };
}

describe("extrairToken", () => {
  it("tira o Bearer e aceita maiúscula/minúscula", () => {
    expect(extrairToken("Bearer abc")).toBe("abc");
    expect(extrairToken("bearer  abc ")).toBe("abc");
  });
  it("sem cabeçalho ou sem Bearer devolve vazio", () => {
    expect(extrairToken(null)).toBe("");
    expect(extrairToken("abc")).toBe("");
    expect(extrairToken("Bearer ")).toBe("");
  });
});

describe("autorizarAssinatura", () => {
  it("sem login: 401", async () => {
    const r = await autorizarAssinatura(null, EMP_ALFA, verificador());
    expect(r).toMatchObject({ ok: false, status: 401 });
  });

  it("só com a chave pública do site (não é usuário): 401", async () => {
    const r = await autorizarAssinatura("Bearer chave-publica-anon", EMP_ALFA, verificador());
    expect(r).toMatchObject({ ok: false, status: 401 });
  });

  it("verificador que explode ao conferir o token: 401, nunca libera", async () => {
    const v = { ...verificador(), usuarioDoToken: async () => { throw new Error("rede"); } };
    const r = await autorizarAssinatura("Bearer tok-alfa", EMP_ALFA, v);
    expect(r).toMatchObject({ ok: false, status: 401 });
  });

  it("tela antiga sem empresa: 400 com instrução de atualizar", async () => {
    const r = await autorizarAssinatura("Bearer tok-alfa", undefined, verificador());
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect((r as { erro?: string }).erro).toMatch(/Atualize/);
  });

  it("empresa que não é uuid: 400", async () => {
    const r = await autorizarAssinatura("Bearer tok-alfa", "1 or 1=1", verificador());
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("usuário de outra empresa: 403", async () => {
    const r = await autorizarAssinatura("Bearer tok-alfa", EMP_BETA, verificador());
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it("da empresa, mas só pode ver entregas: 403", async () => {
    const r = await autorizarAssinatura("Bearer tok-leitor", EMP_ALFA, verificador());
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it("banco fora do ar na conferência: 503, nunca libera", async () => {
    const r = await autorizarAssinatura("Bearer tok-alfa", EMP_ALFA, verificador({ falhaNoBanco: true }));
    expect(r).toMatchObject({ ok: false, status: 503 });
  });

  it("usuário da empresa que pode editar entregas: libera", async () => {
    const r = await autorizarAssinatura("Bearer tok-alfa", EMP_ALFA, verificador());
    expect(r).toEqual({ ok: true, userId: "u-alfa", empresaId: EMP_ALFA });
  });

  it("super admin: libera em qualquer empresa", async () => {
    const r = await autorizarAssinatura("Bearer tok-super", EMP_BETA, verificador());
    expect(r).toMatchObject({ ok: true, userId: "u-super" });
  });

  it("a permissão pedida é a base de 'Gerar a Ficha de EPI'", () => {
    expect(PERMISSAO_ASSINAR).toBe("entregas:edit");
  });
});
