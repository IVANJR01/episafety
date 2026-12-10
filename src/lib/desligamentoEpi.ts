/**
 * Regras da baixa de EPI no desligamento do trabalhador.
 *
 * Por que isto existe: a tela de desligamento devolvia ao estoque a
 * quantidade ORIGINAL de cada entrega ativa. Com a movimentação de EPI uma
 * entrega pode estar parcialmente baixada (ex.: entregue 2, 1 perdida) e
 * continuar ativa com o resto. Devolver 2 poria no estoque uma peça que foi
 * perdida. Aqui a quantidade é sempre o SALDO da entrega.
 *
 * Sem banco e sem React: recebe o que a tela leu e devolve o que gravar.
 */
import { saldoDaEntrega, type BaixasPorEntrega } from "@/lib/movimentacaoEpi";

export type AcaoDoDesligamento = "retorno" | "descarte" | "nao_devolvido";

export interface EntregaDoDesligamento {
  id: string;
  epi_id: string;
  quantidade: number;
}

/** As entregas ativas com o saldo de cada uma (o que ainda está com o trabalhador). */
export function comSaldo<T extends EntregaDoDesligamento>(entregas: T[], baixas: BaixasPorEntrega = {}): (T & { saldo: number })[] {
  return entregas.map((e) => ({ ...e, saldo: saldoDaEntrega(e, baixas) }));
}

/** Texto da quantidade na tela e no termo: "2" ou "1 de 2" quando já saiu parte. */
export function textoDoSaldo(e: { quantidade: number; saldo: number }): string {
  return e.saldo === e.quantidade ? String(e.quantidade) : `${e.saldo} de ${e.quantidade}`;
}

/**
 * A linha de devolução que o desligamento grava para o item "retorno ao
 * estoque": a quantidade é o saldo, nunca a quantidade original.
 */
export function devolucaoDoDesligamento(entrada: {
  funcionarioId: string;
  entrega: EntregaDoDesligamento & { saldo: number };
  data: string;
  empresaId: string | null;
}) {
  return {
    funcionario_id: entrada.funcionarioId,
    epi_id: entrada.entrega.epi_id,
    quantidade: entrada.entrega.saldo,
    data: entrada.data,
    tipo: "devolucao" as const,
    status: "devolvido" as const,
    observacao: "Devolução por desligamento",
    empresa_id: entrada.empresaId,
  };
}

/** Um item da baixa como a função do banco recebe. */
export interface ItemDaBaixa {
  entrega_id: string;
  acao: AcaoDoDesligamento;
}

/**
 * Os itens para baixar_epis_desligamento: só os selecionados, cada entrega
 * uma vez. O banco confere tudo de novo (saldo, dono, situação) e grava numa
 * transação só — ou grava tudo, ou nada.
 */
export function itensDaBaixa(itens: { entrega: { id: string }; selecionado: boolean; acao: AcaoDoDesligamento }[]): ItemDaBaixa[] {
  const vistos = new Set<string>();
  const saida: ItemDaBaixa[] = [];
  for (const i of itens) {
    if (!i.selecionado || vistos.has(i.entrega.id)) continue;
    vistos.add(i.entrega.id);
    saida.push({ entrega_id: i.entrega.id, acao: i.acao });
  }
  return saida;
}

/**
 * A função do banco ainda não existe (migration da movimentação de EPI não
 * aplicada). Só nesse caso a tela usa a gravação antiga, item a item. Qualquer
 * outra recusa (permissão, saldo, EPI que já saiu) é mostrada e nada é gravado.
 */
export function funcaoDoBancoAusente(erro: { code?: string; message?: string } | null | undefined, funcao: string): boolean {
  if (!erro) return false;
  if (erro.code === "PGRST202" || erro.code === "42883") return true;
  const msg = String(erro.message || "");
  return msg.includes(funcao) && /could not find the function|does not exist/i.test(msg);
}
