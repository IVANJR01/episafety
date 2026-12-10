/**
 * Leitura das movimentações ligadas a uma entrega anterior (coluna
 * entrega_origem_id): substituição, perda e dano registrados pelo fluxo de
 * movimentação e, desde a revisão 4, as devoluções (parciais ou do saldo).
 * É delas que sai o SALDO de cada entrega — o que ainda está com o
 * trabalhador.
 *
 * Antes da migration pendente a coluna não existe e a consulta dá erro. Nesse
 * caso devolve vazio e tudo continua valendo a quantidade inteira da
 * entrega, exatamente como antes. O banco confere de novo na hora de gravar
 * (registrar_movimentacao_epi e devolver_entrega_epi).
 */
import { supabase } from "@/integrations/supabase/client";
import { somarBaixas, type BaixasPorEntrega } from "@/lib/movimentacaoEpi";

export interface MovimentacaoLigada {
  id: string;
  entrega_origem_id: string;
  quantidade: number;
  tipo: string;
}

/** Substituições, perdas, danos e devoluções ligados às entregas de um trabalhador. */
export async function lerMovimentacoesLigadas(funcionarioId: string): Promise<MovimentacaoLigada[]> {
  if (!funcionarioId) return [];
  try {
    const { data, error } = await (supabase.from as any)("entregas")
      .select("id, entrega_origem_id, quantidade, tipo")
      .eq("funcionario_id", funcionarioId)
      .not("entrega_origem_id", "is", null);
    if (error || !Array.isArray(data)) return [];
    return data as MovimentacaoLigada[];
  } catch {
    return [];
  }
}

/** Quanto já saiu de cada entrega do trabalhador (id da entrega → unidades). */
export async function lerBaixasDoTrabalhador(funcionarioId: string): Promise<BaixasPorEntrega> {
  return somarBaixas(await lerMovimentacoesLigadas(funcionarioId));
}

/**
 * Ids das perdas e danos do fluxo de movimentação (com entrega_origem_id).
 * São ocorrências de um EPI que já estava com o trabalhador: não tiram nada
 * do estoque, então o painel não pode contá-las como saída/consumo.
 */
export async function lerOcorrenciasSemSaida(): Promise<Set<string>> {
  const ids = new Set<string>();
  const PAGINA = 1000;
  try {
    for (let de = 0; de < 100_000; de += PAGINA) {
      const { data, error } = await (supabase.from as any)("entregas")
        .select("id")
        .in("tipo", ["perda", "dano"])
        .not("entrega_origem_id", "is", null)
        .order("id")
        .range(de, de + PAGINA - 1);
      if (error || !Array.isArray(data)) return ids;
      for (const linha of data) ids.add(linha.id);
      if (data.length < PAGINA) break;
    }
  } catch {
    /* sem a informação, o painel conta como antes */
  }
  return ids;
}

/**
 * A entrega de origem que o BANCO gravou numa devolução (desde a revisão 4).
 * null quando a devolução é antiga (sem vínculo) ou a coluna ainda não
 * existe. O estorno usa este vínculo antes de qualquer palpite pela tela; o
 * banco confere de novo e recusa se não bater.
 */
export async function lerOrigemGravada(devolucaoId: string): Promise<string | null> {
  if (!devolucaoId) return null;
  try {
    const { data, error } = await (supabase.from as any)("entregas")
      .select("entrega_origem_id")
      .eq("id", devolucaoId)
      .maybeSingle();
    if (error || !data) return null;
    return (data as { entrega_origem_id?: string | null }).entrega_origem_id ?? null;
  } catch {
    return null;
  }
}
