import { describe, expect, it } from "vitest";
import { MODULOS } from "@/lib/permissions";
import {
  ATALHOS_CELULAR, MODULOS_MENU, MODULO_ADMIN, itemAtivo, moduloDoItem, todosOsItensDoMenu,
} from "./menuNavegacao";

/**
 * O menu lateral em sete módulos (Painel, Cadastros, Segurança do Trabalho,
 * Saúde Ocupacional, EPIs, Treinamentos, Documentos) mais a área de
 * administração. Estes testes herdam as regras dos testes antigos do
 * AppLayout — a CAT e o Comercial saíram, cada destino aparece uma vez — e
 * conferem a regra nova de "qual item está aceso".
 */

const caminhos = () => todosOsItensDoMenu().map((i) => i.path);
const chavesDePermissao = new Set((MODULOS as readonly { key: string }[]).map((m) => m.key));

describe("a árvore do menu", () => {
  it("tem exatamente os sete módulos, nesta ordem", () => {
    expect(MODULOS_MENU.map((m) => m.label)).toEqual([
      "Painel", "Cadastros", "Segurança do Trabalho", "Saúde Ocupacional", "EPIs", "Treinamentos", "Documentos",
    ]);
  });

  it("cada destino aparece uma vez só", () => {
    const repetidos = caminhos().filter((p, i, todos) => todos.indexOf(p) !== i);
    expect(repetidos, "o mesmo destino em dois lugares do menu").toEqual([]);
  });

  it("todo item usa uma permissão que existe", () => {
    /* Chave inventada esconderia o item de todo mundo que não é admin. */
    const invalidas = todosOsItensDoMenu().filter((i) => !chavesDePermissao.has(i.moduleKey));
    expect(invalidas.map((i) => `${i.label}: ${i.moduleKey}`)).toEqual([]);
  });

  it("a administração fica fora dos sete módulos", () => {
    const dosModulos = MODULOS_MENU.flatMap((m) => m.itens.map((i) => i.path));
    for (const item of MODULO_ADMIN.itens) expect(dosModulos).not.toContain(item.path);
    expect(MODULO_ADMIN.itens.map((i) => i.path)).toContain("/cadastro/usuarios");
    expect(MODULO_ADMIN.itens.map((i) => i.path)).toContain("/cadastro/limpeza");
  });

  it("os atalhos do celular apontam para itens que estão no menu", () => {
    for (const atalho of ATALHOS_CELULAR) expect(caminhos()).toContain(atalho.path);
  });
});

describe("nada que já existia sumiu do menu", () => {
  it.each([
    "/", "/cadastro/empresas", "/cadastro/estrutura", "/cadastro/funcionarios",
    "/pgr", "/inspecoes-se", "/inspecoes-se/dashboard", "/extintores",
    "/pcmso/dashboard", "/rh/asos", "/arquivo-digital/vencimentos",
    "/epis", "/epis/controle-contrato", "/epis/solicitacoes-materiais", "/entregas", "/relatorios",
    "/dds", "/video-treinamentos",
    "/arquivo-digital/dossies", "/arquivo-digital/historico",
  ])("%s continua no menu", (p) => {
    expect(caminhos()).toContain(p);
  });

  it("o grupo de EPIs continua inteiro, com os relatórios dentro", () => {
    const epis = MODULOS_MENU.find((m) => m.id === "epis")!.itens.map((i) => i.path);
    expect(epis).toEqual(expect.arrayContaining([
      "/epis", "/epis/controle-contrato", "/epis/solicitacoes-materiais", "/entregas", "/relatorios",
    ]));
  });

  it("o PCMSO aparece no máximo uma vez", () => {
    expect(caminhos().filter((p) => p.startsWith("/pcmso")).length).toBeLessThanOrEqual(1);
  });
});

describe("telas que saíram do sistema não voltaram pelo menu", () => {
  it("nenhum item aponta para /cat nem /comercial", () => {
    expect(caminhos().filter((p) => p === "/cat" || p.startsWith("/cat/") || p.startsWith("/comercial")))
      .toEqual([]);
  });

  it("CAT e Comercial não são módulos de permissão; o LTCAT continua", () => {
    expect(chavesDePermissao.has("cat")).toBe(false);
    expect(chavesDePermissao.has("comercial")).toBe(false);
    expect(chavesDePermissao.has("ltcat")).toBe(true);
  });
});

describe("item aceso conforme a tela aberta", () => {
  const ativo = (rota: string) => {
    const [p, q = ""] = rota.split("?");
    return itemAtivo(p, q ? `?${q}` : "")?.label ?? null;
  };

  it.each([
    ["/", "Visão Geral"],
    ["/inspecoes-se", "Inspeções"],
    ["/inspecoes-se/dashboard", "Indicadores"],
    ["/inspecoes-se/nova", "Inspeções"],
    ["/aso", "ASO"],
    ["/aso?aba=asos", "ASO"],
    ["/aso?aba=exames", "Exames"],
    ["/documentacao-sst?aba=emitidos", "Emitidos"],
    ["/documentacao-sst?aba=vencimentos", "Emitidos"],
    ["/documentacao-sst?aba=ges", "Estrutura"],
    ["/documentacao-sst?aba=elaborar", "Elaborar documentos"],
    ["/documentacao-sst", "Elaborar documentos"],
    ["/ltcat/123", "Elaborar documentos"],
    ["/cadastro/estrutura", "Estrutura"],
    ["/cadastro/usuarios", "Usuários"],
    ["/cadastro/limpeza", "Limpeza de Dados"],
    ["/cadastro/filiais", "Empresas"],
    ["/epis", "Equipamentos"],
    ["/epis/controle-contrato", "Estoque"],
    ["/arquivo-digital/dossie/abc", "Dossiês"],
    ["/pcmso/elaborar", "PCMSO"],
  ])("%s → %s", (rota, esperado) => {
    expect(ativo(rota)).toBe(esperado);
  });

  it("rota desconhecida não acende nada", () => {
    expect(ativo("/nao-existe")).toBeNull();
  });

  it("o módulo do item aceso é encontrado", () => {
    expect(moduloDoItem(itemAtivo("/entregas", ""))?.id).toBe("epis");
    expect(moduloDoItem(itemAtivo("/cadastro/usuarios", ""))?.id).toBe("admin");
  });
});
