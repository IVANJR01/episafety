/**
 * Núcleo puro, idempotente e testável do fluxo de backup para o Google Drive.
 *
 * Responsabilidades:
 *  - Decidir política Drive-first (sem espelho redundante em backups-sistema/arquivos);
 *  - Paginar integralmente o índice `backup_drive_enviados` (> 1.000 linhas);
 *  - Separar orçamento de geração do dump e de envio ao Drive dentro do Free Tier;
 *  - Enviar artefatos com retry limitado (HTTP 401/429/5xx), validação de
 *    tamanho + SHA-256 e idempotência prévia ao download do Storage;
 *  - Só marcar `recuperacao_verificada_em` após prova real de leitura e SHA-256
 *    de todos os artefatos exigidos pelo manifesto (ou de cada arquivo operacional);
 *  - Expirar pastas de dias antigos no Drive via `drive_pai_id` validando HTTP;
 *  - Avaliar reconexão OAuth sem apagar índice quando for a mesma conta Google.
 */
import {
  apagar,
  baixarArquivoDrive,
  calcularSha256Hex,
  enviarArquivo,
  fetchDriveComRetentativa,
  garantirPasta,
  obterMetadadosDrive,
  type Segredos,
} from "./googleDrive.ts";

export interface RegistroBackupEnviado {
  caminho: string;
  drive_id: string;
  atualizado_em: string;
  sha256?: string | null;
  tamanho_bytes?: number | null;
  validado_em?: string | null;
  recuperacao_verificada_em?: string | null;
  drive_pai_id?: string | null;
}

export interface PoliticaBackup {
  enviarParaDrive: boolean;
  copiarParaEspelhoLocal: boolean;
  manterBufferLocalDiario: boolean;
  motivo: string;
}

export interface OrcamentoExecucao {
  podeEnviarDriveAgora: boolean;
  tempoRestanteMs: number;
  delegarDriveProximoCiclo: boolean;
  motivo: string;
}

export function driveEstaConectado(segredos?: Partial<Segredos> | null): boolean {
  return Boolean(segredos?.client_id && segredos?.client_secret && segredos?.refresh_token);
}

/**
 * Define o fluxo Drive-first:
 * quando o Google Drive está conectado, nunca mantém nem cria espelho
 * redundante em backups-sistema/arquivos. Preserva geração temporária de
 * diário somente quando necessário para transporte ou contingência offline.
 */
export function decidirPoliticaBackup(params: {
  modo: "completo" | "arquivos" | "drive" | string;
  driveConectado: boolean;
}): PoliticaBackup {
  if (params.driveConectado) {
    return {
      enviarParaDrive: true,
      copiarParaEspelhoLocal: false,
      manterBufferLocalDiario: params.modo === "completo",
      motivo: "Google Drive conectado: envio direto para o Drive com integridade SHA-256 e sem espelho redundante no Supabase Storage.",
    };
  }
  return {
    enviarParaDrive: false,
    copiarParaEspelhoLocal: params.modo === "completo" || params.modo === "arquivos",
    manterBufferLocalDiario: params.modo === "completo",
    motivo: "Google Drive não conectado no Vault: preservando backup de contingência local no bucket backups-sistema.",
  };
}

/**
 * Separa o orçamento de tempo entre geração de dump e envio ao Drive para evitar
 * que o runtime Edge (teto ~150s no Free Tier) encerre o worker antes de salvar estado/lock.
 */
export function planejarOrcamentoExecucao(params: {
  modo: string;
  tempoDecorridoMs: number;
  tempoLimiteGlobalMs?: number;
  tempoMinimoDriveMs?: number;
}): OrcamentoExecucao {
  const limiteGlobal = params.tempoLimiteGlobalMs ?? 115_000;
  const minimoDrive = params.tempoMinimoDriveMs ?? 20_000;
  const restante = Math.max(0, limiteGlobal - Math.max(0, params.tempoDecorridoMs));

  if (params.modo === "completo" && restante < minimoDrive) {
    return {
      podeEnviarDriveAgora: false,
      tempoRestanteMs: restante,
      delegarDriveProximoCiclo: true,
      motivo: `Dump local utilizou ${Math.round(params.tempoDecorridoMs / 1000)}s; envio ao Drive delegado ao ciclo incremental para respeitar o limite do Edge Runtime.`,
    };
  }
  return {
    podeEnviarDriveAgora: true,
    tempoRestanteMs: restante,
    delegarDriveProximoCiclo: false,
    motivo: "Orçamento disponível para envio incremental ao Drive.",
  };
}

/** C1: Paginação integral sem corte silencioso em 1.000 linhas e sem duplicação. */
export async function paginarConsultaEnviados(
  buscarPagina: (de: number, ate: number) => Promise<RegistroBackupEnviado[]>,
  tamanhoPagina = 1000,
): Promise<Map<string, RegistroBackupEnviado>> {
  const mapa = new Map<string, RegistroBackupEnviado>();
  const passo = Math.max(1, tamanhoPagina);
  for (let de = 0; ; de += passo) {
    const ate = de + passo - 1;
    const pagina = await buscarPagina(de, ate);
    for (const row of pagina) {
      if (row?.caminho) mapa.set(row.caminho, row);
    }
    if (pagina.length < passo) break;
  }
  return mapa;
}

/** A2: Preserva `backup_drive_enviados` na reconexão da mesma conta Google. */
export function avaliarReconexaoOAuth(params: {
  emailAnterior?: string | null;
  emailNovo?: string | null;
  trocarContaSolicitado?: boolean;
}): { permitido: boolean; resetarIndice: boolean; motivo?: string } {
  const ant = (params.emailAnterior || "").trim().toLowerCase();
  const novo = (params.emailNovo || "").trim().toLowerCase();

  if (!ant) {
    return { permitido: true, resetarIndice: false };
  }
  if (novo && ant === novo) {
    return { permitido: true, resetarIndice: false };
  }
  if (!params.trocarContaSolicitado) {
    return {
      permitido: false,
      resetarIndice: false,
      motivo: "conta-diferente-confirme-troca",
    };
  }
  if (!novo) {
    return {
      permitido: false,
      resetarIndice: false,
      motivo: "email-nova-conta-indisponivel",
    };
  }
  return { permitido: true, resetarIndice: true };
}

/** A3: Regra fail-closed espelhada (NULL em auth.role() sem super admin nunca libera). */
export function avaliarAutorizacaoDiagnosticoSql(params: {
  authRole: string | null | undefined;
  userId: string | null | undefined;
  isSuperAdmin: boolean;
}): boolean {
  if ((params.authRole ?? "") === "service_role") return true;
  if (params.userId && params.isSuperAdmin === true) return true;
  return false;
}

/** M3: Evita registrar repetidos erros idênticos no histórico quando OAuth não está configurado. */
export function deveInserirErroOauth(params: {
  ultimaExecucao?: { modo?: string; status?: string; erro?: string | null } | null;
  mensagemErro: string;
}): boolean {
  const u = params.ultimaExecucao;
  if (!u) return true;
  if (u.modo === "drive" && u.status === "erro" && (u.erro || "").trim() === params.mensagemErro.trim()) {
    return false;
  }
  return true;
}

export interface ResultadoEnvioIntegro {
  status: "enviado" | "ignorado_idempotente";
  driveId: string;
  sha256: string;
  tamanhoBytes: number;
  validadoEm: string;
  tokenAtual: string;
}

/**
 * Envia um arquivo ao Google Drive de forma idempotente e valida tamanho + SHA-256.
 * A1: NÃO grava `recuperacao_verificada_em` no upload; essa marca só ocorre após
 * leitura real de recuperação validada contra o manifesto/índice.
 */
export async function enviarComIntegridadeDrive(params: {
  token: string;
  segredos?: Segredos;
  pastaId: string;
  nomeArquivo: string;
  caminhoLogico: string;
  conteudo: Uint8Array;
  mimeType: string;
  jaEnviado?: RegistroBackupEnviado;
  forcarReenvio?: boolean;
  exigirDownloadVerificacao?: boolean;
  maxTentativas?: number;
  baseBackoffMs?: number;
  registrarEnviado: (reg: RegistroBackupEnviado) => Promise<void>;
  agoraIso?: () => string;
}): Promise<ResultadoEnvioIntegro> {
  const tamanhoBytes = params.conteudo.byteLength;
  const sha256 = await calcularSha256Hex(params.conteudo);
  const agora = (params.agoraIso ?? (() => new Date().toISOString()))();
  let tokenAtual = params.token;
  const opcoesRetry = {
    segredos: params.segredos,
    maxTentativas: params.maxTentativas ?? 3,
    baseBackoffMs: params.baseBackoffMs ?? 300,
    onTokenRenovado: (tk: string) => {
      tokenAtual = tk;
    },
  };

  if (
    !params.forcarReenvio &&
    params.jaEnviado?.drive_id &&
    params.jaEnviado.validado_em &&
    params.jaEnviado.sha256?.toLowerCase() === sha256 &&
    Number(params.jaEnviado.tamanho_bytes ?? -1) === tamanhoBytes
  ) {
    return {
      status: "ignorado_idempotente",
      driveId: params.jaEnviado.drive_id,
      sha256,
      tamanhoBytes,
      validadoEm: params.jaEnviado.validado_em,
      tokenAtual,
    };
  }

  const substituindoExistente = Boolean(params.jaEnviado?.drive_id);
  const driveId = await enviarArquivo(
    tokenAtual,
    params.pastaId,
    params.nomeArquivo,
    params.conteudo,
    params.mimeType,
    params.jaEnviado?.drive_id,
    opcoesRetry,
  );

  try {
    const meta = await obterMetadadosDrive(tokenAtual, driveId, opcoesRetry);
    if (!meta || meta.id !== driveId || meta.trashed) {
      throw new Error(`Confirmação da API do Drive ausente ou arquivo na lixeira (${params.caminhoLogico}).`);
    }
    if (meta.size != null && Number(meta.size) !== tamanhoBytes) {
      throw new Error(
        `Tamanho divergente no Drive para ${params.caminhoLogico}: esperado ${tamanhoBytes}, obtido ${meta.size}.`,
      );
    }

    const shaMeta = typeof meta.sha256Checksum === "string" ? meta.sha256Checksum.toLowerCase() : null;
    if (shaMeta && shaMeta !== sha256) {
      throw new Error(
        `Hash SHA-256 divergente nos metadados do Drive para ${params.caminhoLogico}: esperado ${sha256}, obtido ${shaMeta}.`,
      );
    }

    if (!shaMeta || params.exigirDownloadVerificacao) {
      const { response: verResp, tokenAtual: tkAposDl } = await fetchDriveComRetentativa(
        (tk) => baixarArquivoDrive(tk, driveId),
        tokenAtual,
        params.segredos,
        opcoesRetry.maxTentativas,
        opcoesRetry.baseBackoffMs,
      );
      tokenAtual = tkAposDl;
      if (!verResp.ok) {
        await verResp.body?.cancel().catch(() => {});
        throw new Error(
          `Falha ao confirmar leitura de integridade no Drive (${params.caminhoLogico}): HTTP ${verResp.status}.`,
        );
      }
      const bytesBaixados = new Uint8Array(await verResp.arrayBuffer());
      if (bytesBaixados.byteLength !== tamanhoBytes) {
        throw new Error(
          `Tamanho divergente na verificação de leitura (${params.caminhoLogico}): esperado ${tamanhoBytes}, obtido ${bytesBaixados.byteLength}.`,
        );
      }
      const shaBaixado = await calcularSha256Hex(bytesBaixados);
      if (shaBaixado !== sha256) {
        throw new Error(
          `Hash SHA-256 divergente na verificação de leitura (${params.caminhoLogico}): esperado ${sha256}, obtido ${shaBaixado}.`,
        );
      }
    }
  } catch (err) {
    if (!substituindoExistente) {
      await apagar(tokenAtual, driveId, opcoesRetry).catch(() => {});
    }
    throw err;
  }

  // Conteúdo novo ou alterado ainda não passou pela verificação completa de recuperação.
  await params.registrarEnviado({
    caminho: params.caminhoLogico,
    drive_id: driveId,
    drive_pai_id: params.pastaId,
    atualizado_em: agora,
    sha256,
    tamanho_bytes: tamanhoBytes,
    validado_em: agora,
    recuperacao_verificada_em: null,
  });

  return {
    status: "enviado",
    driveId,
    sha256,
    tamanhoBytes,
    validadoEm: agora,
    tokenAtual,
  };
}

export interface ArtefatoDia {
  nomeRelativo: string;
  mimeType: string;
  tamanhoEsperado?: number | null;
  atualizadoEm?: string | null;
  carregarBytes: () => Promise<Uint8Array>;
}

export interface ItemManifestoDia {
  nomeRelativo: string;
  caminho: string;
  drive_id: string;
  tamanho_bytes: number;
  sha256: string;
}

export interface ManifestoBackupDia {
  versao: 2;
  dia: string;
  gerado_em: string;
  itens: ItemManifestoDia[];
}

export interface ResultadoDiaDrive {
  dia: string;
  completo: boolean;
  enviados: number;
  ignoradosIdempotentes: number;
  pendentes: number;
  bytesEnviados: number;
  manifestoDriveId: string | null;
  manifestoSha256: string | null;
  pastaDiaId: string;
  recuperacaoVerificada: boolean;
  tokenAtual: string;
  erros: string[];
}

/** A4: Verifica se o artefato já validado pode ser pulado ANTES de baixar do Storage. */
export function artefatoPodeSerPuladoAntesDoDownload(
  art: ArtefatoDia,
  ja?: RegistroBackupEnviado,
): ja is RegistroBackupEnviado & { sha256: string; tamanho_bytes: number; validado_em: string } {
  if (!ja?.drive_id || !ja?.validado_em || !ja?.sha256 || ja?.tamanho_bytes == null) {
    return false;
  }
  if (art.tamanhoEsperado == null || Number(ja.tamanho_bytes) !== Number(art.tamanhoEsperado)) {
    return false;
  }
  if (!art.atualizadoEm) {
    return false;
  }
  const tsJa = Date.parse(ja.atualizado_em);
  const tsOrig = Date.parse(art.atualizadoEm);
  return Number.isFinite(tsJa) && Number.isFinite(tsOrig) && tsJa >= tsOrig;
}

/**
 * Envia um dia de backup artefato por artefato, evitando explosão de memória
 * com JSON único, aplicando idempotência ANTES do download (A4) e garantindo que
 * `recuperacao_verificada_em` só seja gravado após verificar todos os itens (A1).
 */
export async function enviarDiaBackupDrive(params: {
  dia: string;
  token: string;
  segredos?: Segredos;
  pastaDiarioId: string;
  artefatos: ArtefatoDia[];
  enviadosMap: Map<string, RegistroBackupEnviado>;
  registrarEnviado: (reg: RegistroBackupEnviado) => Promise<void>;
  marcarRecuperacaoDia?: (caminhos: string[], quandoIso: string) => Promise<void>;
  verificarRecuperacaoAoFinal?: boolean;
  devePararPorTempo?: () => boolean;
  maxTentativas?: number;
  baseBackoffMs?: number;
  agoraIso?: () => string;
}): Promise<ResultadoDiaDrive> {
  let tokenAtual = params.token;
  const opcoesRetry = {
    segredos: params.segredos,
    maxTentativas: params.maxTentativas ?? 3,
    baseBackoffMs: params.baseBackoffMs ?? 300,
    onTokenRenovado: (tk: string) => {
      tokenAtual = tk;
    },
  };

  const pastaDiaId = await garantirPasta(tokenAtual, params.dia, params.pastaDiarioId, opcoesRetry);
  const pastaTabelasId = await garantirPasta(tokenAtual, "tabelas", pastaDiaId, opcoesRetry);
  const cacheSubpastasTabelas = new Map<string, string>();

  const obterPastaDestino = async (nomeRelativo: string): Promise<string> => {
    if (!nomeRelativo.startsWith("tabelas/")) return pastaDiaId;
    const segmentos = nomeRelativo.split("/").slice(1, -1).filter(Boolean);
    let paiAtual = pastaTabelasId;
    let chaveAtual = "tabelas";
    for (const seg of segmentos) {
      chaveAtual += `/${seg}`;
      let existente = cacheSubpastasTabelas.get(chaveAtual);
      if (!existente) {
        existente = await garantirPasta(tokenAtual, seg, paiAtual, opcoesRetry);
        cacheSubpastasTabelas.set(chaveAtual, existente);
      }
      paiAtual = existente;
    }
    return paiAtual;
  };

  let enviados = 0;
  let ignoradosIdempotentes = 0;
  let bytesEnviados = 0;
  let interrompido = false;
  const erros: string[] = [];
  const itensManifesto: ItemManifestoDia[] = [];

  for (let idx = 0; idx < params.artefatos.length; idx++) {
    if (params.devePararPorTempo?.()) {
      interrompido = true;
      break;
    }

    const art = params.artefatos[idx];
    const caminho = `dia:${params.dia}/${art.nomeRelativo}`;
    const ja = params.enviadosMap.get(caminho);

    // A4: Pula sem fazer download no Supabase Storage quando metadado + índice batem.
    if (artefatoPodeSerPuladoAntesDoDownload(art, ja)) {
      ignoradosIdempotentes++;
      itensManifesto.push({
        nomeRelativo: art.nomeRelativo,
        caminho,
        drive_id: ja.drive_id,
        tamanho_bytes: Number(ja.tamanho_bytes),
        sha256: ja.sha256,
      });
      continue;
    }

    const nomeArquivo = art.nomeRelativo.split("/").pop() || art.nomeRelativo;
    const pastaAlvo = await obterPastaDestino(art.nomeRelativo);

    try {
      const bytes = await art.carregarBytes();
      const res = await enviarComIntegridadeDrive({
        token: tokenAtual,
        segredos: params.segredos,
        pastaId: pastaAlvo,
        nomeArquivo,
        caminhoLogico: caminho,
        conteudo: bytes,
        mimeType: art.mimeType,
        jaEnviado: ja,
        exigirDownloadVerificacao: art.nomeRelativo === "resumo.json",
        maxTentativas: opcoesRetry.maxTentativas,
        baseBackoffMs: opcoesRetry.baseBackoffMs,
        registrarEnviado: async (reg) => {
          params.enviadosMap.set(caminho, reg);
          await params.registrarEnviado(reg);
        },
        agoraIso: params.agoraIso,
      });
      tokenAtual = res.tokenAtual;
      if (res.status === "enviado") {
        enviados++;
        bytesEnviados += res.tamanhoBytes;
      } else {
        ignoradosIdempotentes++;
      }
      itensManifesto.push({
        nomeRelativo: art.nomeRelativo,
        caminho,
        drive_id: res.driveId,
        tamanho_bytes: res.tamanhoBytes,
        sha256: res.sha256,
      });
    } catch (err) {
      erros.push(`${caminho}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const pendentes = params.artefatos.length - itensManifesto.length;
  if (interrompido || pendentes > 0 || erros.length > 0) {
    return {
      dia: params.dia,
      completo: false,
      enviados,
      ignoradosIdempotentes,
      pendentes,
      bytesEnviados,
      manifestoDriveId: null,
      manifestoSha256: null,
      pastaDiaId,
      recuperacaoVerificada: false,
      tokenAtual,
      erros,
    };
  }

  const agora = (params.agoraIso ?? (() => new Date().toISOString()))();
  const manifesto: ManifestoBackupDia = {
    versao: 2,
    dia: params.dia,
    gerado_em: agora,
    itens: itensManifesto,
  };
  const manifestoBytes = new TextEncoder().encode(JSON.stringify(manifesto, null, 2));
  const caminhoDia = `dia:${params.dia}`;
  const resManifesto = await enviarComIntegridadeDrive({
    token: tokenAtual,
    segredos: params.segredos,
    pastaId: pastaDiaId,
    nomeArquivo: `manifesto-${params.dia}.json`,
    caminhoLogico: caminhoDia,
    conteudo: manifestoBytes,
    mimeType: "application/json",
    jaEnviado: params.enviadosMap.get(caminhoDia),
    exigirDownloadVerificacao: true,
    maxTentativas: opcoesRetry.maxTentativas,
    baseBackoffMs: opcoesRetry.baseBackoffMs,
    registrarEnviado: async (reg) => {
      // A1: Manifesto salvo com recuperacao_verificada_em = null até validar todos os itens.
      const pendenteVerif: RegistroBackupEnviado = { ...reg, recuperacao_verificada_em: null };
      params.enviadosMap.set(caminhoDia, pendenteVerif);
      await params.registrarEnviado(pendenteVerif);
    },
    agoraIso: () => agora,
  });
  tokenAtual = resManifesto.tokenAtual;

  // A1: Só marca `recuperacao_verificada_em` após ler e conferir SHA-256 de TODOS os itens do manifesto!
  let recuperacaoVerificada = false;
  if (params.verificarRecuperacaoAoFinal && !params.devePararPorTempo?.()) {
    try {
      const rec = await recuperarBackupDiaDrive({
        token: tokenAtual,
        segredos: params.segredos,
        manifestoDriveId: resManifesto.driveId,
        maxTentativas: opcoesRetry.maxTentativas,
        baseBackoffMs: opcoesRetry.baseBackoffMs,
        descartarBufferAposValidar: true,
      });
      tokenAtual = rec.tokenAtual;
      const quandoVerif = (params.agoraIso ?? (() => new Date().toISOString()))();
      const caminhosConfirmados = [caminhoDia, ...itensManifesto.map((i) => i.caminho)];
      for (const c of caminhosConfirmados) {
        const atual = params.enviadosMap.get(c);
        if (atual) params.enviadosMap.set(c, { ...atual, recuperacao_verificada_em: quandoVerif });
      }
      if (params.marcarRecuperacaoDia) {
        await params.marcarRecuperacaoDia(caminhosConfirmados, quandoVerif);
      } else {
        const diaAtual = params.enviadosMap.get(caminhoDia);
        if (diaAtual) await params.registrarEnviado(diaAtual);
      }
      recuperacaoVerificada = true;
    } catch (err) {
      erros.push(`verificacao_recuperacao ${params.dia}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    dia: params.dia,
    completo: true,
    enviados: enviados + (resManifesto.status === "enviado" ? 1 : 0),
    ignoradosIdempotentes: ignoradosIdempotentes + (resManifesto.status === "ignorado_idempotente" ? 1 : 0),
    pendentes: 0,
    bytesEnviados: bytesEnviados + (resManifesto.status === "enviado" ? resManifesto.tamanhoBytes : 0),
    manifestoDriveId: resManifesto.driveId,
    manifestoSha256: resManifesto.sha256,
    pastaDiaId,
    recuperacaoVerificada,
    tokenAtual,
    erros,
  };
}

/**
 * A1: Recupera um dia inteiro do Google Drive via manifesto e valida
 * tamanho + SHA-256 de TODOS os itens exigidos pelo manifesto.
 */
export async function recuperarBackupDiaDrive(params: {
  token: string;
  segredos?: Segredos;
  manifestoDriveId: string;
  maxTentativas?: number;
  baseBackoffMs?: number;
  descartarBufferAposValidar?: boolean;
}): Promise<{
  manifesto: ManifestoBackupDia;
  arquivos: Map<string, Uint8Array>;
  itensValidados: number;
  tokenAtual: string;
}> {
  let tokenAtual = params.token;
  const maxTentativas = params.maxTentativas ?? 3;
  const baseBackoffMs = params.baseBackoffMs ?? 300;

  const { response: manResp, tokenAtual: tkMan } = await fetchDriveComRetentativa(
    (tk) => baixarArquivoDrive(tk, params.manifestoDriveId),
    tokenAtual,
    params.segredos,
    maxTentativas,
    baseBackoffMs,
  );
  tokenAtual = tkMan;
  if (!manResp.ok) {
    throw new Error(`Falha ao baixar manifesto do backup: HTTP ${manResp.status}`);
  }
  const manifesto = (await manResp.json()) as ManifestoBackupDia;
  if (!manifesto || manifesto.versao !== 2 || !Array.isArray(manifesto.itens) || manifesto.itens.length === 0) {
    throw new Error("Manifesto de backup inválido ou vazio.");
  }

  const arquivos = new Map<string, Uint8Array>();
  let itensValidados = 0;
  for (const item of manifesto.itens) {
    const { response: r, tokenAtual: tkItem } = await fetchDriveComRetentativa(
      (tk) => baixarArquivoDrive(tk, item.drive_id),
      tokenAtual,
      params.segredos,
      maxTentativas,
      baseBackoffMs,
    );
    tokenAtual = tkItem;
    if (!r.ok) {
      await r.body?.cancel().catch(() => {});
      throw new Error(`Falha ao baixar artefato ${item.nomeRelativo} na recuperação: HTTP ${r.status}`);
    }
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.byteLength !== item.tamanho_bytes) {
      throw new Error(
        `Tamanho divergente na recuperação de ${item.nomeRelativo}: esperado ${item.tamanho_bytes}, obtido ${bytes.byteLength}.`,
      );
    }
    const hash = await calcularSha256Hex(bytes);
    if (hash !== item.sha256) {
      throw new Error(
        `SHA-256 divergente na recuperação de ${item.nomeRelativo}: esperado ${item.sha256}, obtido ${hash}.`,
      );
    }
    itensValidados++;
    if (!params.descartarBufferAposValidar) {
      arquivos.set(item.nomeRelativo, bytes);
    }
  }

  return { manifesto, arquivos, itensValidados, tokenAtual };
}

/**
 * A1 para arquivos operacionais (`arq:...`): lê o conteúdo do Drive e confirma
 * tamanho + SHA-256 contra o registro antes de marcar `recuperacao_verificada_em`.
 */
export async function verificarRecuperacaoArquivoDrive(params: {
  token: string;
  segredos?: Segredos;
  registro: RegistroBackupEnviado;
  maxTentativas?: number;
  baseBackoffMs?: number;
}): Promise<{ ok: true; tokenAtual: string; sha256: string; tamanhoBytes: number }> {
  if (!params.registro.drive_id || !params.registro.sha256 || params.registro.tamanho_bytes == null) {
    throw new Error(`Registro incompleto para verificação de recuperação (${params.registro.caminho}).`);
  }
  const { response: r, tokenAtual } = await fetchDriveComRetentativa(
    (tk) => baixarArquivoDrive(tk, params.registro.drive_id),
    params.token,
    params.segredos,
    params.maxTentativas ?? 3,
    params.baseBackoffMs ?? 300,
  );
  if (!r.ok) {
    await r.body?.cancel().catch(() => {});
    throw new Error(`Falha ao ler ${params.registro.caminho} no Drive: HTTP ${r.status}`);
  }
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.byteLength !== Number(params.registro.tamanho_bytes)) {
    throw new Error(
      `Tamanho divergente na verificação de ${params.registro.caminho}: esperado ${params.registro.tamanho_bytes}, obtido ${bytes.byteLength}.`,
    );
  }
  const sha = await calcularSha256Hex(bytes);
  if (sha !== params.registro.sha256.toLowerCase()) {
    throw new Error(
      `SHA-256 divergente na verificação de ${params.registro.caminho}: esperado ${params.registro.sha256}, obtido ${sha}.`,
    );
  }
  return { ok: true, tokenAtual, sha256: sha, tamanhoBytes: bytes.byteLength };
}

/**
 * C2: Expira dias > 30 dias no Google Drive excluindo a pasta inteira (`drive_pai_id`),
 * validando HTTP, isolando falhas sem parar o fluxo e preservando o índice quando falhar.
 */
export async function expirarDiasAntigosNoDrive(params: {
  token: string;
  segredos?: Segredos;
  limiteDia: string;
  pastaDiarioRaizId: string;
  enviados: Map<string, RegistroBackupEnviado>;
  removerRegistrosDia: (dia: string) => Promise<void>;
  maxTentativas?: number;
  baseBackoffMs?: number;
}): Promise<{ expirados: string[]; erros: string[]; tokenAtual: string }> {
  let tokenAtual = params.token;
  const expirados: string[] = [];
  const erros: string[] = [];

  for (const [caminho, r] of [...params.enviados.entries()]) {
    if (!caminho.startsWith("dia:") || caminho.includes("/")) continue;
    const dia = caminho.slice(4);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia >= params.limiteDia) continue;

    // Nunca apaga a pasta raiz `diario`; exige `drive_pai_id` da pasta do dia.
    const alvoPastaDiaId = r.drive_pai_id && r.drive_pai_id !== params.pastaDiarioRaizId ? r.drive_pai_id : null;
    if (!alvoPastaDiaId) {
      erros.push(`dia ${dia}: drive_pai_id da pasta do dia ausente; expiração abortada para evitar arquivos órfãos.`);
      continue;
    }

    try {
      await apagar(tokenAtual, alvoPastaDiaId, {
        segredos: params.segredos,
        maxTentativas: params.maxTentativas ?? 3,
        baseBackoffMs: params.baseBackoffMs ?? 300,
        onTokenRenovado: (tk) => {
          tokenAtual = tk;
        },
      });
      await params.removerRegistrosDia(dia);
      params.enviados.delete(caminho);
      for (const k of [...params.enviados.keys()]) {
        if (k.startsWith(`${caminho}/`)) params.enviados.delete(k);
      }
      expirados.push(dia);
    } catch (err) {
      // Falha na exclusão remota: preserva os registros no índice local.
      erros.push(`expirar dia ${dia}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { expirados, erros, tokenAtual };
}

/**
 * C4 + A1: Filtra primeiro os espelhos comprovadamente validados e recuperados no Drive,
 * e somente depois aplica o limite de lote.
 */
export function selecionarEspelhosElegiveisLimpeza(params: {
  espelhos: Array<{ caminho: string; atualizado_em?: string }>;
  enviados: Map<string, RegistroBackupEnviado>;
  limit: number;
}): Array<{ caminhoEspelho: string; registro: RegistroBackupEnviado }> {
  const selecionados: Array<{ caminhoEspelho: string; registro: RegistroBackupEnviado }> = [];
  const cap = Math.max(1, params.limit);

  for (const item of params.espelhos) {
    if (!item.caminho.startsWith("arquivos/")) continue;
    const nomeRel = item.caminho.slice("arquivos/".length);
    const reg = params.enviados.get(`arq:${nomeRel}`);
    if (!reg?.drive_id || !reg.validado_em || !reg.recuperacao_verificada_em || !reg.sha256) {
      continue;
    }
    selecionados.push({ caminhoEspelho: item.caminho, registro: reg });
    if (selecionados.length >= cap) break;
  }

  return selecionados;
}

/**
 * Seleciona somente backups locais cuja cópia íntegra e recuperação já foram
 * confirmadas no Drive, respeitando o buffer local temporário configurado.
 */
export function selecionarDiasLocaisElegiveisLimpeza(params: {
  diasLocais: string[];
  hoje: string;
  enviados: Map<string, RegistroBackupEnviado>;
  diasManterNoBufferLocal: number;
}): { elegiveis: string[]; preservados: Array<{ dia: string; motivo: string }> } {
  const validos = params.diasLocais
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
    .reverse();

  const elegiveis: string[] = [];
  const preservados: Array<{ dia: string; motivo: string }> = [];
  let mantidosRecentes = 0;

  for (const dia of validos) {
    if (dia === params.hoje || mantidosRecentes < params.diasManterNoBufferLocal) {
      preservados.push({ dia, motivo: "Buffer local temporário recente" });
      mantidosRecentes++;
      continue;
    }
    const reg = params.enviados.get(`dia:${dia}`);
    if (!reg?.drive_id || !reg.validado_em) {
      preservados.push({ dia, motivo: "Envio ao Google Drive ainda não validado" });
      continue;
    }
    if (!reg.recuperacao_verificada_em) {
      preservados.push({ dia, motivo: "Verificação de recuperação ainda não confirmada" });
      continue;
    }
    elegiveis.push(dia);
  }

  return { elegiveis, preservados };
}

// ── Exportação e recuperação em lotes (anti-OOM para audit_log e grandes tabelas) ─────────

export interface CursorAuditLog {
  occurred_at: string;
  id: string;
}

export interface ParteTabelaLote {
  ordem: number;
  arquivo: string;
  registros: number;
  cursor_inicio: CursorAuditLog;
  cursor_fim: CursorAuditLog;
  tamanho_bruto_bytes: number;
  tamanho_gz_bytes: number;
  sha256: string;
}

export interface ManifestoTabelaLotes {
  versao: 1;
  tabela: string;
  ordenacao: "occurred_at_asc_id_asc";
  corte_timestamp: string | null;
  iniciado_em: string;
  atualizado_em: string;
  concluido_em: string | null;
  concluido: boolean;
  total_registros: number;
  tamanho_bruto_total_bytes: number;
  tamanho_gz_total_bytes: number;
  ultimo_cursor: CursorAuditLog | null;
  partes: ParteTabelaLote[];
  sha256_agregado: string;
}

const textEncoder = new TextEncoder();

export function normalizarTimestampCursor(ts: string): string {
  return ts.trim().replace(/\+00:00$/, "Z");
}

function extrairMicrosUtc(ts: string): [number, number] {
  const iso = normalizarTimestampCursor(ts);
  const semFrac = iso.replace(/(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/, "$2");
  const msBase = Date.parse(semFrac);
  const fracMatch = iso.match(/\.(\d+)/);
  const micros = fracMatch ? Number(fracMatch[1].padEnd(6, "0").slice(0, 6)) : 0;
  return [Number.isFinite(msBase) ? msBase : 0, micros];
}

export function compararCursorAuditLog(a: CursorAuditLog, b: CursorAuditLog): number {
  if (a.occurred_at !== b.occurred_at) {
    const [msA, microA] = extrairMicrosUtc(a.occurred_at);
    const [msB, microB] = extrairMicrosUtc(b.occurred_at);
    if (msA !== msB) return msA < msB ? -1 : 1;
    if (microA !== microB) return microA < microB ? -1 : 1;
  }
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

export function montarQueryPostgrestLote(params: {
  cursor?: CursorAuditLog | null;
  corteTimestamp?: string | null;
  limite: number;
  colunas?: string;
}): string {
  const select = encodeURIComponent(params.colunas || "*");
  const partes = [
    `select=${select}`,
    "order=occurred_at.asc,id.asc",
    `limit=${Math.max(1, Math.min(1000, params.limite))}`,
  ];
  if (params.corteTimestamp) {
    partes.push(`occurred_at=lte.${encodeURIComponent(normalizarTimestampCursor(params.corteTimestamp))}`);
  }
  if (params.cursor) {
    const ts = encodeURIComponent(normalizarTimestampCursor(params.cursor.occurred_at));
    const id = encodeURIComponent(params.cursor.id);
    partes.push(`or=(occurred_at.gt.${ts},and(occurred_at.eq.${ts},id.gt.${id}))`);
  }
  return partes.join("&");
}

const textDecoder = new TextDecoder();

function streamDeBytes(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function lerStreamUint8Array(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      pedacos.push(value);
      total += value.byteLength;
    }
  }
  const saida = new Uint8Array(total);
  let pos = 0;
  for (const p of pedacos) {
    saida.set(p, pos);
    pos += p.byteLength;
  }
  return saida;
}

export async function compactarGzipBytes(texto: string): Promise<Uint8Array> {
  const bruto = textEncoder.encode(texto);
  const comprimido = streamDeBytes(bruto).pipeThrough(
    new CompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>,
  );
  return await lerStreamUint8Array(comprimido);
}

export async function descompactarGzipTexto(bytes: Uint8Array): Promise<string> {
  const descomprimido = streamDeBytes(bytes).pipeThrough(
    new DecompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>,
  );
  const bruto = await lerStreamUint8Array(descomprimido);
  return textDecoder.decode(bruto);
}

export async function calcularSha256AgregadoPartes(partes: ParteTabelaLote[]): Promise<string> {
  const resumo = partes
    .map((p) => `${p.ordem}:${p.arquivo}:${p.registros}:${p.tamanho_gz_bytes}:${p.sha256}`)
    .join("\n");
  return await calcularSha256Hex(textEncoder.encode(resumo));
}

export class ErroRetentavelLote extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroRetentavelLote";
  }
}

async function executarComRetentativaLote<R>(
  fn: () => Promise<R>,
  maxTentativas: number,
  backoffMs: number,
): Promise<R> {
  let ultimoErro: unknown;
  const limite = Math.max(1, maxTentativas);
  for (let tentativa = 0; tentativa < limite; tentativa++) {
    try {
      return await fn();
    } catch (err) {
      ultimoErro = err;
      const msg = err instanceof Error ? err.message : String(err ?? "");
      const retentavel =
        err instanceof ErroRetentavelLote ||
        /HTTP\s*(429|5\d\d)|timeout|network|fetch|reset|temporar/i.test(msg);
      if (!retentavel || tentativa + 1 >= limite) throw err;
      if (backoffMs > 0) {
        await new Promise((r) => setTimeout(r, backoffMs * Math.pow(2, tentativa)));
      }
    }
  }
  throw ultimoErro;
}

export async function exportarTabelaEmLotes<T extends { id: string; occurred_at: string }>(params: {
  tabela: string;
  pastaRelativaBase: string;
  buscarPagina: (opts: {
    cursor: CursorAuditLog | null;
    corteTimestamp: string | null;
    limite: number;
  }) => Promise<T[]>;
  carregarManifestoExistente?: () => Promise<ManifestoTabelaLotes | null>;
  gravarParte: (caminhoRelativo: string, conteudoGz: Uint8Array, parte: ParteTabelaLote) => Promise<void>;
  gravarManifesto: (manifesto: ManifestoTabelaLotes) => Promise<void>;
  corteTimestamp?: string | null;
  tamanhoLoteRegistros?: number;
  tamanhoPaginaLeitura?: number;
  maxBytesBrutosPorLote?: number;
  maxTentativasHttp?: number;
  baseBackoffMs?: number;
  devePararPorTempo?: () => boolean;
  agoraIso?: () => string;
}): Promise<{
  manifesto: ManifestoTabelaLotes;
  completo: boolean;
  novosLotes: number;
  registrosNovos: number;
  registrosPuladosRetomada: number;
  bytesGzNovos: number;
  picoMemoriaLoteBytes: number;
}> {
  const agora = params.agoraIso ?? (() => new Date().toISOString());
  const maxRegLote = Math.max(1, params.tamanhoLoteRegistros ?? 250);
  const capBrutoLote = Math.max(64 * 1024, params.maxBytesBrutosPorLote ?? 1_500_000);
  const tamanhoPagina = Math.max(1, Math.min(maxRegLote, params.tamanhoPaginaLeitura ?? 200));
  const maxTentativas = params.maxTentativasHttp ?? 3;
  const baseBackoffMs = params.baseBackoffMs ?? 200;

  const existente = params.carregarManifestoExistente ? await params.carregarManifestoExistente() : null;
  if (existente?.concluido) {
    return {
      manifesto: existente,
      completo: true,
      novosLotes: 0,
      registrosNovos: 0,
      registrosPuladosRetomada: existente.total_registros,
      bytesGzNovos: 0,
      picoMemoriaLoteBytes: 0,
    };
  }

  const manifesto: ManifestoTabelaLotes = existente
    ? {
      ...existente,
      partes: [...existente.partes],
      atualizado_em: agora(),
    }
    : {
      versao: 1,
      tabela: params.tabela,
      ordenacao: "occurred_at_asc_id_asc",
      corte_timestamp: params.corteTimestamp === undefined ? agora() : params.corteTimestamp,
      iniciado_em: agora(),
      atualizado_em: agora(),
      concluido_em: null,
      concluido: false,
      total_registros: 0,
      tamanho_bruto_total_bytes: 0,
      tamanho_gz_total_bytes: 0,
      ultimo_cursor: null,
      partes: [],
      sha256_agregado: "",
    };

  const registrosPuladosRetomada = manifesto.total_registros;
  let cursor: CursorAuditLog | null = manifesto.ultimo_cursor ? { ...manifesto.ultimo_cursor } : null;
  let novosLotes = 0;
  let registrosNovos = 0;
  let bytesGzNovos = 0;
  let picoMemoriaLoteBytes = 0;

  let bufferJson: string[] = [];
  let cursorInicioLote: CursorAuditLog | null = null;
  let cursorFimLote: CursorAuditLog | null = null;
  let bytesBrutosLote = 2; // '[' e ']'

  const flushLote = async () => {
    if (bufferJson.length === 0 || !cursorInicioLote || !cursorFimLote) return;
    const qtd = bufferJson.length;
    const jsonTexto = `[${bufferJson.join(",")}]`;
    bufferJson = [];
    const bytesBrutos = textEncoder.encode(jsonTexto).byteLength;
    const gzBytes = await compactarGzipBytes(jsonTexto);
    const memoriaAtual = bytesBrutos + gzBytes.byteLength;
    if (memoriaAtual > picoMemoriaLoteBytes) picoMemoriaLoteBytes = memoriaAtual;

    const sha256 = await calcularSha256Hex(gzBytes);
    const ordem = (manifesto.partes.at(-1)?.ordem ?? 0) + 1;
    const sufixo = String(ordem).padStart(4, "0");
    const arquivo = `${params.pastaRelativaBase}/parte-${sufixo}.json.gz`;

    const parte: ParteTabelaLote = {
      ordem,
      arquivo,
      registros: qtd,
      cursor_inicio: cursorInicioLote,
      cursor_fim: cursorFimLote,
      tamanho_bruto_bytes: bytesBrutos,
      tamanho_gz_bytes: gzBytes.byteLength,
      sha256,
    };

    await executarComRetentativaLote(
      () => params.gravarParte(arquivo, gzBytes, parte),
      maxTentativas,
      baseBackoffMs,
    );

    manifesto.partes.push(parte);
    manifesto.total_registros += qtd;
    manifesto.tamanho_bruto_total_bytes += bytesBrutos;
    manifesto.tamanho_gz_total_bytes += gzBytes.byteLength;
    manifesto.ultimo_cursor = cursorFimLote;
    manifesto.atualizado_em = agora();
    manifesto.sha256_agregado = await calcularSha256AgregadoPartes(manifesto.partes);
    await executarComRetentativaLote(
      () => params.gravarManifesto(manifesto),
      maxTentativas,
      baseBackoffMs,
    );

    novosLotes++;
    registrosNovos += qtd;
    bytesGzNovos += gzBytes.byteLength;
    cursorInicioLote = null;
    cursorFimLote = null;
    bytesBrutosLote = 2;
  };

  let interrompido = false;
  let terminouTabela = false;

  while (true) {
    if (params.devePararPorTempo?.()) {
      interrompido = true;
      break;
    }

    const pagina = await executarComRetentativaLote(
      () =>
        params.buscarPagina({
          cursor,
          corteTimestamp: manifesto.corte_timestamp,
          limite: tamanhoPagina,
        }),
      maxTentativas,
      baseBackoffMs,
    );

    if (pagina.length === 0) {
      terminouTabela = true;
      break;
    }

    for (const row of pagina) {
      const rowCursor: CursorAuditLog = {
        occurred_at: String(row.occurred_at),
        id: String(row.id),
      };
      if (cursor && compararCursorAuditLog(rowCursor, cursor) <= 0) {
        continue;
      }

      const itemJson = JSON.stringify(row);
      const itemBytes = textEncoder.encode(itemJson).byteLength + (bufferJson.length > 0 ? 1 : 0);

      if (
        bufferJson.length > 0 &&
        (bufferJson.length >= maxRegLote || bytesBrutosLote + itemBytes > capBrutoLote)
      ) {
        await flushLote();
        if (params.devePararPorTempo?.()) {
          interrompido = true;
          break;
        }
      }

      if (!cursorInicioLote) cursorInicioLote = rowCursor;
      cursorFimLote = rowCursor;
      cursor = rowCursor;
      bufferJson.push(itemJson);
      bytesBrutosLote += itemBytes;

      if (bufferJson.length >= maxRegLote || bytesBrutosLote >= capBrutoLote) {
        await flushLote();
        if (params.devePararPorTempo?.()) {
          interrompido = true;
          break;
        }
      }
    }

    if (interrompido) break;
    if (pagina.length < tamanhoPagina) {
      terminouTabela = true;
      break;
    }
  }

  await flushLote();

  if (terminouTabela && !interrompido) {
    manifesto.concluido = true;
    manifesto.concluido_em = agora();
    manifesto.atualizado_em = manifesto.concluido_em;
    manifesto.sha256_agregado = await calcularSha256AgregadoPartes(manifesto.partes);
    await executarComRetentativaLote(
      () => params.gravarManifesto(manifesto),
      maxTentativas,
      baseBackoffMs,
    );
  }

  return {
    manifesto,
    completo: manifesto.concluido,
    novosLotes,
    registrosNovos,
    registrosPuladosRetomada,
    bytesGzNovos,
    picoMemoriaLoteBytes,
  };
}

export async function recuperarTabelaEmLotes<T = Record<string, unknown>>(params: {
  carregarManifesto: () => Promise<ManifestoTabelaLotes | null>;
  carregarParte: (caminhoRelativo: string) => Promise<Uint8Array | null>;
  aoProcessarParte?: (registros: T[], parte: ParteTabelaLote) => Promise<void> | void;
}): Promise<{
  manifesto: ManifestoTabelaLotes;
  totalRegistrosValidados: number;
  partesValidadas: number;
  picoMemoriaParteBytes: number;
}> {
  const manifesto = await params.carregarManifesto();
  if (!manifesto || manifesto.versao !== 1) {
    throw new Error("Manifesto da tabela em lotes ausente ou inválido.");
  }
  if (!manifesto.concluido) {
    throw new Error(`Exportação em lotes da tabela ${manifesto.tabela} ainda não foi concluída.`);
  }
  const shaAgregadoAtual = await calcularSha256AgregadoPartes(manifesto.partes);
  if (shaAgregadoAtual !== manifesto.sha256_agregado) {
    throw new Error(`Manifesto adulterado ou corrompido para ${manifesto.tabela}: SHA-256 agregado divergente.`);
  }

  let totalRegistrosValidados = 0;
  let partesValidadas = 0;
  let picoMemoriaParteBytes = 0;
  let cursorAnterior: CursorAuditLog | null = null;

  for (const parte of manifesto.partes) {
    const gzBytes = await params.carregarParte(parte.arquivo);
    if (!gzBytes) {
      throw new Error(`Parte ausente no backup em lotes: ${parte.arquivo}`);
    }
    if (gzBytes.byteLength !== parte.tamanho_gz_bytes) {
      throw new Error(
        `Arquivo truncado ou tamanho divergente em ${parte.arquivo}: esperado ${parte.tamanho_gz_bytes}, obtido ${gzBytes.byteLength}.`,
      );
    }
    const shaParte = await calcularSha256Hex(gzBytes);
    if (shaParte !== parte.sha256) {
      throw new Error(
        `SHA-256 divergente em ${parte.arquivo}: esperado ${parte.sha256}, obtido ${shaParte}.`,
      );
    }

    const texto = await descompactarGzipTexto(gzBytes);
    const brutoBytes = textEncoder.encode(texto).byteLength;
    if (brutoBytes !== parte.tamanho_bruto_bytes) {
      throw new Error(
        `Tamanho bruto divergente após descompactação de ${parte.arquivo}: esperado ${parte.tamanho_bruto_bytes}, obtido ${brutoBytes}.`,
      );
    }
    const parsed = JSON.parse(texto) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== parte.registros) {
      throw new Error(
        `Contagem divergente em ${parte.arquivo}: esperado ${parte.registros} registro(s), obtido ${Array.isArray(parsed) ? parsed.length : "inválido"}.`,
      );
    }
    if (cursorAnterior && compararCursorAuditLog(parte.cursor_inicio, cursorAnterior) <= 0) {
      throw new Error(`Quebra de ordenação determinística entre lotes em ${parte.arquivo}.`);
    }

    const picoAtual = gzBytes.byteLength + brutoBytes;
    if (picoAtual > picoMemoriaParteBytes) picoMemoriaParteBytes = picoAtual;

    await params.aoProcessarParte?.(parsed as T[], parte);
    cursorAnterior = parte.cursor_fim;
    totalRegistrosValidados += parsed.length;
    partesValidadas++;
  }

  if (totalRegistrosValidados !== manifesto.total_registros) {
    throw new Error(
      `Total de registros restaurados (${totalRegistrosValidados}) diverge do manifesto (${manifesto.total_registros}).`,
    );
  }

  return { manifesto, totalRegistrosValidados, partesValidadas, picoMemoriaParteBytes };
}
