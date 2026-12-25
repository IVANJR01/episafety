import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  from: vi.fn(),
  storageFrom: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: mocks.invoke },
    from: mocks.from,
    storage: { from: mocks.storageFrom },
  },
}));

import {
  MAX_ARQUIVO_BYTES,
  validarArquivoUpload,
  calcularSha256Hex,
  enviarArquivoDrive,
  obterUrlTemporariaDrive,
  baixarArquivoDrive,
  listarArquivosDrive,
  excluirArquivoDrive,
  restaurarArquivoDrive,
  extrairDriveFileIdDeRef,
  isGDriveRef,
} from "../lib/armazenamentoDrive";
import { resolveDocumentoUrl } from "../lib/secureStorage";
import { isInspecaoStoragePath, getInspecaoPhotoSignedUrl } from "../lib/inspecoesStorage";
import { getSignedImageUrl } from "../lib/solicitacaoMateriaisImagens";
import {
  tokenDeAcesso,
  fetchDriveComRetentativa,
  calcularSha256Hex as calcularSha256HexServidor,
} from "../../supabase/functions/_shared/googleDrive";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Arquitetura Google Drive como Storage Principal", () => {
  it("valida tamanho máximo e bloqueia extensões/MIME perigosos antes do upload", () => {
    const okPdf = new File(["%PDF-1.7"], "laudo.pdf", { type: "application/pdf" });
    expect(validarArquivoUpload(okPdf, "laudo.pdf").ok).toBe(true);

    const exe = new File(["MZ"], "instalador.exe", { type: "application/octet-stream" });
    expect(validarArquivoUpload(exe, "instalador.exe")).toEqual({
      ok: false,
      erro: expect.stringMatching(/não permitido/i),
    });

    const svg = new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" });
    expect(validarArquivoUpload(svg, "logo.svg").ok).toBe(false);

    const grande = { size: MAX_ARQUIVO_BYTES + 1, type: "application/pdf" } as Blob;
    expect(validarArquivoUpload(grande, "gigante.pdf").ok).toBe(false);
  });

  it("envia arquivo para o backend gdrive-storage com SHA-256 e sem expor tokens OAuth", async () => {
    const blob = new Blob(["conteudo-teste-pdf"], { type: "application/pdf" });
    const hash = await calcularSha256Hex(blob);
    mocks.invoke.mockResolvedValueOnce({
      data: {
        id: "meta-1",
        driveFileId: "1AbCdEfGhIjKlMnOpQrStUvWxYz",
        driveFolderId: "folder-1",
        caminhoLogico: "EPISAFETY/EMPRESAS/emp-1/RELATORIOS_PDF/1_pgr.pdf",
        hashSha256: hash,
        tamanhoBytes: blob.size,
        mimeType: "application/pdf",
        ref: "gdrive://1AbCdEfGhIjKlMnOpQrStUvWxYz",
      },
      error: null,
    });

    const res = await enviarArquivoDrive({
      file: blob,
      fileName: "pgr.pdf",
      empresaId: "11111111-1111-4111-8111-111111111111",
      modulo: "RELATORIOS_PDF",
    });

    expect(res.ref).toBe("gdrive://1AbCdEfGhIjKlMnOpQrStUvWxYz");
    expect(mocks.invoke).toHaveBeenCalledWith("gdrive-storage", expect.objectContaining({ body: expect.any(FormData) }));
  });

  it("verifica integridade SHA-256 no download autenticado e rejeita arquivo adulterado", async () => {
    const original = new Blob(["documento-integro"], { type: "application/pdf" });
    const hashOriginal = await calcularSha256Hex(original);
    expect(hashOriginal).toBeTruthy();

    mocks.invoke.mockResolvedValueOnce({
      data: { signedUrl: "https://example.supabase.co/functions/v1/gdrive-proxy/doc.pdf?id=file1&sig=abc", exp: 9999999999, hashSha256: hashOriginal },
      error: null,
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("documento-integro", { status: 200 }),
    );

    const baixado = await baixarArquivoDrive("gdrive://file1");
    expect(baixado.size).toBe(original.size);

    mocks.invoke.mockResolvedValueOnce({
      data: { signedUrl: "https://example.supabase.co/functions/v1/gdrive-proxy/doc.pdf?id=file1&sig=abc", exp: 9999999999, hashSha256: hashOriginal },
      error: null,
    });
    fetchSpy.mockResolvedValueOnce(
      new Response("documento-adulterado", { status: 200 }),
    );

    await expect(baixarArquivoDrive("gdrive://file1")).rejects.toThrow(/SHA-256/i);
    fetchSpy.mockRestore();
  });

  it("suporta listagem paginada, exclusão controlada e restauração", async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: { files: [{ id: "m1", drive_file_id: "df1" }], total: 1, page: 2, pageSize: 10 },
      error: null,
    });
    const lista = await listarArquivosDrive({ modulo: "INSPECOES", page: 2, pageSize: 10, q: "sub" });
    expect(lista.page).toBe(2);
    expect(lista.files).toHaveLength(1);

    mocks.invoke.mockResolvedValueOnce({ data: { success: true, deleted: true }, error: null });
    await excluirArquivoDrive("gdrive://df1");
    expect(mocks.invoke).toHaveBeenLastCalledWith("gdrive-storage", {
      body: { action: "delete", id: "df1", permanent: false },
    });

    mocks.invoke.mockResolvedValueOnce({ data: { success: true, restored: true, metadado: { id: "m1", status: "ativo" } }, error: null });
    const rest = await restaurarArquivoDrive("gdrive://df1");
    expect(rest.status).toBe("ativo");
  });

  it("mantém retrocompatibilidade entre referências gdrive:// e sb:// legado", async () => {
    expect(isGDriveRef("gdrive://abc1234567890123")).toBe(true);
    expect(extrairDriveFileIdDeRef("gdrive://abc1234567890123")).toBe("abc1234567890123");
    expect(isInspecaoStoragePath("gdrive://abc1234567890123")).toBe(true);

    mocks.invoke.mockResolvedValueOnce({
      data: { signedUrl: "https://example.supabase.co/functions/v1/gdrive-proxy/foto.jpg?sig=ok", exp: 123456 },
      error: null,
    });
    const urlInspecao = await getInspecaoPhotoSignedUrl("gdrive://abc1234567890123", 600);
    expect(urlInspecao).toContain("gdrive-proxy");

    mocks.invoke.mockResolvedValueOnce({
      data: { signedUrl: "https://example.supabase.co/functions/v1/gdrive-proxy/pgr.pdf?sig=ok", exp: 123456 },
      error: null,
    });
    const urlDoc = await resolveDocumentoUrl({
      provider: "google_drive",
      driveFileId: "gdrive://abc1234567890123",
    });
    expect(urlDoc).toContain("gdrive-proxy");

    mocks.invoke.mockResolvedValueOnce({
      data: { url: "https://example.supabase.co/storage/v1/object/sign/sst-documentos/doc.pdf?token=xyz" },
      error: null,
    });
    const urlLegado = await resolveDocumentoUrl({
      provider: "supabase_storage",
      driveFileId: "sb://sst-documentos/emp/pdf/pgr/1/doc.pdf",
    });
    expect(urlLegado).toContain("storage/v1/object/sign");
    await expect(obterUrlTemporariaDrive("gdrive://abc1234567890123")).rejects.toThrow();
  });

  it("garante RLS multi-tenant na migration, ausência de links públicos e bloqueio de gdrive-token", () => {
    const migration = fs.readFileSync(
      path.resolve("supabase/migrations/20261224140000_google_drive_storage_metadados.sql"),
      "utf8",
    );
    expect(migration).toContain("ENABLE ROW LEVEL SECURITY");
    expect(migration).toContain("is_in_user_company_tree(auth.uid(), empresa_id)");
    expect(migration).toContain("is_usuario_ativo(auth.uid())");
    expect(migration).toContain("hash_sha256");

    const gdriveStorage = fs.readFileSync(
      path.resolve("supabase/functions/gdrive-storage/index.ts"),
      "utf8",
    );
    expect(gdriveStorage).toContain("lerSegredos");
    expect(gdriveStorage).not.toContain('type: "anyone"');
    expect(gdriveStorage).not.toContain("GOOGLE_OAUTH_REFRESH_TOKEN");

    const gdriveToken = fs.readFileSync(
      path.resolve("supabase/functions/gdrive-token/index.ts"),
      "utf8",
    );
    expect(gdriveToken).toContain("410");
    expect(gdriveToken).not.toContain("accessToken");

    const migrateFn = fs.readFileSync(
      path.resolve("supabase/functions/migrate-to-drive/index.ts"),
      "utf8",
    );
    expect(migrateFn).toContain("CONFIRMAR_EXCLUSAO_POS_VALIDACAO");
    expect(migrateFn).toContain("exigirAal2Obrigatorio");
    expect(migrateFn).not.toContain('type: "anyone"');

    // Regressão Falha A (audit_trigger + prefixo gdrive://) e Falha B (internal_document_versions tipado)
    expect(migration).toContain("audit_trigger()");
    const typesSource = fs.readFileSync(path.resolve("src/integrations/supabase/types.ts"), "utf8");
    expect(typesSource).toContain("arquivos_drive_metadados:");
    expect(typesSource).toContain("internal_document_versions:");
  });

  it("suporta leitura transparente de gdrive:// em solicitações de materiais", async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: { signedUrl: "https://example.supabase.co/functions/v1/gdrive-proxy/item.jpg?sig=ok", exp: 123456 },
      error: null,
    });
    const signed = await getSignedImageUrl("gdrive://1AbCdEfGhIjKlMnOpQrStUvWxYz", 300);
    expect(signed).toContain("gdrive-proxy");
  });

  it("executa retentativa em erro transitório de rede/503 e falha imediatamente em 403 cross-tenant", async () => {
    const content = new Blob(["ok-apos-retry"], { type: "application/pdf" });
    const hash = await calcularSha256Hex(content);
    expect(hash).toBeTruthy();

    mocks.invoke
      .mockRejectedValueOnce(new Error("HTTP 503 Service Unavailable"))
      .mockResolvedValueOnce({
        data: { signedUrl: "https://example.supabase.co/functions/v1/gdrive-proxy/doc.pdf?sig=ok", exp: 9999999999, hashSha256: hash },
        error: null,
      });

    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("erro temporario", { status: 503 }))
      .mockResolvedValueOnce(new Response("ok-apos-retry", { status: 200 }));

    const res = await baixarArquivoDrive("gdrive://file-retry");
    expect(res.size).toBe(content.size);
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    mocks.invoke.mockResolvedValueOnce({
      data: { error: "Acesso negado a arquivo de outra empresa" },
      error: { message: "Edge Function returned a non-2xx status code" },
    });
    await expect(obterUrlTemporariaDrive("gdrive://arquivo-empresa-b")).rejects.toThrow(/outra empresa/i);
    expect(mocks.invoke).toHaveBeenCalledTimes(3); // 403 não faz retentativa infinita
    fetchSpy.mockRestore();
  });

  it("garante bloqueio de mutação direta em arquivos_drive_metadados, auditoria de leitura, retry 401 e verificação pós-cópia na migração", () => {
    const migration = fs.readFileSync(
      path.resolve("supabase/migrations/20261224140000_google_drive_storage_metadados.sql"),
      "utf8",
    );
    expect(migration).toContain("idx_arquivos_drive_origem_unica");
    expect(migration).toMatch(/FOR INSERT[\s\S]*is_super_admin\(auth\.uid\(\)\)/);
    expect(migration).toMatch(/FOR UPDATE[\s\S]*is_super_admin\(auth\.uid\(\)\)/);

    const gdriveStorage = fs.readFileSync(
      path.resolve("supabase/functions/gdrive-storage/index.ts"),
      "utf8",
    );
    expect(gdriveStorage).toContain("DRIVE_SIGN");
    expect(gdriveStorage).toContain("DRIVE_DOWNLOAD");
    expect(gdriveStorage).toContain("DRIVE_VIEW");
    expect(gdriveStorage).toContain("deduplicar");

    const sharedDrive = fs.readFileSync(
      path.resolve("supabase/functions/_shared/googleDrive.ts"),
      "utf8",
    );
    expect(sharedDrive).toContain("fetchDriveComRetentativa");
    expect(sharedDrive).toContain("resp.status === 401");

    const migrateFn = fs.readFileSync(
      path.resolve("supabase/functions/migrate-to-drive/index.ts"),
      "utf8",
    );
    expect(migrateFn).toContain("verifyDownload");
    expect(migrateFn).toContain("calcularSha256Hex(downloadedBytes)");

    const levantamento = fs.readFileSync(
      path.resolve("src/pages/campo/LevantamentoCampo.tsx"),
      "utf8",
    );
    expect(levantamento).toContain("enviarArquivoDrive");
    expect(levantamento).toContain("openDocumentoSeguro");
  });

  it("renova access_token após HTTP 401, falha em invalid_grant e respeita limite de retentativas no backend Drive", async () => {
    const segredos = {
      client_id: "cid-teste",
      client_secret: "csec-teste",
      refresh_token: "rtok-teste",
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // 1. Renovação automática em HTTP 401 -> token refresh -> sucesso na tentativa 2
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ access_token: "token-renovado" }), { status: 200 }),
    );
    const execMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("unauthorized", { status: 401 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));

    const ret = await fetchDriveComRetentativa(execMock, "token-expirado", segredos, 3);
    expect(ret.tokenAtual).toBe("token-renovado");
    expect(ret.response.status).toBe(200);
    expect(execMock).toHaveBeenCalledTimes(2);

    // 2. Falha de autenticação (invalid_grant) durante renovação lança erro amigável
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }),
    );
    await expect(tokenDeAcesso(segredos)).rejects.toThrow(/expirou ou foi retirada/i);

    // 3. Limite de retentativas em 503 respeitado (maxTentativas = 3)
    const exec503 = vi.fn().mockImplementation(async () => new Response("unavailable", { status: 503 }));
    const ret503 = await fetchDriveComRetentativa(exec503, "token-ok", segredos, 3);
    expect(ret503.response.status).toBe(503);
    expect(exec503).toHaveBeenCalledTimes(3);

    fetchSpy.mockRestore();
  });

  it("gera SHA-256 idêntico entre origem (navegador) e destino (backend Drive)", async () => {
    const texto = "conteudo-binario-sso-validacao-2026";
    const blobOrigem = new Blob([texto], { type: "application/pdf" });
    const bytesDestino = new TextEncoder().encode(texto);

    const hashOrigem = await calcularSha256Hex(blobOrigem);
    const hashDestino = await calcularSha256HexServidor(bytesDestino);

    expect(hashOrigem).toBeTruthy();
    expect(hashOrigem).toBe(hashDestino);
  });
});
