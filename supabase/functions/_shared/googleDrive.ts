/**
 * Camada única do Google Drive no servidor (Vault + Drive API v3).
 *
 * Os segredos (Client ID/Secret e refresh_token) ficam no Vault e são lidos
 * pela função drive_segredos(), executável apenas com service_role.
 * Escopo drive.file: o sistema só enxerga pastas e arquivos criados por ele.
 */
interface AdminRpcClient {
  rpc: (fn: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export const ESCOPO = "https://www.googleapis.com/auth/drive.file openid email";
export const NOME_DA_PASTA = "SafetySoluções - Backups";
export const PASTA_RAIZ_STORAGE = "EPISAFETY";

export const MODULOS_DRIVE = [
  "DOCUMENTOS",
  "ENTREGAS_EPI",
  "INSPECOES",
  "ASO",
  "TREINAMENTOS",
  "RELATORIOS_PDF",
  "FOTOS",
  "BACKUPS",
  "DOCUMENTOS_GERAIS",
] as const;

export type ModuloDrive = typeof MODULOS_DRIVE[number];

export interface Segredos {
  client_id: string | null;
  client_secret: string | null;
  refresh_token: string | null;
}

export interface OpcoesDriveResiliente {
  segredos?: Segredos;
  maxTentativas?: number;
  baseBackoffMs?: number;
  onTokenRenovado?: (token: string) => void;
}

export async function lerSegredos(admin: AdminRpcClient): Promise<Segredos> {
  const { data, error } = await admin.rpc("drive_segredos");
  if (error) throw new Error(`segredos do Drive: ${error.message}`);
  return (data || { client_id: null, client_secret: null, refresh_token: null }) as Segredos;
}

/** Troca o token de longa duração por um access_token temporário (~1 hora). */
export async function tokenDeAcesso(s: Segredos): Promise<string> {
  if (!s?.client_id || !s?.client_secret || !s?.refresh_token) {
    throw new Error("Google Drive não está conectado no Vault (Admin → Backups).");
  }
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: s.client_id,
      client_secret: s.client_secret,
      refresh_token: s.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) {
    throw new Error(
      d.error === "invalid_grant"
        ? "A autorização do Google expirou ou foi retirada. Conecte o Google Drive de novo na tela de Backups."
        : `Google recusou o acesso: ${d.error_description || d.error || r.status}`,
    );
  }
  return d.access_token;
}

const aspas = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

/** Normaliza qualquer apelido de pasta/módulo para a árvore oficial EPISAFETY. */
export function normalizarModuloDrive(folder?: string | null): ModuloDrive {
  const raw = (folder || "").trim().toUpperCase();
  if ((MODULOS_DRIVE as readonly string[]).includes(raw)) {
    return raw as ModuloDrive;
  }
  if (/ENTREGA|EPI|FICHA|ASSINATURA|RECONHECIMENTO/.test(raw)) return "ENTREGAS_EPI";
  if (/INSPEC|EXTINTOR|SUBESTAC|CONFORMIDAD/.test(raw)) return "INSPECOES";
  if (/ASO|PCMSO|EXAME|SAUDE/.test(raw)) return "ASO";
  if (/TREINA|VIDEO|CERTIFICADO|DDS/.test(raw)) return "TREINAMENTOS";
  if (/RELATORIO|PDF|PGR|LTCAT|PPP|LAUDO|OS/.test(raw)) return "RELATORIOS_PDF";
  if (/FOTO|IMAGEM|LOGO|AVATAR/.test(raw)) return "FOTOS";
  if (/BACKUP/.test(raw)) return "BACKUPS";
  if (/DOC/.test(raw)) return "DOCUMENTOS";
  return "DOCUMENTOS_GERAIS";
}

export function montarSegmentosDrive(empresaId: string, modulo: ModuloDrive): string[] {
  if (modulo === "BACKUPS") return [PASTA_RAIZ_STORAGE, "BACKUPS", empresaId];
  if (modulo === "DOCUMENTOS_GERAIS") return [PASTA_RAIZ_STORAGE, "DOCUMENTOS_GERAIS", empresaId];
  return [PASTA_RAIZ_STORAGE, "EMPRESAS", empresaId, modulo];
}

export function montarCaminhoLogico(empresaId: string, modulo: ModuloDrive, nomeArmazenado: string): string {
  return [...montarSegmentosDrive(empresaId, modulo), nomeArmazenado].join("/");
}

/** Acha (ou cria) uma pasta pelo nome dentro de outra (com retry opcional para 401/429/5xx). */
export async function garantirPasta(
  token: string,
  nome: string,
  pai?: string | null,
  opcoes?: OpcoesDriveResiliente,
): Promise<string> {
  const q = `name='${aspas(nome)}' and mimeType='application/vnd.google-apps.folder' and trashed=false` +
    (pai ? ` and '${pai}' in parents` : " and 'root' in parents");

  const buscaRes = await fetchDriveComRetentativa(
    (tk) =>
      fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        { headers: { Authorization: `Bearer ${tk}` } },
      ),
    token,
    opcoes?.segredos,
    opcoes?.maxTentativas ?? 3,
    opcoes?.baseBackoffMs ?? 300,
  );
  opcoes?.onTokenRenovado?.(buscaRes.tokenAtual);
  const achou = await buscaRes.response.json().catch(() => ({}));
  if (!buscaRes.response.ok) {
    throw new Error(`buscar pasta "${nome}": HTTP ${buscaRes.response.status} ${JSON.stringify(achou).slice(0, 200)}`);
  }
  if (achou?.files?.[0]?.id) return achou.files[0].id;

  const criaRes = await fetchDriveComRetentativa(
    (tk) =>
      fetch("https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true", {
        method: "POST",
        headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: nome, mimeType: "application/vnd.google-apps.folder", ...(pai ? { parents: [pai] } : {}) }),
      }),
    buscaRes.tokenAtual,
    opcoes?.segredos,
    opcoes?.maxTentativas ?? 3,
    opcoes?.baseBackoffMs ?? 300,
  );
  opcoes?.onTokenRenovado?.(criaRes.tokenAtual);
  const criada = await criaRes.response.json().catch(() => ({}));
  if (!criaRes.response.ok || !criada.id) {
    throw new Error(`criar pasta "${nome}": HTTP ${criaRes.response.status} ${JSON.stringify(criada).slice(0, 200)}`);
  }
  return criada.id;
}

/** Garante toda a hierarquia de pastas e devolve o ID da pasta final. */
export async function garantirCaminho(
  token: string,
  segmentos: string[],
  opcoes?: OpcoesDriveResiliente,
): Promise<string> {
  let atual: string | null = null;
  let tokenAtual = token;
  for (const seg of segmentos.filter(Boolean)) {
    atual = await garantirPasta(tokenAtual, seg, atual, {
      ...opcoes,
      onTokenRenovado: (tk) => {
        tokenAtual = tk;
        opcoes?.onTokenRenovado?.(tk);
      },
    });
  }
  if (!atual) throw new Error("Caminho de pasta inválido");
  return atual;
}

/**
 * Envia um arquivo privado (envio "retomável", aceita qualquer tamanho).
 * Trata HTTP 401 (refresh OAuth), 429 e 5xx com retentativas limitadas.
 * Nunca cria permissão pública `anyone`.
 */
export async function enviarArquivo(
  token: string,
  pasta: string,
  nome: string,
  conteudo: Uint8Array,
  tipo: string,
  substituir?: string,
  opcoes?: OpcoesDriveResiliente,
): Promise<string> {
  const maxTentativas = Math.max(1, opcoes?.maxTentativas ?? 3);
  const baseBackoffMs = Math.max(0, opcoes?.baseBackoffMs ?? 300);
  let tokenAtual = token;

  for (let tentativa = 0; tentativa < maxTentativas; tentativa++) {
    try {
      const inicio = await fetch(
        substituir
          ? `https://www.googleapis.com/upload/drive/v3/files/${substituir}?uploadType=resumable&fields=id&supportsAllDrives=true`
          : "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id&supportsAllDrives=true",
        {
          method: substituir ? "PATCH" : "POST",
          headers: {
            Authorization: `Bearer ${tokenAtual}`,
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": tipo,
            "X-Upload-Content-Length": String(conteudo.length),
          },
          body: JSON.stringify(substituir ? { name: nome } : { name: nome, parents: [pasta] }),
        },
      );

      if (inicio.status === 401 && opcoes?.segredos && tentativa + 1 < maxTentativas) {
        await inicio.body?.cancel().catch(() => {});
        tokenAtual = await tokenDeAcesso(opcoes.segredos);
        opcoes?.onTokenRenovado?.(tokenAtual);
        continue;
      }
      if ((inicio.status === 429 || inicio.status >= 500) && tentativa + 1 < maxTentativas) {
        await inicio.body?.cancel().catch(() => {});
        await aguardarBackoff(inicio.headers.get("retry-after"), tentativa, baseBackoffMs);
        continue;
      }
      if (!inicio.ok) {
        throw new ErroNaoRetentavel(
          `iniciar envio de ${nome}: HTTP ${inicio.status} ${(await inicio.text()).slice(0, 200)}`,
        );
      }
      await inicio.body?.cancel().catch(() => {});
      const destino = inicio.headers.get("location");
      if (!destino) throw new ErroNaoRetentavel(`iniciar envio de ${nome}: sem endereço de envio`);

      const envio = await fetch(destino, { method: "PUT", headers: { "Content-Type": tipo }, body: conteudo });
      if (envio.status === 401 && opcoes?.segredos && tentativa + 1 < maxTentativas) {
        await envio.body?.cancel().catch(() => {});
        tokenAtual = await tokenDeAcesso(opcoes.segredos);
        opcoes?.onTokenRenovado?.(tokenAtual);
        continue;
      }
      if ((envio.status === 429 || envio.status >= 500) && tentativa + 1 < maxTentativas) {
        await envio.body?.cancel().catch(() => {});
        await aguardarBackoff(envio.headers.get("retry-after"), tentativa, baseBackoffMs);
        continue;
      }
      const d = await envio.json().catch(() => ({}));
      if (!envio.ok || !d.id) {
        throw new ErroNaoRetentavel(`enviar ${nome}: HTTP ${envio.status} ${JSON.stringify(d).slice(0, 200)}`);
      }
      return d.id;
    } catch (err) {
      if (
        err instanceof ErroNaoRetentavel ||
        (err instanceof Error && /Autorização do Google expirou|invalid_grant/i.test(err.message))
      ) {
        throw err;
      }
      if (tentativa + 1 >= maxTentativas) throw err;
      await aguardarBackoff(null, tentativa, baseBackoffMs);
    }
  }

  throw new Error(`Falha ao enviar ${nome} ao Google Drive após ${maxTentativas} tentativas`);
}

export async function baixarArquivoDrive(
  token: string,
  fileId: string,
  rangeHeader?: string,
): Promise<Response> {
  return await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(rangeHeader ? { Range: rangeHeader } : {}),
      },
    },
  );
}

class ErroNaoRetentavel extends Error {}

async function aguardarBackoff(retryAfterHeader: string | null, tentativa: number, baseMs: number) {
  if (baseMs <= 0) return;
  const retrySec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
  const atraso = Number.isFinite(retrySec) && retrySec > 0
    ? Math.min(retrySec * 1000, 5000)
    : baseMs * Math.pow(2, tentativa);
  await new Promise((r) => setTimeout(r, atraso));
}

/**
 * Executa operação na Google Drive API com retentativa exponencial para falhas
 * transitórias (429/5xx/rede) e renovação automática de access_token em 401.
 */
export async function fetchDriveComRetentativa(
  exec: (token: string) => Promise<Response>,
  tokenInicial: string,
  segredos?: Segredos,
  maxTentativas = 3,
  baseBackoffMs = 300,
): Promise<{ response: Response; tokenAtual: string }> {
  let tokenAtual = tokenInicial;
  const limite = Math.max(1, maxTentativas);
  for (let tentativa = 0; tentativa < limite; tentativa++) {
    try {
      const resp = await exec(tokenAtual);
      if (resp.status === 401 && segredos && tentativa + 1 < limite) {
        await resp.body?.cancel().catch(() => {});
        tokenAtual = await tokenDeAcesso(segredos);
        continue;
      }
      if ((resp.status === 429 || resp.status >= 500) && tentativa + 1 < limite) {
        await resp.body?.cancel().catch(() => {});
        await aguardarBackoff(resp.headers.get("retry-after"), tentativa, baseBackoffMs);
        continue;
      }
      return { response: resp, tokenAtual };
    } catch (err) {
      if (err instanceof Error && /Autorização do Google expirou|invalid_grant/i.test(err.message)) {
        throw err;
      }
      if (tentativa + 1 >= limite) throw err;
      await aguardarBackoff(null, tentativa, baseBackoffMs);
    }
  }
  throw new Error("Falha de comunicação com o Google Drive após retentativas");
}

export async function obterMetadadosDrive(
  token: string,
  fileId: string,
  opcoes?: OpcoesDriveResiliente,
) {
  const { response: res, tokenAtual } = await fetchDriveComRetentativa(
    (tk) =>
      fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,trashed,sha256Checksum&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${tk}` } },
      ),
    token,
    opcoes?.segredos,
    opcoes?.maxTentativas ?? 3,
    opcoes?.baseBackoffMs ?? 300,
  );
  opcoes?.onTokenRenovado?.(tokenAtual);
  if (!res.ok) return null;
  return await res.json();
}

export async function alterarLixeiraDrive(
  token: string,
  fileId: string,
  trashed: boolean,
  opcoes?: OpcoesDriveResiliente,
): Promise<void> {
  const { response: res, tokenAtual } = await fetchDriveComRetentativa(
    (tk) =>
      fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
          body: JSON.stringify({ trashed }),
        },
      ),
    token,
    opcoes?.segredos,
    opcoes?.maxTentativas ?? 3,
    opcoes?.baseBackoffMs ?? 300,
  );
  opcoes?.onTokenRenovado?.(tokenAtual);
  if (!res.ok && res.status !== 404) {
    throw new Error(`Alterar lixeira no Drive falhou: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
}

export async function apagar(
  token: string,
  id: string,
  opcoes?: OpcoesDriveResiliente,
): Promise<void> {
  const { response: r, tokenAtual } = await fetchDriveComRetentativa(
    (tk) =>
      fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?supportsAllDrives=true`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${tk}` },
      }),
    token,
    opcoes?.segredos,
    opcoes?.maxTentativas ?? 3,
    opcoes?.baseBackoffMs ?? 300,
  );
  opcoes?.onTokenRenovado?.(tokenAtual);
  if (!r.ok && r.status !== 404) {
    const detalhe = (await r.text().catch(() => "")).slice(0, 200);
    throw new Error(`Excluir no Google Drive (${id}): HTTP ${r.status}${detalhe ? ` ${detalhe}` : ""}`);
  }
  await r.body?.cancel().catch(() => {});
}

export async function calcularSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
