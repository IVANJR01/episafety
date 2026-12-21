/*
 * Ciência complementar das entregas importadas que chegaram sem assinatura.
 *
 * A data da entrega não entra no código. O código usa o id da linha, a hora
 * real da coleta e o arquivo da imagem — a mesma conta da ficha atual.
 * No papel, o código impresso é o que o banco gravou, não um recálculo.
 */

export const FONTE_COMPLEMENTAR = "complementar";
export const TEXTO_CIENCIA = "Ciência complementar no SafetySoluções";
export const TEXTO_CIENCIA_FICHA = "Ciência dada no SafetySoluções";

export interface PendenteHistorico {
  id: string;
  empresa_id: string;
  funcionario_id: string | null;
  funcionario_nome: string | null;
  matricula: string | null;
  data_entrega: string;
  epi_nome: string | null;
  ca: string | null;
  quantidade: number;
  motivo: string | null;
  excluido_em: string | null;
  assinatura: string | null;
  assinatura_origem_url: string | null;
}

/** Só entra na coleta a entrega ativa, sem imagem e sem link do CSV. */
export function pendenteDeCiencia(linha: Pick<PendenteHistorico, "excluido_em" | "assinatura" | "assinatura_origem_url">): boolean {
  return !linha.excluido_em && !linha.assinatura && !linha.assinatura_origem_url;
}

export function noPeriodo(dataEntrega: string, inicio: string, fim: string): boolean {
  const dia = dataEntrega.slice(0, 10);
  if (inicio && dia < inicio) return false;
  if (fim && dia > fim) return false;
  return true;
}

export function colaboradorCombina(linha: Pick<PendenteHistorico, "funcionario_nome" | "matricula">, busca: string): boolean {
  const termo = busca.trim().toLowerCase();
  if (!termo) return true;
  const nome = (linha.funcionario_nome || "").toLowerCase();
  const matricula = (linha.matricula || "").toLowerCase();
  return nome.includes(termo) || matricula.includes(termo);
}

export function filtrarPendentes(
  linhas: PendenteHistorico[],
  filtro: { empresaId: string; busca: string; inicio: string; fim: string },
): PendenteHistorico[] {
  return linhas.filter((linha) =>
    linha.empresa_id === filtro.empresaId
    && pendenteDeCiencia(linha)
    && colaboradorCombina(linha, filtro.busca)
    && noPeriodo(linha.data_entrega, filtro.inicio, filtro.fim),
  );
}

/** Mesmo texto que o banco resume: id, hora gravada e arquivo da imagem. */
export function textoDoCodigoComplementar(id: string, assinadoEmIso: string, arquivo: string): string {
  return `${id}|${assinadoEmIso}|${arquivo}`;
}

export async function calcularCodigoComplementar(id: string, assinadoEmIso: string, arquivo: string): Promise<string> {
  const bytes = new TextEncoder().encode(textoDoCodigoComplementar(id, assinadoEmIso, arquivo));
  const resumo = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(resumo)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

export function caminhoComplementar(empresaId: string, sha1: string): string {
  return `${empresaId}/complementar-${sha1}.jpg`;
}

export function arquivoComplementarValido(empresaId: string, arquivo: string): boolean {
  return new RegExp(`^arquivo:assinaturas-entregas/${empresaId}/complementar-[0-9a-f]{40}\\.jpg$`).test(arquivo);
}

/** O bucket recusa gravar de novo o mesmo caminho. A imagem já guardada serve. */
export function arquivoComplementarJaExiste(erro: { message?: string; statusCode?: string | number } | null | undefined): boolean {
  if (!erro) return false;
  const msg = (erro.message || "").toLowerCase();
  return String(erro.statusCode || "") === "409" || msg.includes("already exists") || msg.includes("duplicate");
}

/**
 * Código que a ficha imprime.
 * Ciência complementar usa o código gravado na coleta.
 * Assinatura vinda do sistema anterior continua com a procedência, sem código deste sistema.
 */
export function codigoImpressoDaLinha(
  linha: { importada?: boolean; assinatura_fonte?: string | null; assinatura_codigo?: string | null; assinatura_colaborador?: string | null },
  codigoCalculado: string | null,
): string | null {
  if (linha.assinatura_fonte === FONTE_COMPLEMENTAR) return linha.assinatura_codigo || null;
  if (linha.importada && linha.assinatura_colaborador) return "ASSINADO NO SISTEMA ANTERIOR";
  return codigoCalculado;
}
