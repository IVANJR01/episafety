/*
 * Quem pode criar/vincular usuário (achados CRIT-03 e ALTO-01 da auditoria).
 *
 * Usuários e empresas FICTÍCIOS. As consultas ao Supabase são simuladas:
 * aqui se testa a regra; a conversa com o banco é testada à parte, local.
 */
import { describe, expect, it } from "vitest";
import {
  extrairToken,
  identificarPedinte,
  podeAdministrarEmpresa,
  podeMexerNaConta,
  type ConsultasDeUsuario,
  type Pedinte,
} from "../../supabase/functions/_shared/gestaoUsuarios";

const ALFA = "11111111-1111-4111-8111-111111111111";
const ALFA_F1 = "11111111-1111-4111-8111-1111111111f1";
const BETA = "22222222-2222-4222-8222-222222222222";

/** Mundo fictício: principal da ALFA (com filial), super e usuário comum. */
function consultas(opcoes: { falha?: boolean } = {}): ConsultasDeUsuario {
  const tokens: Record<string, string> = { "tok-princ-alfa": "u-princ-alfa", "tok-comum": "u-comum", "tok-super": "u-super" };
  const arvore: Record<string, string[]> = { "u-princ-alfa": [ALFA, ALFA_F1], "u-comum": [ALFA] };
  const falhar = () => { if (opcoes.falha) throw new Error("banco fora"); };
  return {
    async usuarioDoToken(t) { return tokens[t] ?? null; },
    async ehSuperAdmin(u) { falhar(); return u === "u-super"; },
    async ehPrincipal(u) { falhar(); return u === "u-princ-alfa"; },
    async naArvore(u, e) { falhar(); return (arvore[u] ?? []).includes(e); },
  };
}

const princAlfa: Pedinte = { userId: "u-princ-alfa", superAdmin: false, principal: true };
const superAdm: Pedinte = { userId: "u-super", superAdmin: true, principal: false };
const comum: Pedinte = { userId: "u-comum", superAdmin: false, principal: false };

describe("extrairToken", () => {
  it("tira o Bearer; sem Bearer fica vazio", () => {
    expect(extrairToken("Bearer abc")).toBe("abc");
    expect(extrairToken("abc")).toBe("");
    expect(extrairToken(undefined)).toBe("");
  });
});

describe("identificarPedinte", () => {
  it("sem login: 401", async () => {
    expect(await identificarPedinte(null, consultas())).toMatchObject({ ok: false, status: 401 });
  });
  it("só a chave pública do site: 401", async () => {
    expect(await identificarPedinte("Bearer chave-anon", consultas())).toMatchObject({ ok: false, status: 401 });
  });
  it("principal logado: identifica como principal, não super", async () => {
    expect(await identificarPedinte("Bearer tok-princ-alfa", consultas()))
      .toEqual({ ok: true, userId: "u-princ-alfa", superAdmin: false, principal: true });
  });
  it("banco fora ao conferir o papel: 503", async () => {
    expect(await identificarPedinte("Bearer tok-princ-alfa", consultas({ falha: true })))
      .toMatchObject({ ok: false, status: 503 });
  });
});

describe("podeAdministrarEmpresa", () => {
  it("super admin: qualquer empresa, e até sem empresa", async () => {
    expect(await podeAdministrarEmpresa(superAdm, BETA, consultas())).toBe(true);
    expect(await podeAdministrarEmpresa(superAdm, undefined, consultas())).toBe(true);
  });
  it("principal: a própria empresa e a filial", async () => {
    expect(await podeAdministrarEmpresa(princAlfa, ALFA, consultas())).toBe(true);
    expect(await podeAdministrarEmpresa(princAlfa, ALFA_F1, consultas())).toBe(true);
  });
  it("principal em empresa de outro cliente: 403", async () => {
    expect(await podeAdministrarEmpresa(princAlfa, BETA, consultas())).toMatchObject({ ok: false, status: 403 });
  });
  it("principal sem informar empresa: 403", async () => {
    expect(await podeAdministrarEmpresa(princAlfa, undefined, consultas())).toMatchObject({ ok: false, status: 403 });
  });
  it("usuário comum, mesmo na própria empresa: 403", async () => {
    expect(await podeAdministrarEmpresa(comum, ALFA, consultas())).toMatchObject({ ok: false, status: 403 });
  });
  it("empresa que não é uuid: 400", async () => {
    expect(await podeAdministrarEmpresa(princAlfa, "x' or 1=1", consultas())).toMatchObject({ ok: false, status: 400 });
  });
  it("banco fora: 503, nunca libera", async () => {
    expect(await podeAdministrarEmpresa(princAlfa, ALFA, consultas({ falha: true }))).toMatchObject({ ok: false, status: 503 });
  });
});

describe("podeMexerNaConta (conta que já existe)", () => {
  it("conta de outro cliente: 409 (era a tomada de conta)", async () => {
    expect(await podeMexerNaConta(princAlfa, { userId: "u-beta", empresaAtual: BETA }, consultas()))
      .toMatchObject({ ok: false, status: 409 });
  });
  it("conta do super admin: 409, mesmo sem empresa", async () => {
    expect(await podeMexerNaConta(princAlfa, { userId: "u-super", empresaAtual: null }, consultas()))
      .toMatchObject({ ok: false, status: 409 });
    expect(await podeMexerNaConta(princAlfa, { userId: "u-super", empresaAtual: ALFA }, consultas()))
      .toMatchObject({ ok: false, status: 409 });
  });
  it("conta da própria árvore: pode", async () => {
    expect(await podeMexerNaConta(princAlfa, { userId: "u-x", empresaAtual: ALFA_F1 }, consultas())).toBe(true);
  });
  it("conta ainda sem empresa: pode", async () => {
    expect(await podeMexerNaConta(princAlfa, { userId: "u-novo", empresaAtual: null }, consultas())).toBe(true);
  });
  it("super admin pode mexer em qualquer conta", async () => {
    expect(await podeMexerNaConta(superAdm, { userId: "u-beta", empresaAtual: BETA }, consultas())).toBe(true);
  });
  it("banco fora: 503, nunca libera", async () => {
    expect(await podeMexerNaConta(princAlfa, { userId: "u-x", empresaAtual: ALFA }, consultas({ falha: true })))
      .toMatchObject({ ok: false, status: 503 });
  });
});
