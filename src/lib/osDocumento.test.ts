import { describe, expect, it } from "vitest";
import {
  atividadesParaOs, textoCorrido, rotuloExposicao, dataBr, cnpjFormatado,
  agentesPorTipo, tituloParaOs, linhaLocalEData, DECLARACAO_CIENCIA,
  procedimentosEspecificos, obrigacoesDoTrabalhador, PROCEDIMENTOS_ESPECIFICOS_PADRAO, OBRIGACOES_DO_TRABALHADOR_PADRAO,
} from "./osDocumento";

/*
 * Dados fictícios. O caso real que motivou: OS do GES-02 COSTURA emitida
 * "Por GES" saiu sem a descrição da função, que estava cadastrada.
 */
const DESC_FUNCAO = "Auxilia nas atividades de costura e abastece as máquinas.";
const DESC_GES = "Setor de costura com máquinas industriais.";

describe("descrição das atividades na OS", () => {
  it("vem da função quando há função, em qualquer escopo", () => {
    expect(atividadesParaOs({ descricaoFuncao: DESC_FUNCAO, descricaoGes: DESC_GES }))
      .toEqual({ texto: DESC_FUNCAO, origem: "funcao" });
  });

  it("sem descrição da função, vem a do GES", () => {
    expect(atividadesParaOs({ descricaoFuncao: "  ", descricaoGes: DESC_GES }))
      .toEqual({ texto: DESC_GES, origem: "ges" });
  });

  it("sem nenhuma das duas, fica vazio (a tela avisa)", () => {
    expect(atividadesParaOs({})).toEqual({ texto: "", origem: "vazio" });
  });

  it("não apaga o que o técnico escreveu à mão", () => {
    const r = atividadesParaOs({ descricaoFuncao: DESC_FUNCAO, atual: "Texto do técnico" });
    expect(r).toEqual({ texto: "Texto do técnico", origem: "manual" });
  });

  it("troca o texto que a própria tela tinha preenchido (mudou a função)", () => {
    const r = atividadesParaOs({
      descricaoFuncao: "Executa operações de costura.",
      atual: DESC_FUNCAO, ultimaAutomatica: DESC_FUNCAO,
    });
    expect(r).toEqual({ texto: "Executa operações de costura.", origem: "funcao" });
  });

  it("arruma as quebras de linha da descrição cadastrada", () => {
    const r = atividadesParaOs({ descricaoFuncao: "Apoio às operações\nprodutivas." });
    expect(r.texto).toBe("Apoio às operações produtivas.");
  });
});

describe("texto corrido", () => {
  it("junta a quebra no meio da frase", () => {
    expect(textoCorrido("apoio às operações\nprodutivas, preparando")).toBe("apoio às operações produtivas, preparando");
  });

  it("mantém a quebra depois de ponto final e antes de item de lista", () => {
    expect(textoCorrido("Ajuste da cadeira.\nCuidados na máquina")).toBe("Ajuste da cadeira.\nCuidados na máquina");
    expect(textoCorrido("Medidas\n- pausas\n- rodízio")).toBe("Medidas\n- pausas\n- rodízio");
  });

  it("mantém parágrafo, tira espaço sobrando e linha em branco no fim", () => {
    expect(textoCorrido("  Um  \r\n\r\n\r\nDois \n\n")).toBe("Um\n\nDois");
  });

  it("vazio continua vazio", () => {
    expect(textoCorrido(null)).toBe("");
  });
});

describe("como os campos aparecem no PDF", () => {
  it("exposição na palavra do PGR, não o valor do banco", () => {
    expect(rotuloExposicao("continua")).toBe("Permanente");
    expect(rotuloExposicao("Ocasional")).toBe("Ocasional");
    expect(rotuloExposicao("nao_aplicavel")).toBe("Não se aplica");
    expect(rotuloExposicao("")).toBe("—");
    expect(rotuloExposicao("outra_coisa")).toBe("Outra coisa");
  });

  it("data sem o fuso puxar para o dia anterior", () => {
    expect(dataBr("2026-12-15")).toBe("15/12/2026");
    expect(dataBr("2026-12-15T00:00:00+00:00")).toBe("15/12/2026");
    expect(dataBr(null)).toBe("—");
  });

  it("CNPJ pontuado", () => {
    expect(cnpjFormatado("11222333000181")).toBe("11.222.333/0001-81");
    expect(cnpjFormatado("abc")).toBe("abc");
    expect(cnpjFormatado("")).toBe("—");
  });

  it("riscos: tipo de agente e os agentes juntos, na ordem físico → acidente", () => {
    const tipos = agentesPorTipo([
      { grupo: "acidente", descricao: "Perfuração", fonte: "Agulha da máquina", exposicao: "continua", lesoes: "Ferimento no dedo" },
      { grupo: "ergonomico", descricao: "Psicossociais" },
      { grupo: "ergonomico", descricao: "Postura\ninadequada", fonte: null, exposicao: "continua" },
      { grupo: "fisico", descricao: "Ruído", fonte: "Máquinas", exposicao: "intermitente", lesoes: "PAIR" },
      { grupo: "fisico", descricao: "  " },
      { grupo: "ergonomico", descricao: "psicossociais" },
    ]);
    expect(tipos).toEqual([
      { tipo: "Físico", agentes: ["Ruído"] },
      { tipo: "Ergonômico", agentes: ["Psicossociais", "Postura inadequada"] },
      { tipo: "Acidente", agentes: ["Perfuração"] },
    ]);
  });

  it("risco sem grupo vai para Outro, no fim", () => {
    expect(agentesPorTipo([{ grupo: null, descricao: "Agente fictício" }, { grupo: "quimico", descricao: "Poeira" }]))
      .toEqual([{ tipo: "Químico", agentes: ["Poeira"] }, { tipo: "Outro", agentes: ["Agente fictício"] }]);
  });
});

describe("título da OS", () => {
  it("acompanha o GES quando foi o sistema que escreveu", () => {
    expect(tituloParaOs("GES-02 — COSTURA", "")).toBe("Ordem de Serviço — GES-02 — COSTURA");
    expect(tituloParaOs("GES-02 — COSTURA", "Ordem de Serviço — GES-01 — ADMINISTRATIVO"))
      .toBe("Ordem de Serviço — GES-02 — COSTURA");
  });

  it("não apaga o título escrito pelo técnico", () => {
    expect(tituloParaOs("GES-02 — COSTURA", "OS das costureiras")).toBe("OS das costureiras");
  });
});

describe("ciência do trabalhador", () => {
  it("a declaração diz o que foi recebido e cita a base legal", () => {
    expect(DECLARACAO_CIENCIA).toMatch(/recebi, li e compreendi/);
    expect(DECLARACAO_CIENCIA).toMatch(/riscos/);
    expect(DECLARACAO_CIENCIA).toMatch(/EPIs/);
    expect(DECLARACAO_CIENCIA).toMatch(/art\. 158/);
  });

  it("local vem do cadastro da empresa; a data fica para o trabalhador", () => {
    expect(linhaLocalEData("Cidade Exemplo", "ce")).toBe("Cidade Exemplo/CE, ____/____/________");
    expect(linhaLocalEData(null, null)).toBe("________________________, ____/____/________");
  });
});

describe("textos-padrão genéricos", () => {
  const PROIBICOES_ANTIGO = "É proibido executar a atividade sem os EPIs indicados, sem treinamento, sob efeito de álcool ou substâncias entorpecentes, ou fora dos procedimentos operacionais estabelecidos.";
  const RESPONSABILIDADES_ANTIGO = "Cumprir integralmente as medidas de segurança; usar corretamente os EPIs fornecidos; comunicar imediatamente ao superior qualquer condição insegura; não realizar atividade para a qual não tenha sido treinado.";

  it("vazio ou o texto antigo viram o texto-padrão novo", () => {
    expect(procedimentosEspecificos("")).toBe(PROCEDIMENTOS_ESPECIFICOS_PADRAO);
    expect(procedimentosEspecificos(null)).toBe(PROCEDIMENTOS_ESPECIFICOS_PADRAO);
    expect(procedimentosEspecificos(PROIBICOES_ANTIGO)).toBe(PROCEDIMENTOS_ESPECIFICOS_PADRAO);
    expect(obrigacoesDoTrabalhador(RESPONSABILIDADES_ANTIGO)).toBe(OBRIGACOES_DO_TRABALHADOR_PADRAO);
  });

  it("texto escrito à mão fica como está", () => {
    expect(procedimentosEspecificos("Meu texto")).toBe("Meu texto");
    expect(obrigacoesDoTrabalhador("Meu texto")).toBe("Meu texto");
  });

  it("o tom é 'deve', não 'é proibido', e não há termo de obra", () => {
    const todos = `${PROCEDIMENTOS_ESPECIFICOS_PADRAO}\n${OBRIGACOES_DO_TRABALHADOR_PADRAO}`;
    expect(todos).not.toMatch(/proibid/i);
    expect(todos).not.toMatch(/canteiro|subesta|\bobra\b/i);
    expect(PROCEDIMENTOS_ESPECIFICOS_PADRAO).toMatch(/\bdeve/);
  });
});
