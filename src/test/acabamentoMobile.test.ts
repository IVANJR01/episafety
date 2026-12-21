import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ler = (rel: string) => fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");

describe("acabamento mobile e tablet", () => {
  it("o login reserva espaço para o banner de instalar", () => {
    expect(ler("pages/Auth.tsx")).toContain("pb-36");
    expect(ler("components/InstallBanner.tsx")).toContain("fixed bottom-0");
  });

  it("o seletor de empresa mobile deixa de usar 10px e 100px", () => {
    const layout = ler("components/AppLayout.tsx");
    expect(layout).not.toContain("max-w-[100px]");
    expect(layout).not.toContain('className="text-[10px] bg-muted');
    expect(layout).toContain("min-h-11");
    expect(layout).toContain("h-11 min-h-11 min-w-[7.5rem] max-w-[42vw] truncate");
    expect(layout).toContain("text-base");
  });

  it("campos de formulário ficam em 16px também em 768px", () => {
    expect(ler("components/ui/input.tsx")).toContain("lg:text-sm");
    expect(ler("components/ui/input.tsx")).toContain("max-lg:text-base");
    expect(ler("components/ui/input.tsx")).not.toContain("md:text-sm");
  });

  it("ASO, PGR, PCMSO e documentação empilham abaixo de 640px", () => {
    expect(ler("pages/rh/PortalRH.tsx")).toContain("grid-cols-1 gap-2 sm:grid-cols-2");
    expect(ler("pages/pgr/PgrDashboard.tsx")).toContain("grid-cols-1 sm:grid-cols-2");
    expect(ler("pages/pcmso/PcmsoDashboard.tsx")).toContain("flex-col");
    expect(ler("pages/DocumentacaoSst.tsx")).toContain("grid-cols-1");
  });

  it("DDS, inspeções e extintores sobem os botões h-8 no toque", () => {
    expect(ler("pages/DDS.tsx")).toContain("h-11 min-h-11");
    expect(ler("pages/InspecoesSE.tsx")).toContain("h-11 w-11 lg:h-8 lg:w-8");
    expect(ler("pages/extintores/ExtintoresDashboard.tsx")).toContain("h-11 w-11 lg:h-8 lg:w-8");
  });

  it("PDFs de ASO, PGR e arquivo digital passam pelo fluxo mobile", () => {
    expect(ler("lib/downloadMobile.ts")).toContain("export function abrirPdf");
    expect(ler("lib/downloadMobile.ts")).toContain('window.open(url, "_blank")');
    expect(ler("pages/rh/PortalRH.tsx")).toContain("abrirPdf(");
    expect(ler("pages/rh/PortalRH.tsx")).not.toContain("window.open(url)");
    expect(ler("lib/pgrPdf.ts")).toContain("abrirPdf(");
    expect(ler("components/pgr/PgrPdfTab.tsx")).toContain("abrirPdf(");
    expect(ler("lib/arquivoDigital.ts")).toContain("abrirPdf");
  });
});
