/**
 * Núcleo puro da Edge Function `alertas-vencimento-sst`.
 *
 * Centraliza validação em tempo constante do segredo do cron, escape de HTML,
 * janela diária no fuso de Brasília e montagem do resumo de vencimentos SST.
 */

export interface DocumentoSituacaoAlerta {
  empresa_id: string;
  colaborador_id: string | null;
  tipo_nome: string;
  dias_aviso: number[] | null;
  data_validade: string | null;
  situacao: string;
  dias_para_vencer: number | null;
}

export function constantTimeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function avaliarAutorizacaoCron(
  secretRecebido: string | null | undefined,
  cronSecret: string | null | undefined,
): boolean {
  const esperado = (cronSecret || "").trim();
  const recebido = (secretRecebido || "").trim();
  if (!esperado || !recebido) return false;
  return constantTimeEqual(recebido, esperado);
}

export function escapeHtml(texto?: string | null): string {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function partirEmails(texto?: string | null): string[] {
  return (texto || "")
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function diaAtualBrasilia(nowMs = Date.now()): string {
  return new Date(nowMs - 3 * 3600_000).toISOString().slice(0, 10);
}

export function inicioDiaBrasiliaUtcIso(diaBrasilia: string): string {
  return `${diaBrasilia}T03:00:00.000Z`;
}

export function filtrarDocumentosParaEnvio(candidatos: DocumentoSituacaoAlerta[]): DocumentoSituacaoAlerta[] {
  return candidatos.filter(
    (d) =>
      d.situacao === "vencido" ||
      (d.situacao === "vence_em_breve" &&
        Array.isArray(d.dias_aviso) &&
        d.dias_aviso.includes(d.dias_para_vencer ?? -1)),
  );
}

function dataBr(iso?: string | null): string {
  if (!iso) return "—";
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
}

function linhaTabela(nome: string, tipo: string, validade: string, dias: string): string {
  return `<tr>
    <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(nome)}</td>
    <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(tipo)}</td>
    <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(validade)}</td>
    <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${dias}</td>
  </tr>`;
}

export function gerarHtmlAlertaSst(
  empresaNome: string,
  vencidos: DocumentoSituacaoAlerta[],
  vencendo: DocumentoSituacaoAlerta[],
  nomePorColaborador: Map<string, string>,
): string {
  const linhas = (lista: DocumentoSituacaoAlerta[], cor: string) =>
    lista
      .map((d) => {
        const diasNum = d.dias_para_vencer === null ? "—" : escapeHtml(String(d.dias_para_vencer));
        return linhaTabela(
          (d.colaborador_id && nomePorColaborador.get(d.colaborador_id)) || "—",
          d.tipo_nome,
          dataBr(d.data_validade),
          `<span style="color:${cor};font-weight:bold;">${diasNum}</span>`,
        );
      })
      .join("");

  const secao = (titulo: string, lista: DocumentoSituacaoAlerta[], cor: string) => {
    if (lista.length === 0) return "";
    return `
    <h3 style="margin:20px 0 8px;color:#1f2937;font-size:15px;">${escapeHtml(titulo)} (${lista.length})</h3>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:#f3f4f6;">
        <th style="padding:8px;text-align:left;">Colaborador</th>
        <th style="padding:8px;text-align:left;">Documento</th>
        <th style="padding:8px;text-align:left;">Validade</th>
        <th style="padding:8px;text-align:right;">Dias</th>
      </tr></thead>
      <tbody>${linhas(lista, cor)}</tbody>
    </table>`;
  };

  return `
<!DOCTYPE html>
<html><head><meta charset="UTF-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#333;margin:0;padding:0;">
  <div style="max-width:640px;margin:0 auto;padding:20px;background:#f9fafb;">
    <div style="background:#1f2937;color:white;padding:24px;border-radius:8px 8px 0 0;">
      <h1 style="margin:0;font-size:20px;">🔔 Vencimentos — Arquivo Digital SST</h1>
      <p style="margin:6px 0 0;opacity:0.8;font-size:13px;">${escapeHtml(empresaNome)}</p>
    </div>
    <div style="background:white;padding:24px;border-radius:0 0 8px 8px;">
      ${secao("Vencidos", vencidos, "#dc2626")}
      ${secao("Vencendo em breve", vencendo, "#d97706")}
      <p style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:12px;">
        Resumo automático diário do Arquivo Digital SST (ASO, capacitações, ficha de EPI, ordem de serviço).
        Para ajustar quem recebe, acesse Cadastro → Empresas → E-mails para Alertas de Vencimento SST.
      </p>
    </div>
  </div>
</body></html>`.trim();
}
