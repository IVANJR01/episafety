/**
 * Profissionais de saúde do PCMSO (médicos, fonoaudiólogos e outros
 * habilitados): identificação única, nome padronizado e atribuições.
 *
 * Regra central: o mesmo profissional é reconhecido pelo REGISTRO —
 * conselho + número + UF (ex.: CRM 10790 CE) — e nunca só pelo nome.
 * O nome serve para exibir; a comparação de nome ignora caixa, acento,
 * pontuação, espaços e títulos (Dr., Dra., Dr(a)., Doutor...).
 */

export type Conselho = "CRM" | "CRFA" | "OUTRO";

export type Atribuicao = "coordenador" | "examinador" | "exame_clinico" | "fonoaudiologo" | "outro";

export const ROTULO_ATRIBUICAO: Record<Atribuicao, string> = {
  coordenador: "Médico Coordenador",
  examinador: "Médico Examinador",
  exame_clinico: "Responsável por exames clínicos",
  fonoaudiologo: "Fonoaudiólogo(a)",
  outro: "Outro profissional habilitado",
};

/** Ordem de exibição das atribuições (coordenador primeiro). */
const ORDEM_ATRIBUICAO: Atribuicao[] = ["coordenador", "examinador", "exame_clinico", "fonoaudiologo", "outro"];

/** Linha de `aso_medicos` (só os campos usados aqui). */
export interface ProfissionalCadastro {
  id: string;
  nome: string | null;
  crm: string | null;
  uf_crm: string | null;
  ativo?: boolean | null;
  created_at?: string | null;
}

export interface RegistroProfissional {
  conselho: Conselho;
  numero: string;
  uf: string;
}

const TITULO = /^(?:dr\s*\(\s*a\s*\)|dra|dr|doutora|doutor|drª|dr\.ª)\.?\s+/i;

/**
 * Nome para gravar e exibir: sem títulos (mesmo repetidos, como
 * "Dr(a). Dr. Fulano"), sem espaços sobrando. Mantém acentos e grafia.
 */
export function padronizarNome(nome: string | null | undefined): string {
  let s = (nome ?? "").replace(/\s+/g, " ").trim();
  // Remove títulos encadeados no começo.
  for (let i = 0; i < 5; i++) {
    const sem = s.replace(TITULO, "");
    if (sem === s) break;
    s = sem.trim();
  }
  return s;
}

/** Chave de comparação do nome: sem título, acento, pontuação, caixa e espaços extras. */
export function chaveNome(nome: string | null | undefined): string {
  return padronizarNome(nome)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lê conselho, número e UF dos campos atuais (`crm`, `uf_crm`).
 * Fonoaudiólogo é gravado hoje com `uf_crm` = "CRFa-8" (região) ou com
 * "CRFa" no próprio número. Sem número, devolve null: registro ausente
 * não é inventado.
 */
export function lerRegistro(crm: string | null | undefined, ufCrm: string | null | undefined): RegistroProfissional | null {
  const bruto = (crm ?? "").toUpperCase();
  const ufBruta = (ufCrm ?? "").toUpperCase().trim();
  const numero = bruto.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  if (!numero) return null;
  const ehFono = bruto.includes("CRFA") || ufBruta.includes("CRFA");
  if (ehFono) {
    const regiao = ufBruta.replace(/CRFA/g, "").replace(/[^A-Z0-9]/g, "");
    return { conselho: "CRFA", numero, uf: regiao };
  }
  const uf = ufBruta.replace(/^CRM/, "").replace(/[^A-Z]/g, "");
  return { conselho: "CRM", numero, uf };
}

/** "CRM|10790|CE". null quando não há número de registro. */
export function chaveRegistro(p: Pick<ProfissionalCadastro, "crm" | "uf_crm">): string | null {
  const r = lerRegistro(p.crm, p.uf_crm);
  return r ? `${r.conselho}|${r.numero}|${r.uf}` : null;
}

/** Texto do registro para tela e PDF: "CRM 10790/CE", "CRFa 1234/8". */
export function textoRegistro(p: Pick<ProfissionalCadastro, "crm" | "uf_crm">): string {
  const r = lerRegistro(p.crm, p.uf_crm);
  if (!r) return "Registro não informado";
  const sigla = r.conselho === "CRFA" ? "CRFa" : r.conselho;
  return r.uf ? `${sigla} ${r.numero}/${r.uf}` : `${sigla} ${r.numero}`;
}

export function ehFonoaudiologo(p: Pick<ProfissionalCadastro, "crm" | "uf_crm">): boolean {
  return lerRegistro(p.crm, p.uf_crm)?.conselho === "CRFA";
}

/** Rótulo de seleção: "Nome — CRM 10790/CE". Sem "Dr(a)." repetido. */
export function rotuloProfissional(p: Pick<ProfissionalCadastro, "nome" | "crm" | "uf_crm">): string {
  return `${padronizarNome(p.nome)} — ${textoRegistro(p)}`;
}

/**
 * Procura na lista um cadastro com o mesmo registro (conselho + número + UF).
 * Nome diferente não impede o encontro; nome igual com registro diferente
 * NÃO é considerado o mesmo profissional.
 */
export function acharMesmoRegistro<T extends ProfissionalCadastro>(
  lista: T[],
  candidato: Pick<ProfissionalCadastro, "crm" | "uf_crm">,
): T | null {
  const chave = chaveRegistro(candidato);
  if (!chave) return null;
  return lista.find((p) => p.ativo !== false && chaveRegistro(p) === chave) ?? null;
}

/**
 * Lista de profissionais sem repetição de registro, para seleção e exibição.
 * Em cada grupo repetido fica o cadastro preferido (ex.: o já escolhido como
 * coordenador); na falta dele, o mais antigo. Cadastros sem registro não são
 * agrupados (não há como saber se são a mesma pessoa).
 * Não altera o banco: só decide o que mostrar.
 */
export function unicosPorRegistro<T extends ProfissionalCadastro>(lista: T[], preferidos: (string | null | undefined)[] = []): T[] {
  const pref = new Set(preferidos.filter(Boolean) as string[]);
  const grupos = new Map<string, T[]>();
  const semRegistro: T[] = [];
  for (const p of lista) {
    if (p.ativo === false) continue;
    const k = chaveRegistro(p);
    if (!k) {
      semRegistro.push(p);
      continue;
    }
    const g = grupos.get(k);
    if (g) g.push(p);
    else grupos.set(k, [p]);
  }
  const escolhidos: T[] = [];
  for (const g of grupos.values()) {
    const preferido = g.find((p) => pref.has(p.id));
    if (preferido) {
      escolhidos.push(preferido);
      continue;
    }
    const ordenados = [...g].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id));
    escolhidos.push(ordenados[0]);
  }
  return [...escolhidos, ...semRegistro].sort((a, b) => chaveNome(a.nome).localeCompare(chaveNome(b.nome)));
}

/** Atribuição gravada para um PCMSO (tabela `pcmso_profissionais`). */
export interface AtribuicaoPcmso {
  profissional_id: string;
  atribuicao: Atribuicao;
}

export interface ProfissionalHabilitado {
  id: string;
  nome: string;
  registro: string;
  conselho: Conselho;
  uf: string;
  atribuicoes: Atribuicao[];
}

/**
 * Monta a lista "profissionais habilitados" de um PCMSO: uma linha por
 * profissional (por registro), com todas as suas atribuições.
 * - O coordenador vem do próprio PCMSO (`medico_coordenador_id`).
 * - As demais atribuições vêm de `pcmso_profissionais`.
 * - Ser coordenador NÃO cria um segundo registro de examinador.
 * - Atribuições de cadastros repetidos (mesmo registro) se juntam na mesma linha.
 */
export function montarHabilitados(
  cadastros: ProfissionalCadastro[],
  coordenadorId: string | null | undefined,
  atribuicoes: AtribuicaoPcmso[],
): ProfissionalHabilitado[] {
  const porId = new Map(cadastros.map((c) => [c.id, c]));
  const linhas = new Map<string, ProfissionalHabilitado>();

  const incluir = (id: string, atr: Atribuicao) => {
    const c = porId.get(id);
    if (!c) return;
    const k = chaveRegistro(c) ?? `id:${c.id}`;
    let linha = linhas.get(k);
    if (!linha) {
      const r = lerRegistro(c.crm, c.uf_crm);
      linha = {
        id: c.id,
        nome: padronizarNome(c.nome),
        registro: textoRegistro(c),
        conselho: r?.conselho ?? "OUTRO",
        uf: r?.uf ?? "",
        atribuicoes: [],
      };
      linhas.set(k, linha);
    }
    if (!linha.atribuicoes.includes(atr)) linha.atribuicoes.push(atr);
  };

  if (coordenadorId) incluir(coordenadorId, "coordenador");
  for (const a of atribuicoes) {
    if (a.atribuicao === "coordenador") continue; // o coordenador vem só do PCMSO
    incluir(a.profissional_id, a.atribuicao);
  }

  const lista = [...linhas.values()];
  for (const l of lista) l.atribuicoes.sort((a, b) => ORDEM_ATRIBUICAO.indexOf(a) - ORDEM_ATRIBUICAO.indexOf(b));
  return lista.sort((a, b) => {
    const ca = a.atribuicoes.includes("coordenador") ? 0 : 1;
    const cb = b.atribuicoes.includes("coordenador") ? 0 : 1;
    return ca - cb || chaveNome(a.nome).localeCompare(chaveNome(b.nome));
  });
}

export function textoAtribuicoes(atr: Atribuicao[]): string {
  return atr.map((a) => ROTULO_ATRIBUICAO[a]).join(", ");
}
