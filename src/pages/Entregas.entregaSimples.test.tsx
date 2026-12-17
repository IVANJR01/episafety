import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import Entregas from "./Entregas";

/**
 * Tela "Nova entrega de EPI" no formato simples (dezembro/2026), como o app
 * de campo que o técnico usa: Trabalhador → Data → Adicionar EPI → Salvar.
 * Dados FICTÍCIOS.
 */

const FUNCIONARIOS = [
  { id: "f1", nome: "PESSOA FICTÍCIA UM", matricula: "101", cargo: "AUXILIAR", cpf: null, empresa_id: "e1" },
  { id: "f2", nome: "PESSOA FICTÍCIA DOIS", matricula: "102", cargo: "MONTADOR", cpf: null, empresa_id: "e1" },
];
const EPIS = [
  { id: "p1", nome: "CAPACETE FICTÍCIO", ca: "365", validade: "2030-01-01", estoque: 5, empresa_id: "e1" },
  { id: "p2", nome: "LUVA FICTÍCIA", ca: "13650", validade: "2030-01-01", estoque: 5, empresa_id: "e1" },
];
let UNIDADES: { id: string; nome: string; tipo: string }[] = [];

/*
 * Neste branch, com internet, "Nova entrega" abre o assistente em passos
 * (MovimentacaoEpiWizard, ainda não publicado). A tela simples testada aqui
 * é a usada sem internet: a tela abre online (carrega as unidades) e o
 * botão é tocado já sem internet.
 */
let ONLINE = true;
vi.mock("@/lib/offlineStorage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/offlineStorage")>()),
  isOnline: () => ONLINE,
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1" }, empresaId: "e1", contratoId: null, isSuperAdmin: false, isPrincipal: true, empresaScopeIds: ["e1"] }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canView: true, canEdit: true, canCreate: true, canDelete: true, pode: () => true }),
}));
vi.mock("@/hooks/useSupabaseData", () => ({
  useSupabaseCrud: () => ({ data: [], loading: false, verificado: true, add: vi.fn(), remove: vi.fn(), refetch: vi.fn() }),
  useSupabaseQuery: (tabela: string) => ({
    data: tabela === "funcionarios" ? FUNCIONARIOS : tabela === "epis" ? EPIS : [],
    loading: false, refetch: vi.fn(),
  }),
}));
vi.mock("@/integrations/supabase/client", () => {
  const consulta = (tabela: string) => {
    const resultado = () => Promise.resolve({ data: tabela === "empresa_config" ? UNIDADES : [], error: null });
    // Qualquer filtro encadeado (.eq, .ilike, ...) devolve a mesma consulta.
    const e: object = new Proxy({}, {
      get(_alvo, nome) {
        if (nome === "then") return (ok: (v: unknown) => unknown, err?: (e: unknown) => unknown) => resultado().then(ok, err);
        if (nome === "maybeSingle" || nome === "single") return () => resultado();
        return () => e;
      },
    });
    return e;
  };
  return {
    supabase: {
      from: (t: string) => consulta(t),
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
      storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null, error: null }) }) },
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
      auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
    },
  };
});

function abrirNovaEntrega() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><Entregas /></MemoryRouter>
    </QueryClientProvider>,
  );
  ONLINE = false;
  fireEvent.click(screen.getAllByRole("button", { name: /Nova entrega/i })[0]);
  return screen.getByRole("dialog");
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  ONLINE = true;
  UNIDADES = [];
});

describe("nova entrega no formato simples", () => {
  it("com mais de uma unidade, mostra 'Sai de:' numa linha e o seletor só ao tocar em trocar", async () => {
    UNIDADES = [{ id: "e1", nome: "UNIDADE FICTÍCIA A", tipo: "matriz" }, { id: "e2", nome: "UNIDADE FICTÍCIA B", tipo: "filial" }];
    const d = abrirNovaEntrega();
    expect(await within(d).findByText("UNIDADE FICTÍCIA A")).toBeTruthy();
    expect(within(d).queryByText(/Local de baixa/i)).toBeNull();
    fireEvent.click(within(d).getByRole("button", { name: "trocar" }));
    expect(within(d).getByText(/Local de baixa/i)).toBeTruthy();
  });

  it("abre só com Trabalhador, Data e Adicionar EPI — sem o seletor de movimentação", () => {
    const d = abrirNovaEntrega();
    expect(within(d).getByText("Nova entrega de EPI")).toBeTruthy();
    expect(within(d).getByText("Trabalhador")).toBeTruthy();
    expect(within(d).getByText("Data de entrega")).toBeTruthy();
    expect(within(d).getByText("Adicionar EPI")).toBeTruthy();
    expect(within(d).queryByText(/^Movimentação$/)).toBeNull();
    expect(within(d).queryByText(/Local de baixa/i)).toBeNull();
    // Uma unidade só: nem a linha "Sai de: …" aparece.
    expect(within(d).queryByText(/Sai de:/)).toBeNull();
    // A devolução continua a um toque.
    expect(within(d).getByRole("button", { name: /Registrar devolução/ })).toBeTruthy();
  });

  it("tocar no campo do EPI já mostra a lista, sem digitar", async () => {
    const d = abrirNovaEntrega();
    fireEvent.focus(within(d).getByPlaceholderText(/Toque para ver a lista/));
    expect(await within(d).findByText("CAPACETE FICTÍCIO")).toBeTruthy();
    expect(within(d).getByText("LUVA FICTÍCIA")).toBeTruthy();
  });

  it("tocar no campo do trabalhador já mostra a lista", async () => {
    const d = abrirNovaEntrega();
    fireEvent.focus(within(d).getByPlaceholderText(/Buscar por matrícula/));
    expect(await within(d).findByText(/PESSOA FICTÍCIA UM/)).toBeTruthy();
    expect(within(d).getByText(/PESSOA FICTÍCIA DOIS/)).toBeTruthy();
  });

  it("botão final diz o que falta e depois 'Salvar e assinar'", () => {
    const d = abrirNovaEntrega();
    expect(within(d).getByRole("button", { name: "Adicione um EPI" })).toBeTruthy();
    expect(within(d).queryByText(/Continuar p\/ Assinatura/)).toBeNull();
  });

  it("devolução troca a tela e volta", () => {
    const d = abrirNovaEntrega();
    fireEvent.click(within(d).getByRole("button", { name: /Registrar devolução/ }));
    expect(within(d).getByText("Devolução de EPI")).toBeTruthy();
    expect(within(d).getByText("EPI a devolver")).toBeTruthy();
    fireEvent.click(within(d).getByRole("button", { name: /Voltar para entrega/ }));
    expect(within(d).getByText("Nova entrega de EPI")).toBeTruthy();
  });

  it("ao escolher o EPI pergunta só quantidade e motivo — sem vida útil nem previsão de substituição", async () => {
    const d = abrirNovaEntrega();
    fireEvent.focus(within(d).getByPlaceholderText(/Toque para ver a lista/));
    fireEvent.click(await within(d).findByText("CAPACETE FICTÍCIO"));
    const q = await screen.findByText("Quantidade");
    expect(q).toBeTruthy();
    expect(screen.getByText("Motivo")).toBeTruthy();
    expect(screen.queryByText(/Vida útil/i)).toBeNull();
    expect(screen.queryByText(/Previsão de substituição/i)).toBeNull();
    // Confirma e o item entra na lista, ainda sem esses dois campos.
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await waitFor(() => expect(within(d).getByText(/EPIs adicionados \(1\)/)).toBeTruthy());
    expect(within(d).queryByText(/Vida útil/i)).toBeNull();
    expect(within(d).queryByText(/Previsão de substituição/i)).toBeNull();
    expect(within(d).getByRole("button", { name: "Salvar e assinar (1 EPI)" })).toBeTruthy();
  });
});
