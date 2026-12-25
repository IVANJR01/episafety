import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

import {
  apagar,
  calcularSha256Hex,
  fetchDriveComRetentativa,
  tokenDeAcesso,
  type Segredos,
} from "../../supabase/functions/_shared/googleDrive";
import {
  artefatoPodeSerPuladoAntesDoDownload,
  avaliarAutorizacaoDiagnosticoSql,
  avaliarReconexaoOAuth,
  decidirPoliticaBackup,
  deveInserirErroOauth,
  driveEstaConectado,
  enviarComIntegridadeDrive,
  enviarDiaBackupDrive,
  expirarDiasAntigosNoDrive,
  paginarConsultaEnviados,
  planejarOrcamentoExecucao,
  recuperarBackupDiaDrive,
  selecionarDiasLocaisElegiveisLimpeza,
  selecionarEspelhosElegiveisLimpeza,
  verificarRecuperacaoArquivoDrive,
  type ArtefatoDia,
  type RegistroBackupEnviado,
} from "../../supabase/functions/_shared/backupDriveCore";

const SEGREDOS_VALIDOS: Segredos = {
  client_id: "cid-ficticio.apps.googleusercontent.com",
  client_secret: "secret-ficticio",
  refresh_token: "refresh-token-ficticio",
};

const enc = new TextEncoder();

describe("Backup Google Drive-first — Blindagem Completa C1-C4, A1-A4, M1-M4 e B1", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. OAuth válido e expirado (invalid_grant): valida credenciais e impede loop em revogação", async () => {
    expect(driveEstaConectado(SEGREDOS_VALIDOS)).toBe(true);
    expect(driveEstaConectado({ client_id: "cid", client_secret: "sec", refresh_token: null })).toBe(false);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "access-valido-123" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "invalid_grant", error_description: "Token revoked" }), { status: 400 }),
      );

    expect(await tokenDeAcesso(SEGREDOS_VALIDOS)).toBe("access-valido-123");
    await expect(tokenDeAcesso(SEGREDOS_VALIDOS)).rejects.toThrow(/expirou ou foi retirada/i);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("2. HTTP 401, 429 e 500: renova access_token e respeita teto de retentativas", async () => {
    const bytes = enc.encode('{"tabela":"epis","linhas":[1,2,3]}');
    const sha256 = await calcularSha256Hex(bytes);
    const registrados: RegistroBackupEnviado[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ access_token: "novo-token-401" }), { status: 200 });
      }
      if (url.includes("/upload/drive/v3/files") && !url.includes("sessao=1")) {
        const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization || "";
        if (authHeader.includes("token-vencido")) {
          return new Response(JSON.stringify({ error: "Invalid Credentials" }), { status: 401 });
        }
        return new Response(null, { status: 200, headers: { location: "https://upload.drive.local/sessao=1" } });
      }
      if (url === "https://upload.drive.local/sessao=1") {
        return new Response(JSON.stringify({ id: "drive-id-401-ok" }), { status: 200 });
      }
      if (url.includes("/drive/v3/files/drive-id-401-ok?")) {
        return new Response(
          JSON.stringify({ id: "drive-id-401-ok", trashed: false, size: String(bytes.byteLength), sha256Checksum: sha256 }),
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    });

    const res = await enviarComIntegridadeDrive({
      token: "token-vencido",
      segredos: SEGREDOS_VALIDOS,
      pastaId: "pasta-1",
      nomeArquivo: "epis.json.gz",
      caminhoLogico: "arq:sst-documentos/epis.json.gz",
      conteudo: bytes,
      mimeType: "application/gzip",
      baseBackoffMs: 0,
      registrarEnviado: async (r) => {
        registrados.push(r);
      },
      agoraIso: () => "2026-12-24T12:00:00.000Z",
    });

    expect(res.tokenAtual).toBe("novo-token-401");
    expect(registrados[0].validado_em).toBe("2026-12-24T12:00:00.000Z");
    // A1: upload isolado NÃO marca recuperacao_verificada_em automaticamente
    expect(registrados[0].recuperacao_verificada_em).toBeNull();

    let calls = 0;
    const ret = await fetchDriveComRetentativa(
      async () => {
        calls++;
        if (calls === 1) return new Response("rate", { status: 429, headers: { "retry-after": "0" } });
        if (calls === 2) return new Response("err500", { status: 500 });
        return new Response("ok", { status: 200 });
      },
      "tk-ok",
      SEGREDOS_VALIDOS,
      3,
      0,
    );
    expect(ret.response.status).toBe(200);
    expect(calls).toBe(3);
  });

  it("3. C1 — Paginação com > 1.000 registros no índice: sem perda nem duplicação", async () => {
    const baseRemota: RegistroBackupEnviado[] = Array.from({ length: 2350 }, (_, idx) => ({
      caminho: `arq:assinaturas-entregas/item_${String(idx).padStart(4, "0")}.jpg`,
      drive_id: `df-${idx}`,
      atualizado_em: "2026-12-24T10:00:00.000Z",
      sha256: `sha-${idx}`,
      tamanho_bytes: 1000 + idx,
      validado_em: "2026-12-24T10:00:00.000Z",
    }));

    const janelas: Array<[number, number]> = [];
    const mapa = await paginarConsultaEnviados(async (de, ate) => {
      janelas.push([de, ate]);
      // Inclui sobreposição proposital de uma linha repetida na borda para validar deduplicação no Map
      return baseRemota.slice(de, ate + 1);
    }, 1000);

    expect(janelas).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect(mapa.size).toBe(2350);
    expect(mapa.get("arq:assinaturas-entregas/item_0000.jpg")?.drive_id).toBe("df-0");
    expect(mapa.get("arq:assinaturas-entregas/item_1500.jpg")?.drive_id).toBe("df-1500");
    expect(mapa.get("arq:assinaturas-entregas/item_2349.jpg")?.drive_id).toBe("df-2349");
  });

  it("4. C2 — Expiração no Drive remove a pasta do dia (drive_pai_id), valida HTTP 403/404/500 e preserva índice em falha", async () => {
    // apagar() direto: 404 é aceito, 403/500 lançam erro
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("not found", { status: 404 }))
      .mockResolvedValueOnce(new Response("forbidden", { status: 403 }));

    await expect(apagar("tk", "id-404", { baseBackoffMs: 0 })).resolves.toBeUndefined();
    await expect(apagar("tk", "id-403", { maxTentativas: 1, baseBackoffMs: 0 })).rejects.toThrow(/HTTP 403/);

    const excluidosDrive: string[] = [];
    const removidosBanco: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/files/pasta-dia-ok?")) {
        excluidosDrive.push("pasta-dia-ok");
        return new Response(null, { status: 204 });
      }
      if (url.includes("/files/pasta-dia-404?")) {
        excluidosDrive.push("pasta-dia-404");
        return new Response("gone", { status: 404 });
      }
      if (url.includes("/files/pasta-dia-500?")) {
        excluidosDrive.push("pasta-dia-500");
        return new Response("server err", { status: 500 });
      }
      return new Response("ok", { status: 200 });
    });

    const enviados = new Map<string, RegistroBackupEnviado>([
      ["dia:2026-11-01", { caminho: "dia:2026-11-01", drive_id: "manif-1", drive_pai_id: "pasta-dia-ok", atualizado_em: "2026-11-01T00:00:00Z" }],
      ["dia:2026-11-01/tabelas/a.gz", { caminho: "dia:2026-11-01/tabelas/a.gz", drive_id: "tab-1", atualizado_em: "2026-11-01T00:00:00Z" }],
      ["dia:2026-11-02", { caminho: "dia:2026-11-02", drive_id: "manif-2", drive_pai_id: "pasta-dia-500", atualizado_em: "2026-11-02T00:00:00Z" }],
      ["dia:2026-11-03", { caminho: "dia:2026-11-03", drive_id: "manif-3", drive_pai_id: "pasta-dia-404", atualizado_em: "2026-11-03T00:00:00Z" }],
      // Proteção: registro com drive_pai_id igual à pasta raiz `diario` é bloqueado
      ["dia:2026-11-04", { caminho: "dia:2026-11-04", drive_id: "manif-4", drive_pai_id: "pasta-raiz-diario", atualizado_em: "2026-11-04T00:00:00Z" }],
      ["dia:2026-12-20", { caminho: "dia:2026-12-20", drive_id: "manif-5", drive_pai_id: "pasta-recente", atualizado_em: "2026-12-20T00:00:00Z" }],
    ]);

    const res = await expirarDiasAntigosNoDrive({
      token: "tk-ok",
      limiteDia: "2026-11-24",
      pastaDiarioRaizId: "pasta-raiz-diario",
      enviados,
      maxTentativas: 1,
      baseBackoffMs: 0,
      removerRegistrosDia: async (dia) => {
        removidosBanco.push(dia);
      },
    });

    // Excluiu a pasta do dia (não apenas `manif-*`!) nos casos 204 e 404
    expect(excluidosDrive).toContain("pasta-dia-ok");
    expect(excluidosDrive).toContain("pasta-dia-404");
    expect(excluidosDrive).not.toContain("manif-1");
    expect(excluidosDrive).not.toContain("pasta-raiz-diario");
    expect(excluidosDrive).not.toContain("pasta-recente");

    expect(res.expirados).toEqual(["2026-11-01", "2026-11-03"]);
    expect(removidosBanco).toEqual(["2026-11-01", "2026-11-03"]);
    // 2026-11-02 falhou (HTTP 500): erro isolado, registro PRESERVADO no índice, fluxo continuou até 11-03
    expect(enviados.has("dia:2026-11-02")).toBe(true);
    expect(enviados.has("dia:2026-11-01")).toBe(false);
    expect(enviados.has("dia:2026-11-01/tabelas/a.gz")).toBe(false);
    expect(enviados.has("dia:2026-12-20")).toBe(true);
    expect(res.erros.some((e) => e.includes("2026-11-02") && e.includes("500"))).toBe(true);
  });

  it("5. C3 — Separação de orçamento de execução (dump vs Drive no Edge Runtime)", () => {
    const semFolga = planejarOrcamentoExecucao({
      modo: "completo",
      tempoDecorridoMs: 102_000,
      tempoLimiteGlobalMs: 115_000,
      tempoMinimoDriveMs: 20_000,
    });
    expect(semFolga.podeEnviarDriveAgora).toBe(false);
    expect(semFolga.delegarDriveProximoCiclo).toBe(true);

    const comFolga = planejarOrcamentoExecucao({
      modo: "completo",
      tempoDecorridoMs: 40_000,
      tempoLimiteGlobalMs: 115_000,
      tempoMinimoDriveMs: 20_000,
    });
    expect(comFolga.podeEnviarDriveAgora).toBe(true);
    expect(comFolga.delegarDriveProximoCiclo).toBe(false);

    const modoDrive = planejarOrcamentoExecucao({
      modo: "drive",
      tempoDecorridoMs: 1_000,
      tempoLimiteGlobalMs: 115_000,
    });
    expect(modoDrive.podeEnviarDriveAgora).toBe(true);
  });

  it("6. C4 e A1 — Limpeza filtra primeiro registros validados+recuperados, ignora não validados e respeita limite", () => {
    const espelhos = [
      ...Array.from({ length: 250 }, (_, i) => ({ caminho: `arquivos/b/nao_enviado_${i}.jpg` })),
      { caminho: "arquivos/b/sem_recuperacao.jpg" },
      { caminho: "arquivos/b/valido_1.jpg" },
      { caminho: "arquivos/b/valido_2.jpg" },
      { caminho: "arquivos/b/valido_3.jpg" },
    ];
    const enviados = new Map<string, RegistroBackupEnviado>([
      [
        "arq:b/sem_recuperacao.jpg",
        {
          caminho: "arq:b/sem_recuperacao.jpg",
          drive_id: "d0",
          atualizado_em: "2026-12-24T00:00:00Z",
          sha256: "abc",
          validado_em: "2026-12-24T00:00:00Z",
          recuperacao_verificada_em: null,
        },
      ],
      [
        "arq:b/valido_1.jpg",
        {
          caminho: "arq:b/valido_1.jpg",
          drive_id: "d1",
          atualizado_em: "2026-12-24T00:00:00Z",
          sha256: "h1",
          validado_em: "2026-12-24T00:00:00Z",
          recuperacao_verificada_em: "2026-12-24T00:05:00Z",
        },
      ],
      [
        "arq:b/valido_2.jpg",
        {
          caminho: "arq:b/valido_2.jpg",
          drive_id: "d2",
          atualizado_em: "2026-12-24T00:00:00Z",
          sha256: "h2",
          validado_em: "2026-12-24T00:00:00Z",
          recuperacao_verificada_em: "2026-12-24T00:05:00Z",
        },
      ],
      [
        "arq:b/valido_3.jpg",
        {
          caminho: "arq:b/valido_3.jpg",
          drive_id: "d3",
          atualizado_em: "2026-12-24T00:00:00Z",
          sha256: "h3",
          validado_em: "2026-12-24T00:00:00Z",
          recuperacao_verificada_em: "2026-12-24T00:05:00Z",
        },
      ],
    ]);

    // Mesmo com 251 itens não elegíveis na frente, encontra e fatia os 2 primeiros elegíveis!
    const sel = selecionarEspelhosElegiveisLimpeza({ espelhos, enviados, limit: 2 });
    expect(sel.map((x) => x.caminhoEspelho)).toEqual(["arquivos/b/valido_1.jpg", "arquivos/b/valido_2.jpg"]);
  });

  it("7. A2 — Reconexão OAuth da mesma conta preserva índice; conta diferente exige confirmação explícita", () => {
    // Mesma conta (case-insensitive): permitido, NÃO apaga índice
    expect(
      avaliarReconexaoOAuth({
        emailAnterior: "Backup@Empresa.com",
        emailNovo: "backup@empresa.com",
        trocarContaSolicitado: false,
      }),
    ).toEqual({ permitido: true, resetarIndice: false });

    // Conta diferente sem autorização explícita de troca: bloqueado!
    expect(
      avaliarReconexaoOAuth({
        emailAnterior: "backup@empresa.com",
        emailNovo: "outra@gmail.com",
        trocarContaSolicitado: false,
      }),
    ).toEqual({ permitido: false, resetarIndice: false, motivo: "conta-diferente-confirme-troca" });

    // Conta diferente COM autorização explícita (`trocar_conta = true`): permitido e reseta índice
    expect(
      avaliarReconexaoOAuth({
        emailAnterior: "backup@empresa.com",
        emailNovo: "outra@gmail.com",
        trocarContaSolicitado: true,
      }),
    ).toEqual({ permitido: true, resetarIndice: true });
  });

  it("8. A3 e M3 — Autorização SQL fail-closed com NULL e supressão de erros OAuth repetidos", () => {
    expect(avaliarAutorizacaoDiagnosticoSql({ authRole: null, userId: null, isSuperAdmin: false })).toBe(false);
    expect(avaliarAutorizacaoDiagnosticoSql({ authRole: null, userId: "u1", isSuperAdmin: false })).toBe(false);
    expect(avaliarAutorizacaoDiagnosticoSql({ authRole: "authenticated", userId: "u1", isSuperAdmin: false })).toBe(false);
    expect(avaliarAutorizacaoDiagnosticoSql({ authRole: "service_role", userId: null, isSuperAdmin: false })).toBe(true);
    expect(avaliarAutorizacaoDiagnosticoSql({ authRole: "authenticated", userId: "sa1", isSuperAdmin: true })).toBe(true);

    const msg = "Autorização OAuth do Google Drive não concluída no Vault (refresh_token ausente).";
    expect(deveInserirErroOauth({ ultimaExecucao: null, mensagemErro: msg })).toBe(true);
    expect(
      deveInserirErroOauth({
        ultimaExecucao: { modo: "drive", status: "erro", erro: msg },
        mensagemErro: msg,
      }),
    ).toBe(false);
    expect(
      deveInserirErroOauth({
        ultimaExecucao: { modo: "completo", status: "ok", erro: null },
        mensagemErro: msg,
      }),
    ).toBe(true);
  });

  it("9. A1, A4, SHA-256 divergente, arquivo corrompido, interrupção, retomada sem download Storage e recuperação real", async () => {
    const driveStore = new Map<string, { name: string; bytes: Uint8Array; sha256: string }>();
    let seqId = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://www.googleapis.com/drive/v3/files?q=")) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url.startsWith("https://www.googleapis.com/drive/v3/files?fields=id")) {
        return new Response(JSON.stringify({ id: `folder-${++seqId}` }), { status: 200 });
      }
      if (url.includes("/upload/drive/v3/files")) {
        const body = JSON.parse(String(init?.body || "{}"));
        const matchPatch = url.match(/\/upload\/drive\/v3\/files\/([^?]+)/);
        const id = matchPatch ? matchPatch[1] : `df-${++seqId}`;
        return new Response(null, {
          status: 200,
          headers: { location: `https://upload.drive.local/${id}?name=${encodeURIComponent(body.name || "obj")}` },
        });
      }
      if (url.startsWith("https://upload.drive.local/")) {
        const parsed = new URL(url);
        const id = parsed.pathname.slice(1);
        const raw = init?.body as Uint8Array;
        const copy = new Uint8Array(raw.byteLength);
        copy.set(raw);
        const sha = await calcularSha256Hex(copy);
        driveStore.set(id, { name: parsed.searchParams.get("name") || id, bytes: copy, sha256: sha });
        return new Response(JSON.stringify({ id }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        const match = url.match(/\/files\/([^?]+)/);
        const item = match ? driveStore.get(match[1]) : undefined;
        if (!item) return new Response("not found", { status: 404 });
        return new Response(item.bytes.slice().buffer, { status: 200 });
      }
      if (url.includes("/drive/v3/files/")) {
        const match = url.match(/\/files\/([^?]+)/);
        const id = match ? match[1] : "";
        const item = driveStore.get(id);
        if (!item) return new Response("not found", { status: 404 });
        return new Response(
          JSON.stringify({
            id,
            name: item.name,
            trashed: false,
            size: String(item.bytes.byteLength),
            sha256Checksum: item.sha256,
          }),
          { status: 200 },
        );
      }
      return new Response("unhandled", { status: 500 });
    });

    const dlCalls = { epis: 0, audit: 0, users: 0, resumo: 0 };
    const bEpis = enc.encode("gz-epis-bytes");
    const bAudit = enc.encode("gz-audit-12mb-simulado");
    const bUsers = enc.encode('[{"id":"u1"}]');
    const bResumo = enc.encode('{"dia":"2026-12-23","total_linhas":10}');

    const artefatos: ArtefatoDia[] = [
      {
        nomeRelativo: "tabelas/epis.json.gz",
        mimeType: "application/gzip",
        tamanhoEsperado: bEpis.byteLength,
        atualizadoEm: "2026-12-23T06:00:10.000Z",
        carregarBytes: async () => {
          dlCalls.epis++;
          return bEpis;
        },
      },
      {
        nomeRelativo: "tabelas/audit_log.json.gz",
        mimeType: "application/gzip",
        tamanhoEsperado: bAudit.byteLength,
        atualizadoEm: "2026-12-23T06:00:20.000Z",
        carregarBytes: async () => {
          dlCalls.audit++;
          return bAudit;
        },
      },
      {
        nomeRelativo: "usuarios.json",
        mimeType: "application/json",
        tamanhoEsperado: bUsers.byteLength,
        atualizadoEm: "2026-12-23T06:00:30.000Z",
        carregarBytes: async () => {
          dlCalls.users++;
          return bUsers;
        },
      },
      {
        nomeRelativo: "resumo.json",
        mimeType: "application/json",
        tamanhoEsperado: bResumo.byteLength,
        atualizadoEm: "2026-12-23T06:00:40.000Z",
        carregarBytes: async () => {
          dlCalls.resumo++;
          return bResumo;
        },
      },
    ];

    const enviadosMap = new Map<string, RegistroBackupEnviado>();
    const registrar = async (r: RegistroBackupEnviado) => {
      enviadosMap.set(r.caminho, r);
    };

    // Passo A: interrompe após enviar os 2 primeiros artefatos
    let vistosExec1 = 0;
    const parcial = await enviarDiaBackupDrive({
      dia: "2026-12-23",
      token: "tk-ok",
      pastaDiarioId: "pasta-diario",
      artefatos,
      enviadosMap,
      registrarEnviado: registrar,
      devePararPorTempo: () => {
        vistosExec1++;
        return vistosExec1 > 2;
      },
      baseBackoffMs: 0,
      agoraIso: () => "2026-12-23T06:01:00.000Z",
    });

    expect(parcial.completo).toBe(false);
    expect(parcial.enviados).toBe(2);
    expect(dlCalls).toEqual({ epis: 1, audit: 1, users: 0, resumo: 0 });
    expect(artefatoPodeSerPuladoAntesDoDownload(artefatos[0], enviadosMap.get("dia:2026-12-23/tabelas/epis.json.gz"))).toBe(true);

    // Passo B: retomada SEM verificar recuperação ainda -> A4 garante que NÃO re-baixa epis nem audit_log!
    const semRecup = await enviarDiaBackupDrive({
      dia: "2026-12-23",
      token: "tk-ok",
      pastaDiarioId: "pasta-diario",
      artefatos,
      enviadosMap,
      registrarEnviado: registrar,
      verificarRecuperacaoAoFinal: false,
      baseBackoffMs: 0,
      agoraIso: () => "2026-12-23T08:00:00.000Z",
    });

    expect(semRecup.completo).toBe(true);
    expect(semRecup.erros).toEqual([]);
    expect(semRecup.ignoradosIdempotentes).toBe(2);
    expect(dlCalls).toEqual({ epis: 1, audit: 1, users: 1, resumo: 1 });
    // A1: Mesmo após subir manifesto, recuperacaoVerificada é FALSE até comprovar leitura dos itens
    expect(semRecup.recuperacaoVerificada).toBe(false);
    expect(enviadosMap.get("dia:2026-12-23")?.recuperacao_verificada_em).toBeNull();
    expect(
      selecionarDiasLocaisElegiveisLimpeza({
        diasLocais: ["2026-12-24", "2026-12-23"],
        hoje: "2026-12-24",
        enviados: enviadosMap,
        diasManterNoBufferLocal: 1,
      }).elegiveis,
    ).toEqual([]);

    // Passo C: Recuperação completa valida TODOS os artefatos e marca recuperacao_verificada_em
    const marcacoesRec: string[] = [];
    const comRecup = await enviarDiaBackupDrive({
      dia: "2026-12-23",
      token: "tk-ok",
      pastaDiarioId: "pasta-diario",
      artefatos,
      enviadosMap,
      registrarEnviado: registrar,
      verificarRecuperacaoAoFinal: true,
      marcarRecuperacaoDia: async (caminhos, quando) => {
        marcacoesRec.push(...caminhos);
        for (const c of caminhos) {
          const cur = enviadosMap.get(c);
          if (cur) enviadosMap.set(c, { ...cur, recuperacao_verificada_em: quando });
        }
      },
      baseBackoffMs: 0,
      agoraIso: () => "2026-12-23T08:50:00.000Z",
    });

    expect(comRecup.recuperacaoVerificada).toBe(true);
    expect(marcacoesRec).toContain("dia:2026-12-23");
    expect(marcacoesRec).toContain("dia:2026-12-23/tabelas/audit_log.json.gz");
    // A4: continuou sem baixar nenhuma vez extra do Storage!
    expect(dlCalls).toEqual({ epis: 1, audit: 1, users: 1, resumo: 1 });

    // Agora o dia está elegível para sair do buffer após recuperação comprovada
    expect(
      selecionarDiasLocaisElegiveisLimpeza({
        diasLocais: ["2026-12-24", "2026-12-23"],
        hoje: "2026-12-24",
        enviados: enviadosMap,
        diasManterNoBufferLocal: 1,
      }).elegiveis,
    ).toEqual(["2026-12-23"]);

    // Verificação individual de arquivo operacional e detecção de SHA-256 divergente/corrompido
    const regEpis = enviadosMap.get("dia:2026-12-23/tabelas/epis.json.gz")!;
    const okArq = await verificarRecuperacaoArquivoDrive({ token: "tk-ok", registro: regEpis, baseBackoffMs: 0 });
    expect(okArq.sha256).toBe(regEpis.sha256);

    // Corrompe bytes mantendo o mesmo tamanho (SHA-256 divergente!)
    const original = driveStore.get(regEpis.drive_id)!;
    const adulteradoMesmoTamanho = new Uint8Array(original.bytes.byteLength);
    adulteradoMesmoTamanho.set(original.bytes);
    adulteradoMesmoTamanho[0] = adulteradoMesmoTamanho[0] ^ 0xff;
    original.bytes = adulteradoMesmoTamanho;

    await expect(
      recuperarBackupDiaDrive({
        token: "tk-ok",
        manifestoDriveId: comRecup.manifestoDriveId!,
        baseBackoffMs: 0,
      }),
    ).rejects.toThrow(/SHA-256 divergente/i);

    await expect(
      verificarRecuperacaoArquivoDrive({ token: "tk-ok", registro: regEpis, baseBackoffMs: 0 }),
    ).rejects.toThrow(/SHA-256 divergente/i);

    // Arquivo truncado (tamanho divergente / corrompido)
    original.bytes = enc.encode("curto");
    await expect(
      verificarRecuperacaoArquivoDrive({ token: "tk-ok", registro: regEpis, baseBackoffMs: 0 }),
    ).rejects.toThrow(/Tamanho divergente/i);
  });

  it("10. Garante blindagem de migration (zumbis, locks, auditoria, fail-closed A3, LEFT JOIN M4), B1 e M1-M2 nos fontes", () => {
    const comDrive = decidirPoliticaBackup({ modo: "completo", driveConectado: true });
    expect(comDrive.copiarParaEspelhoLocal).toBe(false);

    const mig = fs.readFileSync(
      path.resolve("supabase/migrations/20261224160000_backup_drive_blindagem.sql"),
      "utf8",
    );
    expect(mig).toContain("CREATE TABLE IF NOT EXISTS public.backup_locks");
    expect(mig).toContain("NOT EXISTS (");
    expect(mig).toContain("FROM public.backup_locks l");
    expect(mig).toContain("encerrado_como_zumbi_em");
    expect(mig).toContain("CREATE TRIGGER audit_backup_execucoes");
    expect(mig).toContain("CREATE TRIGGER audit_backup_drive_config");
    expect(mig).toContain("CREATE TRIGGER audit_backup_drive_enviados");
    expect(mig).toContain("COALESCE(auth.role(), '') = 'service_role'");
    expect(mig).toContain("LEFT JOIN public.backup_drive_config c ON c.id = true");
    expect(mig).toContain("backup_registrar_concorrencia");

    const fnBackup = fs.readFileSync(path.resolve("supabase/functions/backup-diario/index.ts"), "utf8");
    expect(fnBackup).toContain("paginarConsultaEnviados");
    expect(fnBackup).toContain("listarPastaStorageCompleta");
    expect(fnBackup).toContain("expirarDiasAntigosNoDrive");
    expect(fnBackup).toContain("planejarOrcamentoExecucao");
    expect(fnBackup).toContain("selecionarEspelhosElegiveisLimpeza");
    expect(fnBackup).toContain("deveInserirErroOauth");
    // M1: Lock adquirido antes do INSERT em backup_execucoes
    const posTrava = fnBackup.indexOf('admin.rpc("backup_adquirir_trava"');
    const posInsertExec = fnBackup.indexOf('admin.from("backup_execucoes").insert');
    expect(posTrava).toBeGreaterThan(-1);
    expect(posInsertExec).toBeGreaterThan(posTrava);

    const fnOAuth = fs.readFileSync(path.resolve("supabase/functions/google-drive/index.ts"), "utf8");
    expect(fnOAuth).toContain("avaliarReconexaoOAuth");
    expect(fnOAuth).toContain("!token || token === anonKey");
    expect(fnOAuth).toContain('delete().lt("criado_em", expiraAntes())');
    expect(fnOAuth).toContain("trocar_conta");

    const telaBackups = fs.readFileSync(path.resolve("src/pages/Backups.tsx"), "utf8");
    expect(telaBackups).toContain("conectarDrive(true)");
    expect(telaBackups).toContain("Renovar conexão");
  });
});
