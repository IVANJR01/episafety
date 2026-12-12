import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Funcionarios from "./Funcionarios";

/**
 * O setor do funcionário vem da ESTRUTURA, não do texto antigo do GES.
 *
 * Caso real: a função "Auxiliar de serviços gerais" foi colocada no setor
 * LIMPEZA, mas a funcionária do GES-03 continuava saindo "SERVIÇOS GERAIS"
 * (o texto antigo gravado no GES) e o setor LIMPEZA mostrava 0 colaboradores.
 *
 * Banco simulado; dados fictícios.
 */

if (!(globalThis as any).ResizeObserver) {
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}
(Element.prototype as any).scrollIntoView ??= () => {};
(Element.prototype as any).hasPointerCapture ??= () => false;

const tabelas: Record<string, unknown[]> = {
  empresa_config: [{ nome: "EMPRESA FICTÍCIA", cnpj: null }],
  ghe_ges: [{ id: "g3", codigo: "GES-03", nome: "LIMPEZA", setor: "SERVIÇOS GERAIS" }],
  ghe_funcoes: [{ ghe_id: "g3", funcao_id: "f-aux", id: "gf1", nome_funcao: "AUXILIAR DE SERVIÇOS GERAIS" }],
  sst_funcoes: [{ id: "f-aux", setor_id: "s-lim" }],
  ghe_setores: [],
  sst_setores: [{ id: "s-lim", nome: "LIMPEZA" }],
};

vi.mock("@/integrations/supabase/client", () => {
  const consulta = (tabela: string) => {
    const b: any = {};
    for (const m of ["select", "eq", "order", "in", "neq", "is", "limit"]) b[m] = () => b;
    b.single = () => Promise.resolve({ data: (tabelas[tabela] || [])[0] ?? null, error: null });
    b.maybeSingle = b.single;
    b.then = (ok: any, err: any) => Promise.resolve({ data: tabelas[tabela] || [], error: null }).then(ok, err);
    return b;
  };
  return { supabase: { from: consulta } };
});

const funcionarios = [{
  id: "fun1", nome: "FUNCIONÁRIA FICTÍCIA", matricula: null, setor: "SERVIÇOS GERAIS",
  cargo: "AUXILIAR DE SERVIÇOS GERAIS", data_admissao: "2024-10-01", cpf: "000.000.000-00",
  data_demissao: null, unidade_id: null, contrato_id: null, ghe_id: "g3",
}];
const update = vi.fn(async () => true);
vi.mock("@/hooks/useSupabaseData", () => ({
  useSupabaseCrud: () => ({
    data: funcionarios, loading: false, add: vi.fn(async () => true), update,
    remove: vi.fn(), refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canEdit: true, canCreate: true, canDelete: true }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ empresaId: "emp-1" }) }));
vi.mock("@/lib/offlineStorage", () => ({ cachedQuery: async () => ({ data: [] }) }));
vi.mock("@/components/BaixaDesligamento", () => ({ default: () => null }));
vi.mock("@/components/funcionarios/ImportarOneSafetyDialog", () => ({ default: () => null }));

beforeEach(() => {
  cleanup();
  update.mockClear();
  try { localStorage.clear(); } catch { /* sem armazenamento */ }
});

describe("Funcionários — setor vindo da estrutura", () => {
  it("ao salvar quem está no GES-03, o setor passa a ser LIMPEZA (o da estrutura)", async () => {
    render(<MemoryRouter><Funcionarios /></MemoryRouter>);
    fireEvent.click((await screen.findAllByRole("button", { name: "Editar FUNCIONÁRIA FICTÍCIA" }))[0]);
    await waitFor(() => expect(screen.getByText(/Setor vinculado:/)).toHaveTextContent("LIMPEZA"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update).toHaveBeenCalledWith("fun1", expect.objectContaining({ setor: "LIMPEZA", ghe_id: "g3" }));
  });

  it("sem setor na estrutura, mantém o texto antigo do GES", async () => {
    const original = tabelas.sst_funcoes;
    tabelas.sst_funcoes = [{ id: "f-aux", setor_id: null }];
    // Cadastro sem setor digitado: o único lugar de onde o setor pode vir é o GES.
    funcionarios[0].setor = "";
    try {
      render(<MemoryRouter><Funcionarios /></MemoryRouter>);
      fireEvent.click((await screen.findAllByRole("button", { name: "Editar FUNCIONÁRIA FICTÍCIA" }))[0]);
      fireEvent.click(await screen.findByRole("button", { name: "Salvar" }));
      await waitFor(() => expect(update).toHaveBeenCalled());
      expect(update).toHaveBeenCalledWith("fun1", expect.objectContaining({ setor: "SERVIÇOS GERAIS" }));
    } finally {
      tabelas.sst_funcoes = original;
      funcionarios[0].setor = "SERVIÇOS GERAIS";
    }
  });
});
