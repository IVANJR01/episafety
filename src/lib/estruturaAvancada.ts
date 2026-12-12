/**
 * Regras da tela antiga de estrutura (Modo avançado): em que GES a função
 * entra, como contar o resultado de um cadastro em lote e como saber se uma
 * exclusão aconteceu de verdade.
 *
 * Antes, a tela decidia sozinha: toda função cadastrada entrava no GES do
 * setor. O GES agrupa por exposição, não por organograma — no mesmo setor há
 * quem fique sentado ao computador e quem movimente carga —, então essa
 * decisão é do responsável técnico. Agora a função só entra num GES quando a
 * pessoa escolhe qual.
 */
import { isNetworkFailure } from "@/lib/offlineViewCache";
import { mensagemErro } from "@/lib/erroSupabase";

/** Valor do campo de GES quando a pessoa não quer incluir a função agora. */
export const SEM_GES = "__sem_ges__";

type VinculoFuncao = { ghe_id?: string | null; funcao_id?: string | null };
type VinculoSetor = { ghe_id?: string | null; setor_id?: string | null };
type Ges = { id: string; codigo?: string | null; nome?: string | null };

/** Os GES em que a função já está. */
export function gesAtuaisDaFuncao(funcaoId: string | null | undefined, gheFuncoes: VinculoFuncao[]): string[] {
  if (!funcaoId) return [];
  return [...new Set(
    gheFuncoes.filter((v) => v.funcao_id === funcaoId && v.ghe_id).map((v) => v.ghe_id as string),
  )];
}

export type OpcaoGes = { id: string; rotulo: string; doSetor: boolean };

/**
 * Opções do campo "Incluir em um GES". Os GES já ligados ao setor vêm
 * primeiro e marcados — é só uma indicação: nenhum deles vem escolhido.
 */
export function opcoesDeGes(gesList: Ges[], gheSetores: VinculoSetor[], setorId: string | null | undefined): OpcaoGes[] {
  const doSetor = new Set(
    gheSetores.filter((v) => setorId && v.setor_id === setorId && v.ghe_id).map((v) => v.ghe_id as string),
  );
  const rotulo = (g: Ges) => [g.codigo, g.nome].filter((p) => p && String(p).trim()).join(" · ") || "GES sem nome";
  return gesList
    .map((g) => ({ id: g.id, rotulo: rotulo(g), doSetor: doSetor.has(g.id) }))
    .sort((a, b) => Number(b.doSetor) - Number(a.doSetor)
      || a.rotulo.localeCompare(b.rotulo, "pt-BR", { numeric: true }));
}

/**
 * Qual GES ligar depois de gravar a função. `null` = não ligar nada.
 *
 * Só liga o que a pessoa escolheu. Escolher um GES em que a função já está
 * não grava de novo. Não tira a função de outro GES: mover e retirar
 * continuam sendo feitos no formulário do GES.
 */
export function gesParaVincular(
  escolha: string | null | undefined,
  funcaoId: string | null | undefined,
  gheFuncoes: VinculoFuncao[],
): string | null {
  if (!escolha || escolha === SEM_GES) return null;
  if (gesAtuaisDaFuncao(funcaoId, gheFuncoes).includes(escolha)) return null;
  return escolha;
}

/**
 * Mensagem de erro de gravação para a tela. Falha de conexão ganha texto
 * próprio: "Failed to fetch" não diz nada a quem está no celular em campo.
 */
export function mensagemDeGravacao(erro: unknown, contexto: string): string {
  if (isNetworkFailure(erro)) {
    return "Sem conexão com o servidor: esta gravação não chegou ao banco. "
      + "Confira a internet e tente de novo.";
  }
  return mensagemErro(erro, contexto);
}

export type ResumoLote = { titulo: string; descricao: string; erro: boolean };

/**
 * O que dizer ao fim de um cadastro em lote.
 *
 * O lote grava uma função por vez. Se a terceira falha, as duas primeiras já
 * estão no banco — dizer só "erro" fazia a pessoa colar tudo de novo; dizer
 * "cadastradas" escondia as que faltaram.
 */
export function resumoDoLote(opcoes: {
  total: number;
  gravadas: number;
  semGes?: string[];
  erro?: unknown;
}): ResumoLote {
  const { total, gravadas, semGes = [], erro } = opcoes;
  const avisoGes = semGes.length
    ? ` Não entraram no GES escolhido: ${semGes.join(", ")}. Inclua pelo formulário do GES.`
    : "";
  if (erro) {
    const motivo = mensagemDeGravacao(erro, "a função");
    const feitas = gravadas > 0
      ? `${gravadas} de ${total} foram gravadas antes do erro; as outras ${total - gravadas} não.`
        + " Tente de novo: as já gravadas serão puladas."
      : "Nenhuma função foi gravada.";
    return { titulo: "Cadastro em lote incompleto", descricao: `${feitas} ${motivo}${avisoGes}`, erro: true };
  }
  if (semGes.length) {
    return {
      titulo: "Funções gravadas, com pendência de GES",
      descricao: `${gravadas} função(ões) gravada(s).${avisoGes}`,
      erro: true,
    };
  }
  return { titulo: "Funções cadastradas", descricao: `${gravadas} função(ões) gravada(s).`, erro: false };
}

export type EtapaExclusao = {
  tabela: string;
  error: { message?: string } | null;
  /** Linhas que o banco devolveu como apagadas (`.delete().select("id")`). */
  linhas: number;
};

/**
 * Confere o resultado de uma exclusão feita em uma ou mais tabelas.
 *
 * O `.delete()` do supabase-js não lança: devolve `{ error }`. E quando a
 * regra de acesso esconde a linha, não há erro nenhum — apenas 0 linhas
 * apagadas. Nos dois casos a tela dizia "removido". Aqui: erro em qualquer
 * etapa vira erro; nenhuma linha apagada em nenhuma tabela também.
 */
export function conferirExclusao(etapas: EtapaExclusao[], rotulo: string): void {
  const falha = etapas.find((e) => e.error);
  if (falha) {
    const antes = etapas.slice(0, etapas.indexOf(falha)).some((e) => e.linhas > 0);
    const parcial = antes
      ? ` Atenção: parte do cadastro já tinha sido removida antes do erro (antes de ${falha.tabela}).`
      : "";
    throw new Error(`Não foi possível remover ${rotulo}: ${falha.error?.message || "erro do banco"}.${parcial}`);
  }
  if (!etapas.some((e) => e.linhas > 0)) {
    throw new Error(
      `Nada foi removido: ${rotulo} não foi encontrado(a) no banco ou você não tem permissão para removê-lo(a).`,
    );
  }
}
