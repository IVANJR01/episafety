import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { GesFormDialog } from "./GesFormDialog";

/**
 * O formulário de GES (aberto de dentro da tela antiga) só pode dizer "salvo"
 * quando o banco aceitou: logo depois ele grava setor e funções do grupo, que
 * exigem o GES gravado de verdade.
 */
const chamadas: unknown[] = [];
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/useNucleoMestreSst", () => ({
  useNucleoMestreSst: (opcoes?: unknown) => {
    chamadas.push(opcoes);
    return {
      gesList: [], funcoes: [], setores: [], gheFuncoes: [],
      saveGes: vi.fn(), vincularGesSetor: vi.fn(), definirFuncoesDoGes: vi.fn(),
    };
  },
}));

describe("GesFormDialog", () => {
  it("pede ao hook gravação só no banco", () => {
    render(<GesFormDialog open={false} onOpenChange={() => {}} />);
    expect(chamadas.length).toBeGreaterThan(0);
    expect(chamadas.every((o) => (o as { exigirPersistencia?: boolean })?.exigirPersistencia === true)).toBe(true);
  });
});
