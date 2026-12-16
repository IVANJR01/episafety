/*
 * Conferência entre o repositório e as Edge Functions publicadas.
 *
 * As funções de borda rodam no Supabase e são publicadas à parte do site.
 * Já aconteceu de o código daqui e o publicado ficarem diferentes (função
 * publicada com endereço errado, função chamada pela tela que nunca foi
 * publicada, opção de login trocada). Estas funções leem o config.toml, o
 * retrato das publicadas e o código das telas para o teste apontar a
 * diferença antes de alguém publicar.
 */

/** Lê do config.toml quais funções têm verify_jwt definido, e com que valor. */
export function verifyJwtDoConfig(toml: string): Record<string, boolean> {
  const resultado: Record<string, boolean> = {};
  let atual: string | null = null;
  for (const linhaBruta of toml.split(/\r?\n/)) {
    const linha = linhaBruta.replace(/#.*$/, "").trim();
    if (!linha) continue;
    const secao = linha.match(/^\[functions\.([a-z0-9-]+)\]$/);
    if (secao) { atual = secao[1]; continue; }
    if (linha.startsWith("[")) { atual = null; continue; }
    const valor = linha.match(/^verify_jwt\s*=\s*(true|false)$/);
    if (valor && atual) resultado[atual] = valor[1] === "true";
  }
  return resultado;
}

/** Endereços de função que um código-fonte chama: invoke com o nome entre aspas, ou o caminho functions-barra-v1. */
export function funcoesChamadas(fonte: string): string[] {
  const achadas = new Set<string>();
  for (const m of fonte.matchAll(/functions\.invoke\(\s*["'`]([a-z0-9-]+)["'`]/g)) achadas.add(m[1]);
  for (const m of fonte.matchAll(/functions\/v1\/([a-z0-9-]+)/g)) achadas.add(m[1]);
  return [...achadas].sort();
}

/** A função só aceita chamada do agendamento (confere chave própria no cabeçalho). */
export function chamadaPeloAgendamento(fonte: string): boolean {
  return /x-chave-backup|x-cron-secret/.test(fonte);
}
