import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  type CursorAuditLog,
  type ManifestoTabelaLotes,
  type RegistroBackupEnviado,
  compararCursorAuditLog,
  enviarDiaBackupDrive,
  exportarTabelaEmLotes,
  montarQueryPostgrestLote,
  recuperarBackupDiaDrive,
  recuperarTabelaEmLotes,
} from "../../supabase/functions/_shared/backupDriveCore";

interface AuditRowSimulada {
  id: string;
  occurred_at: string;
  user_id: string;
  user_email: string;
  action: "INSERT" | "UPDATE" | "DELETE";
  entity_type: string;
  entity_id: string;
  empresa_id: string;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
}

function uuidDeterministico(n: number): string {
  // Mistura bits para simular UUID v4 fora de ordem sequencial (caso real de Postgres).
  const hash = ((n * 2654435761) >>> 0).toString(16).padStart(8, "0");
  const seq = n.toString(16).padStart(12, "0");
  return `${hash}-4000-8000-a000-${seq}`;
}

function gerarRegistroAuditLog(indice: number, opts?: { occurredAt?: string; payloadExtraBytes?: number }): AuditRowSimulada {
  const baseMs = Date.parse("2026-07-19T18:43:30.000Z") + indice * 100;
  const microSuffix = String((indice % 999) + 1).padStart(6, "0").slice(3); // microssegundos variáveis
  const isoSemZ = new Date(baseMs).toISOString().replace("Z", "");
  const occurred_at = opts?.occurredAt ?? `${isoSemZ}${microSuffix}+00:00`;
  const pad = opts?.payloadExtraBytes && opts.payloadExtraBytes > 0
    ? `${((indice * 97 + 13) % 997).toString(16).padStart(3, "0")}${"X".repeat(opts.payloadExtraBytes)}`
    : undefined;

  return {
    id: uuidDeterministico(indice + 1),
    occurred_at,
    user_id: "00000000-0000-4000-8000-000000000001",
    user_email: "tecnico@episafety.test",
    action: indice % 3 === 0 ? "UPDATE" : "INSERT",
    entity_type: indice % 3 === 0 ? "entregas" : "epis",
    entity_id: `ent-${indice}`,
    empresa_id: "11111111-1111-4111-8111-111111111111",
    old_data: indice % 3 === 0 ? { status: "pendente", assinatura: pad ?? `sig-old-${indice}` } : null,
    new_data: { status: "assinado", ca: `CA-${10000 + (indice % 500)}`, anexo: pad ?? `sig-new-${indice}` },
  };
}

function criarBackendAuditLog(inicial: AuditRowSimulada[]) {
  const tabela = [...inicial];
  let cacheOrdenado: AuditRowSimulada[] = [];
  let ultimaQtd = -1;

  const obterOrdenado = () => {
    if (ultimaQtd !== tabela.length) {
      cacheOrdenado = [...tabela].sort((a, b) =>
        compararCursorAuditLog({ occurred_at: a.occurred_at, id: a.id }, { occurred_at: b.occurred_at, id: b.id }),
      );
      ultimaQtd = tabela.length;
    }
    return cacheOrdenado;
  };

  // Busca binária espelhando o índice B-tree (occurred_at ASC, id ASC) do Postgres
  const buscarPagina = (opts: {
    cursor: CursorAuditLog | null;
    corteTimestamp: string | null;
    limite: number;
  }): AuditRowSimulada[] => {
    const ordenados = obterOrdenado();
    let lo = 0;
    let hi = ordenados.length;
    if (opts.cursor) {
      const c = opts.cursor;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const r = ordenados[mid];
        if (compararCursorAuditLog({ occurred_at: r.occurred_at, id: r.id }, c) <= 0) lo = mid + 1;
        else hi = mid;
      }
    }
    const saida: AuditRowSimulada[] = [];
    const corteCursor = opts.corteTimestamp ? { occurred_at: opts.corteTimestamp, id: "\uffff" } : null;
    for (let i = lo; i < ordenados.length && saida.length < opts.limite; i++) {
      const row = ordenados[i];
      if (corteCursor && compararCursorAuditLog({ occurred_at: row.occurred_at, id: row.id }, corteCursor) > 0) {
        break;
      }
      saida.push(row);
    }
    return saida;
  };

  return { tabela, buscarPagina };
}

function criarArmazenamentoStorageEmMemoria() {
  const objetos = new Map<string, Uint8Array>();
  return {
    objetos,
    carregarManifesto: async (caminho = "tabelas/audit_log/manifesto.json") => {
      const b = objetos.get(caminho);
      if (!b) return null;
      return JSON.parse(new TextDecoder().decode(b)) as ManifestoTabelaLotes;
    },
    gravarParte: async (caminho: string, gz: Uint8Array) => {
      objetos.set(caminho, new Uint8Array(gz));
    },
    gravarManifesto: async (m: ManifestoTabelaLotes) => {
      objetos.set("tabelas/audit_log/manifesto.json", new TextEncoder().encode(JSON.stringify(m)));
    },
    carregarParte: async (caminho: string) => objetos.get(caminho) ?? null,
  };
}

describe("Exportação paginada e blindada de audit_log em lotes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. Exporta e verifica 6.566 registros (volume real de produção) em múltiplos lotes sem perda ou duplicação", async () => {
    // Volume real de produção: 6.566 registros (~29 MB brutos equivalentes)
    const linhas = Array.from({ length: 6566 }, (_, i) =>
      gerarRegistroAuditLog(i, { payloadExtraBytes: i % 3 === 0 ? 5200 : 2200 }),
    );
    const db = criarBackendAuditLog(linhas);
    const storage = criarArmazenamentoStorageEmMemoria();

    const qs = montarQueryPostgrestLote({
      cursor: { occurred_at: "2026-12-23T12:12:38.048336+00:00", id: "00000000-0000-4000-8000-000000000001" },
      corteTimestamp: "2026-12-24T06:00:00.000000+00:00",
      limite: 200,
    });
    expect(qs).toContain("order=occurred_at.asc,id.asc");
    expect(qs).toContain("occurred_at.gt.2026-12-23T12%3A12%3A38.048336Z");

    const heapAntes = process.memoryUsage().heapUsed;
    const res = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: "2099-01-01T00:00:00.000000Z",
      tamanhoLoteRegistros: 500,
      tamanhoPaginaLeitura: 250,
      maxBytesBrutosPorLote: 1_500_000,
      buscarPagina: async (opts) => db.buscarPagina(opts),
      carregarManifestoExistente: () => storage.carregarManifesto(),
      gravarParte: (c, gz) => storage.gravarParte(c, gz),
      gravarManifesto: (m) => storage.gravarManifesto(m),
    });
    const heapDeltaMb = (process.memoryUsage().heapUsed - heapAntes) / (1024 * 1024);

    expect(res.completo).toBe(true);
    expect(res.manifesto.total_registros).toBe(6566);
    expect(res.manifesto.partes.length).toBeGreaterThanOrEqual(14);
    expect(res.picoMemoriaLoteBytes).toBeLessThan(2 * 1024 * 1024);
    expect(heapDeltaMb).toBeLessThan(120);

    const idsRecuperados = new Set<string>();
    const rec = await recuperarTabelaEmLotes<AuditRowSimulada>({
      carregarManifesto: () => storage.carregarManifesto(),
      carregarParte: (c) => storage.carregarParte(c),
      aoProcessarParte: (itens) => {
        for (const item of itens) idsRecuperados.add(item.id);
      },
    });
    expect(rec.totalRegistrosValidados).toBe(6566);
    expect(idsRecuperados.size).toBe(6566);
    console.info(
      `[MEM-6566] partes=${res.manifesto.partes.length} brutoMB=${(res.manifesto.tamanho_bruto_total_bytes / 1048576).toFixed(2)} gzMB=${(res.manifesto.tamanho_gz_total_bytes / 1048576).toFixed(2)} picoLoteKB=${Math.round(res.picoMemoriaLoteBytes / 1024)} heapDeltaMB=${heapDeltaMb.toFixed(2)}`,
    );
  });

  it("2. Exporta e recupera 20.000 registros mantendo uso de memória de lote limitado", async () => {
    const linhas = Array.from({ length: 20_000 }, (_, i) => gerarRegistroAuditLog(i));
    const db = criarBackendAuditLog(linhas);
    const storage = criarArmazenamentoStorageEmMemoria();

    const heapAntes20k = process.memoryUsage().heapUsed;
    const res = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: "2099-01-01T00:00:00.000000Z",
      tamanhoLoteRegistros: 500,
      tamanhoPaginaLeitura: 500,
      maxBytesBrutosPorLote: 1_500_000,
      buscarPagina: async (opts) => db.buscarPagina(opts),
      carregarManifestoExistente: () => storage.carregarManifesto(),
      gravarParte: (c, gz) => storage.gravarParte(c, gz),
      gravarManifesto: (m) => storage.gravarManifesto(m),
    });
    const heapDelta20kMb = (process.memoryUsage().heapUsed - heapAntes20k) / (1024 * 1024);

    expect(res.completo).toBe(true);
    expect(res.manifesto.total_registros).toBe(20_000);
    expect(res.manifesto.partes).toHaveLength(40);
    expect(res.picoMemoriaLoteBytes).toBeLessThan(1.8 * 1024 * 1024);

    const ids = new Set<string>();
    const rec = await recuperarTabelaEmLotes<AuditRowSimulada>({
      carregarManifesto: () => storage.carregarManifesto(),
      carregarParte: (c) => storage.carregarParte(c),
      aoProcessarParte: (itens) => {
        for (const item of itens) ids.add(item.id);
      },
    });
    expect(rec.partesValidadas).toBe(40);
    expect(rec.totalRegistrosValidados).toBe(20_000);
    expect(ids.size).toBe(20_000);
    expect(rec.picoMemoriaParteBytes).toBeLessThan(1.8 * 1024 * 1024);
    console.info(
      `[MEM-20000] partes=${res.manifesto.partes.length} brutoMB=${(res.manifesto.tamanho_bruto_total_bytes / 1048576).toFixed(2)} gzMB=${(res.manifesto.tamanho_gz_total_bytes / 1048576).toFixed(2)} picoLoteKB=${Math.round(res.picoMemoriaLoteBytes / 1024)} picoRecupKB=${Math.round(rec.picoMemoriaParteBytes / 1024)} heapDeltaMB=${heapDelta20kMb.toFixed(2)}`,
    );
  });

  it("3 e 4. Interrompe entre lotes e retoma exatamente do cursor sem perder nem duplicar registros", async () => {
    // Inclui empates de timestamp no mesmo microssegundo para testar desempate por id
    const linhas = Array.from({ length: 1200 }, (_, i) =>
      gerarRegistroAuditLog(i, i >= 245 && i <= 255 ? { occurredAt: "2026-08-01T10:00:00.123456+00:00" } : undefined),
    );
    const db = criarBackendAuditLog(linhas);
    const storage = criarArmazenamentoStorageEmMemoria();

    let lotesGravadosRun1 = 0;
    const exec1 = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: "2099-01-01T00:00:00.000000Z",
      tamanhoLoteRegistros: 250,
      tamanhoPaginaLeitura: 250,
      buscarPagina: async (opts) => db.buscarPagina(opts),
      carregarManifestoExistente: () => storage.carregarManifesto(),
      gravarParte: async (c, gz) => {
        lotesGravadosRun1++;
        await storage.gravarParte(c, gz);
      },
      gravarManifesto: (m) => storage.gravarManifesto(m),
      devePararPorTempo: () => lotesGravadosRun1 >= 2,
    });

    expect(exec1.completo).toBe(false);
    expect(exec1.novosLotes).toBe(2);
    expect(exec1.manifesto.total_registros).toBe(500);
    expect(exec1.manifesto.concluido).toBe(false);

    // Manifesto incompleto não pode ser aceito como restauração íntegra
    await expect(
      recuperarTabelaEmLotes({
        carregarManifesto: () => storage.carregarManifesto(),
        carregarParte: (c) => storage.carregarParte(c),
      }),
    ).rejects.toThrow(/ainda não foi concluída/i);

    // Retomada após interrupção
    const exec2 = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: "2099-01-01T00:00:00.000000Z",
      tamanhoLoteRegistros: 250,
      tamanhoPaginaLeitura: 250,
      buscarPagina: async (opts) => db.buscarPagina(opts),
      carregarManifestoExistente: () => storage.carregarManifesto(),
      gravarParte: (c, gz) => storage.gravarParte(c, gz),
      gravarManifesto: (m) => storage.gravarManifesto(m),
    });

    expect(exec2.completo).toBe(true);
    expect(exec2.registrosPuladosRetomada).toBe(500);
    expect(exec2.registrosNovos).toBe(700);
    expect(exec2.manifesto.total_registros).toBe(1200);
    expect(exec2.manifesto.partes).toHaveLength(5);

    // Terceira chamada é 100% idempotente
    const exec3 = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      buscarPagina: async () => {
        throw new Error("Não deveria consultar banco quando manifesto já concluído");
      },
      carregarManifestoExistente: () => storage.carregarManifesto(),
      gravarParte: (c, gz) => storage.gravarParte(c, gz),
      gravarManifesto: (m) => storage.gravarManifesto(m),
    });
    expect(exec3.novosLotes).toBe(0);
    expect(exec3.registrosPuladosRetomada).toBe(1200);

    const vistos: string[] = [];
    await recuperarTabelaEmLotes<AuditRowSimulada>({
      carregarManifesto: () => storage.carregarManifesto(),
      carregarParte: (c) => storage.carregarParte(c),
      aoProcessarParte: (itens) => {
        vistos.push(...itens.map((r) => r.id));
      },
    });
    expect(vistos).toHaveLength(1200);
    expect(new Set(vistos).size).toBe(1200);
  });

  it("5. Isolamento por timestamp sob inserções concorrentes e captura incremental posterior sem perda ou duplicação", async () => {
    const iniciais = Array.from({ length: 400 }, (_, i) => gerarRegistroAuditLog(i));
    const db = criarBackendAuditLog(iniciais);
    const storageSnapshot = criarArmazenamentoStorageEmMemoria();
    const corteDia = iniciais[iniciais.length - 1].occurred_at;

    // Pausa após o 1º lote (200 registros)
    let passos = 0;
    const parcial = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: corteDia,
      tamanhoLoteRegistros: 200,
      tamanhoPaginaLeitura: 200,
      buscarPagina: async (opts) => db.buscarPagina(opts),
      carregarManifestoExistente: () => storageSnapshot.carregarManifesto(),
      gravarParte: async (c, gz) => {
        passos++;
        await storageSnapshot.gravarParte(c, gz);
      },
      gravarManifesto: (m) => storageSnapshot.gravarManifesto(m),
      devePararPorTempo: () => passos >= 1,
    });
    expect(parcial.manifesto.total_registros).toBe(200);

    // Durante a execução entram novos registros pós-corte, inclusive com UUID v4 menor que os anteriores
    for (let k = 0; k < 50; k++) {
      db.tabela.push({
        ...gerarRegistroAuditLog(5000 + k),
        id: `00000000-0000-4000-8000-${String(k).padStart(12, "0")}`,
        occurred_at: `2026-12-24T12:00:0${Math.floor(k / 10)}.00000${k % 10}+00:00`,
      });
    }

    // Retoma o snapshot do dia: mantém exatamente os 400 do corte sem deslocamento nem perda
    const fimDia = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: corteDia,
      tamanhoLoteRegistros: 200,
      tamanhoPaginaLeitura: 200,
      buscarPagina: async (opts) => db.buscarPagina(opts),
      carregarManifestoExistente: () => storageSnapshot.carregarManifesto(),
      gravarParte: (c, gz) => storageSnapshot.gravarParte(c, gz),
      gravarManifesto: (m) => storageSnapshot.gravarManifesto(m),
    });
    expect(fimDia.manifesto.total_registros).toBe(400);

    // Novo ciclo incremental captura exatamente os 50 novos registros após ultimo_cursor
    const storageDelta = criarArmazenamentoStorageEmMemoria();
    const resDelta = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: "2026-12-24T23:59:59.999999Z",
      tamanhoLoteRegistros: 200,
      tamanhoPaginaLeitura: 200,
      buscarPagina: async (opts) =>
        db.buscarPagina({
          cursor: opts.cursor ?? fimDia.manifesto.ultimo_cursor,
          corteTimestamp: opts.corteTimestamp,
          limite: opts.limite,
        }),
      gravarParte: (c, gz) => storageDelta.gravarParte(c, gz),
      gravarManifesto: (m) => storageDelta.gravarManifesto(m),
    });
    expect(resDelta.manifesto.total_registros).toBe(50);

    // União entre snapshot e delta == 450 registros exatos, zero interseção
    const idsSnapshot = new Set<string>();
    const idsDelta = new Set<string>();
    await recuperarTabelaEmLotes<AuditRowSimulada>({
      carregarManifesto: () => storageSnapshot.carregarManifesto(),
      carregarParte: (c) => storageSnapshot.carregarParte(c),
      aoProcessarParte: (itens) => itens.forEach((r) => idsSnapshot.add(r.id)),
    });
    await recuperarTabelaEmLotes<AuditRowSimulada>({
      carregarManifesto: () => storageDelta.carregarManifesto(),
      carregarParte: (c) => storageDelta.carregarParte(c),
      aoProcessarParte: (itens) => itens.forEach((r) => idsDelta.add(r.id)),
    });
    expect(idsSnapshot.size).toBe(400);
    expect(idsDelta.size).toBe(50);
    for (const id of idsDelta) expect(idsSnapshot.has(id)).toBe(false);
  });

  it("6 e 7. Rejeita SHA-256 divergente (arquivo adulterado) e arquivo truncado na recuperação", async () => {
    const linhas = Array.from({ length: 300 }, (_, i) => gerarRegistroAuditLog(i));
    const db = criarBackendAuditLog(linhas);
    const storage = criarArmazenamentoStorageEmMemoria();

    await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: "2099-01-01T00:00:00.000000Z",
      tamanhoLoteRegistros: 150,
      buscarPagina: async (opts) => db.buscarPagina(opts),
      gravarParte: (c, gz) => storage.gravarParte(c, gz),
      gravarManifesto: (m) => storage.gravarManifesto(m),
    });

    const originalParte1 = new Uint8Array(storage.objetos.get("tabelas/audit_log/parte-0001.json.gz")!);

    // 6. SHA-256 divergente mantendo exatamente o mesmo tamanho em bytes
    const adulterado = new Uint8Array(originalParte1);
    adulterado[adulterado.length - 1] = adulterado[adulterado.length - 1] ^ 0xff;
    storage.objetos.set("tabelas/audit_log/parte-0001.json.gz", adulterado);
    await expect(
      recuperarTabelaEmLotes({
        carregarManifesto: () => storage.carregarManifesto(),
        carregarParte: (c) => storage.carregarParte(c),
      }),
    ).rejects.toThrow(/SHA-256 divergente/i);

    // 7. Arquivo truncado
    storage.objetos.set("tabelas/audit_log/parte-0001.json.gz", originalParte1.slice(0, originalParte1.byteLength - 4));
    await expect(
      recuperarTabelaEmLotes({
        carregarManifesto: () => storage.carregarManifesto(),
        carregarParte: (c) => storage.carregarParte(c),
      }),
    ).rejects.toThrow(/Arquivo truncado ou tamanho divergente/i);
  });

  it("8. Memória limitada: respeita teto de bytes por lote com registros grandes (~70 KB/linha) sem acumular tabela inteira", async () => {
    // 60 linhas de ~70 KB cada ≈ 4,2 MB totais; cap por lote = 250 KB mantém pico controlado
    const linhas = Array.from({ length: 60 }, (_, i) => gerarRegistroAuditLog(i, { payloadExtraBytes: 34_000 }));
    const db = criarBackendAuditLog(linhas);
    const storage = criarArmazenamentoStorageEmMemoria();

    const res = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: "2099-01-01T00:00:00.000000Z",
      tamanhoLoteRegistros: 500,
      tamanhoPaginaLeitura: 50,
      maxBytesBrutosPorLote: 250 * 1024,
      buscarPagina: async (opts) => db.buscarPagina(opts),
      gravarParte: (c, gz) => storage.gravarParte(c, gz),
      gravarManifesto: (m) => storage.gravarManifesto(m),
    });

    expect(res.completo).toBe(true);
    expect(res.manifesto.total_registros).toBe(60);
    // Forçado pelo teto de bytes (250 KB/lote vs 2,7 MB brutos ≈ 11–12 partes, mesmo com tamanhoLoteRegistros=500)
    expect(res.manifesto.partes.length).toBeGreaterThanOrEqual(11);
    expect(res.picoMemoriaLoteBytes).toBeLessThan(320 * 1024);
    for (const parte of res.manifesto.partes) {
      expect(parte.tamanho_bruto_bytes).toBeLessThanOrEqual(260 * 1024);
    }
    console.info(
      `[MEM-LIMITADA] partes=${res.manifesto.partes.length} brutoMB=${(res.manifesto.tamanho_bruto_total_bytes / 1048576).toFixed(2)} picoLoteKB=${Math.round(res.picoMemoriaLoteBytes / 1024)}`,
    );
  });

  it("9. Falha HTTP transitória (429/503) realiza nova tentativa e conclui sem perda nem duplicação", async () => {
    const linhas = Array.from({ length: 180 }, (_, i) => gerarRegistroAuditLog(i));
    const db = criarBackendAuditLog(linhas);
    const storage = criarArmazenamentoStorageEmMemoria();
    let chamadasBusca = 0;
    let chamadasUploadParte = 0;

    const res = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: "2099-01-01T00:00:00.000000Z",
      tamanhoLoteRegistros: 90,
      tamanhoPaginaLeitura: 90,
      maxTentativasHttp: 3,
      baseBackoffMs: 0,
      buscarPagina: async (opts) => {
        chamadasBusca++;
        if (chamadasBusca === 2) throw new Error("audit_log: HTTP 503 Service Unavailable");
        return db.buscarPagina(opts);
      },
      gravarParte: async (c, gz) => {
        chamadasUploadParte++;
        if (chamadasUploadParte === 1) throw new Error("upload: HTTP 429 Too Many Requests");
        await storage.gravarParte(c, gz);
      },
      gravarManifesto: (m) => storage.gravarManifesto(m),
    });

    expect(res.completo).toBe(true);
    expect(res.manifesto.total_registros).toBe(180);
    expect(chamadasBusca).toBeGreaterThanOrEqual(3);
    expect(chamadasUploadParte).toBe(3);

    const rec = await recuperarTabelaEmLotes<AuditRowSimulada>({
      carregarManifesto: () => storage.carregarManifesto(),
      carregarParte: (c) => storage.carregarParte(c),
    });
    expect(rec.totalRegistrosValidados).toBe(180);
  });

  it("10. Fluxo completo ponta a ponta no Google Drive (subpasta tabelas/audit_log, SHA-256 e recuperação integral) + triggers e código", async () => {
    const linhas = Array.from({ length: 320 }, (_, i) => gerarRegistroAuditLog(i));
    const db = criarBackendAuditLog(linhas);
    const storage = criarArmazenamentoStorageEmMemoria();

    const expRes = await exportarTabelaEmLotes({
      tabela: "audit_log",
      pastaRelativaBase: "tabelas/audit_log",
      corteTimestamp: "2099-01-01T00:00:00.000000Z",
      tamanhoLoteRegistros: 150,
      buscarPagina: async (opts) => db.buscarPagina(opts),
      gravarParte: (c, gz) => storage.gravarParte(c, gz),
      gravarManifesto: (m) => storage.gravarManifesto(m),
    });
    expect(expRes.manifesto.partes).toHaveLength(3);

    // Simula API do Google Drive com verificação completa por item e subpasta
    const driveFolders = new Map<string, { name: string; parent: string }>();
    const driveFiles = new Map<string, { name: string; parent: string; bytes: Uint8Array }>();
    let seq = 1;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method || "GET";

      if (u.includes("/drive/v3/files?q=")) {
        const q = decodeURIComponent(new URL(u).searchParams.get("q") || "");
        const nome = q.match(/name='([^']+)'/)?.[1] || "";
        const pai = q.match(/'([^']+)' in parents/)?.[1] || "";
        for (const [id, f] of driveFolders.entries()) {
          if (f.name === nome && f.parent === pai) return new Response(JSON.stringify({ files: [{ id }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (u.startsWith("https://www.googleapis.com/drive/v3/files?fields=id")) {
        const body = JSON.parse(String(init?.body || "{}"));
        const id = `drv-folder-${seq++}`;
        driveFolders.set(id, { name: body.name, parent: body.parents?.[0] || "root" });
        return new Response(JSON.stringify({ id }), { status: 200 });
      }
      if (u.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
        const meta = JSON.parse(String(init?.body || "{}"));
        const id = `drv-file-${seq++}`;
        driveFiles.set(id, { name: meta.name, parent: meta.parents?.[0] || "", bytes: new Uint8Array() });
        return new Response(null, { status: 200, headers: { location: `https://upload.drive.test/${id}` } });
      }
      if (u.startsWith("https://upload.drive.test/") && method === "PUT") {
        const id = u.split("/").pop()!;
        const rec = driveFiles.get(id)!;
        rec.bytes = new Uint8Array((init?.body as Uint8Array) || []);
        return new Response(JSON.stringify({ id }), { status: 200 });
      }
      if (u.includes("?fields=id,name,mimeType,size,trashed")) {
        const id = u.split("/files/")[1].split("?")[0];
        const rec = driveFiles.get(id);
        return new Response(JSON.stringify({ id, name: rec?.name, size: rec?.bytes.byteLength, trashed: false }), { status: 200 });
      }
      if (u.includes("?alt=media")) {
        const id = u.split("/files/")[1].split("?")[0];
        const rec = driveFiles.get(id);
        return new Response(rec!.bytes.slice(), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const artefatos = Array.from(storage.objetos.entries()).map(([nomeRelativo, bytes]) => ({
      nomeRelativo,
      mimeType: nomeRelativo.endsWith(".gz") ? "application/gzip" : "application/json",
      tamanhoEsperado: bytes.byteLength,
      atualizadoEm: "2026-12-24T06:00:00.000Z",
      carregarBytes: async () => bytes,
    }));

    const enviadosMap = new Map<string, RegistroBackupEnviado>();
    const resDia = await enviarDiaBackupDrive({
      dia: "2026-12-24",
      token: "tk-drive",
      pastaDiarioId: "drv-diario-root",
      artefatos,
      enviadosMap,
      registrarEnviado: async () => {},
      verificarRecuperacaoAoFinal: true,
      baseBackoffMs: 0,
    });

    expect(resDia.completo).toBe(true);
    expect(resDia.recuperacaoVerificada).toBe(true);
    expect(resDia.erros).toHaveLength(0);

    // Subpasta tabelas/audit_log criada no Google Drive contendo manifesto + 3 partes
    const folderAudit = Array.from(driveFolders.entries()).find(([, f]) => f.name === "audit_log");
    expect(folderAudit).toBeDefined();
    const arquivosNaPastaAudit = Array.from(driveFiles.values()).filter((f) => f.parent === folderAudit![0]);
    expect(arquivosNaPastaAudit.map((f) => f.name).sort()).toEqual([
      "manifesto.json",
      "parte-0001.json.gz",
      "parte-0002.json.gz",
      "parte-0003.json.gz",
    ]);

    // Recuperação completa do dia no Drive e reconstrução do audit_log fiel linha a linha
    const diaRecuperado = await recuperarBackupDiaDrive({
      token: "tk-drive",
      manifestoDriveId: resDia.manifestoDriveId!,
      baseBackoffMs: 0,
    });
    expect(diaRecuperado.itensValidados).toBe(4);

    const reconstruidos: AuditRowSimulada[] = [];
    await recuperarTabelaEmLotes<AuditRowSimulada>({
      carregarManifesto: async () =>
        JSON.parse(new TextDecoder().decode(diaRecuperado.arquivos.get("tabelas/audit_log/manifesto.json")!)),
      carregarParte: async (c) => diaRecuperado.arquivos.get(c) ?? null,
      aoProcessarParte: (itens) => {
        reconstruidos.push(...itens);
      },
    });

    expect(reconstruidos).toEqual(linhas);

    // Confirma índice keyset e filtros anti-crescimento nos triggers da migration e integração no backup-diario
    const mig = fs.readFileSync(path.resolve("supabase/migrations/20261224160000_backup_drive_blindagem.sql"), "utf8");
    expect(mig).toContain("idx_audit_log_occurred_at_id");
    expect(mig).toContain("CREATE OR REPLACE FUNCTION public.audit_backup_execucoes()");
    expect(mig).toContain("v_eh_manifesto_dia");
    expect(mig).toContain("v_integridade_alterada");

    const fn = fs.readFileSync(path.resolve("supabase/functions/backup-diario/index.ts"), "utf8");
    expect(fn).toContain("exportarTabelaEmLotes");
    expect(fn).toContain("listarArquivosPastaTabelas");
    expect(fn).toContain("montarQueryPostgrestLote");
  });
});
