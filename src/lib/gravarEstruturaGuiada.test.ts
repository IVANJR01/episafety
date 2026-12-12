import { describe, it, expect, vi } from "vitest";
import {
  OperacoesGravacao, RascunhoEstrutura, gravarEstruturaGuiada, idsVazios, validarRascunho,
} from "./gravarEstruturaGuiada";

/* Banco de mentira, em memória: registra cada chamada. */
function banco(falharEm?: (op: string, arg: any) => boolean) {
  let n = 0;
  const chamadas: { op: string; arg: any }[] = [];
  const op = (nome: string) => vi.fn(async (arg: any) => {
    chamadas.push({ op: nome, arg });
    if (falharEm?.(nome, arg)) throw new Error(`recusado: ${nome}`);
    return { id: arg?.id ?? `${nome}-${++n}` };
  });
  const ops: OperacoesGravacao = {
    salvarAmbiente: op("ambiente"),
    salvarSetor: op("setor"),
    salvarFuncao: op("funcao"),
    salvarGes: op("ges"),
    vincularGesSetor: op("vinculoSetor"),
    definirFuncoesDoGes: op("definir"),
    funcoesAtuaisDoGes: (g) => (g === "g-exist" ? ["f-antiga"] : []),
    codigosExistentes: ["GES-01", "GES-05"],
  };
  return { ops, chamadas };
}

const rascunho = (): RascunhoEstrutura => ({
  setor: { modo: "novo", nome: "COSTURA", descricao: "Galpão." },
  funcoes: [
    { chave: "a", nome: "Costureira", descricao: "Costura." },
    { chave: "b", nome: "Auxiliar de costura", descricao: "" },
    { chave: "c", nome: "Operador de máquina", descricao: "" },
    { chave: "vazia", nome: "   ", descricao: "" },
  ],
  gruposNovos: [{ chave: "g1", nome: "COSTURA", trabalhadores: 12 }, { chave: "sobra", nome: "Ninguém escolheu", trabalhadores: null }],
  gesDaFuncao: {
    a: { tipo: "novo", chave: "g1" },
    b: { tipo: "existente", gesId: "g-exist" },
    c: { tipo: "depois" },
  },
});

describe("gravação do cadastro guiado", () => {
  it("grava setor (com ambiente), funções, grupo novo e só as associações escolhidas", async () => {
    const { ops, chamadas } = banco();
    const r = await gravarEstruturaGuiada(rascunho(), ops);
    expect(r.ok).toBe(true);
    expect(r.passos.every((p) => p.estado === "feito")).toBe(true);

    const funcoes = chamadas.filter((c) => c.op === "funcao");
    expect(funcoes.map((c) => c.arg.nome)).toEqual(["Costureira", "Auxiliar de costura", "Operador de máquina"]);
    expect(funcoes.every((c) => c.arg.setor_id === r.ids.setor)).toBe(true);

    // grupo sem função escolhida não é criado; código segue a sequência
    const ges = chamadas.filter((c) => c.op === "ges");
    expect(ges).toHaveLength(1);
    expect(ges[0].arg).toMatchObject({ codigo: "GES-06", nome: "COSTURA", trabalhadores: 12 });

    const definir = chamadas.filter((c) => c.op === "definir").map((c) => c.arg);
    // a função "depois" não entra em grupo nenhum
    const todasAssociadas = definir.flatMap((d) => d.funcao_ids);
    expect(todasAssociadas).not.toContain(r.ids.funcoes.c);
    // no GES existente, as funções que ele já tinha continuam
    expect(definir.find((d) => d.ges_id === "g-exist").funcao_ids).toEqual(["f-antiga", r.ids.funcoes.b]);
    expect(definir.find((d) => d.ges_id === r.ids.grupos.g1).funcao_ids).toEqual([r.ids.funcoes.a]);
  });

  it("sem escolha de GES, nenhuma associação é feita", async () => {
    const { ops, chamadas } = banco();
    const r = rascunho();
    r.gesDaFuncao = {};
    await gravarEstruturaGuiada(r, ops);
    expect(chamadas.some((c) => c.op === "definir" || c.op === "ges")).toBe(false);
  });

  it("no erro, para, diz o que gravou e o que não — e não finge sucesso", async () => {
    const { ops, chamadas } = banco((op, arg) => op === "funcao" && arg.nome === "Auxiliar de costura");
    const r = await gravarEstruturaGuiada(rascunho(), ops);
    expect(r.ok).toBe(false);
    expect(r.passos.map((p) => p.estado)).toEqual(["feito", "feito", "falhou", "nao_tentado", "nao_tentado", "nao_tentado", "nao_tentado"]);
    expect(r.passos[2].erro).toContain("recusado");
    expect(chamadas.some((c) => c.op === "definir")).toBe(false);
  });

  it("tentar de novo reaproveita os ids e não duplica setor nem função", async () => {
    let recusar = true;
    const { ops, chamadas } = banco((op) => op === "ges" && recusar);
    const primeira = await gravarEstruturaGuiada(rascunho(), ops);
    expect(primeira.ok).toBe(false);
    recusar = false;
    const segunda = await gravarEstruturaGuiada(rascunho(), ops, primeira.ids);
    expect(segunda.ok).toBe(true);
    const setores = chamadas.filter((c) => c.op === "setor");
    expect(setores[1].arg.id).toBe(primeira.ids.setor);
    const costureira = chamadas.filter((c) => c.op === "funcao" && c.arg.nome === "Costureira");
    expect(costureira[1].arg.id).toBe(primeira.ids.funcoes.a);
    // mesmo código de GES na nova tentativa
    const ges = chamadas.filter((c) => c.op === "ges");
    expect(ges[0].arg.codigo).toBe(ges[1].arg.codigo);
  });

  it("setor existente não é regravado", async () => {
    const { ops, chamadas } = banco();
    const r = rascunho();
    r.setor = { modo: "existente", id: "s-x", nome: "COSTURA" };
    const res = await gravarEstruturaGuiada(r, ops);
    expect(chamadas.some((c) => c.op === "setor" || c.op === "ambiente")).toBe(false);
    expect(res.ids.setor).toBe("s-x");
  });
});

describe("validação do rascunho", () => {
  it("exige setor e ao menos uma função; acusa função repetida", () => {
    const r = rascunho();
    r.setor = { modo: "novo", nome: " ", descricao: "" };
    r.funcoes = [{ chave: "a", nome: "X", descricao: "" }, { chave: "b", nome: "x ", descricao: "" }];
    r.gesDaFuncao = {};
    const erros = validarRascunho(r);
    expect(erros).toContain("Informe o nome do setor.");
    expect(erros.some((e) => e.includes("repetida"))).toBe(true);
    expect(validarRascunho({ ...rascunho(), funcoes: [] })).toContain("Cadastre ao menos uma função.");
  });

  it("começa sem ids gravados", () => {
    expect(idsVazios()).toEqual({ funcoes: {}, grupos: {}, codigos: {}, associacoes: {} });
  });
});
