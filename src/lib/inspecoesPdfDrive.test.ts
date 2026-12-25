import { describe, it, expect, vi } from "vitest";
import { preAssinarFotosDrive, resolverFotoInspecaoPdf } from "./inspecoesPdfDrive";

const DRIVE_1 = "https://drive.google.com/uc?export=view&id=1AbCdEfGhIjKlMnOpQrStUvWxYz";
const DRIVE_2 = "https://drive.google.com/file/d/1ZyxWvUtSrQpOnMlKjIhGfEdCbA/view?usp=sharing";

describe("InspecoesSE PDF — pré-assinatura de fotos do Google Drive e compatibilidade Storage", () => {
  it("1. PDF com foto antiga do Google Drive pré-assina via signGDriveProxyUrl", async () => {
    const assinarFn = vi.fn(async (url: string) => `${url}&sig=hmac123`);
    const driveAssinadas = await preAssinarFotosDrive(
      [{ foto_antes: DRIVE_1, foto_depois: null }],
      assinarFn,
    );
    expect(assinarFn).toHaveBeenCalledTimes(1);
    const res = resolverFotoInspecaoPdf({
      path: null,
      legacy: DRIVE_1,
      locais: new Map(),
      assinadas: new Map(),
      pendentesLocais: new Map(),
      driveAssinadas,
      isOfflineMarker: () => false,
      isValidUrl: Boolean,
    });
    expect(res).toEqual({ src: `${DRIVE_1}&sig=hmac123`, driveFalhou: false });
  });

  it("2. PDF com várias fotos do Google Drive deduplica chamadas repetidas", async () => {
    const assinarFn = vi.fn(async (url: string) => `${url}&sig=ok`);
    const driveAssinadas = await preAssinarFotosDrive(
      [
        { foto_antes: DRIVE_1, foto_depois: DRIVE_2 },
        { foto_antes: DRIVE_1, foto_depois: null },
      ],
      assinarFn,
    );
    expect(assinarFn).toHaveBeenCalledTimes(2);
    expect(driveAssinadas.size).toBe(2);
  });

  it("3. PDF com fotos do Supabase Storage preserva locais e assinadas sem chamar GDrive", async () => {
    const assinarFn = vi.fn(async () => "nao-chamado");
    const driveAssinadas = await preAssinarFotosDrive(
      [{ foto_antes_path: "emp/antes.jpg", foto_antes: DRIVE_1 }],
      assinarFn,
    );
    expect(assinarFn).not.toHaveBeenCalled();

    const res = resolverFotoInspecaoPdf({
      path: "emp/antes.jpg",
      legacy: DRIVE_1,
      locais: new Map(),
      assinadas: new Map([["emp/antes.jpg", "https://supabase.co/signed/antes.jpg"]]),
      pendentesLocais: new Map(),
      driveAssinadas,
      isOfflineMarker: () => false,
      isValidUrl: Boolean,
    });
    expect(res).toEqual({ src: "https://supabase.co/signed/antes.jpg", driveFalhou: false });
  });

  it("4. Falha na assinatura de uma imagem não quebra as demais e sinaliza driveFalhou", async () => {
    const assinarFn = vi.fn(async (url: string) => {
      if (url === DRIVE_1) throw new Error("rede falhou");
      return `${url}&sig=ok`;
    });
    const driveAssinadas = await preAssinarFotosDrive(
      [{ foto_antes: DRIVE_1, foto_depois: DRIVE_2 }],
      assinarFn,
    );
    expect(driveAssinadas.get(DRIVE_2)).toBe(`${DRIVE_2}&sig=ok`);

    const resFalha = resolverFotoInspecaoPdf({
      path: null,
      legacy: DRIVE_1,
      locais: new Map(),
      assinadas: new Map(),
      pendentesLocais: new Map(),
      driveAssinadas,
      isOfflineMarker: () => false,
      isValidUrl: Boolean,
    });
    expect(resFalha).toEqual({ src: null, driveFalhou: true });
  });
});
