import { describe, it, expect } from "vitest";
import {
  SEM_GES, conferirExclusao, gesAtuaisDaFuncao, gesParaVincular, mensagemDeGravacao, opcoesDeGes, resumoDoLote,
} from "./estruturaAvancada";

/** Dados fictícios. */
const gheFuncoes = [
  { ghe_id: "g5", funcao_id: "f1" },
  { ghe_id: "g7", funcao_id: "f1" },
  { ghe_id: "g5", funcao_id: "f2" },
];

describe("GES da função na tela antiga", () => {
  it("lista os GES em que a função já está, sem repetir", () => {
    expect(gesAtuaisDaFuncao("f1", [...gheFuncoes, { ghe_id: "g5", funcao_id: "f1" }]).sort()).toEqual(["g5", "g7"]);
    expect(gesAtuaisDaFuncao(undefined, gheFuncoes)).toEqual([]);
  });

  it("só liga quando a pessoa escolheu um GES", () => {
    expect(gesParaVincular(SEM_GES, "f9", gheFuncoes)).toBeNull();
    expect(gesParaVincular(undefined, "f9", gheFuncoes)).toBeNull();
    expect(gesParaVincular("", "f9", gheFuncoes)).toBeNull();
    expect(gesParaVincular("g7", "f9", gheFuncoes)).toBe("g7");
    // Função nova (ainda sem id) também só entra no escolhido.
    expect(gesParaVincular("g5", undefined, gheFuncoes)).toBe("g5");
  });

  it("não grava de novo um vínculo que já existe", () => {
    expect(gesParaVincular("g5", "f2", gheFuncoes)).toBeNull();
  });

  it("GES do setor vêm primeiro e marcados, mas nenhum vem escolhido", () => {
    const opcoes = opcoesDeGes(
      [{ id: "g1", codigo: "GES-01", nome: "ADM" }, { id: "g5", codigo: "GES-05", nome: "COSTURA" }, { id: "g2", codigo: "GES-02", nome: null }],
      [{ ghe_id: "g5", setor_id: "s-cos" }],
      "s-cos",
    );
    expect(opcoes.map((o) => o.id)).toEqual(["g5", "g1", "g2"]);
    expect(opcoes[0]).toEqual({ id: "g5", rotulo: "GES-05 · COSTURA", doSetor: true });
    expect(opcoes[2].rotulo).toBe("GES-02");
    expect(opcoes.filter((o) => o.doSetor)).toHaveLength(1);
  });

  it("sem setor, nenhum GES é marcado como do setor", () => {
    const opcoes = opcoesDeGes([{ id: "g5", codigo: "GES-05" }], [{ ghe_id: "g5", setor_id: "s-cos" }], undefined);
    expect(opcoes[0].doSetor).toBe(false);
  });
});

describe("mensagem de gravação", () => {
  it("queda de conexão vira texto claro", () => {
    expect(mensagemDeGravacao(new TypeError("Failed to fetch"), "função")).toMatch(/^Sem conexão com o servidor/);
    expect(mensagemDeGravacao({ message: "timeout" }, "função")).toMatch(/Sem conexão/);
  });

  it("recusa do banco mantém a mensagem do banco", () => {
    expect(mensagemDeGravacao({ message: "permission denied for table sst_funcoes" }, "função"))
      .toBe("permission denied for table sst_funcoes");
  });
});

describe("resumo do lote", () => {
  it("tudo gravado", () => {
    expect(resumoDoLote({ total: 3, gravadas: 3 })).toEqual({
      titulo: "Funções cadastradas", descricao: "3 função(ões) gravada(s).", erro: false,
    });
  });

  it("parou no meio: conta as gravadas e as que faltaram", () => {
    const r = resumoDoLote({ total: 5, gravadas: 2, erro: new TypeError("Failed to fetch") });
    expect(r.erro).toBe(true);
    expect(r.titulo).toBe("Cadastro em lote incompleto");
    expect(r.descricao).toMatch(/2 de 5 foram gravadas antes do erro; as outras 3 não/);
    expect(r.descricao).toMatch(/Sem conexão/);
  });

  it("falhou na primeira: diz que nada foi gravado", () => {
    expect(resumoDoLote({ total: 2, gravadas: 0, erro: { message: "x" } }).descricao).toMatch(/^Nenhuma função foi gravada/);
  });

  it("gravou, mas alguma não entrou no GES: não diz só 'cadastradas'", () => {
    const r = resumoDoLote({ total: 2, gravadas: 2, semGes: ["Revisora"] });
    expect(r.erro).toBe(true);
    expect(r.titulo).not.toBe("Funções cadastradas");
    expect(r.descricao).toMatch(/Não entraram no GES escolhido: Revisora/);
  });
});

describe("conferência da exclusão", () => {
  it("apagou em pelo menos uma tabela e sem erro: ok", () => {
    expect(() => conferirExclusao([
      { tabela: "sst_setores", error: null, linhas: 0 },
      { tabela: "aso_setores", error: null, linhas: 1 },
    ], "o setor")).not.toThrow();
  });

  it("nenhuma linha apagada (registro escondido pela regra de acesso): erro", () => {
    expect(() => conferirExclusao([
      { tabela: "sst_setores", error: null, linhas: 0 },
      { tabela: "aso_setores", error: null, linhas: 0 },
    ], "o setor")).toThrow(/Nada foi removido/);
  });

  it("erro do banco vira erro, com o aviso de exclusão parcial", () => {
    expect(() => conferirExclusao([
      { tabela: "sst_funcoes", error: null, linhas: 1 },
      { tabela: "aso_funcoes", error: { message: "violates foreign key" }, linhas: 0 },
    ], "a função")).toThrow(/violates foreign key.*parte do cadastro já tinha sido removida/);
  });

  it("erro na primeira etapa: sem aviso de parcial", () => {
    let msg = "";
    try {
      conferirExclusao([{ tabela: "sst_setores", error: { message: "permission denied" }, linhas: 0 }], "o setor");
    } catch (e) { msg = (e as Error).message; }
    expect(msg).toMatch(/Não foi possível remover o setor: permission denied/);
    expect(msg).not.toMatch(/parte do cadastro/);
  });
});
