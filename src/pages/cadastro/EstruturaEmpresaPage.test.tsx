import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import EstruturaEmpresaPage, { modoDaEstrutura } from "./EstruturaEmpresaPage";

/**
 * O que esta tela precisa garantir:
 *  - abre no modo simples, com números, ações e pendências à vista;
 *  - a tela antiga continua inteira no modo avançado, e os links antigos
 *    (?aba=ges) continuam caindo nela;
 *  - nunca diz "salvo" quando o banco recusou;
 *  - nunca põe função em GES sem a pessoa escolher.
 *
 * Dados fictícios.
 */

// O jsdom não tem ResizeObserver; a caixa de marcar do Radix usa dentro de <form>.
if (!(globalThis as any).ResizeObserver) {
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}

const nucleo: any = {};
function resetarNucleo() {
  Object.assign(nucleo, {
    isLoading: false,
    erroCarregamento: null,
    recarregar: vi.fn(),
    estabelecimentos: [{ id: "e1", nome: "Matriz Fictícia", tipo: "proprio" }],
    setores: [
      { id: "s-cos", nome: "COSTURA", ambiente_id: "a-cos" },
      { id: "s-sep", nome: "SEPARAÇÃO" },
    ],
    funcoes: [
      { id: "f-cost", nome: "COSTUREIRA", setor_id: "s-cos", descricao_atividades: "Opera máquina." },
      { id: "f-oper", nome: "OPERADOR DE MÁQUINA", setor_id: "s-cos", descricao_atividades: "" },
    ],
    gesList: [{ id: "g5", codigo: "GES-05", nome: "COSTURA", trabalhadores_informados: null }],
    gheSetores: [{ ghe_id: "g5", setor_id: "s-cos" }],
    gheFuncoes: [{ ghe_id: "g5", funcao_id: "f-cost" }],
    activeFuncionarios: [
      { id: "c1", nome: "Pessoa Fictícia A", cargo: "Costureira", setor: "Costura", ghe_id: null },
      { id: "c2", nome: "Pessoa Fictícia B", cargo: "Costureira", setor: "Costura", ghe_id: "g5" },
    ],
    salvarAmbienteNoBanco: vi.fn(async (a: any) => ({ id: a.id ?? "a-novo" })),
    salvarSetorNoBanco: vi.fn(async (s: any) => ({ id: s.id ?? "s-novo" })),
    salvarFuncaoNoBanco: vi.fn(async (f: any) => ({ id: f.id ?? "f-novo" })),
    salvarGesNoBanco: vi.fn(async (g: any) => ({ id: g.id ?? "g-novo" })),
    vincularGesSetor: vi.fn(async () => undefined),
    definirFuncoesDoGes: vi.fn(async () => undefined),
  });
}

vi.mock("@/hooks/useNucleoMestreSst", () => ({ useNucleoMestreSst: () => nucleo }));
vi.mock("@/components/documentacao/EstruturaOcupacionalTab", () => ({
  EstruturaOcupacionalTab: () => <div data-testid="tela-antiga">tela antiga (4 abas)</div>,
}));

const abrir = (url = "/cadastro/estrutura") => render(
  <MemoryRouter initialEntries={[url]}><EstruturaEmpresaPage /></MemoryRouter>,
);

beforeEach(() => { cleanup(); resetarNucleo(); });

describe("modo da tela", () => {
  it("simples por padrão; avançado quando pedido ou quando o link aponta uma aba antiga", () => {
    expect(modoDaEstrutura(new URLSearchParams(""))).toBe("simples");
    expect(modoDaEstrutura(new URLSearchParams("modo=avancado"))).toBe("avancado");
    expect(modoDaEstrutura(new URLSearchParams("aba=ges"))).toBe("avancado");
    expect(modoDaEstrutura(new URLSearchParams("subaba=setores"))).toBe("avancado");
  });

  it("abre no modo simples com indicadores, ações e pendências", () => {
    abrir();
    expect(screen.getByRole("heading", { name: "Estrutura da Empresa" })).toBeInTheDocument();
    expect(screen.queryByTestId("tela-antiga")).toBeNull();
    const ind = screen.getByRole("list", { name: "Indicadores da estrutura" });
    expect(within(ind).getByText("Setores").parentElement!.parentElement).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: /Montar estrutura/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Importar planilha/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Consultar estrutura completa/ })).toBeInTheDocument();
    const pend = screen.getByRole("complementary", { name: "Pendências" });
    expect(within(pend).getByText("Funções sem GES")).toBeInTheDocument();
    expect(within(pend).getByText("Setores sem função")).toBeInTheDocument();
  });

  it("o modo avançado mostra a tela antiga, e dá para voltar", () => {
    abrir();
    fireEvent.click(screen.getByRole("radio", { name: "Modo avançado" }));
    expect(screen.getByTestId("tela-antiga")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Modo simples" }));
    expect(screen.queryByTestId("tela-antiga")).toBeNull();
  });

  it("link antigo (?aba=ges) continua abrindo a tela antiga", () => {
    abrir("/cadastro/estrutura?aba=ges");
    expect(screen.getByTestId("tela-antiga")).toBeInTheDocument();
  });

  it("colaboradores do setor aparecem como estimativa pelo texto", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Abrir tudo/ }));
    const setor = screen.getByRole("region", { name: "Setor COSTURA" });
    expect(within(setor).getAllByText(/pelo setor escrito/).length).toBeGreaterThan(0);
    expect(within(setor).getAllByText(/≈ 2/).length).toBeGreaterThan(0);
    expect(within(setor).getAllByText(/não informado/).length).toBeGreaterThan(0);
  });
});

describe("painel lateral", () => {
  const abrirFuncao = () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Abrir tudo/ }));
    fireEvent.click(screen.getByRole("button", { name: "OPERADOR DE MÁQUINA" }));
  };

  it("banco recusou: mostra o erro e nunca 'salva'", async () => {
    nucleo.salvarFuncaoNoBanco = vi.fn(async () => { throw new Error("permission denied for table sst_funcoes"); });
    abrirFuncao();
    fireEvent.change(screen.getByLabelText("Descrição das atividades"), { target: { value: "Opera a máquina." } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("Não foi salva");
    expect(screen.queryByText("Função salva.")).toBeNull();
  });

  it("salvar sem mudar o GES não mexe em GES nenhum", async () => {
    abrirFuncao();
    fireEvent.change(screen.getByLabelText("Descrição das atividades"), { target: { value: "Opera a máquina." } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByText("Função salva.");
    expect(nucleo.salvarFuncaoNoBanco).toHaveBeenCalledWith(expect.objectContaining({
      id: "f-oper", descricao_atividades: "Opera a máquina.", setor_id: "s-cos",
    }));
    expect(nucleo.definirFuncoesDoGes).not.toHaveBeenCalled();
  });

  it("sugere o GES do setor, mas só como sugestão — nada é escolhido sozinho", async () => {
    abrirFuncao();
    expect(screen.getAllByText("Sugestão").length).toBeGreaterThan(0);
    expect(screen.getByRole("combobox", { name: "Grupo de exposição" })).toHaveTextContent("Sem GES (decidir depois)");
    fireEvent.click(screen.getByRole("button", { name: "Escolher" }));
    expect(screen.getByRole("combobox", { name: "Grupo de exposição" })).toHaveTextContent("GES-05");
    expect(nucleo.definirFuncoesDoGes).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByText("Função salva.");
    expect(nucleo.definirFuncoesDoGes).toHaveBeenCalledWith(expect.objectContaining({
      ges_id: "g5", funcao_ids: ["f-cost", "f-oper"],
    }));
  });

  it("GES salvo mas funções recusadas: diz que foi parcial", async () => {
    nucleo.definirFuncoesDoGes = vi.fn(async () => { throw new Error("falha de rede"); });
    abrirFuncao();
    fireEvent.click(screen.getByRole("button", { name: "Escolher" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("A função foi salva, mas o GES não foi alterado");
  });
});

describe("cadastro guiado", () => {
  it("cadastra setor e várias funções sem associar GES quando a pessoa não escolhe", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Montar estrutura/ }));
    fireEvent.change(await screen.findByLabelText("Nome do setor"), { target: { value: "ESTAMPARIA" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    fireEvent.change(screen.getByLabelText("Nome da função 1"), { target: { value: "Estampador" } });
    fireEvent.click(screen.getByRole("button", { name: /Adicionar outra função/ }));
    fireEvent.change(screen.getByLabelText("Nome da função 2"), { target: { value: "Auxiliar de estamparia" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    expect(screen.getByText(/2 função\(ões\) sem GES/)).toBeInTheDocument();
    expect(nucleo.salvarSetorNoBanco).not.toHaveBeenCalled(); // nada antes da revisão
    // Função sem GES é pendência técnica: gravar exige confirmação explícita.
    const tecnicas = screen.getByRole("region", { name: /Técnicas/ });
    expect(tecnicas).toHaveTextContent("Estampador, Auxiliar de estamparia");
    expect(screen.getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Revisei os pontos técnicos/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));

    await screen.findByText("Tudo gravado no banco.");
    expect(screen.getByRole("note")).toHaveTextContent("Ficaram sem GES: Estampador, Auxiliar de estamparia");
    expect(nucleo.salvarSetorNoBanco).toHaveBeenCalledWith(expect.objectContaining({ nome: "ESTAMPARIA" }));
    expect(nucleo.salvarFuncaoNoBanco).toHaveBeenCalledTimes(2);
    expect(nucleo.definirFuncoesDoGes).not.toHaveBeenCalled();
    expect(nucleo.salvarGesNoBanco).not.toHaveBeenCalled();
  });

  it("se o banco recusar no meio, mostra o que gravou e o que não", async () => {
    nucleo.salvarFuncaoNoBanco = vi.fn(async () => { throw new Error("recusado pelo banco"); });
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Montar estrutura/ }));
    fireEvent.change(await screen.findByLabelText("Nome do setor"), { target: { value: "ESTAMPARIA" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.change(screen.getByLabelText("Nome da função 1"), { target: { value: "Estampador" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Revisei os pontos técnicos/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));

    await waitFor(() => expect(screen.getByText(/A gravação parou num erro/)).toBeInTheDocument());
    expect(screen.queryByText("Tudo gravado no banco.")).toBeNull();
    expect(screen.getByText("recusado pelo banco")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });
});

describe("importar planilha", () => {
  it("aparece como 'Em breve', desativada, e não abre nada", () => {
    abrir();
    const botao = screen.getByRole("button", { name: /Importar planilha/ });
    expect(botao).toBeDisabled();
    expect(botao).toHaveTextContent("Em breve");
    fireEvent.click(botao);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByTestId("tela-antiga")).toBeNull();
  });
});

describe("refinamento — GES nunca associado sozinho", () => {
  it("no cadastro guiado, setor com GES sugere mas deixa a função em 'Decidir depois'", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Abrir setor COSTURA/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar setor COSTURA" }));
    fireEvent.click(await screen.findByRole("button", { name: /Adicionar funções/ }));
    fireEvent.change(await screen.findByLabelText("Nome da função 1"), { target: { value: "Overloquista" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    expect(screen.getByRole("combobox", { name: "GES de Overloquista" })).toHaveTextContent("Decidir depois (sem GES)");
    expect(screen.getAllByText(/GES-05 · COSTURA/).length).toBeGreaterThan(0); // a sugestão aparece…
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Revisei os pontos técnicos/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    await screen.findByText("Tudo gravado no banco.");
    expect(nucleo.definirFuncoesDoGes).not.toHaveBeenCalled(); // …mas nada foi associado
  });

  it("no painel, função em dois GES fica como está se a pessoa não mexer", async () => {
    nucleo.gesList = [...nucleo.gesList, { id: "g7", codigo: "GES-07", nome: "ACABAMENTO", trabalhadores_informados: 2 }];
    nucleo.gheFuncoes = [...nucleo.gheFuncoes, { ghe_id: "g7", funcao_id: "f-cost" }];
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Abrir setor COSTURA/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar função COSTUREIRA" }));
    expect(screen.getByRole("combobox", { name: "Grupo de exposição" })).toHaveTextContent("Manter como está (GES-05, GES-07)");
    fireEvent.change(screen.getByLabelText("Descrição das atividades"), { target: { value: "Costura peças." } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByText("Função salva.");
    expect(nucleo.definirFuncoesDoGes).not.toHaveBeenCalled();
  });

  it("no painel, trocar de GES avisa que a função vai sair do grupo atual", async () => {
    nucleo.gesList = [...nucleo.gesList, { id: "g7", codigo: "GES-07", nome: "ACABAMENTO", trabalhadores_informados: 2 }];
    nucleo.funcoes = [...nucleo.funcoes, { id: "f-rev", nome: "REVISORA", setor_id: "s-cos", descricao_atividades: "Revisa." }];
    nucleo.gheFuncoes = [...nucleo.gheFuncoes, { ghe_id: "g7", funcao_id: "f-rev" }];
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Abrir setor COSTURA/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar função COSTUREIRA" }));
    expect(screen.queryByText(/Transferência/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Escolher" })); // sugestão GES-07, escolhida pela pessoa
    expect(screen.getByRole("note")).toHaveTextContent("Transferência: esta função vai sair de GES-05 · COSTURA e entrar em GES-07 · ACABAMENTO");
    expect(nucleo.definirFuncoesDoGes).not.toHaveBeenCalled();
  });
});

describe("refinamento — duplicidade", () => {
  it("no cadastro guiado: mostra setor e GES da parecida, bloqueia e deixa usar a já cadastrada", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Montar estrutura/ }));
    fireEvent.change(await screen.findByLabelText("Nome do setor"), { target: { value: "ACABAMENTO" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.change(screen.getByLabelText("Nome da função 1"), { target: { value: "  costureira " } });

    const aviso = screen.getByRole("group", { name: "Funções parecidas já cadastradas" });
    expect(aviso).toHaveTextContent("Já existe função com este nome.");
    expect(aviso).toHaveTextContent("Setor: COSTURA · GES: GES-05 · COSTURA");
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("nome igual ou parecido");

    fireEvent.click(screen.getByRole("button", { name: /Usar a já cadastrada: COSTUREIRA/ }));
    expect(screen.getByText("Usando a função já cadastrada", { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("combobox", { name: "GES de COSTUREIRA" })).toHaveTextContent("Manter como está (GES-05)");
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    await screen.findByText("Tudo gravado no banco.");
    expect(nucleo.salvarFuncaoNoBanco).not.toHaveBeenCalled(); // não criou outra
    expect(nucleo.definirFuncoesDoGes).not.toHaveBeenCalled();
  });

  it("no cadastro guiado: criar outra com nome igual só com confirmação explícita", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Montar estrutura/ }));
    fireEvent.change(await screen.findByLabelText("Nome do setor"), { target: { value: "ACABAMENTO" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.change(screen.getByLabelText("Nome da função 1"), { target: { value: "COSTUREIRA" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /É outra função/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("region", { name: /Técnicas/ })).toHaveTextContent("você confirmou");
  });

  it("setor novo com o mesmo nome de um cadastrado não avança", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Montar estrutura/ }));
    fireEvent.change(await screen.findByLabelText("Nome do setor"), { target: { value: " costura " } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Já existe um setor com este nome");
    expect(screen.getByLabelText("Nome do setor")).toBeInTheDocument();
  });

  it("no painel: nova função com nome igual fica bloqueada até confirmar", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar função ao setor SEPARAÇÃO" }));
    fireEvent.change(await screen.findByLabelText("Nome da função"), { target: { value: "Costureira" } });
    expect(screen.getByRole("button", { name: /Abrir a já cadastrada: COSTUREIRA/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /É outra função/ }));
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });
});

describe("refinamento — pendências e cartões", () => {
  it("separa as pendências em categorias e 'Corrigir' abre o painel do item", async () => {
    abrir();
    const pend = screen.getByRole("complementary", { name: "Pendências" });
    expect(within(pend).getByRole("region", { name: "Pendências técnicas" })).toHaveTextContent("Funções sem GES");
    expect(within(pend).getByRole("region", { name: "Pendências complementares" })).toHaveTextContent("Funções sem descrição");
    fireEvent.click(within(pend).getAllByRole("button", { name: "Corrigir: OPERADOR DE MÁQUINA (COSTURA)" })[0]);
    expect(await screen.findByLabelText("Nome da função")).toHaveValue("OPERADOR DE MÁQUINA");
  });

  it("o cartão do setor mostra nome, nº de funções, GES, quantas sem GES e as duas ações", () => {
    abrir();
    const setor = screen.getByRole("region", { name: "Setor COSTURA" });
    expect(within(setor).getByRole("heading", { name: "COSTURA" })).toBeInTheDocument();
    expect(setor).toHaveTextContent("2 funções");
    expect(within(setor).getByRole("button", { name: "Abrir GES-05 · COSTURA" })).toBeInTheDocument();
    expect(setor).toHaveTextContent("1 sem GES");
    const abrirSetor = within(setor).getByRole("button", { name: "Abrir setor COSTURA" });
    expect(within(setor).getByRole("button", { name: "Adicionar função ao setor COSTURA" })).toBeInTheDocument();
    fireEvent.click(abrirSetor);
    expect(within(setor).getByRole("button", { name: "Editar função OPERADOR DE MÁQUINA" })).toBeInTheDocument();
    expect(within(setor).getByText("Opera máquina.")).toBeInTheDocument();
  });
});
