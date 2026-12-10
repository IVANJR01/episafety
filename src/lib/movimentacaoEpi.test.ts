import { describe, expect, it } from "vitest";
import {
  argumentosDoRegistro, efeitoNoEstoque, episEmPosse, hojeLocal, impedimentoDoPasso, mensagemDoErro,
  primeiroPassoPendente, rotulosDosCampos, type Rascunho,
} from "./movimentacaoEpi";

const HOJE = "2026-12-10";
const anterior = { id: "ent-1", epi_id: "epi-velho", quantidade: 2, data: "2026-11-01", tipo: "entrega", status: "ativo", funcionario_id: "f1" };
const epiNovo = { id: "epi-novo", nome: "Capacete", ca: "123", validade: "2030-01-01", estoque: 5 };

const base = (p: Partial<Rascunho> = {}): Rascunho => ({
  funcionarioId: "f1", tipo: "entrega", epi: epiNovo, anterior: null, quantidade: "1", data: HOJE, motivo: "", ...p,
});

describe("campos de cada modalidade", () => {
  it("Entrega não tem motivo (fica só com o essencial)", () => {
    expect(rotulosDosCampos("entrega")).toEqual({ data: "Data da entrega", motivo: null });
  });
  it("Substituição, Perda e Dano pedem motivo com o nome certo", () => {
    expect(rotulosDosCampos("substituicao").motivo).toBe("Motivo da substituição");
    expect(rotulosDosCampos("perda").motivo).toBe("Motivo da perda");
    expect(rotulosDosCampos("dano").motivo).toBe("Descrição do dano");
    expect(rotulosDosCampos("perda").data).toBe("Data da ocorrência");
  });
});

describe("o que impede de avançar", () => {
  it("sem trabalhador / sem tipo", () => {
    expect(impedimentoDoPasso("trabalhador", base({ funcionarioId: "" }), HOJE)).toMatch(/trabalhador/);
    expect(impedimentoDoPasso("tipo", base({ tipo: null }), HOJE)).toMatch(/tipo/);
  });

  it("entrega sem EPI não avança; com EPI avança", () => {
    expect(impedimentoDoPasso("epi", base({ epi: null }), HOJE)).toBe("Escolha o EPI.");
    expect(impedimentoDoPasso("epi", base(), HOJE)).toBeNull();
  });

  it("CA vencido barra entrega e substituição, mas não perda nem dano", () => {
    const vencido = { ...epiNovo, validade: "2020-01-01" };
    expect(impedimentoDoPasso("epi", base({ epi: vencido }), HOJE)).toMatch(/CA vencido/);
    expect(impedimentoDoPasso("epi", base({ tipo: "substituicao", anterior, epi: vencido }), HOJE)).toMatch(/CA vencido/);
    expect(impedimentoDoPasso("epi", base({ tipo: "perda", anterior, epi: null }), HOJE)).toBeNull();
  });

  it("substituição precisa do EPI anterior E do novo", () => {
    expect(impedimentoDoPasso("epi", base({ tipo: "substituicao", epi: null }), HOJE)).toBe("Escolha o EPI anterior.");
    expect(impedimentoDoPasso("epi", base({ tipo: "substituicao", anterior, epi: null }), HOJE)).toBe("Escolha o novo EPI.");
    expect(impedimentoDoPasso("epi", base({ tipo: "substituicao", anterior }), HOJE)).toBeNull();
  });

  it("perda e dano precisam do EPI que o trabalhador tem", () => {
    expect(impedimentoDoPasso("epi", base({ tipo: "dano", epi: null }), HOJE)).toBe("Escolha o EPI.");
  });

  it("quantidade inteira e positiva", () => {
    for (const q of ["0", "-1", "1.5", "", "abc"]) {
      expect(impedimentoDoPasso("dados", base({ quantidade: q }), HOJE)).toMatch(/quantidade/i);
    }
  });

  it("não deixa entregar mais que o estoque (o banco confere de novo)", () => {
    expect(impedimentoDoPasso("dados", base({ quantidade: "6" }), HOJE)).toMatch(/Estoque insuficiente: há 5/);
    expect(impedimentoDoPasso("dados", base({ quantidade: "5" }), HOJE)).toBeNull();
  });

  it("perda não passa da quantidade que o trabalhador recebeu", () => {
    const r = base({ tipo: "perda", anterior, epi: null, quantidade: "3", motivo: "caiu" });
    expect(impedimentoDoPasso("dados", r, HOJE)).toMatch(/recebeu 2/);
  });

  it("data futura ou anterior à entrega do EPI é recusada", () => {
    expect(impedimentoDoPasso("dados", base({ data: "2026-12-11" }), HOJE)).toMatch(/futura/);
    const r = base({ tipo: "dano", anterior, epi: null, data: "2026-10-31", motivo: "rasgou" });
    expect(impedimentoDoPasso("dados", r, HOJE)).toMatch(/anterior à entrega/);
  });

  it("motivo obrigatório fora da entrega; espaço em branco não conta", () => {
    const r = base({ tipo: "perda", anterior, epi: null, motivo: "   " });
    expect(impedimentoDoPasso("dados", r, HOJE)).toBe("Preencha: Motivo da perda.");
    expect(impedimentoDoPasso("dados", { ...r, motivo: "extraviado" }, HOJE)).toBeNull();
    expect(impedimentoDoPasso("dados", base(), HOJE)).toBeNull();
  });

  it("primeiro passo pendente", () => {
    expect(primeiroPassoPendente(base({ funcionarioId: "" }), HOJE)).toBe("trabalhador");
    expect(primeiroPassoPendente(base({ tipo: "perda", anterior, epi: null }), HOJE)).toBe("dados");
    expect(primeiroPassoPendente(base(), HOJE)).toBeNull();
  });
});

describe("o que o trabalhador tem em mãos", () => {
  it("só entrega/substituição ativas daquele trabalhador", () => {
    const lista = [
      anterior,
      { ...anterior, id: "2", tipo: "substituicao" },
      { ...anterior, id: "3", status: "substituido" },
      { ...anterior, id: "4", tipo: "perda", status: "perdido" },
      { ...anterior, id: "5", tipo: "devolucao", status: "devolvido" },
      { ...anterior, id: "6", funcionario_id: "outro" },
    ];
    expect(episEmPosse(lista, "f1").map((e) => e.id)).toEqual(["ent-1", "2"]);
  });
});

describe("argumentos para o banco", () => {
  const comum = { chave: "k1", empresaId: "emp", assinatura: "data:image/jpeg;base64,x", nomeAssinatura: "Fulano" };

  it("entrega: EPI novo, sem entrega anterior, sem motivo", () => {
    const a = argumentosDoRegistro({ ...comum, rascunho: base({ motivo: "não vai" , quantidade: "2" }) });
    expect(a).toMatchObject({ _tipo: "entrega", _epi_id: "epi-novo", _entrega_origem_id: null, _motivo: null, _quantidade: 2, _unidade_origem_id: "emp", _chave: "k1" });
  });

  it("substituição: novo EPI e vínculo com a anterior", () => {
    const a = argumentosDoRegistro({ ...comum, rascunho: base({ tipo: "substituicao", anterior, motivo: " desgaste " }) });
    expect(a).toMatchObject({ _epi_id: "epi-novo", _entrega_origem_id: "ent-1", _motivo: "desgaste" });
  });

  it("perda e dano: o EPI é o da entrega anterior, nunca outro", () => {
    const a = argumentosDoRegistro({ ...comum, rascunho: base({ tipo: "dano", anterior, epi: epiNovo, motivo: "rasgou" }) });
    expect(a).toMatchObject({ _tipo: "dano", _epi_id: "epi-velho", _entrega_origem_id: "ent-1" });
  });
});

describe("textos", () => {
  it("efeito no estoque de cada tipo", () => {
    expect(efeitoNoEstoque("entrega")).toMatch(/Sai do estoque/);
    expect(efeitoNoEstoque("perda")).toMatch(/Nada volta/);
    expect(efeitoNoEstoque("dano")).toMatch(/não volta ao estoque/);
  });
  it("função ainda não instalada vira frase clara", () => {
    expect(mensagemDoErro({ code: "PGRST202", message: "Could not find the function public.registrar_movimentacao_epi" })).toMatch(/ainda não foi instalada/);
    expect(mensagemDoErro({ message: "Estoque insuficiente: há 0 unidade(s) disponível(is)." })).toMatch(/Estoque insuficiente/);
  });
  it("hoje no calendário local", () => {
    expect(hojeLocal(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
