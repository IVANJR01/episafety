import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

/*
 * Baixa por desligamento: a tela manda TUDO numa chamada só ao banco
 * (baixar_epis_desligamento). Sem a função no banco não há caminho
 * alternativo: avisa "Atualização do banco pendente" e não grava nada.
 * Uma recusa do banco aparece e nada é gravado por fora.
 * Dados fictícios.
 */
const rpc = vi.fn();
const gravacoesDiretas: string[] = [];
const toast = vi.fn();
const entregasAtivas = [
  { id: "ent-a", epi_id: "e1", quantidade: 3, data: "2026-11-01", tipo: "entrega", empresa_id: "emp", epis: { nome: "Botina Fictícia", ca: "111" } },
  { id: "ent-b", epi_id: "e2", quantidade: 1, data: "2026-11-02", tipo: "entrega", empresa_id: "emp", epis: { nome: "Luva Fictícia", ca: "222" } },
];
/* Já saiu 1 da ent-a (perda) e 1 foi devolvida em parte: saldo 1. */
const ligadas = [
  { id: "p1", entrega_origem_id: "ent-a", quantidade: 1, tipo: "perda" },
  { id: "d1", entrega_origem_id: "ent-a", quantidade: 1, tipo: "devolucao" },
];

/* Encadeamento do cliente do Supabase: qualquer filtro devolve a mesma consulta. */
function consulta(resultado: () => unknown, aoGravar?: () => void) {
  const c: any = {};
  for (const m of ["select", "eq", "not", "order", "in", "range"]) c[m] = () => c;
  c.update = () => { aoGravar?.(); return c; };
  c.insert = () => { aoGravar?.(); return c; };
  c.then = (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(resultado()).then(ok, erro);
  return c;
}
/* `from` é trocado em cada teste (lista de entregas, depois gravações). */
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => null, rpc: (...a: unknown[]) => rpc(...a) },
}));
vi.mock("@/lib/movimentacoesLigadas", async () => {
  const { somarBaixas } = await import("@/lib/movimentacaoEpi");
  return { lerBaixasDoTrabalhador: async () => somarBaixas(ligadas) };
});
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

import BaixaDesligamento from "./BaixaDesligamento";
import { supabase } from "@/integrations/supabase/client";

const funcionario = { id: "f1", nome: "Trabalhador Fictício", cargo: null, cpf: null, matricula: "1", data_admissao: null, contrato_id: null, unidade_id: null };

function abrir() {
  const onComplete = vi.fn();
  /* A primeira consulta (entregas ativas) devolve a lista. */
  (supabase as any).from = () => consulta(() => ({ data: entregasAtivas, error: null }));
  render(<BaixaDesligamento open onOpenChange={() => {}} funcionario={funcionario} onComplete={onComplete} />);
  return { onComplete };
}
async function confirmar() {
  await screen.findByText("Botina Fictícia");
  (supabase as any).from = () => consulta(() => ({ data: null, error: null }), () => gravacoesDiretas.push("gravou"));
  fireEvent.click(screen.getByRole("button", { name: /Processar Baixa e Demitir/ }));
}

describe("BaixaDesligamento", () => {
  beforeEach(() => { cleanup(); rpc.mockReset(); toast.mockReset(); gravacoesDiretas.length = 0; });

  it("mostra o saldo (1 de 3) e manda tudo numa chamada só ao banco", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { onComplete } = abrir();
    expect(await screen.findByText(/1 de 3/)).toBeTruthy();
    await confirmar();
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledTimes(1);
    const [funcao, args] = rpc.mock.calls[0] as [string, any];
    expect(funcao).toBe("baixar_epis_desligamento");
    expect(args._funcionario_id).toBe("f1");
    expect(args._itens).toEqual([{ entrega_id: "ent-a", acao: "retorno" }, { entrega_id: "ent-b", acao: "retorno" }]);
    expect(gravacoesDiretas).toEqual([]);
  });

  it("recusa do banco: mostra o motivo, não conclui e não grava nada por fora", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "Um dos EPIs não está mais com o trabalhador (situação: devolvido). Nada foi gravado." } });
    const { onComplete } = abrir();
    await confirmar();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      title: "Erro ao processar baixa", description: expect.stringContaining("Nada foi gravado"), variant: "destructive" })));
    expect(onComplete).not.toHaveBeenCalled();
    expect(gravacoesDiretas).toEqual([]);
  });

  it("banco ainda sem a função (antes da migration): avisa e NÃO grava item por item", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.baixar_epis_desligamento" } });
    const { onComplete } = abrir();
    await confirmar();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      title: "Erro ao processar baixa", description: "Atualização do banco pendente. Nada foi gravado.", variant: "destructive" })));
    expect(onComplete).not.toHaveBeenCalled();
    expect(gravacoesDiretas).toEqual([]);
  });
});
