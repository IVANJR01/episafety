import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import InventarioItemDialog from "./InventarioItemDialog";

/**
 * Vários agentes no mesmo GES, em sequência.
 *
 * Reclamação real: para cada agente era preciso fechar, clicar em "Novo
 * item", escolher o GES de novo e redigitar. Agora "Salvar e adicionar outro
 * agente" grava e deixa o formulário no mesmo GES, limpo para o próximo.
 *
 * Banco simulado; dados fictícios.
 */

if (!(globalThis as any).ResizeObserver) {
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}

const tabelas: Record<string, unknown[]> = {
  ghe_ges: [{ id: "g2", codigo: "GES-02", nome: "COSTURA" }],
  sst_ges: [{ id: "g2" }],
  sst_setores: [{ id: "s-cos", nome: "COSTURA", ambiente_id: "a1" }],
  sst_ambientes: [{ id: "a1", nome: "Galpão fictício", descricao: "Galpão fictício de costura" }],
  sst_processos: [],
  ghe_setores: [{ ghe_id: "g2", setor_id: "s-cos" }],
  sst_funcoes: [{ id: "f1", nome: "COSTUREIRA", setor_id: "s-cos" }],
  ghe_funcoes: [{ ghe_id: "g2", funcao_id: "f1" }],
};
const inserts: Record<string, unknown>[] = [];
let falharInsert = false;

vi.mock("@/integrations/supabase/client", () => {
  const consulta = (tabela: string) => {
    let modo = "select";
    const b: any = {};
    for (const m of ["select", "eq", "order", "in", "maybeSingle", "single"]) b[m] = () => b;
    b.insert = (p: Record<string, unknown>) => { modo = "insert"; inserts.push(p); return b; };
    b.update = () => { modo = "update"; return b; };
    b.then = (ok: any) => Promise.resolve(
      modo === "select" ? { data: tabelas[tabela] || [], error: null }
        : modo === "insert"
          ? (falharInsert ? { data: null, error: { message: "permission denied" } } : { data: { id: `novo-${inserts.length}` }, error: null })
          : { data: null, error: null },
    ).then(ok);
    return b;
  };
  return { supabase: { from: consulta } };
});
const toast = { success: vi.fn(), error: vi.fn() };
vi.mock("sonner", () => ({ toast: { success: (...a: unknown[]) => toast.success(...a), error: (...a: unknown[]) => toast.error(...a) } }));
vi.mock("./MatrizRisco", () => ({ default: () => null }));
vi.mock("./ItemMedicoesPanel", () => ({ default: () => null }));
vi.mock("./ItemControlesPanel", () => ({ default: () => null }));

const onOpenChange = vi.fn();
const onSaved = vi.fn();

const montar = (valoresIniciais: Record<string, string> | null, open = true, itensExistentes: Record<string, string>[] = []) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (aberto: boolean, iniciais: Record<string, string> | null) => (
    <QueryClientProvider client={qc}>
      <InventarioItemDialog open={aberto} onOpenChange={onOpenChange} pgrId="pgr-1" empresaId="emp-1"
        itemId={null} valoresIniciais={iniciais} itensExistentes={itensExistentes} onSaved={onSaved} />
    </QueryClientProvider>
  );
  const r = render(ui(open, valoresIniciais));
  return { ...r, reabrir: (aberto: boolean, iniciais: Record<string, string> | null) => r.rerender(ui(aberto, iniciais)) };
};

const perigo = () => screen.getByLabelText(/Perigo \/ Fonte Exposição/) as HTMLTextAreaElement;
const lesoes = () => screen.getByLabelText(/Possíveis Lesões/) as HTMLTextAreaElement;

beforeEach(() => {
  cleanup();
  inserts.length = 0;
  falharInsert = false;
  vi.clearAllMocks();
});

describe("vários agentes no mesmo GES", () => {
  it("aberto pelo GES, já vem no grupo, com setor e expostos", async () => {
    montar({ ghe_id: "g2" });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "GES" })).toHaveTextContent("GES-02"));
    expect(await screen.findByText("COSTURA", { selector: "b" })).toBeInTheDocument();
    expect(screen.getByText(/COSTUREIRA/)).toBeInTheDocument();
  });

  it("aberto pelo agente do resumo, já vem com o grupo de agente escolhido", async () => {
    montar({ ghe_id: "g2", grupo: "quimico" });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Agente" })).toHaveTextContent("Químico"));
  });

  it("'Salvar e adicionar outro agente' grava, não fecha e prepara o próximo no mesmo GES", async () => {
    montar({ ghe_id: "g2", grupo: "acidente" });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "GES" })).toHaveTextContent("GES-02"));
    await screen.findByText("COSTURA", { selector: "b" });
    fireEvent.change(perigo(), { target: { value: "Máquina de costura" } });
    fireEvent.change(lesoes(), { target: { value: "Perfuração nos dedos" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar e adicionar outro agente" }));

    await waitFor(() => expect(inserts).toHaveLength(1));
    expect(inserts[0]).toMatchObject({ ghe_id: "g2", ges_id: "g2", grupo: "acidente", perigo_descricao: "Máquina de costura", setor: "COSTURA" });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    // Próximo agente: mesmo GES, campos do agente limpos.
    await waitFor(() => expect(perigo().value).toBe(""));
    expect(lesoes().value).toBe("");
    expect(screen.getByRole("combobox", { name: "GES" })).toHaveTextContent("GES-02");
    expect(screen.getByRole("combobox", { name: "Agente" })).toHaveTextContent("Físico");
    const feitos = screen.getByRole("status", { name: "Agentes já adicionados neste GES" });
    expect(feitos).toHaveTextContent("Acidente — Máquina de costura");

    // Segundo agente, sem escolher o GES de novo.
    fireEvent.change(perigo(), { target: { value: "Postura sentada prolongada" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar item" }));
    await waitFor(() => expect(inserts).toHaveLength(2));
    expect(inserts[1]).toMatchObject({ ghe_id: "g2", setor: "COSTURA", perigo_descricao: "Postura sentada prolongada", lesoes: null });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("se o banco recusar, não limpa o formulário nem diz que adicionou", async () => {
    falharInsert = true;
    montar({ ghe_id: "g2" });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "GES" })).toHaveTextContent("GES-02"));
    fireEvent.change(perigo(), { target: { value: "Ruído das máquinas" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar e adicionar outro agente" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("permission denied"));
    expect(perigo().value).toBe("Ruído das máquinas");
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.queryByRole("status", { name: "Agentes já adicionados neste GES" })).toBeNull();
  });

  it("sem GES escolhido, o botão de continuar fica desligado", async () => {
    montar(null);
    expect(screen.getByRole("button", { name: "Salvar e adicionar outro agente" })).toBeDisabled();
  });

  it("item novo abre limpo — nada do item anterior vaza", async () => {
    const { reabrir } = montar({ ghe_id: "g2" });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "GES" })).toHaveTextContent("GES-02"));
    fireEvent.change(lesoes(), { target: { value: "Texto que não pode sobrar" } });
    reabrir(false, null);
    reabrir(true, null);
    await waitFor(() => expect(lesoes().value).toBe(""));
  });

  it("processo e ambiente já escritos em outro agente do GES vêm prontos, só o agente fica para preencher", async () => {
    montar({ ghe_id: "g2", grupo: "acidente" }, true, [
      { ghe_id: "g2", grupo: "ergonomico", processo: "Costura de peças fictícias", descricao_ambiente: "" },
      { ghe_id: "outro", grupo: "fisico", processo: "Processo de outro GES", descricao_ambiente: "Outro lugar" },
    ]);
    const resumo = await screen.findByRole("group", { name: "Processo e ambiente deste GES" });
    expect(resumo).toHaveTextContent("Costura de peças fictícias");
    expect(resumo).toHaveTextContent("Galpão fictício de costura");
    expect(screen.queryByLabelText(/Descrição do processo/)).toBeNull();

    fireEvent.change(perigo(), { target: { value: "Agulha da máquina" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar item" }));
    await waitFor(() => expect(inserts).toHaveLength(1));
    expect(inserts[0]).toMatchObject({
      processo: "Costura de peças fictícias", descricao_ambiente: "Galpão fictício de costura",
    });
  });

  it("'Alterar' abre os campos de processo e ambiente para ajustar", async () => {
    montar({ ghe_id: "g2" }, true, [{ ghe_id: "g2", processo: "Costura de peças fictícias" }]);
    fireEvent.click(await screen.findByRole("button", { name: "Alterar" }));
    expect((screen.getByLabelText(/Descrição do processo/) as HTMLTextAreaElement).value).toBe("Costura de peças fictícias");
  });

  it("sem texto anterior, pede o processo uma vez e o mantém pronto no próximo agente", async () => {
    montar({ ghe_id: "g2" });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "GES" })).toHaveTextContent("GES-02"));
    const processo = screen.getByLabelText(/Descrição do processo/) as HTMLTextAreaElement;
    expect(processo.value).toBe("");
    fireEvent.change(processo, { target: { value: "Costura de peças fictícias" } });
    fireEvent.change(perigo(), { target: { value: "Postura sentada" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar e adicionar outro agente" }));
    await waitFor(() => expect(inserts).toHaveLength(1));
    const resumo = await screen.findByRole("group", { name: "Processo e ambiente deste GES" });
    expect(resumo).toHaveTextContent("Costura de peças fictícias");
  });
});
