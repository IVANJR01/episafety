/*
 * Quem pode usar as funções de IA (achado ALTO-04 da auditoria).
 *
 * Valem para: nr-chatbot (assistente de NR), parse-pgr e parse-pcmso
 * (leitura de PGR/PCMSO) e analyze-certificate (análise de certificado).
 *
 * Por que existe: essas funções nunca tinham sido publicadas e, do jeito que
 * estavam escritas, aceitariam a chave pública do site — que está no
 * navegador de qualquer visitante. Publicadas assim, qualquer pessoa de fora
 * poderia gastar os créditos de IA da conta, e a análise de certificado
 * ainda leria e gravaria dados de QUALQUER empresa cujo id recebesse.
 *
 * A regra:
 *   1. precisa de sessão de usuário de verdade (a chave pública não é usuário);
 *   2. quando o pedido fala de uma empresa, o usuário tem de enxergá-la
 *      (`is_empresa_authorized`: super admin ou empresa da lista dele);
 *   3. quando fala de um colaborador, ele tem de ser daquela empresa;
 *   4. arquivo e conversa têm tamanho máximo (cada envio gasta crédito).
 *
 * Na dúvida, nega: se a conferência falhar, a resposta é "não foi possível
 * conferir", nunca "pode".
 *
 * Sem dependência de npm nem do Deno, para ser testado pelo vitest.
 */
import { ERRO_CONFERIR, extrairToken } from "./gestaoUsuarios.ts";

/** O que a regra precisa perguntar ao Supabase. Nos testes, é simulado. */
export interface VerificadorIa {
  /** Id do usuário dono do token, ou null se o token não é de um usuário. */
  usuarioDoToken(token: string): Promise<string | null>;
  /** O usuário enxerga esta empresa? */
  empresaAutorizada(userId: string, empresaId: string): Promise<boolean>;
  /** Empresa do colaborador, ou null se ele não existe. */
  empresaDoColaborador(funcionarioId: string): Promise<string | null>;
}

export type NegadoIa = { ok: false; status: 400 | 401 | 403 | 413 | 503; erro: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PDF maior que isto não vai para a IA (custo e tempo). */
export const TAMANHO_MAX_ARQUIVO_BYTES = 15 * 1024 * 1024;
/** Assistente de NR: quantas mensagens da conversa vão para a IA, e o tamanho de cada uma. */
export const MAX_MENSAGENS = 30;
export const MAX_CARACTERES_MENSAGEM = 8000;
/** Texto colado de PGR/PCMSO. */
export const MAX_CARACTERES_TEXTO = 400_000;

/** Passo 1: sessão de usuário de verdade. */
export async function exigirUsuario(
  cabecalhoAuthorization: string | null | undefined,
  v: VerificadorIa,
): Promise<{ ok: true; userId: string } | NegadoIa> {
  const token = extrairToken(cabecalhoAuthorization);
  if (!token) return { ok: false, status: 401, erro: "Entre no sistema para usar a IA." };
  let userId: string | null;
  try {
    userId = await v.usuarioDoToken(token);
  } catch {
    return { ok: false, status: 503, erro: ERRO_CONFERIR };
  }
  if (!userId) return { ok: false, status: 401, erro: "Sessão inválida ou expirada. Entre de novo no sistema." };
  return { ok: true, userId };
}

/**
 * Passos 2 e 3: empresa e colaborador do pedido.
 * Sem empresa nem colaborador, não há o que conferir (análise avulsa, que
 * não lê nem grava nada do banco).
 */
export async function exigirEmpresa(
  userId: string,
  empresaId: string | null | undefined,
  funcionarioId: string | null | undefined,
  v: VerificadorIa,
): Promise<{ ok: true; empresaId: string | null; funcionarioId: string | null } | NegadoIa> {
  const emp = (empresaId ?? "").trim();
  const func = (funcionarioId ?? "").trim();
  if (!emp && !func) return { ok: true, empresaId: null, funcionarioId: null };
  if (!emp) return { ok: false, status: 400, erro: "Escolha a empresa antes de analisar o documento do colaborador." };
  if (!UUID.test(emp) || (func && !UUID.test(func))) {
    return { ok: false, status: 400, erro: "Empresa ou colaborador inválido. Atualize a página e tente de novo." };
  }
  try {
    if ((await v.empresaAutorizada(userId, emp)) !== true) {
      return { ok: false, status: 403, erro: "Sem permissão para esta empresa." };
    }
    if (func && (await v.empresaDoColaborador(func)) !== emp) {
      return { ok: false, status: 403, erro: "Este colaborador não é da empresa escolhida." };
    }
  } catch {
    return { ok: false, status: 503, erro: ERRO_CONFERIR };
  }
  return { ok: true, empresaId: emp, funcionarioId: func || null };
}

/** Passo 4: tamanho do arquivo. */
export function arquivoPermitido(bytes: number): true | NegadoIa {
  if (bytes > TAMANHO_MAX_ARQUIVO_BYTES) {
    return { ok: false, status: 413, erro: "Arquivo grande demais para a IA (máximo 15 MB)." };
  }
  return true;
}

/** Passo 4: tamanho do texto colado. */
export function textoPermitido(texto: unknown): true | NegadoIa {
  if (typeof texto === "string" && texto.length > MAX_CARACTERES_TEXTO) {
    return { ok: false, status: 413, erro: "Texto grande demais para a IA. Envie o PDF em vez de colar o texto." };
  }
  return true;
}

export type MensagemChat = { role: "user" | "assistant"; content: string };

/**
 * Passo 4 do assistente: só mensagens de pessoa ou da própria IA, em texto,
 * com tamanho limitado. Mensagem "system" vinda do navegador é descartada —
 * as regras do assistente quem dá é o servidor.
 */
export function mensagensDoChat(entrada: unknown): { ok: true; mensagens: MensagemChat[] } | NegadoIa {
  if (!Array.isArray(entrada) || entrada.length === 0) {
    return { ok: false, status: 400, erro: "Mensagens são obrigatórias" };
  }
  const mensagens: MensagemChat[] = [];
  for (const m of entrada.slice(-MAX_MENSAGENS)) {
    const papel = (m as { role?: unknown })?.role;
    const texto = (m as { content?: unknown })?.content;
    if ((papel !== "user" && papel !== "assistant") || typeof texto !== "string") continue;
    if (texto.length > MAX_CARACTERES_MENSAGEM) {
      return { ok: false, status: 413, erro: "Mensagem longa demais. Divida a pergunta em partes menores." };
    }
    mensagens.push({ role: papel, content: texto });
  }
  if (mensagens.length === 0) return { ok: false, status: 400, erro: "Mensagens são obrigatórias" };
  return { ok: true, mensagens };
}
