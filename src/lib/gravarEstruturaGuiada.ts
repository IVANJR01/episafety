/**
 * Gravação do cadastro guiado (setor → funções → GES), passo a passo.
 *
 * O banco ainda não tem uma operação que grave tudo de uma vez (isso depende
 * de uma função nova no banco, prevista para a Fase 3 e ainda não autorizada).
 * Até lá, a gravação usa as mesmas operações da tela atual, uma por vez, e é
 * HONESTA sobre o resultado:
 *
 *  - cada passo é registrado como feito, falhou ou não chegou a ser tentado;
 *  - no primeiro erro, para — e a tela mostra exatamente o que ficou gravado;
 *  - os ids do que já foi gravado voltam para quem chamou. Tentar de novo com
 *    eles ATUALIZA os mesmos registros, em vez de criar um segundo setor ou
 *    uma segunda função iguais;
 *  - função só entra num GES se a pessoa escolheu esse GES. Nada é associado
 *    por conta própria.
 */
import { proximoCodigoGes } from "./sstEstrutura";

export type EscolhaGes =
  | { tipo: "depois" }
  | { tipo: "existente"; gesId: string }
  | { tipo: "novo"; chave: string };

export interface FuncaoRascunho { chave: string; nome: string; descricao: string }
export interface GrupoNovoRascunho { chave: string; nome: string; trabalhadores: number | null }

export interface RascunhoEstrutura {
  setor:
    | { modo: "novo"; nome: string; descricao: string }
    | { modo: "existente"; id: string; nome: string };
  funcoes: FuncaoRascunho[];
  gruposNovos: GrupoNovoRascunho[];
  /** Escolha de GES por função (chave da função). Ausente = decidir depois. */
  gesDaFuncao: Record<string, EscolhaGes>;
}

export interface IdsGravados {
  ambiente?: string;
  setor?: string;
  funcoes: Record<string, string>;
  grupos: Record<string, string>;
  /** Código dado a cada grupo novo — mantido na nova tentativa. */
  codigos: Record<string, string>;
  /** GES cujas funções já foram definidas nesta gravação. */
  associacoes: Record<string, true>;
}

export interface OperacoesGravacao {
  salvarAmbiente: (a: { id?: string; nome: string; tipo_ambiente: string; descricao: string | null }) => Promise<{ id: string }>;
  salvarSetor: (s: { id?: string; nome: string; ambiente_id?: string }) => Promise<{ id: string }>;
  salvarFuncao: (f: { id?: string; nome: string; setor_id: string; descricao_atividades: string | null }) => Promise<{ id: string }>;
  salvarGes: (g: { id?: string; codigo: string; nome: string; trabalhadores: number | null }) => Promise<{ id: string }>;
  vincularGesSetor: (v: { ges_id: string; setor_id: string; nome: string }) => Promise<unknown>;
  definirFuncoesDoGes: (v: { ges_id: string; funcao_ids: string[] }) => Promise<unknown>;
  /** Funções que o GES existente já tem hoje — não podem sair dele ao acrescentar as novas. */
  funcoesAtuaisDoGes: (gesId: string) => string[];
  /** Códigos de GES já cadastrados, para numerar os grupos novos. */
  codigosExistentes: string[];
}

export type EstadoPasso = "feito" | "falhou" | "nao_tentado";
export interface Passo { rotulo: string; estado: EstadoPasso; erro?: string }

export interface ResultadoGravacao {
  ok: boolean;
  ids: IdsGravados;
  passos: Passo[];
}

export const idsVazios = (): IdsGravados => ({ funcoes: {}, grupos: {}, codigos: {}, associacoes: {} });

const nomeLimpo = (s: string) => s.trim().replace(/\s+/g, " ");

/** Funções do rascunho que serão gravadas (as que têm nome). */
export function funcoesValidas(r: RascunhoEstrutura): FuncaoRascunho[] {
  return r.funcoes.filter((f) => nomeLimpo(f.nome));
}

/** Grupos novos que alguma função realmente escolheu (os outros não são gravados). */
export function gruposUsados(r: RascunhoEstrutura): GrupoNovoRascunho[] {
  const usados = new Set(
    funcoesValidas(r)
      .map((f) => r.gesDaFuncao[f.chave])
      .filter((e): e is { tipo: "novo"; chave: string } => e?.tipo === "novo")
      .map((e) => e.chave),
  );
  return r.gruposNovos.filter((g) => usados.has(g.chave));
}

/** O que impede gravar. Vazio = pode gravar. */
export function validarRascunho(r: RascunhoEstrutura): string[] {
  const erros: string[] = [];
  if (r.setor.modo === "novo" && !nomeLimpo(r.setor.nome)) erros.push("Informe o nome do setor.");
  if (r.setor.modo === "existente" && !r.setor.id) erros.push("Escolha o setor.");
  const validas = funcoesValidas(r);
  if (validas.length === 0) erros.push("Cadastre ao menos uma função.");
  const vistos = new Set<string>();
  for (const f of validas) {
    const k = nomeLimpo(f.nome).toLowerCase();
    if (vistos.has(k)) erros.push(`A função "${nomeLimpo(f.nome)}" está repetida na lista.`);
    vistos.add(k);
  }
  for (const g of gruposUsados(r)) {
    if (!nomeLimpo(g.nome)) erros.push("Dê um nome ao grupo novo.");
  }
  return erros;
}

export async function gravarEstruturaGuiada(
  r: RascunhoEstrutura,
  ops: OperacoesGravacao,
  anteriores: IdsGravados = idsVazios(),
): Promise<ResultadoGravacao> {
  const ids: IdsGravados = {
    ...anteriores,
    funcoes: { ...anteriores.funcoes },
    grupos: { ...anteriores.grupos },
    codigos: { ...anteriores.codigos },
    associacoes: { ...anteriores.associacoes },
  };
  const funcoes = funcoesValidas(r);
  const grupos = gruposUsados(r);
  const setorNome = r.setor.modo === "novo" ? nomeLimpo(r.setor.nome) : r.setor.nome;

  // Plano completo, para a tela mostrar também o que não chegou a ser tentado.
  type Etapa = { rotulo: string; executar: () => Promise<void> };
  const etapas: Etapa[] = [];

  if (r.setor.modo === "novo") {
    const setor = r.setor;
    // Mesmo desenho da tela atual: um Setor sempre tem um Ambiente por trás,
    // que é onde o PDF do PGR lê a descrição.
    etapas.push({
      rotulo: `Setor ${setorNome}`,
      executar: async () => {
        const amb = await ops.salvarAmbiente({
          id: ids.ambiente, nome: setorNome, tipo_ambiente: "interno",
          descricao: nomeLimpo(setor.descricao) || null,
        });
        ids.ambiente = amb.id;
        const s = await ops.salvarSetor({ id: ids.setor, nome: setorNome, ambiente_id: amb.id });
        ids.setor = s.id;
      },
    });
  } else {
    ids.setor = r.setor.id;
  }

  for (const f of funcoes) {
    etapas.push({
      rotulo: `Função ${nomeLimpo(f.nome)}`,
      executar: async () => {
        const salva = await ops.salvarFuncao({
          id: ids.funcoes[f.chave], nome: nomeLimpo(f.nome), setor_id: ids.setor!,
          descricao_atividades: f.descricao.trim() || null,
        });
        ids.funcoes[f.chave] = salva.id;
      },
    });
  }

  const codigosUsados = [...ops.codigosExistentes, ...Object.values(ids.codigos)];
  for (const g of grupos) {
    if (!ids.codigos[g.chave]) {
      ids.codigos[g.chave] = proximoCodigoGes(codigosUsados);
      codigosUsados.push(ids.codigos[g.chave]);
    }
    const codigo = ids.codigos[g.chave];
    etapas.push({
      rotulo: `Grupo ${codigo} ${nomeLimpo(g.nome)}`,
      executar: async () => {
        const salvo = await ops.salvarGes({
          id: ids.grupos[g.chave], codigo, nome: nomeLimpo(g.nome) || codigo, trabalhadores: g.trabalhadores,
        });
        ids.grupos[g.chave] = salvo.id;
        await ops.vincularGesSetor({ ges_id: salvo.id, setor_id: ids.setor!, nome: setorNome });
      },
    });
  }

  // Associações: só as escolhidas. Agrupadas por GES de destino.
  const destinos = new Map<string, { rotulo: string; existente: boolean; chaves: string[] }>();
  for (const f of funcoes) {
    const e = r.gesDaFuncao[f.chave];
    if (!e || e.tipo === "depois") continue;
    const k = e.tipo === "existente" ? `e:${e.gesId}` : `n:${e.chave}`;
    if (!destinos.has(k)) {
      destinos.set(k, {
        rotulo: e.tipo === "existente" ? "grupo existente" : `grupo ${ids.codigos[e.chave] ?? "novo"}`,
        existente: e.tipo === "existente", chaves: [],
      });
    }
    destinos.get(k)!.chaves.push(f.chave);
  }
  for (const [k, d] of destinos) {
    etapas.push({
      rotulo: `Ligar ${d.chaves.length} função(ões) ao ${d.rotulo}`,
      executar: async () => {
        const gesId = d.existente ? k.slice(2) : ids.grupos[k.slice(2)];
        if (!gesId) throw new Error("O grupo ainda não foi gravado.");
        const novas = d.chaves.map((c) => ids.funcoes[c]).filter(Boolean);
        const atuais = d.existente ? ops.funcoesAtuaisDoGes(gesId) : [];
        await ops.definirFuncoesDoGes({ ges_id: gesId, funcao_ids: [...new Set([...atuais, ...novas])] });
        ids.associacoes[gesId] = true;
      },
    });
  }

  const passos: Passo[] = etapas.map((e) => ({ rotulo: e.rotulo, estado: "nao_tentado" }));
  for (let i = 0; i < etapas.length; i++) {
    try {
      await etapas[i].executar();
      passos[i].estado = "feito";
    } catch (err: any) {
      passos[i].estado = "falhou";
      passos[i].erro = err?.message || String(err) || "Erro desconhecido.";
      return { ok: false, ids, passos };
    }
  }
  return { ok: true, ids, passos };
}
