/**
 * Backup diário Drive-first com proteção contra duplicação no Supabase Storage.
 *
 * Modos (corpo JSON `{ modo, dia, confirmar_limpeza, dias_locais_manter, limit }`):
 *  - "completo": gera snapshot das tabelas em buffer temporário (diario/AAAA-MM-DD)
 *    com retomada incremental de tabelas faltantes e orçamento separado do Drive;
 *    com Drive conectado, não espelha em backups-sistema/arquivos e delega ao
 *    ciclo incremental do Drive quando o dump consumir quase todo o tempo;
 *  - "arquivos": com Drive conectado, envia arquivos novos/alterados direto dos
 *    buckets de origem para o Drive sem criar espelho em backups-sistema/arquivos;
 *  - "drive": envia/retoma dias (com idempotência antes de baixar do Storage) e
 *    arquivos operacionais, valida tamanho + SHA-256, expira pastas de dias no
 *    Drive via `drive_pai_id` e verifica recuperação real quando houver tempo;
 *  - "verificar_recuperacao": testa restauração real (leitura + SHA-256) de todos
 *    os artefatos do manifesto do dia e de arquivos operacionais pendentes;
 *  - "limpar_espelho_validado": ação explícita (super admin + AAL2 + frase exata)
 *    que filtra primeiro espelhos válidos com recuperação comprovada, valida cada
 *    item individualmente no Drive e só então remove em lote seguro;
 *  - "links": retorna os dias locais e URLs assinadas temporárias (1h) para ZIP.
 */
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { resolveCors } from "../_shared/cors.ts";
import { exigirAal2Obrigatorio } from "../_shared/aal2.ts";
import {
  NOME_DA_PASTA,
  garantirPasta,
  lerSegredos,
  obterMetadadosDrive,
  tokenDeAcesso,
} from "../_shared/googleDrive.ts";
import {
  type ArtefatoDia,
  type CursorAuditLog,
  type ManifestoTabelaLotes,
  type RegistroBackupEnviado,
  compactarGzipBytes,
  decidirPoliticaBackup,
  deveInserirErroOauth,
  driveEstaConectado,
  enviarComIntegridadeDrive,
  enviarDiaBackupDrive,
  expirarDiasAntigosNoDrive,
  exportarTabelaEmLotes,
  montarQueryPostgrestLote,
  normalizarTimestampCursor,
  paginarConsultaEnviados,
  planejarOrcamentoExecucao,
  recuperarBackupDiaDrive,
  selecionarDiasLocaisElegiveisLimpeza,
  selecionarEspelhosElegiveisLimpeza,
  verificarRecuperacaoArquivoDrive,
} from "../_shared/backupDriveCore.ts";

const PASTA = "backups-sistema";
const DIAS_GUARDADOS = 30;
const DIAS_BUFFER_LOCAL_COM_DRIVE = 2;
const TEMPO_MAX_DUMP_MS = 85_000;
const TEMPO_LIMITE_GLOBAL_MS = 115_000;
const BYTES_MAX_POR_EXECUCAO = 80 * 1024 * 1024;
const LINHAS_POR_PAGINA = 1000;
const ARQUIVOS_EM_PARALELO = 12;
const LOCK_BACKUP = "backup-diario:principal";
const FRASE_CONFIRMACAO_LIMPEZA = "CONFIRMAR_LIMPEZA_BACKUP_LOCAL_VALIDADO";

const json = (cors: Record<string, string>, corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

function hojeBrasilia(): string {
  return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
}

async function autorizado(
  req: Request,
  admin: SupabaseClient,
): Promise<{ ok: boolean; viaCron: boolean; userId: string | null; status?: number; error?: string }> {
  const chave = req.headers.get("x-chave-backup");
  if (chave) {
    const { data } = await admin.rpc("backup_chave_confere", { chave });
    return { ok: data === true, viaCron: true, userId: null, status: 401, error: "Não autorizado" };
  }
  const auth = req.headers.get("Authorization");
  if (!auth) return { ok: false, viaCron: false, userId: null, status: 401, error: "Não autorizado" };
  const usuario = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: u } = await usuario.auth.getUser();
  if (!u?.user) return { ok: false, viaCron: false, userId: null, status: 401, error: "Não autorizado" };
  const { data: ehAdmin } = await admin.rpc("is_super_admin", { _user_id: u.user.id });
  if (ehAdmin !== true) {
    return { ok: false, viaCron: false, userId: u.user.id, status: 403, error: "Acesso restrito ao administrador" };
  }

  const token = auth.replace(/^Bearer\s+/i, "");
  const aalCheck = await exigirAal2Obrigatorio(admin, u.user.id, token);
  return {
    ok: aalCheck.ok,
    viaCron: false,
    userId: u.user.id,
    status: aalCheck.ok ? 200 : aalCheck.status,
    error: aalCheck.ok ? undefined : aalCheck.error,
  };
}

const enc = new TextEncoder();
const gzip = compactarGzipBytes;

/** B1: Lista pastas no Storage com paginação completa de 1000 itens por página. */
async function listarPastaStorageCompleta(admin: SupabaseClient, pasta: string, prefixo: string) {
  const tudo: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(pasta).list(prefixo, { limit: 1000, offset });
    if (error) throw new Error(`listar ${pasta}/${prefixo}: ${error.message}`);
    const pagina = data || [];
    tudo.push(...pagina);
    if (pagina.length < 1000) return tudo;
  }
}

/** Lista arquivos de tabelas do dia incluindo subpastas de lotes (ex.: tabelas/audit_log/*). */
async function listarArquivosPastaTabelas(admin: SupabaseClient, dia: string) {
  const baseTabelas = `diario/${dia}/tabelas`;
  const entradas = await listarPastaStorageCompleta(admin, PASTA, baseTabelas);
  const arquivos: Array<{ nomeRelativo: string; storagePath: string; item: any }> = [];

  for (const entrada of entradas) {
    if (entrada.id) {
      arquivos.push({
        nomeRelativo: `tabelas/${entrada.name}`,
        storagePath: `${baseTabelas}/${entrada.name}`,
        item: entrada,
      });
      continue;
    }
    const subitens = await listarPastaStorageCompleta(admin, PASTA, `${baseTabelas}/${entrada.name}`).catch(() => []);
    for (const sub of subitens) {
      if (!sub.id) continue;
      arquivos.push({
        nomeRelativo: `tabelas/${entrada.name}/${sub.name}`,
        storagePath: `${baseTabelas}/${entrada.name}/${sub.name}`,
        item: sub,
      });
    }
  }

  return arquivos;
}

async function buscarPaginaAuditLog(opts: {
  cursor: CursorAuditLog | null;
  corteTimestamp: string | null;
  limite: number;
}): Promise<Array<{ id: string; occurred_at: string } & Record<string, unknown>>> {
  const url = Deno.env.get("SUPABASE_URL")!;
  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const qs = montarQueryPostgrestLote({
    cursor: opts.cursor,
    corteTimestamp: opts.corteTimestamp,
    limite: opts.limite,
  });
  const r = await fetch(`${url}/rest/v1/audit_log?${qs}`, {
    headers: {
      apikey: chave,
      Authorization: `Bearer ${chave}`,
    },
  });
  if (!r.ok) {
    throw new Error(`audit_log: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
  const rows = await r.json();
  return Array.isArray(rows) ? rows : [];
}

async function backupAuditLogEmLotes(
  admin: SupabaseClient,
  dia: string,
  inicio: number,
  corteSnapshot: string,
) {
  const base = `diario/${dia}`;
  const pastaRelativaBase = "tabelas/audit_log";
  const caminhoManifesto = `${base}/${pastaRelativaBase}/manifesto.json`;

  const res = await exportarTabelaEmLotes({
    tabela: "audit_log",
    pastaRelativaBase,
    corteTimestamp: corteSnapshot,
    tamanhoLoteRegistros: 250,
    tamanhoPaginaLeitura: 200,
    maxBytesBrutosPorLote: 1_500_000,
    devePararPorTempo: () => Date.now() - inicio > TEMPO_MAX_DUMP_MS,
    buscarPagina: buscarPaginaAuditLog,
    carregarManifestoExistente: async () => {
      const dl = await admin.storage.from(PASTA).download(caminhoManifesto);
      if (dl.error || !dl.data) return null;
      const parsed = JSON.parse(await dl.data.text()) as ManifestoTabelaLotes;
      return parsed?.versao === 1 ? parsed : null;
    },
    gravarParte: async (caminhoRelativo, conteudoGz) => {
      const up = await admin.storage.from(PASTA).upload(`${base}/${caminhoRelativo}`, conteudoGz, {
        contentType: "application/gzip",
        upsert: true,
      });
      if (up.error) throw new Error(up.error.message);
    },
    gravarManifesto: async (manifesto) => {
      const up = await admin.storage.from(PASTA).upload(
        caminhoManifesto,
        enc.encode(JSON.stringify(manifesto, null, 2)),
        { contentType: "application/json", upsert: true },
      );
      if (up.error) throw new Error(up.error.message);
    },
  });

  if (res.completo) {
    await admin.storage.from(PASTA).remove([`${base}/tabelas/audit_log.json`, `${base}/tabelas/audit_log.json.gz`]).catch(() => {});
  }

  return res;
}

async function lerTabelaComoTexto(tabela: string): Promise<{ texto: string; linhas: number }> {
  const url = Deno.env.get("SUPABASE_URL")!;
  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const partes: string[] = [];
  let total = -1;
  let comOrdem = true;
  for (let de = 0; ; de += LINHAS_POR_PAGINA) {
    const pedir = () =>
      fetch(`${url}/rest/v1/${encodeURIComponent(tabela)}?select=*${comOrdem ? "&order=id" : ""}`, {
        headers: {
          apikey: chave,
          Authorization: `Bearer ${chave}`,
          "Range-Unit": "items",
          Range: `${de}-${de + LINHAS_POR_PAGINA - 1}`,
          Prefer: "count=exact",
        },
      });
    let r = await pedir();
    if (r.status === 400 && comOrdem) {
      await r.text();
      comOrdem = false;
      r = await pedir();
    }
    if (!r.ok && r.status !== 206 && r.status !== 416) {
      throw new Error(`${tabela}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    }
    if (r.status === 416) {
      await r.text();
      break;
    }
    const total_ = r.headers.get("content-range")?.split("/")[1];
    if (total_ && total_ !== "*") total = Number(total_);
    const t = (await r.text()).trim();
    const miolo = t.slice(1, -1).trim();
    if (miolo) partes.push(miolo);
    if (total >= 0 ? de + LINHAS_POR_PAGINA >= total : !miolo) break;
  }
  return { texto: `[${partes.join(",")}]`, linhas: Math.max(total, 0) };
}

/**
 * C3: Gera snapshot das tabelas respeitando TEMPO_MAX_DUMP_MS (85s).
 * Se um dump do mesmo dia foi interrompido (sem resumo.json), pula as tabelas
 * já gravadas em `${base}/tabelas/` e continua de onde parou até concluir.
 */
async function backupDasTabelas(admin: SupabaseClient, dia: string, inicio: number) {
  const { data: tabelas, error } = await admin.rpc("backup_listar_tabelas");
  if (error) throw new Error(`listar tabelas: ${error.message}`);
  const base = `diario/${dia}`;

  const [raizDia, tabsExistentes] = await Promise.all([
    listarPastaStorageCompleta(admin, PASTA, base).catch(() => []),
    listarPastaStorageCompleta(admin, PASTA, `${base}/tabelas`).catch(() => []),
  ]);
  const retomandoIncompleto = !raizDia.some((i) => i.name === "resumo.json") && tabsExistentes.length > 0;
  const jaGravadasHoje = retomandoIncompleto
    ? new Set(tabsExistentes.map((i) => i.name))
    : new Set<string>();

  const contagem: Record<string, number> = {};
  const tabelasEmLotes: Record<string, unknown> = {};
  const falhas: Record<string, string> = {};
  const corteSnapshot = normalizarTimestampCursor(new Date(Date.now() - 5_000).toISOString());
  let linhas = 0;
  let puladasRetomada = 0;

  for (const t of (tabelas as string[]) || []) {
    if (t === "audit_log") {
      if (Date.now() - inicio > TEMPO_MAX_DUMP_MS) {
        falhas[t] = "sem tempo nesta execução (retomável em lotes)";
        continue;
      }
      try {
        const resLote = await backupAuditLogEmLotes(admin, dia, inicio, corteSnapshot);
        contagem[t] = resLote.manifesto.total_registros;
        linhas += resLote.manifesto.total_registros;
        tabelasEmLotes[t] = {
          partes: resLote.manifesto.partes.length,
          registros: resLote.manifesto.total_registros,
          tamanho_gz_bytes: resLote.manifesto.tamanho_gz_total_bytes,
          sha256_agregado: resLote.manifesto.sha256_agregado,
          corte_timestamp: resLote.manifesto.corte_timestamp,
        };
        if (resLote.completo && resLote.novosLotes === 0 && resLote.registrosPuladosRetomada > 0) {
          puladasRetomada++;
        }
        if (!resLote.completo) {
          falhas[t] = "exportação em lotes pausada por orçamento de tempo (retomável pelo cursor)";
        }
      } catch (e) {
        falhas[t] = (e as Error).message;
      }
      continue;
    }

    if (jaGravadasHoje.has(`${t}.json.gz`)) {
      puladasRetomada++;
      continue;
    }
    if (Date.now() - inicio > TEMPO_MAX_DUMP_MS) {
      falhas[t] = "sem tempo nesta execução (retomável)";
      continue;
    }
    try {
      const { texto, linhas: n } = await lerTabelaComoTexto(t);
      const up = await admin.storage.from(PASTA).upload(`${base}/tabelas/${t}.json.gz`, await gzip(texto), {
        contentType: "application/gzip",
        upsert: true,
      });
      if (up.error) throw new Error(up.error.message);
      await admin.storage.from(PASTA).remove([`${base}/tabelas/${t}.json`]).catch(() => {});
      contagem[t] = n;
      linhas += n;
    } catch (e) {
      falhas[t] = (e as Error).message;
    }
  }

  const faltaramTabelas = Object.keys(falhas).length > 0;
  if (!faltaramTabelas) {
    const { data: usuarios, error: eu } = await admin.rpc("backup_usuarios");
    if (eu) {
      falhas["(usuários)"] = eu.message;
    } else {
      await admin.storage.from(PASTA).upload(`${base}/usuarios.json`, enc.encode(JSON.stringify(usuarios)), {
        contentType: "application/json",
        upsert: true,
      });
    }

    if (Object.keys(falhas).length === 0) {
      const resumo = {
        gerado_em: new Date().toISOString(),
        dia,
        tabelas: contagem,
        tabelas_em_lotes: tabelasEmLotes,
        puladas_retomada: puladasRetomada,
        usuarios: Array.isArray(usuarios) ? usuarios.length : 0,
        total_linhas: linhas,
        falhas,
        como_restaurar: "Cada arquivo em tabelas/ contém a tabela completa em JSON compactado (.json.gz). " +
          "Tabelas volumosas como audit_log ficam fracionadas em tabelas/audit_log/parte-NNNN.json.gz com manifesto.json verificável (SHA-256). " +
          "Os anexos operacionais ficam em arquivos/ organizados por bucket de origem.",
      };
      await admin.storage.from(PASTA).upload(`${base}/resumo.json`, enc.encode(JSON.stringify(resumo, null, 2)), {
        contentType: "application/json",
        upsert: true,
      });
    }
  }

  return {
    pasta: base,
    tabelas: Object.keys(contagem).length + puladasRetomada,
    puladasRetomada,
    completo: Object.keys(falhas).length === 0,
    linhas,
    falhas,
  };
}

/** B1: Remove todos os itens do diretório local do dia paginando e incluindo subpastas de lotes. */
async function limparPastaDiaLocal(admin: SupabaseClient, dia: string) {
  const [raiz, tabsArquivos] = await Promise.all([
    listarPastaStorageCompleta(admin, PASTA, `diario/${dia}`),
    listarArquivosPastaTabelas(admin, dia),
  ]);
  const caminhos = [
    ...raiz.filter((i) => i.id).map((i) => `diario/${dia}/${i.name}`),
    ...tabsArquivos.map((t) => t.storagePath),
  ];
  for (let i = 0; i < caminhos.length; i += 100) {
    await admin.storage.from(PASTA).remove(caminhos.slice(i, i + 100));
  }
}

async function limparDiasAntigos(
  admin: SupabaseClient,
  hoje: string,
  enviados: Map<string, RegistroBackupEnviado>,
  driveConectado: boolean,
) {
  const { data: dias } = await admin.rpc("backup_pastas_diarias");
  const diasLista = (dias as string[]) || [];
  const apagados: string[] = [];

  if (driveConectado) {
    const { elegiveis } = selecionarDiasLocaisElegiveisLimpeza({
      diasLocais: diasLista,
      hoje,
      enviados,
      diasManterNoBufferLocal: DIAS_BUFFER_LOCAL_COM_DRIVE,
    });
    for (const d of elegiveis) {
      await limparPastaDiaLocal(admin, d);
      apagados.push(d);
    }
    return apagados;
  }

  const limite = new Date(Date.parse(`${hoje}T00:00:00Z`) - DIAS_GUARDADOS * 86400_000).toISOString().slice(0, 10);
  for (const d of diasLista) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d >= limite) continue;
    await limparPastaDiaLocal(admin, d);
    apagados.push(d);
  }
  return apagados;
}

async function compactarDiasAntigos(admin: SupabaseClient, inicio: number) {
  const { data: dias } = await admin.rpc("backup_pastas_diarias");
  let arquivos = 0, antes = 0, depois = 0;
  const erros: string[] = [];
  for (const d of ((dias as string[]) || []).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort()) {
    const tabs = await listarPastaStorageCompleta(admin, PASTA, `diario/${d}/tabelas`);
    for (const t of tabs.filter((x) => x.id && x.name.endsWith(".json"))) {
      if (Date.now() - inicio > TEMPO_MAX_DUMP_MS) return { arquivos, antes, depois, terminou: false, erros };
      const c = `diario/${d}/tabelas/${t.name}`;
      try {
        const b = await admin.storage.from(PASTA).download(c);
        if (b.error || !b.data) throw new Error(b.error?.message || "não baixou");
        const texto = await b.data.text();
        const gz = await gzip(texto);
        const up = await admin.storage.from(PASTA).upload(`${c}.gz`, gz, { contentType: "application/gzip", upsert: true });
        if (up.error) throw new Error(up.error.message);
        await admin.storage.from(PASTA).remove([c]);
        arquivos++;
        antes += b.data.size;
        depois += gz.length;
      } catch (e) {
        erros.push(`${c}: ${(e as Error).message}`);
      }
    }
  }
  return { arquivos, antes, depois, terminou: true, erros: erros.slice(0, 20) };
}

async function listaInteira<T>(admin: SupabaseClient, funcao: string, ordem: string): Promise<T[]> {
  const tudo: T[] = [];
  for (let de = 0; ; de += LINHAS_POR_PAGINA) {
    const { data, error } = await admin.rpc(funcao)
      .order(ordem)
      .range(de, de + LINHAS_POR_PAGINA - 1);
    if (error) throw new Error(`${funcao}: ${error.message}`);
    const pagina = (data as T[]) || [];
    tudo.push(...pagina);
    if (pagina.length < LINHAS_POR_PAGINA) return tudo;
  }
}

async function copiarArquivosLocalContingencia(admin: SupabaseClient, inicio: number) {
  const [origem, copiados] = await Promise.all([
    listaInteira<{ pasta: string; nome: string; atualizado_em: string }>(admin, "backup_listar_arquivos", "nome"),
    listaInteira<{ caminho: string; atualizado_em: string }>(admin, "backup_arquivos_ja_copiados", "caminho"),
  ]);
  const jaTem = new Map(copiados.map((c) => [c.caminho, c.atualizado_em]));
  const pendentes = origem.filter((o) => {
    const c = jaTem.get(`arquivos/${o.pasta}/${o.nome}`);
    return !c || Date.parse(c) < Date.parse(o.atualizado_em);
  });
  let copiadosAgora = 0, bytes = 0;
  const erros: string[] = [];
  for (let i = 0; i < pendentes.length; i += ARQUIVOS_EM_PARALELO) {
    if (Date.now() - inicio > TEMPO_LIMITE_GLOBAL_MS || bytes > BYTES_MAX_POR_EXECUCAO) break;
    const lote = pendentes.slice(i, i + ARQUIVOS_EM_PARALELO);
    const feitos = await Promise.all(lote.map(async (o) => {
      const baixado = await admin.storage.from(o.pasta).download(o.nome);
      if (baixado.error || !baixado.data) return { erro: `${o.pasta}/${o.nome}: ${baixado.error?.message}`, bytes: 0 };
      const conteudo = new Uint8Array(await baixado.data.arrayBuffer());
      const up = await admin.storage.from(PASTA).upload(`arquivos/${o.pasta}/${o.nome}`, conteudo, {
        contentType: baixado.data.type || "application/octet-stream",
        upsert: true,
      });
      if (up.error) return { erro: `${o.pasta}/${o.nome}: ${up.error.message}`, bytes: 0 };
      return { erro: null, bytes: conteudo.length };
    }));
    for (const f of feitos) {
      if (f.erro) erros.push(f.erro);
      else {
        copiadosAgora++;
        bytes += f.bytes;
      }
    }
  }
  return { copiados: copiadosAgora, pendentes: pendentes.length - copiadosAgora, bytes, erros: erros.slice(0, 20) };
}

/** C1: Lê integralmente todas as páginas de `backup_drive_enviados` (> 1.000 linhas). */
async function carregarMapaEnviados(admin: SupabaseClient): Promise<Map<string, RegistroBackupEnviado>> {
  return await paginarConsultaEnviados(async (de, ate) => {
    const { data, error } = await admin
      .from("backup_drive_enviados")
      .select("*")
      .order("caminho")
      .range(de, ate);
    if (error) throw new Error(`ler backup_drive_enviados: ${error.message}`);
    return (data as RegistroBackupEnviado[]) || [];
  }, LINHAS_POR_PAGINA);
}

async function enviarAoDrive(
  admin: SupabaseClient,
  inicio: number,
  opcoes?: { enviarDias?: boolean; enviarArquivos?: boolean; limparDiasConfirmados?: boolean },
) {
  const segredos = await lerSegredos(admin);
  if (!driveEstaConectado(segredos)) {
    const motivo = !segredos?.client_id || !segredos?.client_secret
      ? "Credenciais OAuth do Google Drive (Client ID / Client Secret) ausentes no Vault."
      : "Autorização OAuth do Google Drive não concluída no Vault (refresh_token ausente).";
    await admin.from("backup_drive_config").update({ ultimo_erro: motivo }).eq("id", true);
    return {
      conectado: false,
      dias: 0,
      arquivos: 0,
      ignorados: 0,
      pendentes: 0,
      bytes: 0,
      dias_limpos_buffer: [] as string[],
      erros: [motivo],
    };
  }

  let token = await tokenDeAcesso(segredos);
  const { data: cfg } = await admin.from("backup_drive_config").select("*").eq("id", true).maybeSingle();
  const opcoesRetry = {
    segredos,
    onTokenRenovado: (tk: string) => {
      token = tk;
    },
  };
  const raiz = cfg?.pasta_id || await garantirPasta(token, NOME_DA_PASTA, null, opcoesRetry);
  const pastaDias = cfg?.pasta_diario_id || await garantirPasta(token, "diario", raiz, opcoesRetry);
  const pastaArq = cfg?.pasta_arquivos_id || await garantirPasta(token, "arquivos", raiz, opcoesRetry);
  if (!cfg?.pasta_id || !cfg?.pasta_diario_id || !cfg?.pasta_arquivos_id) {
    await admin.from("backup_drive_config").update({
      pasta_id: raiz,
      pasta_diario_id: pastaDias,
      pasta_arquivos_id: pastaArq,
    }).eq("id", true);
  }

  const enviados = await carregarMapaEnviados(admin);
  const erros: string[] = [];
  let dias = 0, arquivos = 0, ignorados = 0, bytes = 0;

  const registrarEnviado = async (reg: RegistroBackupEnviado) => {
    const { error: errUp } = await admin.from("backup_drive_enviados").upsert({
      caminho: reg.caminho,
      drive_id: reg.drive_id,
      drive_pai_id: reg.drive_pai_id ?? null,
      atualizado_em: reg.atualizado_em,
      sha256: reg.sha256 ?? null,
      tamanho_bytes: reg.tamanho_bytes ?? null,
      validado_em: reg.validado_em ?? null,
      recuperacao_verificada_em: reg.recuperacao_verificada_em ?? null,
    });
    if (errUp) throw new Error(`registrar backup_drive_enviados (${reg.caminho}): ${errUp.message}`);
  };

  const marcarRecuperacaoDia = async (caminhos: string[], quandoIso: string) => {
    for (let i = 0; i < caminhos.length; i += 100) {
      const lote = caminhos.slice(i, i + 100);
      const { error: errRec } = await admin
        .from("backup_drive_enviados")
        .update({ recuperacao_verificada_em: quandoIso })
        .in("caminho", lote);
      if (errRec) throw new Error(`marcar recuperacao_verificada_em: ${errRec.message}`);
    }
  };

  // ── 1. Dias (item a item, com idempotência prévia ao download + verificação real de recuperação) ──
  if (opcoes?.enviarDias !== false) {
    const { data: listaDias } = await admin.rpc("backup_pastas_diarias");
    const diasOrdenados = ((listaDias as string[]) || [])
      .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x))
      .sort()
      .reverse();

    for (const d of diasOrdenados) {
      if (Date.now() - inicio > TEMPO_LIMITE_GLOBAL_MS || bytes > BYTES_MAX_POR_EXECUCAO) break;
      const raizDia = await listarPastaStorageCompleta(admin, PASTA, `diario/${d}`);
      const resumoObj = raizDia.find((i) => i.name === "resumo.json");
      if (!resumoObj) continue;

      const feitoEm = resumoObj.updated_at || resumoObj.created_at || "";
      const jaDia = enviados.get(`dia:${d}`);
      if (
        jaDia?.validado_em &&
        jaDia?.recuperacao_verificada_em &&
        Date.parse(jaDia.atualizado_em) >= Date.parse(feitoEm)
      ) {
        ignorados++;
        continue;
      }

      try {
        const tabsArquivos = await listarArquivosPastaTabelas(admin, d);
        const vistos = new Set<string>();
        const ordenados = [...tabsArquivos].sort((a, b) => {
          const gzDiff = Number(b.nomeRelativo.endsWith(".gz")) - Number(a.nomeRelativo.endsWith(".gz"));
          return gzDiff !== 0 ? gzDiff : a.nomeRelativo.localeCompare(b.nomeRelativo);
        });

        const baixarBytes = async (c: string) => {
          const r = await admin.storage.from(PASTA).download(c);
          if (r.error || !r.data) throw new Error(`${c}: ${r.error?.message || "download vazio"}`);
          return new Uint8Array(await r.data.arrayBuffer());
        };

        const artefatos: ArtefatoDia[] = [];
        for (const entrada of ordenados) {
          const ehEmSubpasta = entrada.nomeRelativo.split("/").length > 2;
          if (!ehEmSubpasta) {
            const nomeBase = entrada.item.name.replace(/\.json(\.gz)?$/, "");
            if (vistos.has(nomeBase)) continue;
            vistos.add(nomeBase);
          }
          const mimeType = entrada.nomeRelativo.endsWith(".gz") ? "application/gzip" : "application/json";
          artefatos.push({
            nomeRelativo: entrada.nomeRelativo,
            mimeType,
            tamanhoEsperado: typeof entrada.item.metadata?.size === "number" ? entrada.item.metadata.size : null,
            atualizadoEm: entrada.item.updated_at || entrada.item.created_at || null,
            carregarBytes: () => baixarBytes(entrada.storagePath),
          });
        }
        const usuariosObj = raizDia.find((i) => i.name === "usuarios.json");
        if (usuariosObj) {
          artefatos.push({
            nomeRelativo: "usuarios.json",
            mimeType: "application/json",
            tamanhoEsperado: typeof usuariosObj.metadata?.size === "number" ? usuariosObj.metadata.size : null,
            atualizadoEm: usuariosObj.updated_at || usuariosObj.created_at || null,
            carregarBytes: () => baixarBytes(`diario/${d}/usuarios.json`),
          });
        }
        artefatos.push({
          nomeRelativo: "resumo.json",
          mimeType: "application/json",
          tamanhoEsperado: typeof resumoObj.metadata?.size === "number" ? resumoObj.metadata.size : null,
          atualizadoEm: feitoEm || null,
          carregarBytes: () => baixarBytes(`diario/${d}/resumo.json`),
        });

        const resDia = await enviarDiaBackupDrive({
          dia: d,
          token,
          segredos,
          pastaDiarioId: pastaDias,
          artefatos,
          enviadosMap: enviados,
          registrarEnviado,
          marcarRecuperacaoDia,
          verificarRecuperacaoAoFinal: true,
          devePararPorTempo: () => Date.now() - inicio > TEMPO_LIMITE_GLOBAL_MS || bytes > BYTES_MAX_POR_EXECUCAO,
        });
        token = resDia.tokenAtual;
        bytes += resDia.bytesEnviados;
        ignorados += resDia.ignoradosIdempotentes;
        erros.push(...resDia.erros);
        if (resDia.completo) {
          dias++;
          if (resDia.recuperacaoVerificada) {
            await admin.from("backup_drive_config").update({
              ultima_recuperacao_ok_em: new Date().toISOString(),
            }).eq("id", true);
          }
        }
      } catch (e) {
        erros.push(`dia ${d}: ${(e as Error).message}`);
      }
    }

    // C2: Expiração segura no Drive pela pasta do dia (`drive_pai_id`), validando HTTP.
    const limiteDia = new Date(Date.now() - DIAS_GUARDADOS * 86400_000).toISOString().slice(0, 10);
    const expRes = await expirarDiasAntigosNoDrive({
      token,
      segredos,
      limiteDia,
      pastaDiarioRaizId: pastaDias,
      enviados,
      removerRegistrosDia: async (diaExp) => {
        const { error: e1 } = await admin.from("backup_drive_enviados").delete().eq("caminho", `dia:${diaExp}`);
        if (e1) throw new Error(e1.message);
        const { error: e2 } = await admin.from("backup_drive_enviados").delete().like("caminho", `dia:${diaExp}/%`);
        if (e2) throw new Error(e2.message);
      },
    });
    token = expRes.tokenAtual;
    erros.push(...expRes.erros);
  }

  // ── 2. Arquivos operacionais (direto dos buckets de origem para o Drive) ──
  let pendentesArquivos = 0;
  if (opcoes?.enviarArquivos !== false) {
    const origem = await listaInteira<{ pasta: string; nome: string; atualizado_em: string; tamanho: number }>(
      admin,
      "backup_listar_arquivos",
      "nome",
    );
    const pendentes = origem.filter((o) => {
      const ja = enviados.get(`arq:${o.pasta}/${o.nome}`);
      if (!ja || !ja.validado_em) return true;
      if (Number(ja.tamanho_bytes ?? -1) !== Number(o.tamanho ?? 0)) return true;
      return Date.parse(ja.atualizado_em) < Date.parse(o.atualizado_em);
    });
    pendentesArquivos = pendentes.length;

    const subpastas = new Map<string, string>();
    for (const o of pendentes) {
      if (Date.now() - inicio > TEMPO_LIMITE_GLOBAL_MS || bytes > BYTES_MAX_POR_EXECUCAO) break;
      try {
        if (!subpastas.has(o.pasta)) {
          subpastas.set(o.pasta, await garantirPasta(token, o.pasta, pastaArq, opcoesRetry));
        }
        const b = await admin.storage.from(o.pasta).download(o.nome);
        if (b.error || !b.data) throw new Error(b.error?.message || "não baixou");
        const conteudo = new Uint8Array(await b.data.arrayBuffer());
        const chave = `arq:${o.pasta}/${o.nome}`;
        const resArq = await enviarComIntegridadeDrive({
          token,
          segredos,
          pastaId: subpastas.get(o.pasta)!,
          nomeArquivo: o.nome.replace(/\//g, "__"),
          caminhoLogico: chave,
          conteudo,
          mimeType: b.data.type || "application/octet-stream",
          jaEnviado: enviados.get(chave),
          registrarEnviado: async (reg) => {
            enviados.set(chave, reg);
            await registrarEnviado(reg);
          },
        });
        token = resArq.tokenAtual;
        if (resArq.status === "enviado") {
          arquivos++;
          bytes += resArq.tamanhoBytes;
        } else {
          ignorados++;
        }
      } catch (e) {
        erros.push(`${o.pasta}/${o.nome}: ${(e as Error).message}`);
      }
    }

    // A1: Enquanto sobrar tempo útil, avança na prova de leitura/SHA-256 de arquivos operacionais.
    for (const reg of enviados.values()) {
      if (Date.now() - inicio > TEMPO_LIMITE_GLOBAL_MS || bytes > BYTES_MAX_POR_EXECUCAO) break;
      if (!reg.caminho.startsWith("arq:") || !reg.validado_em || reg.recuperacao_verificada_em) continue;
      try {
        const ver = await verificarRecuperacaoArquivoDrive({ token, segredos, registro: reg });
        token = ver.tokenAtual;
        bytes += ver.tamanhoBytes;
        const agoraVer = new Date().toISOString();
        await admin.from("backup_drive_enviados")
          .update({ recuperacao_verificada_em: agoraVer })
          .eq("caminho", reg.caminho);
        enviados.set(reg.caminho, { ...reg, recuperacao_verificada_em: agoraVer });
      } catch (e) {
        erros.push(`verificacao ${reg.caminho}: ${(e as Error).message}`);
      }
    }
  }

  let diasLimposBuffer: string[] = [];
  if (opcoes?.limparDiasConfirmados) {
    diasLimposBuffer = await limparDiasAntigos(admin, hojeBrasilia(), enviados, true);
  }

  await admin.from("backup_drive_config").update({
    ultimo_envio_em: new Date().toISOString(),
    ultimo_erro: erros[0] ?? null,
  }).eq("id", true);

  return {
    conectado: true,
    dias,
    arquivos,
    ignorados,
    pendentes: Math.max(0, pendentesArquivos - arquivos),
    bytes,
    dias_limpos_buffer: diasLimposBuffer,
    erros: erros.slice(0, 20),
  };
}

async function links(admin: SupabaseClient, dia?: string) {
  const { data: dias } = await admin.rpc("backup_pastas_diarias");
  const lista = ((dias as string[]) || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse();
  if (!dia || !lista.includes(dia)) return { dias: lista };
  const tabs = await listarArquivosPastaTabelas(admin, dia);
  const caminhos = [
    `diario/${dia}/resumo.json`,
    `diario/${dia}/usuarios.json`,
    ...tabs.map((t) => t.storagePath),
  ];
  const { data } = await admin.storage.from(PASTA).createSignedUrls(caminhos, 3600);
  return {
    dias: lista,
    arquivos: (data || []).filter((x) => x.signedUrl).map((x) => ({
      nome: (x.path || "").replace(`diario/${dia}/`, ""),
      url: x.signedUrl,
    })),
  };
}

Deno.serve(async (req) => {
  const cors = resolveCors(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const authInfo = await autorizado(req, admin);
  if (!authInfo.ok) return json(cors, { error: authInfo.error || "Não autorizado" }, authInfo.status || 401);

  let modo = "completo";
  let body: Record<string, any> = {};
  try {
    body = await req.json();
    modo = body?.modo || "completo";
  } catch {
    /* sem corpo */
  }
  const diaPedido: string | undefined = body?.dia;

  if (modo === "links") return json(cors, await links(admin, diaPedido));
  if (modo === "compactar") return json(cors, { ok: true, ...(await compactarDiasAntigos(admin, Date.now())) });

  const inicio = Date.now();
  await admin.rpc("backup_encerrar_zumbis", { p_minutos: 15 });

  // M1: Adquire trava ANTES de inserir nova linha em `backup_execucoes`!
  const execId = crypto.randomUUID();
  const { data: lockOk } = await admin.rpc("backup_adquirir_trava", {
    p_chave: LOCK_BACKUP,
    p_execucao_id: execId,
    p_ttl_segundos: 300,
  });
  if (lockOk !== true) {
    const msg = "Já existe outra execução de backup em andamento. Aguarde a conclusão para evitar duplicidade.";
    await admin.rpc("backup_registrar_concorrencia", { p_modo: modo, p_motivo: msg });
    return json(cors, { ok: false, motivo: "concorrencia", erro: msg }, 409);
  }

  let execInserida = false;
  const garantirLinhaExecucao = async () => {
    if (execInserida) return;
    await admin.from("backup_execucoes").insert({ id: execId, modo });
    execInserida = true;
  };
  const registrar = async (campos: Record<string, unknown>) => {
    await garantirLinhaExecucao();
    await admin.from("backup_execucoes").update(campos).eq("id", execId);
  };

  try {
    if (modo === "verificar_recuperacao") {
      await garantirLinhaExecucao();
      const segredos = await lerSegredos(admin);
      if (!driveEstaConectado(segredos)) {
        const msg = "Google Drive não conectado no Vault para verificar recuperação.";
        await registrar({ terminado_em: new Date().toISOString(), status: "erro", erro: msg });
        return json(cors, { ok: false, conectado: false, erro: msg });
      }
      let token = await tokenDeAcesso(segredos);
      const enviados = await carregarMapaEnviados(admin);
      const diaAlvo = diaPedido || (
        enviados.has(`dia:${hojeBrasilia()}`)
          ? hojeBrasilia()
          : Array.from(enviados.keys())
              .filter((k) => /^dia:\d{4}-\d{2}-\d{2}$/.test(k))
              .map((k) => k.slice(4))
              .sort()
              .reverse()[0] || hojeBrasilia()
      );
      const regDia = enviados.get(`dia:${diaAlvo}`);
      if (!regDia?.drive_id) {
        const msg = `Dia ${diaAlvo} ainda não possui manifesto registrado no Google Drive.`;
        await registrar({ terminado_em: new Date().toISOString(), status: "erro", erro: msg });
        return json(cors, { ok: false, erro: msg }, 404);
      }

      const recDia = await recuperarBackupDiaDrive({
        token,
        segredos,
        manifestoDriveId: regDia.drive_id,
        descartarBufferAposValidar: true,
      });
      token = recDia.tokenAtual;
      const agora = new Date().toISOString();
      const caminhosDia = [`dia:${diaAlvo}`, ...recDia.manifesto.itens.map((i) => i.caminho)];
      for (let i = 0; i < caminhosDia.length; i += 100) {
        await admin.from("backup_drive_enviados")
          .update({ recuperacao_verificada_em: agora })
          .in("caminho", caminhosDia.slice(i, i + 100));
      }

      // Verifica também um lote de arquivos operacionais pendentes de comprovação de recuperação.
      const limiteArqs = Math.max(0, Math.min(200, Number(body?.limit_arquivos ?? 100)));
      let arqsValidados = 0;
      for (const reg of enviados.values()) {
        if (arqsValidados >= limiteArqs || Date.now() - inicio > TEMPO_LIMITE_GLOBAL_MS) break;
        if (!reg.caminho.startsWith("arq:") || !reg.validado_em || reg.recuperacao_verificada_em) continue;
        const ver = await verificarRecuperacaoArquivoDrive({ token, segredos, registro: reg });
        token = ver.tokenAtual;
        await admin.from("backup_drive_enviados")
          .update({ recuperacao_verificada_em: agora })
          .eq("caminho", reg.caminho);
        arqsValidados++;
      }

      await admin.from("backup_drive_config").update({ ultima_recuperacao_ok_em: agora, ultimo_erro: null }).eq("id", true);
      await registrar({
        terminado_em: agora,
        status: "ok",
        pasta: `diario/${diaAlvo}`,
        tabelas: recDia.itensValidados,
        arquivos_copiados: arqsValidados,
        detalhes: {
          recuperacao_verificada: true,
          itens_dia_validados: recDia.itensValidados,
          arquivos_operacionais_validados: arqsValidados,
        },
      });
      return json(cors, {
        ok: true,
        dia: diaAlvo,
        itens_validados: recDia.itensValidados,
        arquivos_validados: arqsValidados,
      });
    }

    if (modo === "limpar_espelho_validado") {
      await garantirLinhaExecucao();
      if (authInfo.viaCron || body?.confirmar_limpeza !== FRASE_CONFIRMACAO_LIMPEZA) {
        const msg = `Confirmação explícita obrigatória (${FRASE_CONFIRMACAO_LIMPEZA}) via super admin autenticado.`;
        await registrar({ terminado_em: new Date().toISOString(), status: "erro", erro: msg });
        return json(cors, { ok: false, erro: msg }, 400);
      }
      const segredos = await lerSegredos(admin);
      if (!driveEstaConectado(segredos)) {
        const msg = "Bloqueado: só é permitido limpar backups locais quando o Google Drive estiver conectado e validado.";
        await registrar({ terminado_em: new Date().toISOString(), status: "erro", erro: msg });
        return json(cors, { ok: false, erro: msg }, 400);
      }
      let token = await tokenDeAcesso(segredos);
      const enviados = await carregarMapaEnviados(admin);
      const limite = Math.max(1, Math.min(200, Number(body?.limit || 100)));
      const diasBuffer = Math.max(0, Math.min(7, Number(body?.dias_locais_manter ?? DIAS_BUFFER_LOCAL_COM_DRIVE)));

      const espelhos = await listaInteira<{ caminho: string; atualizado_em: string }>(
        admin,
        "backup_arquivos_ja_copiados",
        "caminho",
      );
      // C4 + A1: Filtra primeiro quem possui validado_em + recuperacao_verificada_em + sha256 e só depois fatia `limit`.
      const candidatos = selecionarEspelhosElegiveisLimpeza({ espelhos, enviados, limit: limite });
      const confirmadosRemover: string[] = [];

      for (const { caminhoEspelho, registro } of candidatos) {
        if (Date.now() - inicio > TEMPO_LIMITE_GLOBAL_MS) break;
        const meta = await obterMetadadosDrive(token, registro.drive_id, {
          segredos,
          onTokenRenovado: (tk) => {
            token = tk;
          },
        });
        if (!meta || meta.id !== registro.drive_id || meta.trashed) continue;
        if (registro.tamanho_bytes != null && meta.size != null && Number(meta.size) !== Number(registro.tamanho_bytes)) continue;
        if (meta.sha256Checksum && registro.sha256 && meta.sha256Checksum.toLowerCase() !== registro.sha256.toLowerCase()) continue;
        confirmadosRemover.push(caminhoEspelho);
      }

      let espelhosRemovidos = 0;
      for (let i = 0; i < confirmadosRemover.length; i += 100) {
        const lote = confirmadosRemover.slice(i, i + 100);
        const { error: rmErr } = await admin.storage.from(PASTA).remove(lote);
        if (!rmErr) espelhosRemovidos += lote.length;
      }

      const { data: diasLocais } = await admin.rpc("backup_pastas_diarias");
      const { elegiveis } = selecionarDiasLocaisElegiveisLimpeza({
        diasLocais: (diasLocais as string[]) || [],
        hoje: hojeBrasilia(),
        enviados,
        diasManterNoBufferLocal: diasBuffer,
      });
      for (const d of elegiveis) {
        if (Date.now() - inicio > TEMPO_LIMITE_GLOBAL_MS) break;
        await limparPastaDiaLocal(admin, d);
      }

      await registrar({
        terminado_em: new Date().toISOString(),
        status: "ok",
        arquivos_copiados: espelhosRemovidos,
        detalhes: {
          candidatos_elegiveis: candidatos.length,
          espelhos_removidos: espelhosRemovidos,
          dias_locais_removidos: elegiveis,
        },
      });
      return json(cors, { ok: true, espelhos_removidos: espelhosRemovidos, dias_locais_removidos: elegiveis });
    }

    if (modo === "drive") {
      // M3: Antes de criar nova linha de erro se OAuth não estiver configurado, checa última linha de `backup_execucoes`.
      const segredosPreview = await lerSegredos(admin);
      if (!driveEstaConectado(segredosPreview)) {
        const r = await enviarAoDrive(admin, inicio, { limparDiasConfirmados: false });
        const msg = r.erros[0] || "Google Drive não conectado no Vault.";
        const { data: ultima } = await admin
          .from("backup_execucoes")
          .select("id, modo, status, erro")
          .order("iniciado_em", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (deveInserirErroOauth({ ultimaExecucao: ultima, mensagemErro: msg })) {
          await registrar({
            terminado_em: new Date().toISOString(),
            status: "erro",
            arquivos_copiados: 0,
            arquivos_pendentes: 0,
            bytes_copiados: 0,
            erro: msg,
            detalhes: { oauth_configurado: false, erros: r.erros },
          });
        } else if (ultima?.id) {
          await admin.from("backup_execucoes").update({
            terminado_em: new Date().toISOString(),
            detalhes: { oauth_configurado: false, ultima_checagem_em: new Date().toISOString(), erros: r.erros },
          }).eq("id", ultima.id);
        }
        return json(cors, { ok: false, ...r });
      }

      await garantirLinhaExecucao();
      const r = await enviarAoDrive(admin, inicio, { limparDiasConfirmados: true });
      const status = r.erros.length ? (r.dias || r.arquivos ? "parcial" : "erro") : "ok";
      await registrar({
        terminado_em: new Date().toISOString(),
        status,
        arquivos_copiados: r.arquivos,
        arquivos_pendentes: r.pendentes,
        bytes_copiados: r.bytes,
        erro: r.erros[0] ?? null,
        detalhes: {
          dias_enviados: r.dias,
          ignorados_idempotentes: r.ignorados,
          dias_limpos_buffer: r.dias_limpos_buffer,
          erros: r.erros,
        },
      });
      return json(cors, { ok: r.conectado, ...r });
    }

    await garantirLinhaExecucao();
    const segredos = await lerSegredos(admin);
    const driveConectado = driveEstaConectado(segredos);
    const politica = decidirPoliticaBackup({ modo, driveConectado });
    const dia = !authInfo.viaCron && typeof diaPedido === "string" && /^\d{4}-\d{2}-\d{2}$/.test(diaPedido)
      ? diaPedido
      : hojeBrasilia();

    let tabelas: Awaited<ReturnType<typeof backupDasTabelas>> | null = null;
    if (modo === "completo") {
      tabelas = await backupDasTabelas(admin, dia, inicio);
    }

    if (politica.enviarParaDrive) {
      // C3: Orçamento separado impede que dump + Drive exceda o wall-clock da Edge Function.
      const orcamento = planejarOrcamentoExecucao({
        modo,
        tempoDecorridoMs: Date.now() - inicio,
        tempoLimiteGlobalMs: TEMPO_LIMITE_GLOBAL_MS,
      });

      if (!orcamento.podeEnviarDriveAgora) {
        const falhouDump = Boolean(tabelas && !tabelas.completo);
        const resultado = {
          terminado_em: new Date().toISOString(),
          status: falhouDump ? "parcial" : "ok",
          pasta: tabelas?.pasta ?? null,
          tabelas: tabelas?.tabelas ?? null,
          linhas: tabelas?.linhas ?? null,
          arquivos_copiados: 0,
          arquivos_pendentes: null,
          bytes_copiados: 0,
          detalhes: {
            politica: politica.motivo,
            destino: "google_drive",
            orcamento: orcamento.motivo,
            delegar_drive_proximo_ciclo: true,
            puladas_retomada: tabelas?.puladasRetomada ?? 0,
            falhas_tabelas: tabelas?.falhas ?? {},
          },
        };
        await registrar(resultado);
        return json(cors, { ok: true, ...resultado });
      }

      const envioDrive = await enviarAoDrive(admin, inicio, {
        enviarDias: modo === "completo" && Boolean(tabelas?.completo),
        enviarArquivos: true,
        limparDiasConfirmados: modo === "completo",
      });
      const falhou = (tabelas && !tabelas.completo) || envioDrive.erros.length > 0;
      const resultado = {
        terminado_em: new Date().toISOString(),
        status: falhou ? "parcial" : "ok",
        pasta: tabelas?.pasta ?? null,
        tabelas: tabelas?.tabelas ?? null,
        linhas: tabelas?.linhas ?? null,
        arquivos_copiados: envioDrive.arquivos,
        arquivos_pendentes: envioDrive.pendentes,
        bytes_copiados: envioDrive.bytes,
        detalhes: {
          politica: politica.motivo,
          destino: "google_drive",
          dias_enviados_drive: envioDrive.dias,
          ignorados_idempotentes: envioDrive.ignorados,
          dias_limpos_buffer: envioDrive.dias_limpos_buffer,
          puladas_retomada: tabelas?.puladasRetomada ?? 0,
          falhas_tabelas: tabelas?.falhas ?? {},
          erros_drive: envioDrive.erros,
        },
      };
      await registrar(resultado);
      return json(cors, { ok: true, ...resultado });
    }

    // Contingência local quando o Google Drive ainda não está conectado no Vault
    const enviados = await carregarMapaEnviados(admin);
    const pularLimpezaLocal = body?.pular_limpeza_local === true;
    const limpos = modo === "completo" && !pularLimpezaLocal
      ? await limparDiasAntigos(admin, dia, enviados, false)
      : [];
    const arquivos = politica.copiarParaEspelhoLocal
      ? await copiarArquivosLocalContingencia(admin, inicio)
      : { copiados: 0, pendentes: 0, bytes: 0, erros: [] as string[] };
    const falhou = (tabelas && !tabelas.completo) || arquivos.erros.length > 0;
    const resultado = {
      terminado_em: new Date().toISOString(),
      status: falhou ? "parcial" : "ok",
      pasta: tabelas?.pasta ?? null,
      tabelas: tabelas?.tabelas ?? null,
      linhas: tabelas?.linhas ?? null,
      arquivos_copiados: arquivos.copiados,
      arquivos_pendentes: arquivos.pendentes,
      bytes_copiados: arquivos.bytes,
      detalhes: {
        politica: politica.motivo,
        destino: "supabase_contingencia",
        puladas_retomada: tabelas?.puladasRetomada ?? 0,
        falhas_tabelas: tabelas?.falhas ?? {},
        erros_arquivos: arquivos.erros,
        dias_apagados: limpos,
      },
    };
    await registrar(resultado);
    return json(cors, { ok: true, ...resultado });
  } catch (e) {
    const erro = (e as Error).message;
    await registrar({ terminado_em: new Date().toISOString(), status: "erro", erro });
    return json(cors, { ok: false, erro }, 500);
  } finally {
    await admin.rpc("backup_liberar_trava", { p_chave: LOCK_BACKUP, p_execucao_id: execId });
  }
});
