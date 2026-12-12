import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { EstruturaOcupacionalTab } from "./EstruturaOcupacionalTab";

/**
 * Tela antiga de estrutura (Modo avançado). O que ela precisa garantir:
 *  - função nenhuma entra em GES sem a pessoa escolher qual;
 *  - nunca diz "salvo" quando o banco recusou ou a conexão caiu;
 *  - pede ao hook gravação só no banco (sem o cache do navegador);
 *  - continua com as quatro abas e com a porta para "Limpar repetidos".
 *
 * Dados fictícios.
 */

// jsdom não tem o que o Select do Radix usa.
if (!(globalThis as any).ResizeObserver) {
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
(Element.prototype as any).hasPointerCapture = (Element.prototype as any).hasPointerCapture || (() => false);
(Element.prototype as any).releasePointerCapture = (Element.prototype as any).releasePointerCapture || (() => {});

const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const nucleo: any = {};
const chamadasDoHook: any[] = [];
vi.mock("@/hooks/useNucleoMestreSst", () => ({
  useNucleoMestreSst: (opcoes?: any) => { chamadasDoHook.push(opcoes); return nucleo; },
}));
vi.mock("@/components/documentacao/GesExposicoesTab", () => ({ GesExposicoesTab: () => <div>aba GES</div> }));
vi.mock("@/components/documentacao/GesFormDialog", () => ({ GesFormDialog: () => null }));

function resetarNucleo() {
  Object.assign(nucleo, {
    isLoading: false,
    erroCarregamento: null,
    recarregar: vi.fn(),
    estabelecimentos: [{ id: "e1", nome: "Matriz Fictícia", tipo: "proprio" }],
    ambientes: [],
    processos: [],
    setores: [{ id: "s-cos", nome: "COSTURA" }, { id: "s-adm", nome: "ADMINISTRATIVO" }],
    funcoes: [{ id: "f-cost", nome: "COSTUREIRA", setor_id: "s-cos", descricao_atividades: "Opera máquina." }],
    gesList: [
      { id: "g5", codigo: "GES-05", nome: "COSTURA" },
      { id: "g7", codigo: "GES-07", nome: "APOIO" },
    ],
    // O setor COSTURA tem GES ligado: é o caso em que a tela antiga
    // associava a função sozinha.
    gheSetores: [{ ghe_id: "g5", setor_id: "s-cos" }],
    gheFuncoes: [{ ghe_id: "g5", funcao_id: "f-cost" }],
    activeFuncionarios: [],
    contagemTrabalhadoresPorSetor: new Map(),
    contagemTrabalhadoresPorGes: new Map(),
    saveEstabelecimento: vi.fn(async (x: any) => ({ ...x, id: x.id ?? "e-novo" })),
    saveAmbiente: vi.fn(async (x: any) => ({ ...x, id: x.id ?? "a-novo" })),
    saveSetor: vi.fn(async (x: any) => ({ ...x, id: x.id ?? "s-novo" })),
    saveProcesso: vi.fn(async (x: any) => ({ ...x, id: x.id ?? "p-novo" })),
    saveFuncao: vi.fn(async (x: any) => ({ ...x, id: x.id ?? `f-${x.nome}` })),
    saveGes: vi.fn(),
    vincularGesSetor: vi.fn(async () => undefined),
    vincularGesFuncao: vi.fn(async () => undefined),
    definirFuncoesDoGes: vi.fn(async () => undefined),
    deleteEstabelecimento: vi.fn(async () => undefined),
    deleteAmbiente: vi.fn(async () => undefined),
    deleteSetor: vi.fn(async () => undefined),
    deleteProcesso: vi.fn(async () => undefined),
    deleteFuncao: vi.fn(async () => undefined),
    deleteGes: vi.fn(async () => undefined),
  });
}

const abrir = (url = "/documentacao?aba=funcoes") => render(
  <MemoryRouter initialEntries={[url]}><EstruturaOcupacionalTab /></MemoryRouter>,
);

/** Escolhe uma opção num Select do Radix pelo rótulo do campo. */
async function escolher(rotuloCampo: string | RegExp, opcao: RegExp) {
  fireEvent.click(screen.getByRole("combobox", { name: rotuloCampo }));
  fireEvent.click(await screen.findByRole("option", { name: opcao }));
}

const falhaDeRede = () => Object.assign(new TypeError("Failed to fetch"), {});

beforeEach(() => {
  cleanup();
  toast.mockReset();
  chamadasDoHook.length = 0;
  resetarNucleo();
});

describe("tela antiga preservada", () => {
  it("mantém as quatro abas e o botão de limpar repetidos", () => {
    abrir("/documentacao");
    const abas = screen.getAllByRole("tab").map((t) => t.textContent?.trim());
    expect(abas).toHaveLength(4);
    expect(screen.getByRole("button", { name: /Limpar repetidos/ })).toBeInTheDocument();
  });

  it("pede ao hook gravação só no banco, sem o cache do navegador", () => {
    abrir();
    expect(chamadasDoHook.length).toBeGreaterThan(0);
    expect(chamadasDoHook.every((o) => o?.exigirPersistencia === true)).toBe(true);
  });
});

describe("cadastro em lote", () => {
  const abrirLote = async (texto: string) => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Colar em lote/ }));
    const dialogo = await screen.findByRole("dialog");
    await escolher("Setor de todas elas", /^COSTURA$/);
    fireEvent.change(within(dialogo).getByRole("textbox"), { target: { value: texto } });
    return dialogo;
  };

  it("em setor com GES, NÃO põe as funções no GES sem a pessoa escolher", async () => {
    const dialogo = await abrirLote("Overloquista\nRevisora");
    expect(within(dialogo).getByRole("combobox", { name: /Incluir as novas funções em um GES/ }))
      .toHaveTextContent("Não incluir agora");
    fireEvent.click(within(dialogo).getByRole("button", { name: /Cadastrar 2/ }));
    await waitFor(() => expect(nucleo.saveFuncao).toHaveBeenCalledTimes(2));
    expect(nucleo.vincularGesFuncao).not.toHaveBeenCalled();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Funções cadastradas" })));
  });

  it("põe no GES escolhido quando a pessoa escolhe", async () => {
    const dialogo = await abrirLote("Overloquista");
    await escolher(/Incluir as novas funções em um GES/, /GES-07/);
    fireEvent.click(within(dialogo).getByRole("button", { name: /Cadastrar 1/ }));
    await waitFor(() => expect(nucleo.vincularGesFuncao).toHaveBeenCalledTimes(1));
    expect(nucleo.vincularGesFuncao).toHaveBeenCalledWith(
      expect.objectContaining({ ges_id: "g7", funcao_id: "f-Overloquista" }),
    );
  });

  it("função gravada mas o GES falhou: avisa a pendência em vez de 'cadastradas'", async () => {
    nucleo.vincularGesFuncao
      .mockImplementationOnce(async () => undefined)
      .mockImplementationOnce(async () => { throw falhaDeRede(); });
    const dialogo = await abrirLote("Overloquista\nRevisora");
    await escolher(/Incluir as novas funções em um GES/, /GES-07/);
    fireEvent.click(within(dialogo).getByRole("button", { name: /Cadastrar 2/ }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const aviso = toast.mock.calls.at(-1)![0];
    expect(aviso.title).toBe("Funções gravadas, com pendência de GES");
    expect(aviso.variant).toBe("destructive");
    expect(aviso.description).toMatch(/Não entraram no GES escolhido: Revisora/);
  });

  it("falha no meio: diz quantas foram gravadas e não diz 'cadastradas'", async () => {
    nucleo.saveFuncao
      .mockImplementationOnce(async (x: any) => ({ ...x, id: "f-1" }))
      .mockImplementationOnce(async () => { throw falhaDeRede(); });
    const dialogo = await abrirLote("Overloquista\nRevisora\nPassadeira");
    fireEvent.click(within(dialogo).getByRole("button", { name: /Cadastrar 3/ }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const aviso = toast.mock.calls.at(-1)![0];
    expect(aviso.title).toBe("Cadastro em lote incompleto");
    expect(aviso.variant).toBe("destructive");
    expect(aviso.description).toMatch(/1 de 3 foram gravadas/);
    expect(aviso.description).toMatch(/Sem conexão/);
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Funções cadastradas" }));
    // O diálogo continua aberto para tentar de novo.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("cadastro de uma função", () => {
  const abrirNovaFuncao = async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Nova Função/ }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByPlaceholderText("Nome da função"), { target: { value: "Overloquista" } });
    await escolher("Setor Principal", /^COSTURA$/);
    return dialogo;
  };

  it("em setor com GES, grava a função SEM associar ao GES do setor", async () => {
    const dialogo = await abrirNovaFuncao();
    expect(within(dialogo).getByRole("combobox", { name: /Incluir em um GES/ })).toHaveTextContent("Não incluir agora");
    // Indica o GES do setor, mas não escolhe por ninguém.
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(nucleo.saveFuncao).toHaveBeenCalledTimes(1));
    expect(nucleo.vincularGesFuncao).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("associa só ao GES escolhido", async () => {
    const dialogo = await abrirNovaFuncao();
    await escolher(/Incluir em um GES/, /GES-05 · COSTURA — ligado a este setor/);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(nucleo.vincularGesFuncao).toHaveBeenCalledWith(
      expect.objectContaining({ ges_id: "g5", funcao_id: "f-Overloquista", setor_nome: "COSTURA" }),
    ));
  });

  it("queda de conexão: mostra o erro no formulário e não fecha", async () => {
    nucleo.saveFuncao.mockImplementationOnce(async () => { throw falhaDeRede(); });
    const dialogo = await abrirNovaFuncao();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));
    expect(await within(dialogo).findByText(/Sem conexão com o servidor/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("banco recusa: mostra a mensagem do banco e não fecha", async () => {
    nucleo.saveFuncao.mockImplementationOnce(async () => { throw { message: "new row violates row-level security policy" }; });
    const dialogo = await abrirNovaFuncao();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));
    expect(await within(dialogo).findByText(/row-level security/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("função gravada mas GES falhou: diz isso, e a nova tentativa não cria outra função", async () => {
    nucleo.vincularGesFuncao.mockImplementationOnce(async () => { throw falhaDeRede(); });
    const dialogo = await abrirNovaFuncao();
    await escolher(/Incluir em um GES/, /GES-07/);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));
    expect(await within(dialogo).findByText(/A função foi gravada, mas não entrou no GES escolhido/)).toBeInTheDocument();

    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(nucleo.vincularGesFuncao).toHaveBeenCalledTimes(2));
    // A segunda gravação leva o id da primeira: atualiza, não duplica.
    expect(nucleo.saveFuncao.mock.calls[1][0]).toEqual(expect.objectContaining({ id: "f-Overloquista" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("editar função que já está no GES: mostra onde está e não muda nada sem escolha", async () => {
    abrir();
    fireEvent.click(screen.getAllByRole("button", { name: "Editar" })[0]);
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText(/Já está em: GES-05/)).toBeInTheDocument();
    expect(within(dialogo).getByRole("combobox", { name: /Incluir em um GES/ })).toHaveTextContent("Não mudar o GES");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(nucleo.saveFuncao).toHaveBeenCalledWith(expect.objectContaining({ id: "f-cost" })));
    expect(nucleo.vincularGesFuncao).not.toHaveBeenCalled();
  });
});

describe("cadastro de setor", () => {
  it("se o setor falha depois do ambiente gravado, a nova tentativa reaproveita o ambiente", async () => {
    nucleo.saveSetor.mockImplementationOnce(async () => { throw falhaDeRede(); });
    abrir("/documentacao?aba=setores");
    fireEvent.click(screen.getAllByRole("button", { name: /Novo Setor/i })[0]);
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByPlaceholderText("Nome do setor"), { target: { value: "EXPEDIÇÃO" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));
    expect(await within(dialogo).findByText(/Sem conexão com o servidor/)).toBeInTheDocument();

    fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(nucleo.saveSetor).toHaveBeenCalledTimes(2));
    expect(nucleo.saveAmbiente.mock.calls[1][0]).toEqual(expect.objectContaining({ id: "a-novo" }));
  });
});
