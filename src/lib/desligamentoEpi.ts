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
