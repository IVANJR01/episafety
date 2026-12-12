import { describe, it, expect } from "vitest";
import {
  DadosEstrutura, calcularIndicadores, colaboradoresDaFuncao, colaboradoresDoGes, colaboradoresDoSetor,
  filtrarArvore, listarPendencias, montarArvore, nomesSemelhantes, rotuloGes, sugerirDescricoes,
  sugerirGesParaFuncao, textoReal, trocaDeGes,
} from "./estruturaEmpresa";

/* Dados fictícios — nenhuma empresa ou pessoa real. */
const base = (): DadosEstrutura => ({
  estabelecimentos: [{ id: "e1", nome: "Matriz Fictícia", tipo: "proprio" }],
  setores: [
    { id: "s-cos", nome: "COSTURA" },
    { id: "s-adm", nome: "ADMINISTRATIVO" },
    { id: "s-sep", nome: "SEPARAÇÃO" },
  ],
  funcoes: [
    { id: "f-aux", nome: "AUXILIAR DE COSTURA", setor_id: "s-cos", descricao_atividades: "Prepara peças." },
    { id: "f-cost", nome: "COSTUREIRA", setor_id: "s-cos", descricao_atividades: "Opera máquina de costura." },
    { id: "f-oper", nome: "OPERADOR DE MÁQUINA", setor_id: "s-cos", descricao_atividades: "" },
    { id: "f-adm", nome: "AUXILIAR ADMINISTRATIVO", setor_id: "s-adm", descricao_atividades: "Atividades importadas da função existente" },
    { id: "f-solta", nome: "MOTORISTA", setor_id: null, descricao_atividades: "Dirige." },
  ],
  ges: [
    { id: "g5", codigo: "GES-05", nome: "COSTURA", trabalhadoresInformados: null },
    { id: "g1", codigo: "GES-01", nome: "ADMINISTRATIVO", trabalhadoresInformados: 3 },
    { id: "g9", codigo: "GES-09", nome: "GES-09", trabalhadoresInformados: null },
  ],
  gesSetores: [{ ghe_id: "g5", setor_id: "s-cos" }, { ghe_id: "g1", setor_id: "s-adm" }],
  gesFuncoes: [
    { ghe_id: "g5", funcao_id: "f-aux" },
    { ghe_id: "g5", funcao_id: "f-cost" },
    { ghe_id: "g1", funcao_id: "f-adm" },
    { ghe_id: "g5", funcao_id: null }, // linha antiga, só texto
  ],
  colaboradores: [
    { id: "c1", nome: "Pessoa A", cargo: "Costureira", setor: "Costura ", ghe_id: null },
    { id: "c2", nome: "Pessoa B", cargo: "COSTUREIRA", setor: "costura", ghe_id: "g5" },
    { id: "c3", nome: "Pessoa C", cargo: "Auxiliar Administrativo", setor: "Administrativo", ghe_id: "g1" },
    { id: "c4", nome: "Pessoa D", cargo: "Estoquista", setor: "Almoxarifado", ghe_id: null },
  ],
});

describe("contagem de colaboradores — sempre com a origem", () => {
  it("setor conta pelo nome escrito (sem caixa/acento/espaço) e diz que é estimativa", () => {
    const d = base();
    const c = colaboradoresDoSetor(d, d.setores[0]);
    expect(c.quantidade).toBe(2);
    expect(c.origem).toBe("texto_setor");
  });

  it("função conta pelo cargo escrito", () => {
    const d = base();
    const c = colaboradoresDaFuncao(d, d.funcoes[1]);
    expect(c.quantidade).toBe(2);
    expect(c.origem).toBe("texto_cargo");
  });

  it("GES separa vinculados do número informado, sem somar nem substituir", () => {
    const d = base();
    const g5 = colaboradoresDoGes(d, d.ges[0]);
    expect(g5.vinculados.quantidade).toBe(1);
    expect(g5.vinculados.origem).toBe("vinculo_ges");
    expect(g5.informado).toBeNull();
    const g1 = colaboradoresDoGes(d, d.ges[1]);
    expect(g1.informado).toBe(3);
    expect(g1.vinculados.quantidade).toBe(1);
  });

  it("informado 0 é diferente de não informado", () => {
    const d = base();
    d.ges[2].trabalhadoresInformados = 0;
    expect(colaboradoresDoGes(d, d.ges[2]).informado).toBe(0);
  });
});

describe("árvore", () => {
  it("monta Setor → Funções → GES e separa função sem setor e GES vazio", () => {
    const a = montarArvore(base());
    const cos = a.setores.find((s) => s.setor.id === "s-cos")!;
    expect(cos.funcoes.map((f) => f.funcao.nome)).toEqual(["AUXILIAR DE COSTURA", "COSTUREIRA", "OPERADOR DE MÁQUINA"]);
    expect(cos.funcoes.find((f) => f.funcao.id === "f-oper")!.ges).toEqual([]);
    expect(cos.ges.map((g) => g.codigo)).toEqual(["GES-05"]);
    expect(a.funcoesSemSetor.map((f) => f.funcao.id)).toEqual(["f-solta"]);
    expect(a.gesSemFuncao.map((g) => g.id)).toEqual(["g9"]);
  });

  it("função cujo setor não existe mais vai para 'sem setor'", () => {
    const d = base();
    d.funcoes[0].setor_id = "s-apagado";
    expect(montarArvore(d).funcoesSemSetor.map((f) => f.funcao.id)).toContain("f-aux");
  });

  it("busca filtra funções mas mantém o setor inteiro quando o setor casa", () => {
    const a = montarArvore(base());
    const porFuncao = filtrarArvore(a, "costureira");
    expect(porFuncao.setores).toHaveLength(1);
    expect(porFuncao.setores[0].funcoes.map((f) => f.funcao.id)).toEqual(["f-cost"]);
    const porSetor = filtrarArvore(a, "costura");
    expect(porSetor.setores[0].funcoes).toHaveLength(3);
  });
});

describe("pendências", () => {
  const tipos = (d: DadosEstrutura) => listarPendencias(d).map((p) => `${p.tipo}:${"id" in p.alvo ? p.alvo.id : p.alvo.tipo}`);

  it("acha função sem GES, sem setor, sem descrição (inclusive texto de preenchimento) e setor sem função", () => {
    const t = tipos(base());
    expect(t).toContain("funcao_sem_ges:f-oper");
    expect(t).toContain("funcao_sem_ges:f-solta");
    expect(t).toContain("funcao_sem_setor:f-solta");
    expect(t).toContain("funcao_sem_descricao:f-oper");
    expect(t).toContain("funcao_sem_descricao:f-adm");
    expect(t).toContain("setor_sem_funcao:s-sep");
    expect(t).not.toContain("funcao_sem_ges:f-cost");
  });

  it("acha GES sem função e GES sem nº de trabalhadores", () => {
    const t = tipos(base());
    expect(t).toContain("ges_sem_funcao:g9");
    expect(t).toContain("ges_sem_trabalhadores:g9");
    // g5 tem uma pessoa vinculada: não é "sem trabalhadores"
    expect(t).not.toContain("ges_sem_trabalhadores:g5");
  });

  it("aponta divergência entre informado e vinculados só como 'confira'", () => {
    const d = base();
    const p = listarPendencias(d).find((x) => x.tipo === "ges_trabalhadores_divergentes")!;
    expect(p.nivel).toBe("confira");
    expect(p.detalhe).toContain("3");
  });

  it("acha função em mais de um GES", () => {
    const d = base();
    d.gesFuncoes.push({ ghe_id: "g1", funcao_id: "f-cost" });
    expect(tipos(d)).toContain("funcao_em_varios_ges:f-cost");
  });

  it("acha cadastros repetidos e parecidos", () => {
    const d = base();
    d.setores.push({ id: "s-cos2", nome: "Costura" }, { id: "s-alm1", nome: "ALMOXARIDADO" }, { id: "s-alm2", nome: "ALMOXARIFADO" });
    const ps = listarPendencias(d);
    expect(ps.some((p) => p.tipo === "nomes_iguais" && p.titulo.includes("COSTURA"))).toBe(true);
    expect(ps.some((p) => p.tipo === "nomes_parecidos")).toBe(true);
  });

  it("conta colaboradores sem GES e setor escrito que não existe na estrutura", () => {
    const ps = listarPendencias(base());
    expect(ps.find((p) => p.tipo === "colaboradores_sem_ges")!.titulo).toContain("2");
    expect(ps.some((p) => p.tipo === "colaboradores_setor_desconhecido" && p.titulo.includes("Almoxarifado"))).toBe(true);
  });

  it("estrutura completa não tem pendências", () => {
    const d: DadosEstrutura = {
      estabelecimentos: [], setores: [{ id: "s", nome: "LOJA" }],
      funcoes: [{ id: "f", nome: "ATENDENTE", setor_id: "s", descricao_atividades: "Atende." }],
      ges: [{ id: "g", codigo: "GES-02", nome: "LOJA", trabalhadoresInformados: 1 }],
      gesSetores: [], gesFuncoes: [{ ghe_id: "g", funcao_id: "f" }],
      colaboradores: [{ id: "c", nome: "X", cargo: "Atendente", setor: "Loja", ghe_id: "g" }],
    };
    expect(listarPendencias(d)).toEqual([]);
  });
});

describe("indicadores", () => {
  it("conta os seis números", () => {
    const i = calcularIndicadores(base());
    expect(i).toMatchObject({ estabelecimentos: 1, setores: 3, funcoes: 5, ges: 3, colaboradores: 4, colaboradoresComGes: 2 });
    expect(i.pendencias).toBe(listarPendencias(base()).length);
  });
});

describe("sugestões — só sugerem", () => {
  it("sugere GES do mesmo setor com o motivo", () => {
    const s = sugerirGesParaFuncao(base(), "s-cos", "f-oper");
    expect(s.map((x) => x.ges.id)).toEqual(["g5"]);
    expect(s[0].motivo).toContain("COSTURA");
  });

  it("não sugere nada sem setor", () => {
    expect(sugerirGesParaFuncao(base(), null)).toEqual([]);
  });

  it("sugere GES ligado ao setor mesmo sem funções nele", () => {
    const d = base();
    d.gesSetores.push({ ghe_id: "g9", setor_id: "s-sep" });
    expect(sugerirGesParaFuncao(d, "s-sep").map((x) => x.ges.id)).toEqual(["g9"]);
  });

  it("sugere descrição só a partir de texto já escrito para função de mesmo nome — nunca inventa", () => {
    const d = base();
    expect(sugerirDescricoes(d, "costureira")).toEqual(["Opera máquina de costura."]);
    expect(sugerirDescricoes(d, "Soldador")).toEqual([]);
    // texto de preenchimento automático não vira sugestão
    expect(sugerirDescricoes(d, "Auxiliar Administrativo")).toEqual([]);
  });

  it("acha nome igual e parecido", () => {
    const r = nomesSemelhantes("Costureiras", base().funcoes);
    expect(r[0].tipo).toBe("parecido");
    expect(nomesSemelhantes("costureira", base().funcoes)[0].tipo).toBe("igual");
  });
});

describe("troca de GES de uma função", () => {
  it("entrar num GES leva as funções que ele já tem", () => {
    expect(trocaDeGes(base(), "f-oper", "g5")).toEqual([{ ges_id: "g5", funcao_ids: ["f-aux", "f-cost", "f-oper"] }]);
  });

  it("sair de todo GES tira só ela", () => {
    expect(trocaDeGes(base(), "f-cost", null)).toEqual([{ ges_id: "g5", funcao_ids: ["f-aux"] }]);
  });

  it("escolher o GES em que já está não grava nada", () => {
    expect(trocaDeGes(base(), "f-cost", "g5")).toEqual([]);
  });
});

describe("textos", () => {
  it("rotulo do GES não repete o código", () => {
    expect(rotuloGes({ id: "x", codigo: "GES-09", nome: "GES-09" })).toBe("GES-09");
    expect(rotuloGes({ id: "x", codigo: "GES-05", nome: "COSTURA" })).toBe("GES-05 · COSTURA");
  });
  it("texto de preenchimento conta como vazio", () => {
    expect(textoReal("Setor importado do cadastro existente")).toBe("");
    expect(textoReal("  Real  ")).toBe("Real");
  });
});
