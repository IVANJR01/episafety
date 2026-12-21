import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SplitFormPreview } from "./split-form-preview";

describe("SplitFormPreview", () => {
  it("separa formulário e prévia e o zoom não envia o formulário", () => {
    render(
      <SplitFormPreview
        form={<p>Campos do ASO</p>}
        preview={<p>Riscos do GES</p>}
        previewTitle="Prévia do ASO"
      />,
    );
    expect(screen.getByLabelText("Formulário")).toHaveTextContent("Campos do ASO");
    expect(screen.getByLabelText("Prévia do ASO")).toHaveTextContent("Riscos do GES");
    fireEvent.click(screen.getByRole("button", { name: "Aumentar zoom da prévia" }));
    expect(screen.getByText("110%")).toBeInTheDocument();
    expect(screen.getByText("Riscos do GES").parentElement?.style.zoom).toBe("1.1");
  });
});
