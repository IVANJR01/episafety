/*
 * A assinatura única grava dois lados. Um lado pode entrar e o outro falhar.
 * O resultado diz a quantidade de cada lado e deixa pendente só o que não gravou.
 */

export interface ResultadoAssinaturaUnica {
  nativasPedidas: number;
  nativasGravadas: number;
  historicoPedidas: number;
  historicoGravadas: number;
  nativasPendentes: string[];
  historicoPendentes: string[];
  historicoExigeInternet: boolean;
}

export function resultadoCompleto(r: ResultadoAssinaturaUnica): boolean {
  return r.nativasPendentes.length === 0 && r.historicoPendentes.length === 0 && !r.historicoExigeInternet;
}

export function textoDoResultado(r: ResultadoAssinaturaUnica): string {
  const partes = [
    `${r.nativasGravadas} de ${r.nativasPedidas} ${r.nativasPedidas === 1 ? "entrega atual" : "entregas atuais"}`,
    `${r.historicoGravadas} de ${r.historicoPedidas} do histórico`,
  ];
  if (r.historicoExigeInternet) partes.push("o histórico precisa de internet e continua pendente");
  return partes.join(". ") + ".";
}

export async function gravarAssinaturaUnica(entrada: {
  idsNativas: string[];
  idsHistorico: string[];
  online: boolean;
  gravarNativa: (id: string) => Promise<boolean>;
  gravarHistorico: (ids: string[]) => Promise<string[]>;
}): Promise<ResultadoAssinaturaUnica> {
  const nativasGravadas: string[] = [];
  for (const id of entrada.idsNativas) {
    try {
      if (await entrada.gravarNativa(id)) nativasGravadas.push(id);
    } catch {
      // A linha continua pendente. As outras seguem.
    }
  }

  let historicoGravadas: string[] = [];
  let historicoExigeInternet = false;
  if (entrada.idsHistorico.length > 0) {
    if (!entrada.online) {
      historicoExigeInternet = true;
    } else {
      try {
        const gravados = await entrada.gravarHistorico(entrada.idsHistorico);
        const pedidos = new Set(entrada.idsHistorico);
        historicoGravadas = gravados.filter((id) => pedidos.has(id));
      } catch {
        historicoGravadas = [];
      }
    }
  }

  const nativasOk = new Set(nativasGravadas);
  const historicoOk = new Set(historicoGravadas);
  return {
    nativasPedidas: entrada.idsNativas.length,
    nativasGravadas: nativasGravadas.length,
    historicoPedidas: entrada.idsHistorico.length,
    historicoGravadas: historicoGravadas.length,
    nativasPendentes: entrada.idsNativas.filter((id) => !nativasOk.has(id)),
    historicoPendentes: entrada.idsHistorico.filter((id) => !historicoOk.has(id)),
    historicoExigeInternet,
  };
}
