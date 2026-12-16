/*
 * Quem pode pedir uma assinatura ICP-Brasil.
 *
 * Por que existe: até aqui a função assinava QUALQUER PDF para QUALQUER
 * pessoa que tivesse a chave pública do site — e essa chave está no
 * navegador de todo visitante. Com ela, alguém de fora conseguia um
 * documento falso assinado com o certificado A1 da empresa, com presunção
 * de veracidade (MP 2.200-2, Art. 10, §1). Achado CRIT-01 da auditoria.
 *
 * A regra agora:
 *   1. precisa de sessão de usuário de verdade (a chave pública sozinha
 *      não é usuário — o Supabase recusa ao conferir o token);
 *   2. a ficha tem de ser de uma empresa que esse usuário enxerga
 *      (`is_empresa_authorized`: super admin ou empresa da lista dele);
 *   3. ele precisa poder EDITAR entregas, que é a base da ação
 *      "Gerar a Ficha de EPI" (`has_permission(..., 'entregas:edit')`).
 *
 * Na dúvida, nega: se a conferência falhar (banco fora, erro de rede), a
 * resposta é "não foi possível conferir", nunca "pode assinar".
 *
 * Sem dependência de npm nem do Deno de propósito, para poder ser testado
 * pelo vitest junto com o resto do sistema.
 */

/** O que a função precisa perguntar ao Supabase. Nos testes, é simulado. */
export interface VerificadorDeAcesso {
  /** Id do usuário dono do token, ou null se o token não é de um usuário. */
  usuarioDoToken(token: string): Promise<string | null>;
  /** O usuário enxerga esta empresa? */
  empresaAutorizada(userId: string, empresaId: string): Promise<boolean>;
  /** O usuário tem esta permissão de módulo? */
  temPermissao(userId: string, permissao: string): Promise<boolean>;
}

export type ResultadoAutorizacao =
  | { ok: true; userId: string; empresaId: string }
  | { ok: false; status: 400 | 401 | 403 | 503; erro: string };

/** Permissão exigida: a mesma base da ação "Gerar a Ficha de EPI". */
export const PERMISSAO_ASSINAR = "entregas:edit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O token do cabeçalho Authorization, sem o "Bearer ". Vazio se não houver. */
export function extrairToken(cabecalho: string | null | undefined): string {
  const valor = (cabecalho ?? "").trim();
  const m = /^Bearer\s+(.+)$/i.exec(valor);
  return m ? m[1].trim() : "";
}

export async function autorizarAssinatura(
  cabecalhoAuthorization: string | null | undefined,
  empresaId: unknown,
  verificador: VerificadorDeAcesso,
): Promise<ResultadoAutorizacao> {
  const token = extrairToken(cabecalhoAuthorization);
  if (!token) {
    return { ok: false, status: 401, erro: "Entre no sistema para assinar a ficha." };
  }

  let userId: string | null;
  try {
    userId = await verificador.usuarioDoToken(token);
  } catch {
    userId = null;
  }
  if (!userId) {
    return { ok: false, status: 401, erro: "Sessão inválida ou expirada. Entre de novo no sistema." };
  }

  /*
   * Tela antiga (guardada no cache do celular) ainda não manda a empresa.
   * A ficha sai do mesmo jeito, só sem o certificado — e a mensagem diz o
   * que fazer, em vez de um "erro 400" que ninguém entende.
   */
  if (typeof empresaId !== "string" || !UUID.test(empresaId)) {
    return {
      ok: false,
      status: 400,
      erro: "Atualize a página (feche e abra o sistema) para a ficha sair com assinatura ICP-Brasil.",
    };
  }

  try {
    const [daEmpresa, podeEditar] = await Promise.all([
      verificador.empresaAutorizada(userId, empresaId),
      verificador.temPermissao(userId, PERMISSAO_ASSINAR),
    ]);
    if (daEmpresa !== true || podeEditar !== true) {
      return { ok: false, status: 403, erro: "Sem permissão para assinar fichas desta empresa." };
    }
  } catch {
    return { ok: false, status: 503, erro: "Não foi possível conferir a permissão agora. Tente de novo." };
  }

  return { ok: true, userId, empresaId };
}
