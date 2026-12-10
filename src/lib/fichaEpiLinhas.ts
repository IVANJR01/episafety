/**
 * Quais linhas a Ficha de EPI imprime, e a data de devolução de cada uma.
 *
 * A devolução fica gravada no banco como um registro à parte (tipo
 * "devolucao"), para a trilha de auditoria e o estoque. Na ficha, porém,
 * ela saía como uma linha nova — "Motivo: Devolução", assinatura em branco —
 * logo abaixo da entrega original, que já mostrava a mesma data na coluna
 * Devolução. Para o fiscal, a ficha parecia ter entregas sem assinatura.
 *
 * O modelo de ficha da NR-6 não tem linha de devolução: a devolução é a
 * coluna "Devolução" da linha da entrega. Então:
 *  - a entrega devolvida/substituída recebe a data do registro que a
 *    encerrou (o primeiro posterior a ela, do mesmo EPI);
 *  - o registro de devolução que encontrou a sua entrega sai da ficha;
 *  - a substituição continua: ela é uma entrega nova e tem assinatura;
 *  - devolução sem entrega correspondente (entrega apagada) continua
 *    aparecendo — sumir com ela esconderia um movimento de verdade.
 *
 * Movimentação de EPI (substituição, perda e dano com entrega_origem_id):
 *  - o vínculo diz exatamente de qual entrega cada uma saiu, então ela nunca
 *    é usada para fechar OUTRA entrega pelo critério de "primeira posterior";
 *  - a entrega encerrada por elas (substituída, perdida, danificada) recebe a
 *    data da última delas;
 *  - a entrega ainda ativa com parte já baixada mostra o SALDO (em_posse):
 *    "2 (1 c/ ele)" na coluna de quantidade.
 *
 * Revisão 4: devoluções ligadas à entrega (parciais, do saldo, descarte e o
 * retorno do desligamento) também gravam entrega_origem_id. Elas contam no
 * saldo, a entrega encerrada por elas recebe a data da última, e a linha de
 * devolução sai da ficha (é a coluna "Devolução" da entrega, como sempre).
 */
export interface MovimentoDaFicha {
  id: string;
  epi_id: string;
  data: string;
  created_at: string;
  tipo: string;
  status: string;
  quantidade?: number;
  /** Entrega de que esta substituição, perda ou dano saiu (movimentação de EPI). */
  entrega_origem_id?: string | null;
  /** A trilha de auditoria da devolução/descarte traz "Entrega origem: <id>". */
  observacao?: string | null;
}

const BAIXA = new Set(["substituicao", "perda", "dano", "devolucao"]);
const ENCERRADA_POR_BAIXA = new Set(["substituido", "perdido", "danificado", "devolvido"]);

const ENCERRADA = new Set(["devolvido", "substituido"]);
const ENCERRA = new Set(["devolucao", "substituicao"]);

export function linhasDaFicha<T extends MovimentoDaFicha>(
  movimentos: T[],
  caDoEpi: (epiId: string) => string | null | undefined,
): (T & { data_devolucao: string | null; em_posse: number | null })[] {
  const mesmoEpi = (a: T, b: T) => {
    if (a.epi_id === b.epi_id) return true;
    const ca = caDoEpi(a.epi_id);
    return !!ca && ca === caDoEpi(b.epi_id);
  };
  const porCriacao = [...movimentos].sort((a, b) => a.created_at.localeCompare(b.created_at));
  /* Baixas ligadas (movimentação de EPI), por entrega de origem. */
  const baixasDe = new Map<string, T[]>();
  for (const m of porCriacao) {
    if (m.entrega_origem_id && BAIXA.has(m.tipo)) {
      baixasDe.set(m.entrega_origem_id, [...(baixasDe.get(m.entrega_origem_id) ?? []), m]);
    }
  }
  /* Cada registro de devolução/substituição encerra uma entrega só. */
  const usados = new Set<string>();
  const dataDevolucao = new Map<string, string>();
  for (const e of porCriacao) {
    const ligadas = baixasDe.get(e.id) ?? [];
    if (ligadas.length > 0 && e.tipo !== "devolucao" && ENCERRADA_POR_BAIXA.has(e.status)) {
      /* Fechada pela movimentação: a data é a da última baixa ligada a ela.
         O descarte que a tela antiga grava junto (devolução de quantidade 0
         com "Entrega origem: <id>") é desta entrega e sai da ficha. */
      dataDevolucao.set(e.id, ligadas[ligadas.length - 1].data);
      const descarte = porCriacao.find((o) => o.tipo === "devolucao" && !usados.has(o.id) &&
        !!o.observacao && o.observacao.includes(`Entrega origem: ${e.id}`));
      if (descarte) usados.add(descarte.id);
      continue;
    }
    if (!ENCERRADA.has(e.status) || e.tipo === "devolucao") continue;
    const fim = porCriacao.find((o) =>
      o.id !== e.id && !usados.has(o.id) && ENCERRA.has(o.tipo) && !o.entrega_origem_id &&
      o.created_at > e.created_at && mesmoEpi(e, o));
    if (fim) usados.add(fim.id);
    dataDevolucao.set(e.id, fim?.data ?? e.data);
  }
  const emPosse = (m: T): number | null => {
    const ligadas = baixasDe.get(m.id);
    if (!ligadas || m.status !== "ativo" || typeof m.quantidade !== "number") return null;
    const saiu = ligadas.reduce((t, l) => t + (Number(l.quantidade) || 0), 0);
    return Math.max(m.quantidade - saiu, 0);
  };
  const ids = new Set(movimentos.map((m) => m.id));
  /* Devolução ligada a uma entrega que está na ficha: é a coluna Devolução dela. */
  const devolucaoDaFicha = (m: T) =>
    m.tipo === "devolucao" && (usados.has(m.id) || (!!m.entrega_origem_id && ids.has(m.entrega_origem_id)));
  return movimentos
    .filter((m) => !devolucaoDaFicha(m))
    .map((m) => ({ ...m, data_devolucao: dataDevolucao.get(m.id) ?? null, em_posse: emPosse(m) }));
}

/**
 * O complemento da coluna "Qtde" da ficha: quando parte da entrega já saiu
 * por substituição, perda, dano ou devolução parcial, o saldo que ainda está com o trabalhador
 * ("1 c/ ele"). Sem baixa parcial, nada (a coluna fica como sempre foi).
 */
export function saldoDaLinha(linha: { quantidade: number; em_posse?: number | null }): string | null {
  if (typeof linha.em_posse !== "number" || linha.em_posse === linha.quantidade) return null;
  return `${linha.em_posse} c/ ele`;
}
