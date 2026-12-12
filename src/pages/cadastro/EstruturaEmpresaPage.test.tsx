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
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));

    await screen.findByText("Tudo gravado no banco.");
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
    fireEvent.click(screen.getByRole("button", { name: "Salvar e continuar" }));

    await waitFor(() => expect(screen.getByText(/A gravação parou num erro/)).toBeInTheDocument());
    expect(screen.queryByText("Tudo gravado no banco.")).toBeNull();
    expect(screen.getByText("recusado pelo banco")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });
});

describe("importar planilha", () => {
  it("diz que ainda não está pronta e aponta o recurso que existe", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Importar planilha/ }));
    expect(screen.getByText(/ainda não está pronta/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Abrir “Colar em lote”/ }));
    expect(screen.getByTestId("tela-antiga")).toBeInTheDocument();
  });
});
