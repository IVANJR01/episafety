import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  avaliarAutorizacaoCron,
  constantTimeEqual,
  diaAtualBrasilia,
  escapeHtml,
  filtrarDocumentosParaEnvio,
  gerarHtmlAlertaSst,
  inicioDiaBrasiliaUtcIso,
  partirEmails,
} from "../../supabase/functions/_shared/alertasSstCore";

const root = path.resolve(__dirname, "../..");

describe("alertas-vencimento-sst — Segurança, Idempotência e HTML", () => {
  it("valida segredo x-cron-secret em tempo constante e rejeita ausente/inválido", () => {
    expect(constantTimeEqual("abc123", "abc123")).toBe(true);
    expect(constantTimeEqual("abc123", "abc124")).toBe(false);
    expect(constantTimeEqual("abc123", "abc1234")).toBe(false);

    expect(avaliarAutorizacaoCron(null, "segredo-valido")).toBe(false);
    expect(avaliarAutorizacaoCron("", "segredo-valido")).toBe(false);
    expect(avaliarAutorizacaoCron("errado", "segredo-valido")).toBe(false);
    expect(avaliarAutorizacaoCron("segredo-valido", "")).toBe(false);
    expect(avaliarAutorizacaoCron("segredo-valido", "segredo-valido")).toBe(true);
  });

  it("filtra apenas documentos vencidos e marcos exatos de dias_aviso", () => {
    const filtrados = filtrarDocumentosParaEnvio([
      {
        empresa_id: "e1",
        colaborador_id: "c1",
        tipo_nome: "ASO",
        dias_aviso: [30, 15, 7, 1],
        data_validade: "2026-12-20",
        situacao: "vencido",
        dias_para_vencer: -5,
      },
      {
        empresa_id: "e1",
        colaborador_id: "c2",
        tipo_nome: "NR-10",
        dias_aviso: [30, 15, 7, 1],
        data_validade: "2027-01-01",
        situacao: "vence_em_breve",
        dias_para_vencer: 7,
      },
      {
        empresa_id: "e1",
        colaborador_id: "c3",
        tipo_nome: "NR-35",
        dias_aviso: [30, 15, 7, 1],
        data_validade: "2027-01-12",
        situacao: "vence_em_breve",
        dias_para_vencer: 18,
      },
    ]);

    expect(filtrados.map((d) => d.tipo_nome)).toEqual(["ASO", "NR-10"]);
  });

  it("escapa HTML contra injeção em nomes de empresa, colaborador e documento", () => {
    expect(escapeHtml(`<script>alert("xss")</script>`)).toBe(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;",
    );
    const html = gerarHtmlAlertaSst(
      'Empresa <img src=x onerror="alert(1)">',
      [
        {
          empresa_id: "e1",
          colaborador_id: "c1",
          tipo_nome: "<b>ASO</b>",
          dias_aviso: [30],
          data_validade: "2026-12-20",
          situacao: "vencido",
          dias_para_vencer: -2,
        },
      ],
      [],
      new Map([["c1", "Colaborador <script>Teste</script>"]]),
    );

    expect(html).not.toContain("<script>");
    expect(html).not.toContain('<img src=x onerror="alert(1)">');
    expect(html).toContain("&lt;script&gt;Teste&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;ASO&lt;/b&gt;");
  });

  it("calcula corretamente dia de Brasília, partida de e-mails e controles de segurança na Edge Function", () => {
    expect(partirEmails("sst@a.com; gestor@a.com\nrh@a.com")).toEqual([
      "sst@a.com",
      "gestor@a.com",
      "rh@a.com",
    ]);
    const dia = diaAtualBrasilia(Date.parse("2026-12-25T11:00:00.000Z"));
    expect(dia).toBe("2026-12-25");
    expect(inicioDiaBrasiliaUtcIso(dia)).toBe("2026-12-25T03:00:00.000Z");

    const fnSrc = fs.readFileSync(
      path.join(root, "supabase/functions/alertas-vencimento-sst/index.ts"),
      "utf8",
    );
    const toml = fs.readFileSync(path.join(root, "supabase/config.toml"), "utf8");
    expect(fnSrc).toContain("checkRateLimitStrict");
    expect(fnSrc).toContain("failClosed: true");
    expect(fnSrc).toContain("avaliarAutorizacaoCron");
    expect(fnSrc).toContain("ALERTA_VENCIMENTO_SST_ENVIADO");
    expect(fnSrc).toContain("dryRun");
    expect(toml).toMatch(/\[functions\.alertas-vencimento-sst\]\s+verify_jwt\s*=\s*false/);
  });
});
