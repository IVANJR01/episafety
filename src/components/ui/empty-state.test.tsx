import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { EmptyState } from "./empty-state";

describe("EmptyState", () => {
  it("mostra título, contexto e ação no modo compacto", () => {
    render(
      <EmptyState
        title="Nenhum colaborador cadastrado"
        description="Cadastre o primeiro colaborador."
        action={<button type="button">Cadastrar</button>}
        bare
      />,
    );
    expect(screen.getByText("Nenhum colaborador cadastrado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cadastrar" })).toBeInTheDocument();
  });
});
