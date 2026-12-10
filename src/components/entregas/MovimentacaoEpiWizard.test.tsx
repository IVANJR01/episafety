import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { forwardRef, useImperativeHandle } from "react";

/* Dados fictícios. */
const rpc = vi.fn();
/* Ocorrências já gravadas (substituição, perda, dano) por entrega de origem. */
let baixasNoBanco: { entrega_origem_id: string; quantidade: number; tipo: string }[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1", email: "tecnico@ficticio.test" } } }) },
    from: (tabela: string) => tabela === "entregas"
      ? { select: () => ({ eq: () => ({ not: async () => ({ data: baixasNoBanco, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { nome: "Técnico Fictício" } }) }) }) },
    rpc: (...a: unknown[]) => rpc(...a),
  },
}));

/* O canvas não existe no jsdom: a assinatura vira um botão "assinar". */
let assinado = false;
let imagemDaAssinatura = "data:image/jpeg;base64,FICTICIA";
vi.mock("@/components/SignatureCanvas", () => ({
  default: forwardRef((_p: unknown, ref) => {
    useImperativeHandle(ref, () => ({
      getDataURL: () => (assinado ? imagemDaAssinatura : null),
      isEmpty: () => !assinado,
      clear: () => { assinado = false; },
    }));
    return <button type="button" onClick={() => { assinado = true; }}>assinar</button>;
  }),
}));

import MovimentacaoEpiWizard from "./MovimentacaoEpiWizard";

const funcionarios = [
  { id: "f1", nome: "Trabalhador Fictício Um", matricula: "779", cpf: "000.000.000-00", cargo: "Motorista", setor: "Logística", empresa_id: "emp" },
  { id: "f2", nome: "Outra Pessoa Fictícia", matricula: "851", cargo: "Mecânico", setor: "Oficina", empresa_id: "emp" },
];
const epis = [
  { id: "e1", nome: "Capacete Classe B", ca: "498", validade: "2030-01-09", estoque: 4, fabricante: "Fabricante X", descricao: "Aba frontal" },
  { id: "e2", nome: "Luva de vaqueta", ca: "12345", validade: "2030-01-01", estoque: 10 },
  { id: "e3", nome: "Óculos vencido", ca: "777", validade: "2020-01-01", estoque: 3 },
  { id: "e4", nome: "Bota da outra unidade", ca: "555", validade: "2030-01-01", estoque: 9, empresa_id: "outra-unidade" },
];
const entregas = [
  { id: "ent-1", funcionario_id: "f1", epi_id: "e2", quantidade: 2, data: "2026-11-01", tipo: "entrega", status: "ativo" },
];

function abrir(extra: Record<string, unknown> = {}) {
  const onRegistrado = vi.fn();
  render(
    <MovimentacaoEpiWizard open onOpenChange={() => {}} funcionarios={funcionarios} epis={epis} catalogo={epis}
      entregas={entregas} empresaId="emp" nomeDaEmpresa={() => "Empresa Fictícia"} onRegistrado={onRegistrado} {...extra} />,
  );
  return { onRegistrado };
}
const avancar = () => fireEvent.click(screen.getByRole("button", { name: /Avançar|Ir para a assinatura/ }));

function escolherTrabalhador() {
  fireEvent.change(screen.getByLabelText("Pesquisar trabalhador"), { target: { value: "779" } });
  fireEvent.click(screen.getByRole("option", { name: /Trabalhador Fictício Um/ }));
}

beforeEach(() => { cleanup(); rpc.mockReset(); assinado = false; baixasNoBanco = []; imagemDaAssinatura = "data:image/jpeg;base64,FICTICIA"; });

describe("Movimentação de EPI (passo a passo)", () => {
  it("ENTREGA: trabalhador, EPI pelo CA, só os campos essenciais, conferência, assinatura e registro", async () => {
    const { onRegistrado } = abrir();
    rpc.mockResolvedValue({ data: "nova-id", error: null });

    escolherTrabalhador();
    const cartao = screen.getByTestId("cartao-funcionario");
    expect(cartao.textContent).toMatch(/Empresa Fictícia/);
    expect(cartao.textContent).toMatch(/Motorista/);
    expect(cartao.textContent).toMatch(/Logística/);
    avancar();

    // As quatro opções do vídeo.
    for (const t of ["Entrega", "Substituição", "Perda", "Dano"]) {
      expect(screen.getByRole("radio", { name: new RegExp(t) })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("radio", { name: /Entrega/ }));
    avancar();

    fireEvent.change(screen.getByLabelText("Pesquisar EPI"), { target: { value: "498" } });
    fireEvent.click(screen.getByRole("option", { name: /Capacete Classe B/ }));
    expect(screen.getByText("Fabricante X")).toBeTruthy();
    expect(screen.getByText("09/01/2030")).toBeTruthy();
    avancar();

    // Entrega simples: sem vida útil, previsão de substituição nem observações.
    expect(screen.queryByText(/Vida útil/i)).toBeNull();
    expect(screen.queryByText(/Previsão de substituição/i)).toBeNull();
    expect(screen.queryByText(/Observa/i)).toBeNull();
    expect(screen.getByLabelText("Quantidade")).toBeTruthy();
    expect(screen.getByLabelText("Data da entrega")).toBeTruthy();
    expect(screen.getByTestId("ca-da-entrega").textContent).toBe("498");
    await waitFor(() => expect(screen.getByText("Técnico Fictício")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Quantidade"), { target: { value: "2" } });
    avancar();

    const conf = screen.getByTestId("conferencia").textContent || "";
    expect(conf).toMatch(/Trabalhador Fictício Um/);
    expect(conf).toMatch(/Capacete Classe B/);
    expect(conf).toMatch(/498/);
    avancar();

    // Sem assinatura, não grava.
    fireEvent.click(screen.getByRole("button", { name: /Confirmar e registrar/ }));
    expect(screen.getByRole("alert").textContent).toMatch(/assinar/);
    expect(rpc).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("assinar"));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar e registrar/ }));
    await waitFor(() => expect(screen.getByTestId("registrado")).toBeTruthy());
    expect(rpc).toHaveBeenCalledTimes(1);
    const [nome, args] = rpc.mock.calls[0];
    expect(nome).toBe("registrar_movimentacao_epi");
    expect(args).toMatchObject({
      _tipo: "entrega", _funcionario_id: "f1", _epi_id: "e1", _quantidade: 2, _entrega_origem_id: null,
      _motivo: null, _empresa_id: "emp", _assinatura: "data:image/jpeg;base64,FICTICIA", _nome_assinatura: "Trabalhador Fictício Um",
    });
    expect(typeof args._chave).toBe("string");
    expect(onRegistrado).toHaveBeenCalledTimes(1);
  });

  it("PERDA: escolhe o EPI que o trabalhador tem, exige o motivo e grava ligado à entrega anterior", async () => {
    abrir();
    rpc.mockResolvedValue({ data: "id-perda", error: null });
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Perda/ })); avancar();
    fireEvent.click(screen.getByRole("option", { name: /Luva de vaqueta/ })); avancar();
    expect(screen.getByLabelText("Data da ocorrência")).toBeTruthy();
    avancar();
    expect(screen.getByRole("alert").textContent).toBe("Preencha: Motivo da perda.");
    fireEvent.change(screen.getByLabelText("Motivo da perda"), { target: { value: "Extraviado no alojamento" } });
    avancar(); avancar();
    fireEvent.click(screen.getByText("assinar"));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar e registrar/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0][1]).toMatchObject({ _tipo: "perda", _epi_id: "e2", _entrega_origem_id: "ent-1", _motivo: "Extraviado no alojamento" });
  });

  it("SUBSTITUIÇÃO: EPI anterior + novo EPI + motivo", async () => {
    abrir();
    rpc.mockResolvedValue({ data: "id-sub", error: null });
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Substituição/ })); avancar();
    avancar();
    expect(screen.getByRole("alert").textContent).toBe("Escolha o EPI anterior.");
    fireEvent.click(screen.getAllByRole("option", { name: /Luva de vaqueta/ })[0]);
    fireEvent.change(screen.getByLabelText("Pesquisar EPI"), { target: { value: "luva" } });
    fireEvent.click(screen.getAllByRole("option", { name: /Luva de vaqueta/ }).at(-1)!);
    avancar();
    fireEvent.change(screen.getByLabelText("Motivo da substituição"), { target: { value: "Desgaste" } });
    avancar();
    const conf = screen.getByTestId("conferencia").textContent || "";
    expect(conf).toMatch(/EPI anterior/);
    expect(conf).toMatch(/Novo EPI/);
    avancar();
    fireEvent.click(screen.getByText("assinar"));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar e registrar/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0][1]).toMatchObject({ _tipo: "substituicao", _epi_id: "e2", _entrega_origem_id: "ent-1", _motivo: "Desgaste" });
  });

  it("DANO: descrição do dano obrigatória", async () => {
    abrir();
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Dano/ })); avancar();
    fireEvent.click(screen.getByRole("option", { name: /Luva de vaqueta/ })); avancar();
    avancar();
    expect(screen.getByRole("alert").textContent).toBe("Preencha: Descrição do dano.");
  });

  it("CA vencido não deixa avançar na entrega", () => {
    abrir();
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Entrega/ })); avancar();
    fireEvent.change(screen.getByLabelText("Pesquisar EPI"), { target: { value: "777" } });
    fireEvent.click(screen.getByRole("option", { name: /Óculos vencido/ }));
    avancar();
    expect(screen.getByRole("alert").textContent).toMatch(/CA vencido/);
  });

  it("pesquisa de trabalhador por nome sem acento e sem resultado", () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Pesquisar trabalhador"), { target: { value: "ficticia" } });
    expect(screen.getByRole("option", { name: /Outra Pessoa Fictícia/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Pesquisar trabalhador"), { target: { value: "365" } });
    expect(screen.getByText(/não retornou resultados/)).toBeTruthy();
  });

  it("toque duplo em Confirmar grava uma vez só", async () => {
    abrir();
    let solta: (v: unknown) => void = () => {};
    rpc.mockReturnValue(new Promise((res) => { solta = res; }));
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Entrega/ })); avancar();
    fireEvent.change(screen.getByLabelText("Pesquisar EPI"), { target: { value: "498" } });
    fireEvent.click(screen.getByRole("option", { name: /Capacete Classe B/ }));
    avancar(); avancar(); avancar();
    fireEvent.click(screen.getByText("assinar"));
    const botao = screen.getByRole("button", { name: /Confirmar e registrar/ });
    fireEvent.click(botao); fireEvent.click(botao);
    solta({ data: "x", error: null });
    await waitFor(() => expect(screen.getByTestId("registrado")).toBeTruthy());
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("erro do banco aparece na tela e não marca como registrado", async () => {
    abrir();
    rpc.mockResolvedValue({ data: null, error: { message: "Estoque insuficiente: há 0 unidade(s) disponível(is)." } });
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Entrega/ })); avancar();
    fireEvent.change(screen.getByLabelText("Pesquisar EPI"), { target: { value: "498" } });
    fireEvent.click(screen.getByRole("option", { name: /Capacete Classe B/ }));
    avancar(); avancar(); avancar();
    fireEvent.click(screen.getByText("assinar"));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar e registrar/ }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Estoque insuficiente/));
    expect(screen.queryByTestId("registrado")).toBeNull();
  });

  it("SUBSTITUIÇÃO PARCIAL: com 1 de 2 já perdida, mostra 1 disponível e não deixa passar disso", async () => {
    baixasNoBanco = [{ entrega_origem_id: "ent-1", quantidade: 1, tipo: "perda" }];
    abrir();
    rpc.mockResolvedValue({ data: "id-sub", error: null });
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Substituição/ })); avancar();
    await waitFor(() => expect(screen.getAllByRole("option", { name: /1 de 2 un\. com ele/ }).length).toBe(1));
    fireEvent.click(screen.getAllByRole("option", { name: /Luva de vaqueta/ })[0]);
    fireEvent.change(screen.getByLabelText("Pesquisar EPI"), { target: { value: "luva" } });
    fireEvent.click(screen.getAllByRole("option", { name: /Luva de vaqueta/ }).at(-1)!);
    avancar();
    expect(screen.getByTestId("disponivel-anterior").textContent).toMatch(/1 de 2/);
    fireEvent.change(screen.getByLabelText("Quantidade"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Motivo da substituição"), { target: { value: "Desgaste" } });
    avancar();
    expect(screen.getByRole("alert").textContent).toBe("O trabalhador ainda tem 1 de 2 unidade(s) desta entrega.");
    fireEvent.change(screen.getByLabelText("Quantidade"), { target: { value: "1" } });
    avancar(); avancar();
    fireEvent.click(screen.getByText("assinar"));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar e registrar/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0][1]).toMatchObject({ _tipo: "substituicao", _quantidade: 1, _entrega_origem_id: "ent-1" });
  });

  it("entrega totalmente baixada some da lista do que o trabalhador tem", async () => {
    baixasNoBanco = [{ entrega_origem_id: "ent-1", quantidade: 2, tipo: "dano" }];
    abrir();
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Perda/ })); avancar();
    await waitFor(() => expect(screen.getByText(/não tem EPI entregue e ativo/)).toBeTruthy());
  });

  it("EPI do estoque de outra unidade não aparece para entrega", () => {
    abrir();
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Entrega/ })); avancar();
    fireEvent.change(screen.getByLabelText("Pesquisar EPI"), { target: { value: "bota" } });
    expect(screen.queryByRole("option", { name: /Bota da outra unidade/ })).toBeNull();
    expect(screen.getByText("Nenhum EPI encontrado no estoque.")).toBeTruthy();
  });

  it("assinatura que não é imagem PNG/JPEG não é enviada", () => {
    imagemDaAssinatura = "Assinado por fulano";
    abrir();
    escolherTrabalhador(); avancar();
    fireEvent.click(screen.getByRole("radio", { name: /Entrega/ })); avancar();
    fireEvent.change(screen.getByLabelText("Pesquisar EPI"), { target: { value: "498" } });
    fireEvent.click(screen.getByRole("option", { name: /Capacete Classe B/ }));
    avancar(); avancar(); avancar();
    fireEvent.click(screen.getByText("assinar"));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar e registrar/ }));
    expect(screen.getByRole("alert").textContent).toMatch(/não foi capturada como imagem/);
    expect(rpc).not.toHaveBeenCalled();
  });
});
