/**
 * Busca global do cabeçalho.
 *
 * Só leitura, sob demanda, pelo cliente Supabase atual. A permissão de cada
 * entidade é conferida antes de montar a consulta: sem Visualizar, a
 * consulta daquela entidade não sai.
 */

export const BUSCA_MIN_CHARS = 2;
export const BUSCA_DEBOUNCE_MS = 300;
export const BUSCA_LIMITE_POR_ENTIDADE = 5;
export const BUSCA_LIMITE_TOTAL = 25;
export const BUSCA_TIMEOUT_MS = 10_000;
export const BUSCA_CANDIDATOS = 20;

export const STATUS_PGR = [
  "rascunho",
  "em_revisao",
  "em_revisao_tecnica",
  "aguardando_aprovacao",
  "aguardando_assinatura",
  "vigente",
  "substituido",
  "arquivado",
] as const;

export type EntidadeBusca = "colaborador" | "aso" | "empresa" | "pgr" | "documento";

export const MODULO_DA_ENTIDADE: Record<EntidadeBusca, string> = {
  colaborador: "cadastro_funcionarios",
  aso: "aso",
  empresa: "cadastro_empresas",
  pgr: "pgr",
  documento: "arquivo_digital",
};

export const ROTULO_DA_ENTIDADE: Record<EntidadeBusca, string> = {
  colaborador: "Colaboradores",
  aso: "ASO",
  empresa: "Empresas",
  pgr: "PGR",
  documento: "Documentos",
};

export const TELA_DA_ENTIDADE: Record<EntidadeBusca, string> = {
  colaborador: "/cadastro/funcionarios",
  aso: "/aso?aba=asos",
  empresa: "/cadastro/empresas",
  pgr: "/pgr",
  documento: "/arquivo-digital/historico",
};

export interface EmpresaBusca {
  id: string;
  nome: string;
}

export interface ContextoBusca {
  empresaId: string | null;
  empresaScopeIds: string[];
  isSuperAdmin: boolean;
  canAccess: (moduleKey: string) => boolean;
  empresas: EmpresaBusca[];
}

export interface ItemBusca {
  id: string;
  entidade: EntidadeBusca;
  titulo: string;
  detalhe: string;
  href: string | null;
  empresaId?: string;
}

export interface GrupoBusca {
  entidade: EntidadeBusca;
  itens: ItemBusca[];
  carregando: boolean;
  erro: boolean;
}

export interface ClienteBusca {
  from: (tabela: string) => any;
}

/** Tira a pontuação e reinsere pontos e traço no padrão gravado, inclusive em termo parcial. */
export function formatarCpfParaBusca(termo: string): string | null {
  const digitos = termo.replace(/\D/g, "");
  if (!digitos) return null;
  const d = digitos.slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** Mostra só o miolo do CPF. Nunca devolve o número inteiro. */
export function mascararCpf(cpf: string | null | undefined): string {
  if (!cpf) return "";
  const d = cpf.replace(/\D/g, "");
  if (d.length < 5) return "***.***.***-**";
  const meio = d.length >= 9 ? `${d.slice(3, 6)}.${d.slice(6, 9)}` : d.slice(3, Math.min(d.length - 2, 9));
  return `***.${meio}-**`;
}

export function termoPareceCpf(termo: string): boolean {
  const limpo = termo.trim();
  if (!limpo) return false;
  return /^[\d.\-\s]+$/.test(limpo) && /\d/.test(limpo);
}

export function entidadesPermitidas(canAccess: (moduleKey: string) => boolean): EntidadeBusca[] {
  return (Object.keys(MODULO_DA_ENTIDADE) as EntidadeBusca[]).filter((entidade) =>
    canAccess(MODULO_DA_ENTIDADE[entidade]),
  );
}

export function destinoDoColaborador(id: string, canAccess: (moduleKey: string) => boolean): string {
  return canAccess("arquivo_digital") ? `/arquivo-digital/dossie/${id}` : "/cadastro/funcionarios";
}

function escaparIlike(valor: string): string {
  return valor.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_").replace(/"/g, "");
}

function padraoIlike(valor: string): string {
  return `%${escaparIlike(valor)}%`;
}

function relevancia(texto: string, termo: string): number {
  const a = texto.toLocaleLowerCase("pt-BR");
  const b = termo.toLocaleLowerCase("pt-BR");
  if (a.startsWith(b)) return 0;
  if (a.includes(b)) return 1;
  return 2;
}

function ordenarELimitar<T>(itens: T[], texto: (item: T) => string, termo: string): T[] {
  return [...itens]
    .sort((a, b) => relevancia(texto(a), termo) - relevancia(texto(b), termo) || texto(a).localeCompare(texto(b), "pt-BR"))
    .slice(0, BUSCA_LIMITE_POR_ENTIDADE);
}

function aplicarEscopo(consulta: any, ctx: ContextoBusca) {
  if (ctx.empresaScopeIds.length && !ctx.isSuperAdmin) return consulta.in("empresa_id", ctx.empresaScopeIds);
  if (ctx.empresaId) return consulta.eq("empresa_id", ctx.empresaId);
  return consulta;
}

interface RespostaConsulta {
  data: unknown;
  error: unknown;
}

async function comPrazo(promessa: PromiseLike<RespostaConsulta>, signal?: AbortSignal): Promise<RespostaConsulta> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("prazo")), BUSCA_TIMEOUT_MS);
  });
  const abortado = new Promise<never>((_, reject) => {
    if (!signal) return;
    if (signal.aborted) reject(new Error("abortado"));
    signal.addEventListener("abort", () => reject(new Error("abortado")), { once: true });
  });
  try {
    return await Promise.race(signal ? [promessa, prazo, abortado] : [promessa, prazo]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function grupoVazio(entidade: EntidadeBusca, carregando = false): GrupoBusca {
  return { entidade, itens: [], carregando, erro: false };
}

async function buscarColaboradores(cliente: ClienteBusca, termo: string, ctx: ContextoBusca, signal?: AbortSignal): Promise<ItemBusca[]> {
  const cpf = formatarCpfParaBusca(termo);
  const filtros = [`nome.ilike."${padraoIlike(termo)}"`, `matricula.ilike."${padraoIlike(termo)}"`];
  if (cpf) filtros.push(`cpf.ilike."${padraoIlike(cpf)}"`);
  let q = cliente.from("funcionarios").select("id, nome, matricula, cpf");
  q = aplicarEscopo(q, ctx);
  q = q.or(filtros.join(",")).limit(BUSCA_CANDIDATOS);
  if (signal && typeof q.abortSignal === "function") q = q.abortSignal(signal);
  const { data, error } = await comPrazo(q, signal);
  if (error) throw error;
  const linhas = (data || []) as { id: string; nome: string; matricula: string | null; cpf: string | null }[];
  return ordenarELimitar(linhas, (l) => l.nome || "", termo).map((l) => ({
    id: l.id,
    entidade: "colaborador" as const,
    titulo: l.nome,
    detalhe: [l.matricula, mascararCpf(l.cpf)].filter(Boolean).join(" · "),
    href: destinoDoColaborador(l.id, ctx.canAccess),
  }));
}

async function buscarAsos(cliente: ClienteBusca, termo: string, ctx: ContextoBusca, signal?: AbortSignal): Promise<ItemBusca[]> {
  if (!ctx.empresaId) return [];
  const cpf = formatarCpfParaBusca(termo);
  const vistos = new Map<string, { id: string; numero_aso: string | null; funcionarios: { nome: string | null; cpf: string | null } | null }>();

  const guardar = (linhas: any[]) => {
    for (const linha of linhas) {
      if (!linha?.id || vistos.has(linha.id)) continue;
      const pessoa = Array.isArray(linha.funcionarios) ? linha.funcionarios[0] : linha.funcionarios;
      vistos.set(linha.id, { ...linha, funcionarios: pessoa || null });
    }
  };

  let porNumero = cliente.from("asos")
    .select("id, numero_aso, funcionarios:funcionario_id(nome, cpf)")
    .eq("empresa_id", ctx.empresaId)
    .ilike("numero_aso", padraoIlike(termo))
    .limit(BUSCA_CANDIDATOS);
  if (signal && typeof porNumero.abortSignal === "function") porNumero = porNumero.abortSignal(signal);
  const filtrosNome = [`nome.ilike."${padraoIlike(termo)}"`];
  if (cpf) filtrosNome.push(`cpf.ilike."${padraoIlike(cpf)}"`);
  let porPessoa = cliente.from("asos")
    .select("id, numero_aso, funcionarios:funcionario_id!inner(nome, cpf)")
    .eq("empresa_id", ctx.empresaId)
    .or(filtrosNome.join(","), { foreignTable: "funcionarios" })
    .limit(BUSCA_CANDIDATOS);
  if (signal && typeof porPessoa.abortSignal === "function") porPessoa = porPessoa.abortSignal(signal);
  const [numero, pessoa] = await Promise.all([comPrazo(porNumero, signal), comPrazo(porPessoa, signal)]);
  if (numero.error) throw numero.error;
  if (pessoa.error) throw pessoa.error;
  guardar((numero.data || []) as { id?: string; numero_aso: string | null; funcionarios: { nome: string | null; cpf: string | null } | { nome: string | null; cpf: string | null }[] | null }[]);
  guardar((pessoa.data || []) as { id?: string; numero_aso: string | null; funcionarios: { nome: string | null; cpf: string | null } | { nome: string | null; cpf: string | null }[] | null }[]);

  const linhas = [...vistos.values()];
  return ordenarELimitar(linhas, (l) => `${l.numero_aso || ""} ${l.funcionarios?.nome || ""}`, termo).map((l) => ({
    id: l.id,
    entidade: "aso" as const,
    titulo: l.numero_aso ? `ASO ${l.numero_aso}` : "ASO",
    detalhe: [l.funcionarios?.nome, mascararCpf(l.funcionarios?.cpf)].filter(Boolean).join(" · "),
    href: "/aso?aba=asos",
  }));
}

function buscarEmpresas(termo: string, ctx: ContextoBusca): ItemBusca[] {
  const alvo = termo.toLocaleLowerCase("pt-BR");
  const linhas = ctx.empresas.filter((e) => e.nome.toLocaleLowerCase("pt-BR").includes(alvo));
  return ordenarELimitar(linhas, (e) => e.nome, termo).map((e) => ({
    id: e.id,
    entidade: "empresa" as const,
    titulo: e.nome,
    detalhe: "Trocar empresa ativa",
    href: null,
    empresaId: e.id,
  }));
}

async function buscarPgrs(cliente: ClienteBusca, termo: string, ctx: ContextoBusca, signal?: AbortSignal): Promise<ItemBusca[]> {
  const filtros = [`resp_tec_nome.ilike."${padraoIlike(termo)}"`];
  const status = STATUS_PGR.filter((s) => s.includes(termo.toLocaleLowerCase("pt-BR")));
  if (status.length) filtros.push(`status.in.(${status.join(",")})`);
  // `versao` é inteiro. Um CPF só com dígitos estoura o inteiro e derruba a consulta.
  const versao = termo.trim();
  if (/^\d{1,6}$/.test(versao) && Number(versao) <= 2147483647) filtros.push(`versao.eq.${versao}`);
  let q = cliente.from("pgr_documentos").select("id, resp_tec_nome, status, versao");
  q = aplicarEscopo(q, ctx);
  q = q.or(filtros.join(",")).limit(BUSCA_CANDIDATOS);
  if (signal && typeof q.abortSignal === "function") q = q.abortSignal(signal);
  const { data, error } = await comPrazo(q, signal);
  if (error) throw error;
  const linhas = (data || []) as { id: string; resp_tec_nome: string | null; status: string; versao: number }[];
  return ordenarELimitar(linhas, (l) => `${l.resp_tec_nome || ""} ${l.status} ${l.versao}`, termo).map((l) => ({
    id: l.id,
    entidade: "pgr" as const,
    titulo: `PGR versão ${l.versao}`,
    detalhe: [l.status, l.resp_tec_nome].filter(Boolean).join(" · "),
    href: `/pgr/${l.id}`,
  }));
}

async function buscarDocumentos(cliente: ClienteBusca, termo: string, ctx: ContextoBusca, signal?: AbortSignal): Promise<ItemBusca[]> {
  let pessoas = cliente.from("funcionarios").select("id, nome");
  pessoas = aplicarEscopo(pessoas, ctx);
  pessoas = pessoas.ilike("nome", padraoIlike(termo)).limit(BUSCA_CANDIDATOS);
  if (signal && typeof pessoas.abortSignal === "function") pessoas = pessoas.abortSignal(signal);
  let porTipo = cliente.from("internal_documents_situacao")
    .select("id, colaborador_id, tipo_nome")
    .not("colaborador_id", "is", null)
    .ilike("tipo_nome", padraoIlike(termo))
    .limit(BUSCA_CANDIDATOS);
  porTipo = aplicarEscopo(porTipo, ctx);
  if (signal && typeof porTipo.abortSignal === "function") porTipo = porTipo.abortSignal(signal);
  const [nomes, tipos] = await Promise.all([comPrazo(pessoas, signal), comPrazo(porTipo, signal)]);
  if (nomes.error) throw nomes.error;
  if (tipos.error) throw tipos.error;
  const porId = new Map<string, string>(((nomes.data || []) as { id: string; nome: string }[]).map((f) => [f.id, f.nome]));

  const vistos = new Map<string, { id: string; colaborador_id: string; tipo_nome: string | null }>();
  for (const linha of (tipos.data || []) as { id: string; colaborador_id: string | null; tipo_nome: string | null }[]) {
    if (linha.colaborador_id) vistos.set(linha.id, { id: linha.id, colaborador_id: linha.colaborador_id, tipo_nome: linha.tipo_nome });
  }

  const ids = [...porId.keys()];
  if (ids.length) {
    let porPessoa = cliente.from("internal_documents_situacao")
      .select("id, colaborador_id, tipo_nome")
      .not("colaborador_id", "is", null)
      .in("colaborador_id", ids)
      .limit(BUSCA_CANDIDATOS);
    porPessoa = aplicarEscopo(porPessoa, ctx);
    if (signal && typeof porPessoa.abortSignal === "function") porPessoa = porPessoa.abortSignal(signal);
    const docs = await comPrazo(porPessoa, signal);
    if (docs.error) throw docs.error;
    for (const linha of (docs.data || []) as { id: string; colaborador_id: string | null; tipo_nome: string | null }[]) {
      if (linha.colaborador_id) vistos.set(linha.id, { id: linha.id, colaborador_id: linha.colaborador_id, tipo_nome: linha.tipo_nome });
    }
  }

  const faltando = [...new Set([...vistos.values()].map((d) => d.colaborador_id).filter((id) => !porId.has(id)))];
  if (faltando.length) {
    let nomesFaltando = cliente.from("funcionarios").select("id, nome").in("id", faltando);
    nomesFaltando = aplicarEscopo(nomesFaltando, ctx);
    if (signal && typeof nomesFaltando.abortSignal === "function") nomesFaltando = nomesFaltando.abortSignal(signal);
    const extra = await comPrazo(nomesFaltando, signal);
    if (extra.error) throw extra.error;
    for (const f of (extra.data || []) as { id: string; nome: string }[]) porId.set(f.id, f.nome);
  }

  const linhas = [...vistos.values()];
  return ordenarELimitar(linhas, (l) => `${l.tipo_nome || ""} ${porId.get(l.colaborador_id) || ""}`, termo).map((l) => ({
    id: l.id,
    entidade: "documento" as const,
    titulo: l.tipo_nome || "Documento",
    detalhe: porId.get(l.colaborador_id) || "",
    href: `/arquivo-digital/dossie/${l.colaborador_id}`,
  }));
}

export async function buscarEntidade(
  entidade: EntidadeBusca,
  cliente: ClienteBusca,
  termo: string,
  ctx: ContextoBusca,
  signal?: AbortSignal,
): Promise<GrupoBusca> {
  if (!ctx.canAccess(MODULO_DA_ENTIDADE[entidade])) return grupoVazio(entidade);
  try {
    let itens: ItemBusca[] = [];
    if (entidade === "colaborador") itens = await buscarColaboradores(cliente, termo, ctx, signal);
    else if (entidade === "aso") itens = await buscarAsos(cliente, termo, ctx, signal);
    else if (entidade === "empresa") itens = buscarEmpresas(termo, ctx);
    else if (entidade === "pgr") itens = await buscarPgrs(cliente, termo, ctx, signal);
    else itens = await buscarDocumentos(cliente, termo, ctx, signal);
    return { entidade, itens, carregando: false, erro: false };
  } catch (erro) {
    if (signal?.aborted || (erro instanceof Error && erro.message === "abortado")) {
      return grupoVazio(entidade);
    }
    return { entidade, itens: [], carregando: false, erro: true };
  }
}

export async function buscarGlobal(
  cliente: ClienteBusca,
  termo: string,
  ctx: ContextoBusca,
  signal?: AbortSignal,
): Promise<GrupoBusca[]> {
  const permitidas = entidadesPermitidas(ctx.canAccess);
  const grupos = await Promise.all(permitidas.map((entidade) => buscarEntidade(entidade, cliente, termo, ctx, signal)));
  let restante = BUSCA_LIMITE_TOTAL;
  return grupos.map((grupo) => {
    const itens = grupo.itens.slice(0, restante);
    restante -= itens.length;
    return { ...grupo, itens };
  });
}
