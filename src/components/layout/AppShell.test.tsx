import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AppShell } from "./AppShell";
import { CabecalhoPagina } from "./CabecalhoPagina";

describe("AppShell", () => {
  it("expõe atalho para o conteúdo e mantém a barra lateral", () => {
    render(
      <AppShell sidebar={<aside>Menu</aside>} pageHeader={<CabecalhoPagina modulo="Cadastros" titulo="Colaboradores" />}>
        <p>Lista</p>
      </AppShell>,
    );

    expect(screen.getByRole("link", { name: "Ir para o conteúdo" })).toHaveAttribute("href", "#conteudo-principal");
    expect(screen.getByText("Menu")).toBeInTheDocument();
    expect(screen.getByText("Lista")).toBeInTheDocument();
    expect(screen.getByLabelText("Trilha")).toHaveTextContent("Cadastros");
    expect(screen.getByLabelText("Trilha")).toHaveTextContent("Colaboradores");
  });
});
