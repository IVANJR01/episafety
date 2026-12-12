import { describe, it, expect, vi } from "vitest";
import {
  DadosEstrutura, funcoesSemelhantes, listarPendencias, mudancaDeGes, pendenciasPorCategoria,
} from "./estruturaEmpresa";
import {
  OperacoesGravacao, RascunhoEstrutura, escolhaDaFuncao, gravarEstruturaGuiada, revisarRascunho, validarRascunho,
} from "./gravarEstruturaGuiada";

/*
 * Refinamento da Fase 2: duplicidade, GES sem associação automática,
 * revisão em três categorias. Dados fictícios.
 */
const dados = (): DadosEstrutura => ({
  estabelecimentos: [{ id: "e1", nome: "Matriz Fictícia" }],
  setores: [
    { id: "s-cos", nome: "COSTURA" },
    { id: "s-sep", nome: "SEPARAÇÃO" },
  ],
  funcoes: [
    { id: "f-cost", nome: "COSTUREIRA", setor_id: "s-cos", descricao_atividades: "Opera máquina de costura." },
    { id: "f-oper", nome: "OPERADOR DE MÁQUINA", setor_id: "s-cos", descricao_atividades: "" },
    { id: "f-dupla", nome: "REVISORA", setor_id: "s-cos", descricao_atividades: "Revisa." },
  ],
  ges: [
    { id: "g5", codigo: "GES-05", nome: "COSTURA", trabalhadoresInformados: null },
    { id: "g7", codigo: "GES-07", nome: "ACABAMENTO", trabalhadoresInformados: 4 },
  ],
  gesSetores: [{ ghe_id: "g5", setor_id: "s-cos" }],
  gesFuncoes: [
    { ghe_id: "g5", funcao_id: "f-cost" },
    { ghe_id: "g5", funcao_id: "f-dupla" },
    { ghe_id: "g7", funcao_id: "f-dupla" }, // cadastro antigo: função em dois GES
  ],
  colaboradores: [],
});

const rascunho = (parcial: Partial<RascunhoEstrutura> = {}): RascunhoEstrutura => ({
  setor: { modo: "existente", id: "s-cos", nome: "COSTURA" },
  funcoes: [{ chave: "a", nome: "Estampador", descricao: "Estampa peças." }],
  gruposNovos: [],
  gesDaFuncao: {},
  ...parcial,
});

function banco() {
  const chamadas: { op: string; arg: any }[] = [];
  let n = 0;
  const op = (nome: string) => vi.fn(async (arg: any) => { chamadas.push({ op: nome, arg }); return { id: arg?.id ?? `${nome}-${++n}` }; });
  const ops: OperacoesGravacao = {
    salvarAmbiente: op("ambiente"), salvarSetor: op("setor"), salvarFuncao: op("funcao"), salvarGes: op("ges"),
    vincularGesSetor: op("vinculoSetor"), definirFuncoesDoGes: op("definir"),
    funcoesAtuaisDoGes: (g) => (g === "g7" ? ["f-dupla"] : g === "g5" ? ["f-cost", "f-dupla"] : []),
    codigosExistentes: ["GES-05", "GES-07"],
  };
  return { ops, chamadas };
}

describe("duplicidade de nomes de função", () => {
  it("compara o nome normalizado: maiúsculas e espaços a mais não contam", () => {
    const r = funcoesSemelhantes(dados(), "   costureira  ");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ tipo: "igual", setorNome: "COSTURA" });
    expect(r[0].ges.map((g) => g.codigo)).toEqual(["GES-05"]);
  });

  it("acha nome parecido e mostra o GES atual (inclusive quando são dois)", () => {
    const r = funcoesSemelhantes(dados(), "Revisoras");
    expect(r[0].tipo).toBe("parecido");
    expect(r[0].ges.map((g) => g.codigo).sort()).toEqual(["GES-05", "GES-07"]);
  });

  it("repetida dentro da lista também é comparada normalizada", () => {
    const erros = validarRascunho(rascunho({
      funcoes: [{ chave: "a", nome: "Operador de máquina", descricao: "" }, { chave: "b", nome: "  OPERADOR  DE MAQUINA ", descricao: "" }],
    }));
    expect(erros.some((e) => e.includes("repetida"))).toBe(true);
  });

  it("sem decisão é impeditiva; confirmada vira técnica; reaproveitada não é duplicidade", () => {
    const d = dados();
    const sem = revisarRascunho(rascunho({ funcoes: [{ chave: "a", nome: "costureira", descricao: "" }] }), d);
    expect(sem.impeditivas.some((t) => t.includes("já existe função"))).toBe(true);

    const conf = revisarRascunho(rascunho({ funcoes: [{ chave: "a", nome: "costureira", descricao: "", confirmouDuplicidade: true }] }), d);
    expect(conf.impeditivas).toEqual([]);
    expect(conf.tecnicas.some((t) => t.includes("você confirmou"))).toBe(true);

    const reap = revisarRascunho(rascunho({ funcoes: [{ chave: "a", nome: "COSTUREIRA", descricao: "", existenteId: "f-cost" }] }), d);
    expect(reap.impeditivas).toEqual([]);
  });

  it("a mesma função reaproveitada duas vezes é impeditiva (vínculo duplicado)", () => {
    const r = revisarRascunho(rascunho({
      funcoes: [
        { chave: "a", nome: "COSTUREIRA", descricao: "", existenteId: "f-cost" },
        { chave: "b", nome: "COSTUREIRA", descricao: "", existenteId: "f-cost" },
      ],
    }), dados());
    expect(r.impeditivas.some((t) => t.includes("duas vezes"))).toBe(true);
  });

  it("setor novo com o mesmo nome de um cadastrado é impeditivo", () => {
    const r = revisarRascunho(rascunho({ setor: { modo: "novo", nome: " costura ", descricao: "" } }), dados());
    expect(r.impeditivas.some((t) => t.includes("Já existe o setor"))).toBe(true);
  });
});

describe("GES: nada é associado sem a pessoa escolher", () => {
  it("função nova começa em 'decidir depois'; reaproveitada começa em 'manter'", () => {
    const r = rascunho({
      funcoes: [{ chave: "a", nome: "Estampador", descricao: "" }, { chave: "b", nome: "COSTUREIRA", descricao: "", existenteId: "f-cost" }],
    });
    expect(escolhaDaFuncao(r, r.funcoes[0])).toEqual({ tipo: "depois" });
    expect(escolhaDaFuncao(r, r.funcoes[1])).toEqual({ tipo: "manter" });
  });

  it("função sem GES vira pendência técnica e fica registrada pelo nome", () => {
    const r = revisarRascunho(rascunho(), dados());
    expect(r.funcoesSemGes).toEqual(["Estampador"]);
    expect(r.tecnicas.some((t) => t.includes("sem GES") && t.includes("Estampador"))).toBe(true);
    expect(r.impeditivas).toEqual([]);
  });

  it("GES escolhido que não existe mais é impeditivo (associação inválida)", () => {
    const r = revisarRascunho(rascunho({ gesDaFuncao: { a: { tipo: "existente", gesId: "g-apagado" } } }), dados());
    expect(r.impeditivas.some((t) => t.includes("não existe mais"))).toBe(true);
  });

  it("reaproveitar função e mudar o GES dela é avisado como transferência", () => {
    const r = revisarRascunho(rascunho({
      funcoes: [{ chave: "a", nome: "COSTUREIRA", descricao: "", existenteId: "f-cost" }],
      gesDaFuncao: { a: { tipo: "existente", gesId: "g7" } },
    }), dados());
    expect(r.tecnicas.some((t) => t.includes("vai sair de GES-05 · COSTURA e entrar em GES-07 · ACABAMENTO"))).toBe(true);
  });

  it("reaproveitada não é regravada; com 'manter' nenhum GES é tocado", async () => {
    const { ops, chamadas } = banco();
    const r = await gravarEstruturaGuiada(rascunho({
      funcoes: [{ chave: "a", nome: "COSTUREIRA", descricao: "", existenteId: "f-cost" }],
    }), ops);
    expect(r.ok).toBe(true);
    expect(chamadas.filter((c) => c.op === "funcao")).toHaveLength(0);
    expect(chamadas.filter((c) => c.op === "definir")).toHaveLength(0);
  });

  it("reaproveitada levada a outro GES escolhido: entra nele sem tirar quem já estava", async () => {
    const { ops, chamadas } = banco();
    await gravarEstruturaGuiada(rascunho({
      funcoes: [{ chave: "a", nome: "COSTUREIRA", descricao: "", existenteId: "f-cost" }],
      gesDaFuncao: { a: { tipo: "existente", gesId: "g7" } },
    }), ops);
    const definir = chamadas.filter((c) => c.op === "definir").map((c) => c.arg);
    expect(definir).toEqual([{ ges_id: "g7", funcao_ids: ["f-dupla", "f-cost"] }]);
  });
});

describe("mudança de GES no painel", () => {
  const g5 = { id: "g5", codigo: "GES-05" };
  const g7 = { id: "g7", codigo: "GES-07" };
  it("preserva o que existe: mesma escolha ou 'manter' não mudam nada", () => {
    expect(mudancaDeGes([g5], g5)).toEqual({ tipo: "manter" });
    expect(mudancaDeGes([g5, g7], "manter")).toEqual({ tipo: "manter" });
    expect(mudancaDeGes([], null)).toEqual({ tipo: "manter" });
  });
  it("identifica entrada, transferência e saída", () => {
    expect(mudancaDeGes([], g5)).toEqual({ tipo: "entrar", para: g5 });
    expect(mudancaDeGes([g5], g7)).toEqual({ tipo: "transferir", de: [g5], para: g7 });
    expect(mudancaDeGes([g5, g7], g7)).toEqual({ tipo: "transferir", de: [g5], para: g7 });
    expect(mudancaDeGes([g5], null)).toEqual({ tipo: "sair", de: [g5] });
  });
});

describe("pendências em três categorias", () => {
  it("separa impeditivas, técnicas e complementares sem perder nenhuma", () => {
    const todas = listarPendencias(dados());
    const c = pendenciasPorCategoria(todas);
    expect(c.impeditiva.length + c.tecnica.length + c.complementar.length).toBe(todas.length);
    expect(c.impeditiva.map((p) => p.tipo)).toContain("funcao_em_varios_ges");
    expect(c.tecnica.map((p) => p.tipo)).toContain("funcao_sem_ges");
    expect(c.complementar.map((p) => p.tipo)).toContain("funcao_sem_descricao");
    expect(c.complementar.map((p) => p.tipo)).toContain("ges_sem_trabalhadores");
  });

  it("na revisão: sem descrição e grupo sem nº de trabalhadores são complementares", () => {
    const r = revisarRascunho(rascunho({
      funcoes: [{ chave: "a", nome: "Estampador", descricao: "" }],
      gruposNovos: [{ chave: "n", nome: "ESTAMPARIA", trabalhadores: null }],
      gesDaFuncao: { a: { tipo: "novo", chave: "n" } },
    }), dados());
    expect(r.complementares.some((t) => t.includes("sem descrição"))).toBe(true);
    expect(r.complementares.some((t) => t.includes("nº de trabalhadores"))).toBe(true);
    expect(r.tecnicas).toEqual([]);
    expect(r.impeditivas).toEqual([]);
  });
});
