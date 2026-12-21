/*
 * Leitura do "controle de EPI" exportado pelo sistema anterior
 * (backup-controle-epi.csv): uma linha por entrega, com o LINK da assinatura.
 *
 * Particularidades do arquivo, todas tratadas aqui:
 *   - "null" escrito nos campos vazios;
 *   - datas "AAAA-MM-DD hh:mm:ss" (hora de Brasília) e validade "dd/mm/aaaa";
 *   - algumas linhas vêm com DUAS entregas grudadas (faltou a quebra de
 *     linha na exportação): 37 campos em vez de 19, com o último campo da
 *     primeira e o primeiro da segunda colados por aspas — "null""2023-…";
 *   - entregas excluídas lá trazem `excluidoEm` (viram histórico de auditoria).
 *
 * Função pura: os testes usam dados fictícios.
 */
import { lerCsv } from "@/lib/importarOneSafety";

const COLUNAS = [
  "dataentrega", "nome", "cpf", "datanascimento", "matricula", "projeto", "empresa", "excluidoem", "ca",
  "nomeequipamento", "validade", "quantidade", "previsaodevolucao", "datadevolucao", "motivo",
  "usuarioresponsavel", "caminhoassinatura", "caminhoassinaturaresponsavel", "dedo",
] as const;

export interface EntregaDoArquivo {
  ref: string;
  data_entrega: string; // ISO com fuso de Brasília
  nome: string;
  cpf: string;
  matricula: string;
  projeto: string;
  ca: string;
  epi_nome: string;
  validade_ca: string; // AAAA-MM-DD
  quantidade: number;
  motivo: string;
  previsao_devolucao: string;
  data_devolucao: string;
  excluido_em: string;
  responsavel: string;
  assinatura_url: string;
}

const vazio = (v?: string) => !v || /^(null|undefined)?$/i.test(v.trim());
const limpo = (v?: string) => (vazio(v) ? "" : v!.trim().replace(/\s+/g, " "));
/** "2023-07-03 08:01:07" → "2023-07-03T08:01:07-03:00" */
const dataHora = (v?: string) => {
  const m = limpo(v).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/);
  if (m) return `${m[1]}T${m[2].length === 5 ? m[2] + ":00" : m[2]}-03:00`;
  const d = limpo(v).match(/^(\d{4}-\d{2}-\d{2})$/);
  return d ? `${d[1]}T12:00:00-03:00` : "";
};
const dataBr = (v?: string) => {
  const m = limpo(v).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};

/** É o arquivo de controle de EPI do sistema anterior? */
export function ehArquivoControleEpi(cabecalho: string[]): boolean {
  const c = cabecalho.map((h) => h.trim().toLowerCase());
  return c.includes("dataentrega") && c.includes("nomeequipamento") && c.includes("caminhoassinatura");
}

/**
 * Separa as linhas com entregas grudadas.
 *
 * Cada entrega colada custa `n` campos menos o que ficou junto com a
 * anterior, então k entregas ocupam `k * n - (k - 1)` campos. O arquivo real
 * tem linhas com 37 campos (duas entregas) e uma com 73 (quatro).
 */
export function separarLinhasGrudadas(linhas: string[][], n: number = COLUNAS.length): string[][] {
  const saida: string[][] = [];
  for (const r of linhas) {
    let resto = r;
    // Corta um ponto de cola por vez, enquanto ainda sobrar entrega inteira.
    while (resto.length >= 2 * n - 1 && (resto.length - 1) % (n - 1) === 0) {
      // "null""2023-07-03 08:01:07" chega como null"2023… ou null2023…,
      // conforme o leitor de CSV: corta onde começa a data.
      const colado = resto[n - 1].replace(/"/g, "");
      const m = colado.match(/^(.*?)(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?)$/);
      saida.push([...resto.slice(0, n - 1), m ? m[1] : colado]);
      resto = [m ? m[2] : "", ...resto.slice(n)];
    }
    saida.push(resto);
  }
  return saida;
}

/** Quantas entregas grudadas há na linha (1 = linha normal). */
const entregasGrudadas = (tamanho: number, n: number) =>
  tamanho >= 2 * n - 1 && (tamanho - 1) % (n - 1) === 0 ? (tamanho - 1) / (n - 1) : 1;

/** Impressão digital estável da linha (reimportar o mesmo arquivo não duplica). */
function impressao(campos: string[]): string {
  // FNV-1a 64 bits em duas metades de 32 — rápido e sem crypto assíncrono.
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  const s = campos.join("␟");
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `ant-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function lerControleEpi(texto: string): { entregas: EntregaDoArquivo[]; linhasGrudadas: number } {
  const tabela = lerCsv(texto);
  const [cab = [], ...dados] = tabela;
  if (!ehArquivoControleEpi(cab)) throw new Error("Este não é o arquivo de controle de EPI do sistema anterior.");
  const idx = Object.fromEntries(COLUNAS.map((c) => [c, cab.findIndex((h) => h.trim().toLowerCase() === c)])) as Record<(typeof COLUNAS)[number], number>;
  const grudadas = dados.filter((r) => entregasGrudadas(r.length, cab.length) > 1).length;
  const linhas = separarLinhasGrudadas(dados, cab.length);
  const vistas = new Map<string, number>();
  const entregas: EntregaDoArquivo[] = [];
  for (const r of linhas) {
    const g = (c: (typeof COLUNAS)[number]) => (idx[c] >= 0 ? r[idx[c]] : "");
    const data = dataHora(g("dataentrega"));
    if (!data || vazio(g("nome"))) continue;
    // Duas linhas idênticas no arquivo são duas entregas: a 2ª ganha sufixo.
    const base = impressao(r.map((v) => v.trim()));
    const n = (vistas.get(base) || 0) + 1;
    vistas.set(base, n);
    entregas.push({
      ref: n === 1 ? base : `${base}-${n}`,
      data_entrega: data,
      nome: limpo(g("nome")),
      cpf: limpo(g("cpf")).replace(/\D/g, ""),
      matricula: limpo(g("matricula")),
      projeto: limpo(g("projeto")),
      ca: limpo(g("ca")),
      epi_nome: limpo(g("nomeequipamento")),
      validade_ca: dataBr(g("validade")),
      quantidade: Math.max(1, parseInt(limpo(g("quantidade")) || "1", 10) || 1),
      motivo: limpo(g("motivo")),
      previsao_devolucao: dataHora(g("previsaodevolucao")),
      data_devolucao: dataHora(g("datadevolucao")),
      excluido_em: dataHora(g("excluidoem")),
      responsavel: limpo(g("usuarioresponsavel")),
      assinatura_url: /^https:\/\//.test(limpo(g("caminhoassinatura"))) ? limpo(g("caminhoassinatura")) : "",
    });
  }
  return { entregas, linhasGrudadas: grudadas };
}

export interface ResumoControleEpi {
  entregas: number;
  excluidas: number;
  pessoas: number;
  comAssinatura: number;
  semAssinatura: number;
  assinaturasDistintas: number;
  ultimaComAssinatura: string | null;
  semAssinaturaDepoisDaUltima: number;
  epis: number;
  periodo: [string, string] | null;
}

export function resumirControleEpi(e: EntregaDoArquivo[]): ResumoControleEpi {
  const ativas = e.filter((x) => !x.excluido_em);
  const com = ativas.filter((x) => x.assinatura_url);
  const ultima = com.map((x) => x.data_entrega).sort().pop() || null;
  const nomeParaCpf = new Map<string, string>();
  for (const x of e) if (x.cpf) nomeParaCpf.set(x.nome.toUpperCase(), x.cpf);
  const pessoas = new Set(e.map((x) => x.cpf || nomeParaCpf.get(x.nome.toUpperCase()) || `n:${x.nome.toUpperCase()}`));
  const datas = e.map((x) => x.data_entrega).sort();
  return {
    entregas: ativas.length,
    excluidas: e.length - ativas.length,
    pessoas: pessoas.size,
    comAssinatura: com.length,
    semAssinatura: ativas.length - com.length,
    assinaturasDistintas: new Set(com.map((x) => x.assinatura_url)).size,
    ultimaComAssinatura: ultima,
    semAssinaturaDepoisDaUltima: ultima ? ativas.filter((x) => !x.assinatura_url && x.data_entrega > ultima).length : 0,
    epis: new Set(e.map((x) => `${x.ca}|${x.epi_nome.toUpperCase()}`)).size,
    periodo: datas.length ? [datas[0], datas[datas.length - 1]] : null,
  };
}
