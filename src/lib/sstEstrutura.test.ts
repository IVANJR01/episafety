import { describe, it, expect } from "vitest";
import {
  criterioAgrupamentoSugerido, criterioDoGrupo, ehCriterioEscritoPeloSistema, setoresDoGrupo, nomeDoGrupo,
  ordenarPorCodigoGes, nomesUnicos, proximoCodigoGes, setorDoGesPelaEstrutura,
  chaveDoSetor, contarColaboradoresPorSetor,
} from "./sstEstrutura";

/**
 * O campo "Descrição curta da exposição" saiu do cadastro do grupo de
 * exposição. Ele pedia à mão uma frase que o sistema já sabia montar — setor e
 * funções estavam logo abaixo, no mesmo formulário — e o texto digitado virava
 * uma cópia que envelhecia: mover uma função de um grupo para outro não mexia
 * na frase guardada, e era ela que ia para o PGR.
 *
 * O risco de tirar o campo é o oposto: o PDF do PGR imprime
 * "não declarado — pendente de justificativa técnica" quando o critério falta.
 * Por isso o texto passou a ser montado na hora de usar.
 */

describe("criterioDoGrupo", () => {
  const funcoes = [{ nome: "Analista de PCP" }, { nome: "Cronometrista" }];

  it("monta o texto do cadastro quando não há nada guardado", () => {
    expect(criterioDoGrupo({ setorNome: "PCP", funcoes })).toBe(
      "Trabalhadores do setor PCP nas funções Analista de PCP e Cronometrista, " +
      "sujeitos às mesmas condições de exposição.",
    );
  });

  it("REGENERA o texto que o próprio sistema tinha escrito — é o que impede o PGR de sair velho", () => {
    // Cenário real: o grupo tinha só o Analista; o Cronometrista foi movido
    // para cá depois. O texto guardado continuava falando do grupo antigo.
    const guardado = "Trabalhadores do setor PCP nas funções Analista de PCP, sujeitos às mesmas condições de exposição.";
    expect(criterioDoGrupo({ armazenado: guardado, setorNome: "PCP", funcoes }))
      .toContain("Cronometrista");
  });

  it("regenera também o texto que a tela de Setores grava ao criar o grupo", () => {
    const guardado = "Agrupamento por setor: todos os trabalhadores de PCP atuam no mesmo ambiente e estão sujeitos às mesmas condições de exposição.";
    expect(criterioDoGrupo({ armazenado: guardado, setorNome: "PCP", funcoes }))
      .toContain("nas funções Analista de PCP e Cronometrista");
  });

  it("PRESERVA o que uma pessoa escreveu — tirar o campo não pode apagar texto humano", () => {
    // Este é o teste que impede a limpeza de virar perda de trabalho alheio.
    const humano = "Exposição a ruído contínuo de 85 dB(A) por 6h/dia junto às máquinas de corte.";
    expect(criterioDoGrupo({ armazenado: humano, setorNome: "PCP", funcoes })).toBe(humano);
  });

  it("grupo sem setor mantém o texto humano em vez de esvaziar", () => {
    const humano = "Equipe de manutenção móvel, exposta às mesmas condições em todas as unidades.";
    expect(criterioDoGrupo({ armazenado: humano, funcoes })).toBe(humano);
  });

  it("sem setor e sem texto guardado, devolve vazio em vez de inventar", () => {
    expect(criterioDoGrupo({ funcoes })).toBe("");
    expect(criterioDoGrupo({})).toBe("");
  });

  it("setor sem função nenhuma ainda produz frase utilizável", () => {
    expect(criterioDoGrupo({ setorNome: "MARKETING", funcoes: [] }))
      .toBe("Trabalhadores do setor MARKETING, sujeitos às mesmas condições de exposição.");
  });

  it('"N.A" guardado conta como vazio, não como texto de gente', () => {
    expect(criterioDoGrupo({ armazenado: "N.A", setorNome: "PCP", funcoes }))
      .toContain("Trabalhadores do setor PCP");
  });
});

describe("ehCriterioEscritoPeloSistema", () => {
  it("reconhece os dois formatos que o sistema gera", () => {
    expect(ehCriterioEscritoPeloSistema(criterioAgrupamentoSugerido("PCP", [{ nome: "X" }]))).toBe(true);
    expect(ehCriterioEscritoPeloSistema("Agrupamento por setor: todos os trabalhadores de X...")).toBe(true);
  });

  it("texto de gente não é confundido com texto de máquina", () => {
    expect(ehCriterioEscritoPeloSistema("Exposição a ruído contínuo junto às máquinas.")).toBe(false);
    expect(ehCriterioEscritoPeloSistema("")).toBe(false);
    expect(ehCriterioEscritoPeloSistema(null)).toBe(false);
  });
});

describe("criterioAgrupamentoSugerido: função repetida", () => {
  it("não lista a mesma função duas vezes — no PGR isso é erro visível", () => {
    // A base real tem funções duplicadas no cadastro; o grupo 01 tem
    // "Ajudante de Confecção" duas vezes ligado ao mesmo grupo.
    const texto = criterioAgrupamentoSugerido("PCP", [
      { nome: "Ajudante de Confecção" },
      { nome: "Ajudante de Confecção" },
      { nome: "Analista de PCP" },
    ]);
    expect(texto).toBe(
      "Trabalhadores do setor PCP nas funções Ajudante de Confecção e Analista de PCP, " +
      "sujeitos às mesmas condições de exposição.",
    );
  });
});

/**
 * "O GES é Grupo de Exposição Similar; quem são o grupo são as funções."
 *
 * Por isso o setor deixou de ser apontado à parte, numa aba própria: cada
 * função já pertence a um setor, e é de lá que ele sai. Havia dois lugares
 * guardando a mesma coisa — e eles podiam discordar.
 *
 * A armadilha: 10 dos 13 grupos desta base não têm nenhuma função ainda
 * (nasceram junto com o setor). Derivar sem reserva tiraria o setor de todos
 * eles de uma vez, e o PGR sairia com "não declarado" em cada um.
 */
describe("setoresDoGrupo", () => {
  it("tira o setor de quem está no grupo", () => {
    expect(setoresDoGrupo([
      { setorNome: "PCP" }, { setorNome: "PCP" }, { setorNome: "PCP" },
    ])).toEqual(["PCP"]);
  });

  it("grupo que atravessa setores devolve todos — é o motivo do GES existir", () => {
    expect(setoresDoGrupo([{ setorNome: "PCP" }, { setorNome: "COMERCIAL" }]))
      .toEqual(["PCP", "COMERCIAL"]);
  });

  it("grupo AINDA SEM função cai no vínculo antigo — sem isso, 10 grupos perdiam o setor", () => {
    expect(setoresDoGrupo([], "LOJA")).toEqual(["LOJA"]);
    expect(setoresDoGrupo(undefined, "COZINHA")).toEqual(["COZINHA"]);
  });

  it("tendo função, a função manda — o vínculo antigo não sobrepõe", () => {
    // Se a função foi movida de setor, quem vale é o setor de hoje.
    expect(setoresDoGrupo([{ setorNome: "COSTURA" }], "LOJA")).toEqual(["COSTURA"]);
  });

  it("sem função e sem reserva, devolve vazio em vez de inventar", () => {
    expect(setoresDoGrupo([], null)).toEqual([]);
    expect(setoresDoGrupo()).toEqual([]);
  });

  it("função sem setor não vira setor em branco", () => {
    expect(setoresDoGrupo([{ setorNome: null }, { setorNome: "  " }], "LOJA")).toEqual(["LOJA"]);
  });
});

describe("criterioAgrupamentoSugerido com vários setores", () => {
  it("diz 'dos setores' no plural, sem esconder nenhum", () => {
    expect(criterioAgrupamentoSugerido(["PCP", "COMERCIAL"], [{ nome: "Ajudante" }]))
      .toBe("Trabalhadores dos setores PCP e COMERCIAL nas funções Ajudante, " +
            "sujeitos às mesmas condições de exposição.");
  });

  it("um setor só continua no singular", () => {
    expect(criterioAgrupamentoSugerido(["PCP"], [{ nome: "Ajudante" }]))
      .toBe("Trabalhadores do setor PCP nas funções Ajudante, sujeitos às mesmas condições de exposição.");
  });

  it("o texto no plural continua sendo reconhecido como escrito pelo sistema", () => {
    // Senão ele nunca seria remontado e voltaria a envelhecer.
    const texto = criterioAgrupamentoSugerido(["PCP", "COMERCIAL"], [{ nome: "Ajudante" }]);
    expect(ehCriterioEscritoPeloSistema(texto)).toBe(true);
  });
});

/**
 * "Cada grupo já tem a numeração 01, 02, 03 — essa numeração de roxo. Não dá
 * para adicionar o nome automático?"
 *
 * Os grupos se chamavam pelo próprio código, e o cartão já mostra esse código
 * num crachá ao lado: o nome repetia o crachá e não dizia de quem era o grupo.
 */
describe("nomeDoGrupo", () => {
  it("nome igual ao código vira o nome do setor", () => {
    expect(nomeDoGrupo({ armazenado: "01", codigo: "01", setores: ["COSTURA"] })).toBe("COSTURA");
  });

  it("nome vazio também", () => {
    expect(nomeDoGrupo({ armazenado: "", codigo: "07", setores: ["COSTURA"] })).toBe("COSTURA");
    expect(nomeDoGrupo({ codigo: "07", setores: ["COSTURA"] })).toBe("COSTURA");
  });

  it("dois grupos do mesmo setor têm o mesmo nome e crachás diferentes", () => {
    // É como se fala deles: "COSTURA 01" e "COSTURA 02".
    expect(nomeDoGrupo({ armazenado: "01", codigo: "01", setores: ["COSTURA"] })).toBe("COSTURA");
    expect(nomeDoGrupo({ armazenado: "02", codigo: "02", setores: ["COSTURA"] })).toBe("COSTURA");
  });

  it("grupo que atravessa setores junta os dois nomes", () => {
    expect(nomeDoGrupo({ armazenado: "04", codigo: "04", setores: ["LOJA", "ESCRITÓRIO"] }))
      .toBe("LOJA e ESCRITÓRIO");
  });

  it("PRESERVA nome escrito por gente — é o caso do grupo com nome próprio", () => {
    // Este é o teste que impede a automação de apagar trabalho de alguém.
    expect(nomeDoGrupo({
      armazenado: "Equipe de manutenção móvel", codigo: "05", setores: ["PCP"],
    })).toBe("Equipe de manutenção móvel");
  });

  it("sem setor, mantém o código em vez de ficar sem nome", () => {
    expect(nomeDoGrupo({ armazenado: "09", codigo: "09", setores: [] })).toBe("09");
    expect(nomeDoGrupo({ armazenado: "", codigo: "09" })).toBe("09");
  });

  it('"1" e "01" são o mesmo código escrito de dois jeitos', () => {
    // O código é gravado com zero à esquerda; nomes antigos nem sempre.
    expect(nomeDoGrupo({ armazenado: "1", codigo: "01", setores: ["PCP"] })).toBe("PCP");
  });
});

/**
 * "Organize por GES: 1, 2, 3, 4 — porque assim a gente sabe a organização que
 * está primeiro, até no inventário de risco."
 *
 * A lista vinha por nome. Além de não dizer nada sobre a organização do
 * trabalho, um espaço à toa no começo do cadastro jogava o setor para o topo
 * sem explicação — é o caso do "␣SEPARAÇÃO" desta base, que aparecia em
 * primeiro com o GES 09.
 */
describe("ordenarPorCodigoGes", () => {
  const setor = (id: string, nome: string) => ({ id, nome });
  const comCodigos = (mapa: Record<string, string>) => (id: string) => mapa[id];

  it("ordena pelo número do GES, não pelo nome", () => {
    const lista = [setor("a", "SEPARAÇÃO"), setor("b", "PCP"), setor("c", "ESCRITÓRIO")];
    const r = ordenarPorCodigoGes(lista, comCodigos({ a: "09", b: "01", c: "02" }));
    expect(r.map((s) => s.nome)).toEqual(["PCP", "ESCRITÓRIO", "SEPARAÇÃO"]);
  });

  it("09 vem antes de 10 — comparação numérica, não de texto", () => {
    // Com três dígitos a comparação como texto colocaria "100" antes de "99".
    const lista = [setor("a", "Cem"), setor("b", "Noventa e nove")];
    const r = ordenarPorCodigoGes(lista, comCodigos({ a: "100", b: "99" }));
    expect(r.map((s) => s.nome)).toEqual(["Noventa e nove", "Cem"]);
  });

  it("espaço no começo do nome não decide mais a ordem — era o defeito visível", () => {
    const lista = [setor("a", " SEPARAÇÃO"), setor("b", "ALMOXARIFADO")];
    const r = ordenarPorCodigoGes(lista, comCodigos({ a: "09", b: "11" }));
    expect(r.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("setor sem GES vai para o FIM — é onde ele precisa ser visto", () => {
    const lista = [setor("a", "Sem grupo"), setor("b", "PCP")];
    const r = ordenarPorCodigoGes(lista, comCodigos({ b: "01" }));
    expect(r.map((s) => s.nome)).toEqual(["PCP", "Sem grupo"]);
  });

  it("entre os sem GES, ordena por nome", () => {
    const lista = [setor("a", "ZELADORIA"), setor("b", "ALMOXARIFADO")];
    const r = ordenarPorCodigoGes(lista, () => null);
    expect(r.map((s) => s.nome)).toEqual(["ALMOXARIFADO", "ZELADORIA"]);
  });

  it("grupo com nome próprio entra depois dos numerados, não junto dos sem GES", () => {
    const lista = [setor("a", "Manutenção"), setor("b", "PCP"), setor("c", "Sem grupo")];
    const r = ordenarPorCodigoGes(lista, comCodigos({ a: "Móvel", b: "01" }));
    expect(r.map((s) => s.nome)).toEqual(["PCP", "Manutenção", "Sem grupo"]);
  });

  it("não altera a lista recebida", () => {
    const lista = [setor("a", "B"), setor("b", "A")];
    ordenarPorCodigoGes(lista, comCodigos({ a: "02", b: "01" }));
    expect(lista[0].id).toBe("a");
  });
});

/**
 * "No inventário de risco, veja se tem funções duplicadas."
 *
 * Tinha: o GES 01 da base traz "Ajudante de Confecção" e "Analista de PCP"
 * duas vezes cada, porque o cadastro tem a mesma função criada mais de uma
 * vez e o vínculo com o grupo repete cada cópia. Isso saía na coluna Função do
 * inventário e no quadro de EPIs — inclusive no PDF do PGR.
 */
describe("nomesUnicos", () => {
  it("tira o nome repetido, mantendo a ordem", () => {
    expect(nomesUnicos([
      "Analista de PCP", "Assistente Administrativo", "Ajudante de Confecção",
      "Ajudante de Confecção", "Analista de PCP",
    ])).toEqual(["Analista de PCP", "Assistente Administrativo", "Ajudante de Confecção"]);
  });

  it("junta a mesma função grafada de dois jeitos", () => {
    expect(nomesUnicos(["Ajudante de Confecção", "ajudante de confeccao"]))
      .toEqual(["Ajudante de Confecção"]);
  });

  it("guarda a PRIMEIRA grafia — o sistema não sabe qual está certa", () => {
    expect(nomesUnicos(["ajudante de confeccao", "Ajudante de Confecção"]))
      .toEqual(["ajudante de confeccao"]);
  });

  it("NÃO junta funções diferentes que começam igual", () => {
    // "Ajudante" e "Ajudante de Confecção" podem ser mesmo duas funções.
    expect(nomesUnicos(["Ajudante", "Ajudante de Confecção"]))
      .toEqual(["Ajudante", "Ajudante de Confecção"]);
  });

  it("singular e plural continuam separados", () => {
    expect(nomesUnicos(["Ajudante de Confecção", "Ajudantes de confecção"]).length).toBe(2);
  });

  it("espaço a mais no meio ou nas pontas não cria duplicata", () => {
    expect(nomesUnicos(["  Analista de PCP ", "Analista  de  PCP"]))
      .toEqual(["Analista de PCP"]);
  });

  it("vazio, nulo e indefinido somem em vez de virar linha em branco", () => {
    expect(nomesUnicos(["Gerente", "", null, undefined, "   "])).toEqual(["Gerente"]);
    expect(nomesUnicos()).toEqual([]);
  });
});

describe("proximoCodigoGes", () => {
  it("segue a maior numeração, nos dois formatos gravados", () => {
    expect(proximoCodigoGes(["01", "GES-03", "GES-02"])).toBe("GES-04");
  });
  it("começa em GES-01 quando não há grupo", () => {
    expect(proximoCodigoGes([])).toBe("GES-01");
    expect(proximoCodigoGes([null, "", "Manutenção"])).toBe("GES-01");
  });
});

describe("ordenarPorCodigoGes com prefixo", () => {
  it("ordena GES-03, 01 e GES-02 pelo número", () => {
    const itens = [
      { id: "a", nome: "Zeta", codigo: "GES-03" },
      { id: "b", nome: "Beta", codigo: "01" },
      { id: "c", nome: "Alfa", codigo: "GES-02" },
    ];
    const ordem = ordenarPorCodigoGes(itens, (id) => itens.find((i) => i.id === id)?.codigo);
    expect(ordem.map((i) => i.codigo)).toEqual(["01", "GES-02", "GES-03"]);
  });
});

describe("setorDoGesPelaEstrutura", () => {
  /** Dados fictícios. */
  const estrutura = {
    setores: [{ id: "s-lim", nome: "LIMPEZA" }, { id: "s-cos", nome: "COSTURA" }],
    funcoes: [{ id: "f-aux", setor_id: "s-lim" }, { id: "f-sem", setor_id: null }],
    gheFuncoes: [{ ghe_id: "g3", funcao_id: "f-aux" }, { ghe_id: "g9", funcao_id: "f-sem" }],
    gheSetores: [{ ghe_id: "g3", setor_id: "s-cos" }, { ghe_id: "g5", setor_id: "s-cos" }],
  };

  it("o setor vem da função do GES, mesmo que o vínculo antigo aponte outro", () => {
    expect(setorDoGesPelaEstrutura("g3", estrutura)).toBe("LIMPEZA");
  });

  it("GES sem função usa o vínculo com o setor", () => {
    expect(setorDoGesPelaEstrutura("g5", estrutura)).toBe("COSTURA");
  });

  it("sem nada na estrutura, devolve vazio", () => {
    expect(setorDoGesPelaEstrutura("g9", estrutura)).toBe("");
    expect(setorDoGesPelaEstrutura("nenhum", estrutura)).toBe("");
    expect(setorDoGesPelaEstrutura("", estrutura)).toBe("");
  });
});

describe("contarColaboradoresPorSetor", () => {
  /** Dados fictícios. */
  const estrutura = {
    setores: [{ id: "s-lim", nome: "LIMPEZA" }, { id: "s-sg", nome: "SERVIÇOS GERAIS" }],
    funcoes: [{ id: "f-aux", setor_id: "s-lim" }],
    gheFuncoes: [{ ghe_id: "g3", funcao_id: "f-aux" }],
    gheSetores: [],
  };

  it("conta pelo setor do GES na estrutura, mesmo com texto antigo no cadastro", () => {
    const m = contarColaboradoresPorSetor([{ ghe_id: "g3", setor: "SERVIÇOS GERAIS" }], estrutura);
    expect(m.get(chaveDoSetor("LIMPEZA"))).toBe(1);
    expect(m.get(chaveDoSetor("SERVIÇOS GERAIS"))).toBeUndefined();
  });

  it("sem GES, conta pelo texto — e acento não atrapalha", () => {
    const m = contarColaboradoresPorSetor([
      { ghe_id: null, setor: "SERVIÇOS GERAIS" },
      { ghe_id: null, setor: "servicos  gerais" },
      { ghe_id: null, setor: "" },
    ], estrutura);
    expect(m.get(chaveDoSetor("Serviços Gerais"))).toBe(2);
    expect(m.size).toBe(1);
  });
});
