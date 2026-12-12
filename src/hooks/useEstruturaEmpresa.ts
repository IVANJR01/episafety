import { useMemo } from "react";
import { useNucleoMestreSst } from "@/hooks/useNucleoMestreSst";
import {
  DadosEstrutura, calcularIndicadores, listarPendencias, montarArvore,
} from "@/lib/estruturaEmpresa";

/**
 * Os cadastros da estrutura no formato da tela "Estrutura da Empresa".
 *
 * Não busca nada novo: reaproveita as mesmas consultas da tela atual
 * (useNucleoMestreSst) e só reorganiza.
 */
export function useEstruturaEmpresa() {
  const nucleo = useNucleoMestreSst();

  const dados: DadosEstrutura = useMemo(() => ({
    estabelecimentos: (nucleo.estabelecimentos as any[]).map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo })),
    setores: (nucleo.setores as any[]).map((s) => ({
      id: s.id, nome: s.nome, descricao: s.descricao ?? null, ambiente_id: s.ambiente_id ?? null,
    })),
    funcoes: (nucleo.funcoes as any[]).map((f) => ({
      id: f.id, nome: f.nome, setor_id: f.setor_id ?? null, descricao_atividades: f.descricao_atividades ?? null,
    })),
    ges: (nucleo.gesList as any[]).map((g) => ({
      id: g.id, codigo: g.codigo, nome: g.nome, trabalhadoresInformados: g.trabalhadores_informados ?? null,
    })),
    gesSetores: (nucleo.gheSetores as any[]).map((v) => ({ ghe_id: v.ghe_id, setor_id: v.setor_id ?? null })),
    gesFuncoes: (nucleo.gheFuncoes as any[]).map((v) => ({ ghe_id: v.ghe_id, funcao_id: v.funcao_id ?? null })),
    colaboradores: (nucleo.activeFuncionarios as any[]).map((c) => ({
      id: c.id, nome: c.nome, cargo: c.cargo, setor: c.setor, ghe_id: c.ghe_id,
    })),
  }), [nucleo.estabelecimentos, nucleo.setores, nucleo.funcoes, nucleo.gesList,
    nucleo.gheSetores, nucleo.gheFuncoes, nucleo.activeFuncionarios]);

  const arvore = useMemo(() => montarArvore(dados), [dados]);
  const pendencias = useMemo(() => listarPendencias(dados), [dados]);
  const indicadores = useMemo(() => calcularIndicadores(dados, pendencias), [dados, pendencias]);

  return { nucleo, dados, arvore, pendencias, indicadores };
}

export type EstruturaEmpresa = ReturnType<typeof useEstruturaEmpresa>;
