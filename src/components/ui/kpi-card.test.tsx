import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Package } from "lucide-react";
import { KpiCard } from "./kpi-card";

describe("KpiCard", () => {
  it("mostra rótulo e valor em superfície neutra", () => {
    render(<KpiCard label="EPIs Cadastrados" value={12} icon={Package} />);
    expect(screen.getByText("EPIs Cadastrados")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
  });

  it("mostra skeleton no lugar do número enquanto carrega", () => {
    render(<KpiCard label="EPIs Cadastrados" value={0} icon={Package} loading />);
    expect(screen.getByLabelText("Carregando indicador")).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });
});
