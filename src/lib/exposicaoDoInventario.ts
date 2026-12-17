/**
 * Como a exposição de um risco do inventário aparece em QUALQUER lugar:
 * tela do inventário, PDF e planilha do PGR, Ordem de Serviço.
 *
 * Por que existe (dezembro/2026): o mesmo risco saía com três respostas.
 * O inventário guarda duas colunas:
 *   - `tipo_exposicao`: lista fechada do banco (continua, intermitente,
 *     eventual, nao_aplicavel). Na importação ela fica "continua" para quase tudo;
 *   - `tempo_exposicao`: texto livre, o que o técnico escolheu ("Ocasional",
 *     "Habitual", "Contínuo").
 * A tela mostrava `tempo_exposicao` e, quando vazio, o valor cru
 * ("continua"). O PDF do PGR mostrava `tempo_exposicao` e, quando vazio,
 * "Permanente". A Ordem de Serviço só lia `tipo_exposicao`. Resultado: o
 * risco "Psicossociais" do GES-02 aparecia como "Ocasional" na tela e
 * "Contínua" na OS.
 *
 * A regra única: o que o técnico escreveu vale; sem isso, o rótulo do tipo,
 * na palavra que o PGR usa.
 */

/** Rótulo de cada valor de `tipo_exposicao`, na palavra do PGR. */
export const ROTULO_TIPO_EXPOSICAO: Record<string, string> = {
  continua: "Permanente",
  intermitente: "Intermitente",
  eventual: "Eventual",
  nao_aplicavel: "",
};

export function exposicaoDoInventario(item: {
  tempo_exposicao?: string | null;
  tipo_exposicao?: string | null;
}): string {
  const escrito = (item?.tempo_exposicao || "").trim();
  if (escrito) return escrito;
  const tipo = (item?.tipo_exposicao || "").trim();
  if (!tipo) return "";
  return tipo in ROTULO_TIPO_EXPOSICAO ? ROTULO_TIPO_EXPOSICAO[tipo] : tipo;
}
