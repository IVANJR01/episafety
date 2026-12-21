import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const dialogo = fs.readFileSync(path.resolve(__dirname, "AssinarHistoricoDialog.tsx"), "utf8");
const gravacao = fs.readFileSync(path.resolve(__dirname, "../../lib/gravarCienciaComplementar.ts"), "utf8");
const entregas = fs.readFileSync(path.resolve(__dirname, "../../pages/Entregas.tsx"), "utf8");
const remoto = fs.readFileSync(path.resolve(__dirname, "../../pages/AssinaturaRemota.tsx"), "utf8");

describe("atalho de assinatura do histórico", () => {
  it("não prende o diálogo em 90vh e colhe a assinatura em tela cheia", () => {
    expect(dialogo).not.toContain("90vh");
    expect(dialogo).toContain("FullscreenSignature");
    expect(dialogo).toContain("Selecionar todas");
    expect(dialogo).toContain("Limpar seleção");
    expect(gravacao).toContain("upsert: false");
    expect(dialogo).toContain("gravarCienciaComplementar");
  });

  it("o link público continua sem o histórico importado", () => {
    expect(remoto).not.toContain("entregas_importadas");
    expect(remoto).not.toContain("registrar_assinatura_complementar");
    expect(entregas).toContain("/assinar/${signFuncId}");
  });
});
