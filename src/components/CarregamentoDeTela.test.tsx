import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { EsqueletoDePagina, EsqueletoDocumento, EsqueletoTabela } from "./CarregamentoDeTela";

describe("esqueletos de carregamento", () => {
  it("anuncia o carregamento da página sem spinner genérico", () => {
    render(<EsqueletoDePagina />);
    expect(screen.getByRole("status", { name: "Carregando página" })).toBeInTheDocument();
    expect(document.querySelector(".animate-spin")).toBeNull();
  });

  it("reserva a altura da tabela e do documento", () => {
    const { rerender } = render(<EsqueletoTabela linhas={3} colunas={4} />);
    expect(screen.getByRole("status", { name: "Carregando tabela" })).toBeInTheDocument();
    rerender(<EsqueletoDocumento />);
    expect(screen.getByRole("status", { name: "Carregando documento" })).toBeInTheDocument();
  });
});
