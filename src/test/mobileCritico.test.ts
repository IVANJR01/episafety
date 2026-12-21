import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ler = (rel: string) => fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");

describe("mobile crítico", () => {
  it("a busca de /entregas não volta a 14px no celular", () => {
    const entregas = ler("pages/Entregas.tsx");
    expect(entregas).toContain('placeholder="Buscar por CPF, matrícula ou nome..."');
    expect(entregas).not.toMatch(/pl-9 text-sm/);
    const input = ler("components/ui/input.tsx");
    expect(input).toContain("max-lg:text-base");
    expect(ler("components/ui/textarea.tsx")).toContain("max-lg:text-base");
    expect(ler("components/ui/select.tsx")).toContain("max-lg:text-base");
  });

  it("os alvos de toque pedidos ficam em 44px", () => {
    expect(ler("pages/Entregas.tsx")).toContain('className="h-11 w-11" title="Assinar"');
    expect(ler("components/AppLayout.tsx")).toContain("h-11 w-11 items-center justify-center -ml-2");
    const verificar = ler("pages/VerificarFicha.tsx");
    expect(verificar).toContain("h-11 min-h-11");
    expect(verificar).toContain("break-all");
    expect(verificar).not.toContain('placeholder="fa7f39bb97c459cd63e78345e116191e75f60b8a"');
    expect(verificar).toContain("Exemplo: fa7f39bb97c459cd63e78345e116191e75f60b8a");
  });

  it("o diálogo base usa dvh e rodapé acessível abaixo de 1024px", () => {
    const dialog = ler("components/ui/dialog.tsx");
    expect(dialog).toContain("sm:max-h-[90dvh]");
    expect(dialog).not.toContain("sm:max-h-[90vh]");
    expect(dialog).toContain("lg:static");
    expect(dialog).toContain("overflow-y-auto");
  });

  it("/aso e vencimentos mostram cards abaixo de 1024px", () => {
    const aso = ler("pages/aso/AsoList.tsx");
    expect(aso).toContain('data-testid="aso-cards"');
    expect(aso).toContain("lg:hidden");
    expect(aso).toContain("hidden lg:block");
    expect(aso).toContain("w-full lg:w-[180px]");
    const venc = ler("pages/PainelVencimentos.tsx");
    expect(venc).toContain('data-testid="vencimentos-cards"');
    expect(venc).toContain("hidden lg:block");
    expect(venc).toContain("w-full lg:w-[220px]");
  });

  it("o diálogo de assinar histórico continua sem 90vh", () => {
    const dialogo = ler("components/entregas/AssinarHistoricoDialog.tsx");
    expect(dialogo).not.toContain("90vh");
    expect(dialogo).toContain("Selecionar todas");
    expect(dialogo).toContain("FullscreenSignature");
    expect(dialogo).toContain("DialogFooter");
  });
});
