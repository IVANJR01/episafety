/*
 * Importação de trabalhadores exportados do OneSafety.
 *
 * O CSV "backup-trabalhador" do OneSafety tem dois problemas que impedem a
 * importação comum de planilha:
 *
 * 1. O cabeçalho está deslocado: nomeia 16 colunas, mas cada linha tem 18
 *    campos. Lido pelo nome da coluna, o CPF cai em "formacao", o cargo em
 *    "dataNascimento" e assim por diante. Aqui a leitura é pela POSIÇÃO,
 *    conferida pelo conteúdo (ver LAYOUT_18).
 * 2. É um histórico: uma linha por trabalhador POR PROJETO. 1.551 linhas da
 *    CG3 eram 544 pessoas com CPF. Aqui as linhas viram pessoas: juntam-se
 *    pelo CPF; linha sem CPF junta-se à pessoa de mesmo nome que tem CPF;
 *    o que sobra junta-se pelo nome.
 *
 * Tudo aqui é função pura (sem banco), para testar com dados fictícios.
 */

export interface LinhaOneSafety {
  nome: string;
  projeto: string;
  empresa: string;
  cargo: string;
  cbo: string;
  cpf: string; // só dígitos
  dataAdmissao: string; // AAAA-MM-DD
  dataNascimento: string; // AAAA-MM-DD
  pis: string; // só dígitos
  matricula: string;
}

export interface PessoaOneSafety {
  nome: string;
  cpf: string | null; // 000.000.000-00
  cargo: string | null;
  cbo: string | null;
  matricula: string | null;
  data_admissao: string | null;
  data_nascimento: string | null;
  pis: string | null;
  projetos: string[];
  linhas: number;
}

/** Posição de cada campo no CSV do OneSafety (18 campos por linha). */
const LAYOUT_18 = {
  nome: 0, projeto: 1, empresa: 2, dataAdmissao: 5, cbo: 8, cargo: 9,
  cpf: 10, dataNascimento: 11, pis: 12, matricula: 13,
} as const;

/** Lê CSV com aspas, vírgulas dentro de aspas, CRLF e BOM. */
export function lerCsv(texto: string): string[][] {
  const linhas: string[][] = [];
  let campo = "";
  let linha: string[] = [];
  let aspas = false;
  const t = texto.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"') {
        if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false;
      } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ",") { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      linha.push(campo); campo = "";
      if (linha.some((v) => v !== "")) linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some((v) => v !== "")) linhas.push(linha);
  return linhas;
}

const vazio = (v: string | undefined) => !v || v.trim() === "" || v.trim().toLowerCase() === "null";
const limpo = (v: string | undefined) => (vazio(v) ? "" : v!.trim().replace(/\s+/g, " "));
const digitos = (v: string | undefined) => (vazio(v) ? "" : v!.replace(/\D/g, ""));
const data = (v: string | undefined) => {
  const m = limpo(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
};

/** Nome para comparar: sem acento, maiúsculo, espaços únicos. */
export function nomeComparavel(nome: string): string {
  return nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
}

/** CPF válido pelos dígitos verificadores. */
export function cpfValido(cpf: string): boolean {
  const d = cpf.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

export const formatarCpf = (d: string) => `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9, 11)}`;

/** É o CSV de trabalhadores do OneSafety? */
export function ehArquivoOneSafety(linhas: string[][]): boolean {
  const cab = (linhas[0] || []).map((c) => c.trim().toLowerCase());
  return cab.includes("nome") && cab.includes("projeto") && cab.some((c) => c.endsWith("cpf"));
}

/** Converte as linhas do CSV em registros, pela posição conferida. */
export function linhasOneSafety(linhas: string[][]): LinhaOneSafety[] {
  const [cab, ...dados] = linhas;
  const porNome = (dados[0]?.length ?? 0) === cab.length;
  const idx = porNome
    ? Object.fromEntries(Object.keys(LAYOUT_18).map((k) => {
        const alvo = k === "cpf" ? "cpf" : k.toLowerCase();
        return [k, cab.findIndex((c) => c.trim().toLowerCase().replace(/^.*\./, "") === alvo)];
      })) as Record<keyof typeof LAYOUT_18, number>
    : LAYOUT_18;
  return dados
    .filter((r) => !vazio(r[idx.nome]))
    .map((r) => ({
      nome: limpo(r[idx.nome]),
      projeto: limpo(r[idx.projeto]),
      empresa: limpo(r[idx.empresa]),
      cargo: limpo(r[idx.cargo]),
      cbo: /^\d{6}$/.test(limpo(r[idx.cbo])) ? limpo(r[idx.cbo]) : "",
      cpf: digitos(r[idx.cpf]),
      dataAdmissao: data(r[idx.dataAdmissao]),
      dataNascimento: data(r[idx.dataNascimento]),
      pis: digitos(r[idx.pis]).length === 11 ? digitos(r[idx.pis]) : "",
      matricula: limpo(r[idx.matricula]),
    }));
}

/**
 * Junta as linhas (uma por projeto) em pessoas.
 * Para cargo, matrícula e admissão vale a linha de admissão mais recente.
 */
export function juntarPessoas(registros: LinhaOneSafety[]): PessoaOneSafety[] {
  const grupos = new Map<string, LinhaOneSafety[]>();
  const chaveDoNome = new Map<string, string>();
  const comCpf = registros.filter((r) => cpfValido(r.cpf));
  const semCpf = registros.filter((r) => !cpfValido(r.cpf));
  for (const r of comCpf) {
    const k = `cpf:${r.cpf}`;
    grupos.set(k, [...(grupos.get(k) || []), r]);
    if (!chaveDoNome.has(nomeComparavel(r.nome))) chaveDoNome.set(nomeComparavel(r.nome), k);
  }
  for (const r of semCpf) {
    const k = chaveDoNome.get(nomeComparavel(r.nome)) || `nome:${nomeComparavel(r.nome)}`;
    grupos.set(k, [...(grupos.get(k) || []), r]);
  }
  const primeiro = (rs: LinhaOneSafety[], f: keyof LinhaOneSafety) => rs.find((r) => r[f])?.[f] || null;
  return [...grupos.values()].map((rs) => {
    const ordem = [...rs].sort((a, b) => (b.dataAdmissao || "").localeCompare(a.dataAdmissao || ""));
    const cpf = primeiro(ordem, "cpf");
    // Nome: o da linha mais recente que tem CPF (a mais confiável).
    const nome = (ordem.find((r) => r.cpf) || ordem[0]).nome;
    return {
      nome,
      cpf: cpf && cpfValido(cpf) ? formatarCpf(cpf) : null,
      cargo: primeiro(ordem, "cargo"),
      cbo: primeiro(ordem, "cbo"),
      matricula: primeiro(ordem, "matricula"),
      data_admissao: primeiro(ordem, "dataAdmissao"),
      data_nascimento: primeiro(ordem, "dataNascimento"),
      pis: primeiro(ordem, "pis"),
      projetos: [...new Set(rs.map((r) => r.projeto).filter(Boolean))],
      linhas: rs.length,
    };
  }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export interface FuncionarioExistente {
  id: string;
  nome: string;
  cpf?: string | null;
  matricula?: string | null;
  cargo?: string | null;
  data_admissao?: string | null;
  data_nascimento?: string | null;
  pis?: string | null;
  cbo?: string | null;
}

export interface PlanoImportacao {
  novos: PessoaOneSafety[];
  /** Já cadastrados: só campos vazios aqui serão preenchidos. */
  atualizar: { id: string; nome: string; campos: Record<string, string> }[];
  iguais: number;
  semCpf: number;
}

/**
 * Compara com o que já está cadastrado. Quem já existe (mesmo CPF, ou mesmo
 * nome quando não há CPF) NUNCA é duplicado nem tem dado sobrescrito: só
 * ganha o que estiver vazio aqui.
 */
export function planejarImportacao(pessoas: PessoaOneSafety[], existentes: FuncionarioExistente[]): PlanoImportacao {
  const porCpf = new Map(existentes.filter((f) => f.cpf).map((f) => [f.cpf!.replace(/\D/g, ""), f]));
  const porNome = new Map(existentes.map((f) => [nomeComparavel(f.nome), f]));
  const plano: PlanoImportacao = { novos: [], atualizar: [], iguais: 0, semCpf: 0 };
  for (const p of pessoas) {
    if (!p.cpf) plano.semCpf++;
    const atual = (p.cpf && porCpf.get(p.cpf.replace(/\D/g, ""))) || porNome.get(nomeComparavel(p.nome));
    if (!atual) { plano.novos.push(p); continue; }
    const campos: Record<string, string> = {};
    const completar = (campo: keyof FuncionarioExistente, valor: string | null) => {
      if (valor && !atual[campo]) campos[campo] = valor;
    };
    completar("cpf", p.cpf);
    completar("matricula", p.matricula);
    completar("cargo", p.cargo);
    completar("data_admissao", p.data_admissao);
    completar("data_nascimento", p.data_nascimento);
    completar("pis", p.pis);
    completar("cbo", p.cbo);
    if (Object.keys(campos).length > 0) plano.atualizar.push({ id: atual.id, nome: atual.nome, campos });
    else plano.iguais++;
  }
  return plano;
}
