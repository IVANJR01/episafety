export interface ItemConsumoBruto {
  nome: string;
  qtd: number;
  valor: number;
}

export interface ItemParetoConsumo extends ItemConsumoBruto {
  percentualIndividual: number;
  percentualAcumulado: number;
  /** Preenchido apenas no bucket "Outros", indicando quantos EPIs foram agrupados. */
  itensAgrupados?: number;
}

export interface ResultadoParetoConsumo {
  dados: ItemParetoConsumo[];
  totalValor: number;
  totalItensOriginais: number;
  agrupouOutros: boolean;
}

/**
 * Calcula a curva de Pareto (80/20) do consumo de EPIs e agrupa a cauda longa
 * em "Outros (N EPIs)" quando a quantidade ultrapassa `limiteVisiveis`.
 * Preserva integralmente o valor total e a quantidade consumida.
 */
export function agruparParetoConsumo(
  itensOrdenados: ItemConsumoBruto[],
  limiteVisiveis: number,
): ResultadoParetoConsumo {
  const validos = itensOrdenados
    .filter((i) => i.valor > 0)
    .map((i) => ({ ...i, valor: Number(i.valor.toFixed(2)) }))
    .sort((a, b) => b.valor - a.valor);

  const totalValor = Number(validos.reduce((s, d) => s + d.valor, 0).toFixed(2));
  const totalItensOriginais = validos.length;
  const limite = Math.max(1, Math.floor(limiteVisiveis));

  let base: (ItemConsumoBruto & { itensAgrupados?: number })[] = validos;
  let agrupouOutros = false;

  if (validos.length > limite) {
    const principais = validos.slice(0, limite);
    const restantes = validos.slice(limite);
    const valorOutros = Number(restantes.reduce((s, i) => s + i.valor, 0).toFixed(2));
    const qtdOutros = restantes.reduce((s, i) => s + i.qtd, 0);
    base = [
      ...principais,
      {
        nome: `Outros (${restantes.length} EPIs)`,
        qtd: qtdOutros,
        valor: valorOutros,
        itensAgrupados: restantes.length,
      },
    ];
    agrupouOutros = true;
  }

  let acumulado = 0;
  const dados: ItemParetoConsumo[] = base.map((item, idx) => {
    acumulado += item.valor;
    const percentualIndividual = totalValor > 0 ? Number(((item.valor / totalValor) * 100).toFixed(1)) : 0;
    const percentualAcumulado =
      totalValor > 0
        ? idx === base.length - 1
          ? 100
          : Math.min(100, Number(((acumulado / totalValor) * 100).toFixed(1)))
        : 0;
    return { ...item, percentualIndividual, percentualAcumulado };
  });

  return { dados, totalValor, totalItensOriginais, agrupouOutros };
}
