/*
 * Leitura de planilha de funcionários (Excel ou CSV) vinda de QUALQUER
 * sistema, para o botão "Importar" de Funcionários.
 *
 * Por que existe: o CSV de trabalhadores da CG3, vindo do sistema anterior,
 * deu "1.231 com erro" no Importar. Nenhum erro era do arquivo:
 *   - 719 linhas: o arquivo escreve a palavra "null" nos campos vazios, e
 *     "null" virava matrícula — todo mundo com matrícula "null", duplicada;
 *   - 494 linhas: a mesma pessoa repetida em cada projeto em que trabalhou
 *     (é histórico, não erro);
 *   - CPF e admissão ignorados: as colunas se chamavam "f.cpf" e
 *     "dataAdmissao", e só se reconhecia "CPF" e "Data Admissão".
 *
 * Regras daqui:
 *   - "null", "NULL", "undefined", "N/A", "-" contam como vazio;
 *   - cabeçalho reconhecido sem acento, sem maiúscula, com camelCase
 *     separado, com prefixo de tabela ("f.cpf") e sinônimos de outros
 *     sistemas (PIS, NIS, CBO, chapa, função, dt_admissao...);
 *   - CSV com vírgula, ponto e vírgula ou tab; UTF-8 ou Windows-1252;
 *   - a mesma pessoa repetida no arquivo (mesmo CPF, ou mesmo nome sem CPF)
 *     vira UMA linha, com os dados mais completos/recentes;
 *   - quem já está cadastrado não é erro nem é sobrescrito: só ganha o que
 *     estiver vazio no cadastro;
 *   - CPF com dígito errado não é gravado (aviso), o resto da pessoa entra.
 */
import { cpfValido, formatarCpf, nomeComparavel } from "@/lib/importarOneSafety";

export type CampoFuncionario =
  | "nome" | "cpf" | "matricula" | "setor" | "cargo" | "data_admissao"
  | "data_nascimento" | "pis" | "cbo" | "unidade" | "contrato";

const SINONIMOS: Record<string, CampoFuncionario> = {
  "nome": "nome", "nome completo": "nome", "funcionario": "nome", "colaborador": "nome", "trabalhador": "nome", "nome funcionario": "nome", "nome colaborador": "nome",
  "cpf": "cpf", "c p f": "cpf", "nr cpf": "cpf", "numero cpf": "cpf", "cpf funcionario": "cpf", "documento": "cpf",
  "matricula": "matricula", "mat": "matricula", "registro": "matricula", "chapa": "matricula", "codigo": "matricula", "re": "matricula",
  "setor": "setor", "departamento": "setor", "area": "setor", "lotacao": "setor",
  "cargo": "cargo", "funcao": "cargo", "funcao cargo": "cargo", "cargo funcao": "cargo", "ocupacao": "cargo", "descricao cargo": "cargo",
  "data admissao": "data_admissao", "data de admissao": "data_admissao", "admissao": "data_admissao", "dt admissao": "data_admissao", "dt adm": "data_admissao",
  "data nascimento": "data_nascimento", "data de nascimento": "data_nascimento", "nascimento": "data_nascimento", "dt nascimento": "data_nascimento",
  "pis": "pis", "nis": "pis", "nit": "pis", "pis pasep": "pis", "pis nis": "pis",
  "cbo": "cbo", "codigo cbo": "cbo",
  "unidade": "unidade", "filial": "unidade", "obra": "unidade",
  "contrato": "contrato",
};

/** "f.cpf" → "cpf", "dataAdmissao" → "data admissao", "Função/Cargo" → "funcao cargo". */
export function campoDoCabecalho(cabecalho: string): CampoFuncionario | null {
  const base = String(cabecalho ?? "")
    .replace(/^[a-z]{1,3}\./i, "") // prefixo de tabela: f.cpf, t.nome
    .replace(/([a-z])([A-Z])/g, "$1 $2") // camelCase
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return SINONIMOS[base] ?? null;
}

const VAZIOS = new Set(["", "null", "undefined", "n/a", "na", "-", "--", "nan", "none", "sem", "#n/d"]);
export function valorLimpo(v: unknown): string {
  const s = v == null ? "" : String(v).trim().replace(/\s+/g, " ");
  return VAZIOS.has(s.toLowerCase()) ? "" : s;
}

/** Data em AAAA-MM-DD a partir de "dd/mm/aaaa", "aaaa-mm-dd hh:mm", número de série do Excel. */
export function dataLimpa(v: unknown): string {
  if (typeof v === "number" && v > 1000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = valorLimpo(v);
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}

/** Texto do CSV: UTF-8; se vier com caracteres quebrados, Windows-1252 (Excel BR). */
export function textoDoCsv(bytes: ArrayBuffer): string {
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  return utf8.includes("�") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

/** CSV em linhas de objetos (cabeçalho → valor). Detecta vírgula, ; ou tab. */
export function csvEmLinhas(texto: string): { linhas: Record<string, string>[]; camposAMais: number } {
  const t = texto.replace(/^﻿/, "");
  const primeira = t.split(/\r?\n/, 1)[0] || "";
  const conta = (c: string) => primeira.split(c).length;
  const sep = [";", "\t", ","].sort((a, b) => conta(b) - conta(a))[0];
  const tabela: string[][] = [];
  let campo = "", linha: string[] = [], aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      linha.push(campo); campo = "";
      if (linha.some((v) => v.trim() !== "")) tabela.push(linha);
      linha = [];
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some((v) => v.trim() !== "")) tabela.push(linha);
  const [cab = [], ...dados] = tabela;
  let camposAMais = 0;
  const linhas = dados.map((r) => {
    if (r.length > cab.length) camposAMais++;
    return Object.fromEntries(cab.map((h, i) => [h, r[i] ?? ""]));
  });
  return { linhas, camposAMais };
}

export interface FuncionarioCadastrado {
  id: string; nome: string; cpf?: string | null; matricula?: string | null; setor?: string | null;
  cargo?: string | null; data_admissao?: string | null; data_nascimento?: string | null;
  pis?: string | null; cbo?: string | null; unidade_id?: string | null; contrato_id?: string | null;
}

export interface LinhaPreparada {
  nome: string; cpf: string; matricula: string; setor: string; cargo: string; data_admissao: string;
  data_nascimento: string; pis: string; cbo: string; unidade: string; contrato: string;
  unidade_id?: string; contrato_id?: string;
  valid: boolean; error?: string; aviso?: string;
  action?: "insert" | "update" | "igual";
  existingId?: string;
  /** Para "update": só os campos vazios no cadastro que a planilha preenche. */
  campos?: Record<string, string>;
  /** Quantas linhas do arquivo viraram esta (mesma pessoa repetida). */
  juntadas: number;
}

export interface ResultadoPlanilha {
  linhas: LinhaPreparada[];
  colunasReconhecidas: CampoFuncionario[];
  colunasIgnoradas: string[];
  linhasNoArquivo: number;
}

/**
 * Converte as linhas cruas (cabeçalho → valor) em pessoas prontas para
 * gravar, comparadas com quem já está cadastrado.
 */
export function prepararPlanilha(
  cruas: Record<string, unknown>[],
  cadastrados: FuncionarioCadastrado[],
  unidades: { id: string; nome: string }[] = [],
  contratos: { id: string; nome: string; unidade_id?: string | null }[] = [],
): ResultadoPlanilha {
  const cabecalhos = cruas.length ? Object.keys(cruas[0]) : [];
  const mapa = new Map<string, CampoFuncionario>();
  const ignoradas: string[] = [];
  for (const h of cabecalhos) {
    const c = campoDoCabecalho(h);
    if (c && ![...mapa.values()].includes(c)) mapa.set(h, c); else if (!/^__EMPTY/.test(h)) ignoradas.push(h);
  }

  const vazio = (): LinhaPreparada => ({ nome: "", cpf: "", matricula: "", setor: "", cargo: "", data_admissao: "", data_nascimento: "", pis: "", cbo: "", unidade: "", contrato: "", valid: true, juntadas: 1 });
  const lidas = cruas.map((raw) => {
    const l = vazio();
    for (const [h, campo] of mapa) {
      const v = raw[h];
      if (campo === "data_admissao" || campo === "data_nascimento") l[campo] = dataLimpa(v);
      else (l as any)[campo] = valorLimpo(v);
    }
    const dCpf = l.cpf.replace(/\D/g, "");
    if (dCpf) {
      if (cpfValido(dCpf.padStart(11, "0"))) l.cpf = formatarCpf(dCpf.padStart(11, "0"));
      else { l.aviso = "CPF inválido no arquivo — entra sem CPF"; l.cpf = ""; }
    }
    const dPis = l.pis.replace(/\D/g, "");
    l.pis = dPis.length === 11 ? dPis : "";
    l.cbo = /^\d{4}-?\d{2}$/.test(l.cbo) ? l.cbo.replace("-", "") : "";
    return l;
  }).filter((l) => l.nome || l.cpf || l.matricula);

  // Mesma pessoa repetida no arquivo → uma linha só.
  const grupos = new Map<string, LinhaPreparada[]>();
  const chaveDoNome = new Map<string, string>();
  for (const l of lidas.filter((x) => x.cpf)) {
    const k = `cpf:${l.cpf}`;
    grupos.set(k, [...(grupos.get(k) || []), l]);
    if (l.nome) chaveDoNome.set(nomeComparavel(l.nome), k);
  }
  for (const l of lidas.filter((x) => !x.cpf)) {
    const k = (l.nome && chaveDoNome.get(nomeComparavel(l.nome))) || (l.nome ? `nome:${nomeComparavel(l.nome)}` : `sem-nome:${grupos.size}`);
    grupos.set(k, [...(grupos.get(k) || []), l]);
  }
  const CAMPOS: (keyof LinhaPreparada)[] = ["nome", "cpf", "matricula", "setor", "cargo", "data_admissao", "data_nascimento", "pis", "cbo", "unidade", "contrato"];
  const pessoas = [...grupos.values()].map((g) => {
    const ordem = [...g].sort((a, b) => (b.data_admissao || "").localeCompare(a.data_admissao || ""));
    const p = vazio();
    for (const c of CAMPOS) (p as any)[c] = (ordem.find((l) => (l as any)[c]) as any)?.[c] || "";
    p.nome = (ordem.find((l) => l.cpf && l.nome) || ordem.find((l) => l.nome))?.nome || "";
    p.juntadas = g.length;
    p.aviso = !p.cpf ? g.find((l) => l.aviso)?.aviso : undefined;
    return p;
  });

  // Comparação com o cadastro.
  const porCpf = new Map(cadastrados.filter((f) => f.cpf).map((f) => [f.cpf!.replace(/\D/g, ""), f]));
  const porNome = new Map(cadastrados.map((f) => [nomeComparavel(f.nome || ""), f]));
  const unidadePorNome = new Map(unidades.map((u) => [nomeComparavel(u.nome), u.id]));
  const contratoPorNome = new Map(contratos.map((c) => [nomeComparavel(c.nome), c]));
  const usadas = new Set<string>();

  for (const p of pessoas) {
    if (!p.nome) { p.valid = false; p.error = "Nome é obrigatório"; continue; }
    if (p.unidade) p.unidade_id = unidadePorNome.get(nomeComparavel(p.unidade));
    if (p.contrato) {
      const c = contratoPorNome.get(nomeComparavel(p.contrato));
      if (c) { p.contrato_id = c.id; if (!p.unidade_id && c.unidade_id) p.unidade_id = c.unidade_id; }
    }
    const atual = (p.cpf && porCpf.get(p.cpf.replace(/\D/g, ""))) || porNome.get(nomeComparavel(p.nome));
    if (!atual) { p.action = "insert"; continue; }
    if (usadas.has(atual.id)) { p.valid = false; p.error = `Mesma pessoa já está em outra linha (${atual.nome})`; continue; }
    usadas.add(atual.id);
    p.existingId = atual.id;
    const campos: Record<string, string> = {};
    const completar = (campo: keyof FuncionarioCadastrado, valor?: string) => {
      if (valor && !atual[campo]) campos[campo] = valor;
    };
    completar("cpf", p.cpf); completar("matricula", p.matricula); completar("setor", p.setor);
    completar("cargo", p.cargo); completar("data_admissao", p.data_admissao); completar("data_nascimento", p.data_nascimento);
    completar("pis", p.pis); completar("cbo", p.cbo); completar("unidade_id", p.unidade_id); completar("contrato_id", p.contrato_id);
    if (Object.keys(campos).length) { p.action = "update"; p.campos = campos; } else p.action = "igual";
  }

  return {
    linhas: pessoas.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    colunasReconhecidas: [...mapa.values()],
    colunasIgnoradas: ignoradas,
    linhasNoArquivo: cruas.length,
  };
}
