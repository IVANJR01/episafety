import { describe, it, expect, vi } from "vitest";
import {
  autorizarGdriveProxy,
  gerarAssinaturaHmac,
  paginarInspecoesSubestacao,
  paginarTabelaEmpresas,
  urlContemFileIdExato,
  type GdriveAuthDeps,
} from "../../supabase/functions/gdrive-proxy/auth";

const SECRET = "segredo-hmac-teste-32-bytes-seguro";
const FILE_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz";
const EMP_A = "aaaa1111-0000-0000-0000-0000000000a1";
const EMP_B = "bbbb2222-0000-0000-0000-0000000000b2";
const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_SEM_VINCULO = "99999999-9999-9999-9999-999999999999";
const NOW = 1_800_000_000;

function makeDeps(overrides: Partial<GdriveAuthDeps> = {}): GdriveAuthDeps {
  return {
    signingSecret: SECRET,
    anonKey: "anon-key-publica",
    nowSec: () => NOW,
    checkRateLimit: vi.fn(async () => ({ allowed: true })),
    verifyUserJwt: vi.fn(async (token) => (token === "jwt-user-a" ? USER_A : token === "jwt-sem-vinculo" ? USER_SEM_VINCULO : null)),
    getFileEmpresaIds: vi.fn(async (fid) => (fid === FILE_ID ? [EMP_B] : [])),
    isUserInEmpresa: vi.fn(async (uid, empId) => uid === USER_A && empId === EMP_A),
    ...overrides,
  };
}

describe("gdrive-proxy — 8 testes obrigatórios de isolamento multi-tenant, HMAC e fail-closed", () => {
  it("1. Empresa A tentando acessar arquivo da Empresa B retorna 403", async () => {
    const req = new Request(`https://api.test/functions/v1/gdrive-proxy?id=${FILE_ID}&raw=1`, {
      headers: { Authorization: "Bearer jwt-user-a" },
    });
    const res = await autorizarGdriveProxy(req, FILE_ID, "gdrive-proxy:ip:1.2.3.4", makeDeps());
    expect(res).toEqual({
      ok: false,
      status: 403,
      error: "Usuário sem permissão para acessar arquivos desta empresa",
    });
  });

  it("2. Usuário autenticado sem vínculo empresarial retorna 403", async () => {
    const req = new Request(`https://api.test/functions/v1/gdrive-proxy?id=${FILE_ID}&raw=1`, {
      headers: { Authorization: "Bearer jwt-sem-vinculo" },
    });
    const res = await autorizarGdriveProxy(
      req,
      FILE_ID,
      "gdrive-proxy:ip:1.2.3.4",
      makeDeps({ getFileEmpresaIds: async () => [EMP_A] }),
    );
    expect(res).toEqual({
      ok: false,
      status: 403,
      error: "Usuário sem permissão para acessar arquivos desta empresa",
    });
  });

  it("3. URL assinada com HMAC adulterado retorna 403", async () => {
    const exp = NOW + 300;
    const sigValida = await gerarAssinaturaHmac(FILE_ID, EMP_B, exp, SECRET);
    const sigAdulterada = `${sigValida.slice(0, -2)}00`;
    const req = new Request(
      `https://api.test/functions/v1/gdrive-proxy/media?id=${FILE_ID}&emp=${EMP_B}&exp=${exp}&sig=${sigAdulterada}&raw=1`,
    );
    const res = await autorizarGdriveProxy(req, FILE_ID, "gdrive-proxy:ip:1.2.3.4", makeDeps());
    expect(res).toEqual({ ok: false, status: 403, error: "Assinatura HMAC inválida" });
  });

  it("4. URL assinada expirada retorna 403", async () => {
    const exp = NOW - 10;
    const sig = await gerarAssinaturaHmac(FILE_ID, EMP_B, exp, SECRET);
    const req = new Request(
      `https://api.test/functions/v1/gdrive-proxy/media?id=${FILE_ID}&emp=${EMP_B}&exp=${exp}&sig=${sig}&raw=1`,
    );
    const res = await autorizarGdriveProxy(req, FILE_ID, "gdrive-proxy:ip:1.2.3.4", makeDeps());
    expect(res).toEqual({ ok: false, status: 403, error: "URL assinada expirada" });
  });

  it("5. HMAC válido vinculado à empresa errada retorna 403", async () => {
    const exp = NOW + 300;
    const sigEmpA = await gerarAssinaturaHmac(FILE_ID, EMP_A, exp, SECRET);
    const req = new Request(
      `https://api.test/functions/v1/gdrive-proxy/media?id=${FILE_ID}&emp=${EMP_A}&exp=${exp}&sig=${sigEmpA}&raw=1`,
    );
    const res = await autorizarGdriveProxy(req, FILE_ID, "gdrive-proxy:ip:1.2.3.4", makeDeps());
    expect(res).toEqual({
      ok: false,
      status: 403,
      error: "Arquivo não pertence à empresa informada na assinatura",
    });
  });

  it("6. RPC de rate limit indisponível retorna 503 (fail-closed) e excedido retorna 429", async () => {
    const req = new Request(`https://api.test/functions/v1/gdrive-proxy?id=${FILE_ID}`);
    const res503 = await autorizarGdriveProxy(
      req,
      FILE_ID,
      "gdrive-proxy:ip:1.2.3.4",
      makeDeps({ checkRateLimit: async () => ({ allowed: false, reason: "unavailable" }) }),
    );
    expect(res503).toEqual({ ok: false, status: 503, error: "Serviço de controle de taxa indisponível" });

    const res429 = await autorizarGdriveProxy(
      req,
      FILE_ID,
      "gdrive-proxy:ip:1.2.3.4",
      makeDeps({ checkRateLimit: async () => ({ allowed: false, reason: "rate_limit" }) }),
    );
    expect(res429).toEqual({ ok: false, status: 429, error: "Limite de requisições excedido" });
  });

  it("7. Requisição sem JWT e sem assinatura (inclusive com Origin forjada) retorna 401", async () => {
    const req = new Request(`https://api.test/functions/v1/gdrive-proxy?id=${FILE_ID}&raw=1`, {
      headers: { Origin: "https://safetysolucoes.com", Referer: "https://safetysolucoes.com/" },
    });
    const res = await autorizarGdriveProxy(req, FILE_ID, "gdrive-proxy:ip:1.2.3.4", makeDeps());
    expect(res).toEqual({ ok: false, status: 401, error: "Autenticação ou URL assinada obrigatória" });
  });

  it("8. Assinatura HMAC válida e dentro do prazo para a empresa dona autoriza (ok: true)", async () => {
    const exp = NOW + 300;
    const sig = await gerarAssinaturaHmac(FILE_ID, EMP_B, exp, SECRET);
    const req = new Request(
      `https://api.test/functions/v1/gdrive-proxy/media?id=${FILE_ID}&emp=${EMP_B}&exp=${exp}&sig=${sig}&raw=1`,
    );
    const res = await autorizarGdriveProxy(req, FILE_ID, "gdrive-proxy:ip:1.2.3.4", makeDeps());
    expect(res).toEqual({ ok: true, mode: "hmac", empresaId: EMP_B });
  });

  it("9. Paginação em inspecoes_subestacao encontra registro na página 2, suporta múltiplas empresas e evita falso positivo por substring", async () => {
    const fetchPage = vi.fn(async (from: number) => {
      if (from === 0) {
        return [
          { empresa_id: EMP_A, fotos: [`https://drive.google.com/uc?id=${FILE_ID}EXTRA_CHARS`] }, // substring apenas -> falso positivo bloqueado
          { empresa_id: EMP_A, fotos: ["https://storage.supabase.co/outro.jpg"] },
        ];
      }
      if (from === 2) {
        return [
          { empresa_id: EMP_B, fotos: [`https://drive.google.com/uc?export=view&id=${FILE_ID}`] },
        ];
      }
      return [];
    });

    const ids = await paginarInspecoesSubestacao(fetchPage, FILE_ID, 2);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(ids).toEqual([EMP_B]);
    expect(urlContemFileIdExato(`https://drive.google.com/uc?id=${FILE_ID}EXTRA`, FILE_ID)).toBe(false);
    expect(urlContemFileIdExato(`https://drive.google.com/file/d/${FILE_ID}/view`, FILE_ID)).toBe(true);
  });

  it("10. Arquivo sem titularidade resulta em negação (403) mesmo para usuário autenticado", async () => {
    const req = new Request(`https://api.test/functions/v1/gdrive-proxy?id=${FILE_ID}`, {
      headers: { Authorization: "Bearer jwt-user-a" },
    });
    const res = await autorizarGdriveProxy(
      req,
      FILE_ID,
      "gdrive-proxy:ip:1.2.3.4",
      makeDeps({ getFileEmpresaIds: async () => [] }),
    );
    expect(res).toEqual({
      ok: false,
      status: 403,
      error: "Arquivo não autorizado ou não vinculado a nenhuma empresa",
    });
  });

  it("11. Reconhece diferentes formatos de URL do Google Drive e URLs codificadas sem falso positivo", () => {
    expect(urlContemFileIdExato(`https://drive.google.com/open?id=${FILE_ID}`, FILE_ID)).toBe(true);
    expect(urlContemFileIdExato(`https://drive.google.com/uc?export=view&id=${FILE_ID}`, FILE_ID)).toBe(true);
    expect(urlContemFileIdExato(`https://drive.google.com/file/d/${FILE_ID}/view?usp=sharing`, FILE_ID)).toBe(true);
    expect(urlContemFileIdExato(encodeURIComponent(`https://drive.google.com/uc?id=${FILE_ID}&export=download`), FILE_ID)).toBe(true);
    expect(urlContemFileIdExato(encodeURIComponent(`https://drive.google.com/uc?id=${FILE_ID}999`), FILE_ID)).toBe(false);
  });

  it("12. Paginação segura em tabelas com mais de 200 registros localiza titularidade além da primeira página", async () => {
    const page1 = Array.from({ length: 200 }, (_, i) => ({ id: `row-${i}`, empresa_id: EMP_A, url: "https://outro.local/x" }));
    const page2 = [{ id: "row-201", empresa_id: EMP_B, url: `https://drive.google.com/uc?id=${FILE_ID}` }];
    const fetchPage = vi.fn(async (from: number) => (from === 0 ? page1 : from === 200 ? page2 : []));

    const ids = await paginarTabelaEmpresas(
      fetchPage,
      (r) => (urlContemFileIdExato(r.url, FILE_ID) ? r.empresa_id : null),
      200,
    );
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(ids).toEqual([EMP_B]);
  });
});
