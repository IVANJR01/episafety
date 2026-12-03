import { describe, it, expect, vi, beforeEach } from "vitest";

const upload = vi.fn();
vi.mock("@/lib/inspecoesStorage", () => ({ uploadInspecaoPhoto: (...a: any[]) => upload(...a) }));
vi.mock("@/lib/consertarFotosInspecao", () => ({ consertarFotosPresas: async () => 0 }));
const blobs = new Map<string, Blob>();
vi.mock("@/lib/inspecoesOfflinePhotos", () => ({
  isOfflinePhotoMarker: (v: unknown) => typeof v === "string" && v.startsWith("idbphoto://"),
  getOfflinePhotoBlob: async (m: string) => blobs.get(m) || null,
  deleteOfflinePhoto: async (m: string) => { blobs.delete(m); },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { processPhotoFields, FotoAindaNaoEnviada } from "./useOfflineSync";

const op = () => ({ id: "op1", table: "conformidades", type: "insert" as const, timestamp: 1,
  payload: { id: "c1", empresa_id: "e1", foto_antes: "idbphoto://c1_antes", foto_depois: null } });

describe("inspeção registrada sem internet: a foto sobe junto", () => {
  beforeEach(() => { upload.mockReset(); blobs.clear(); blobs.set("idbphoto://c1_antes", new Blob(["x"])); });

  it("foto subiu: o registro vai com o caminho da foto e sem o marcador", async () => {
    upload.mockResolvedValue({ path: "e1/inspecoes/c1/antes.jpg" });
    const r = await processPhotoFields(op() as any);
    expect(r.payload.foto_antes_path).toBe("e1/inspecoes/c1/antes.jpg");
    expect(r.payload.foto_antes).toBeNull();
    expect(blobs.has("idbphoto://c1_antes")).toBe(false);
  });

  it("foto NÃO subiu (sinal instável): o registro não pode ir sem ela", async () => {
    upload.mockRejectedValue(new Error("Failed to fetch"));
    await expect(processPhotoFields(op() as any)).rejects.toBeInstanceOf(FotoAindaNaoEnviada);
    // a foto continua guardada no celular para a próxima tentativa
    expect(blobs.has("idbphoto://c1_antes")).toBe(true);
  });
});
