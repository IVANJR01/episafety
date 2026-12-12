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
import { chaveDoNome } from "./duplicadosCadastro";
import {
  DadosEstrutura, FuncaoSemelhante, funcoesSemelhantes, gesPorFuncao, nomesSemelhantes, rotuloGes, textoReal,
} from "./estruturaEmpresa";

/**
 * Escolha de GES de cada função do rascunho.
 *
 * "depois" é o ponto de partida de toda função nova: sem GES até a pessoa
 * escolher. "manter" vale só para função já cadastrada que foi reaproveitada:
 * o GES dela fica como está.
 */
export type EscolhaGes =
  | { tipo: "depois" }
  | { tipo: "manter" }
  | { tipo: "existente"; gesId: string }
  | { tipo: "novo"; chave: string };

export interface FuncaoRascunho {
  chave: string;
  nome: string;
  descricao: string;
  /**
   * Função JÁ CADASTRADA que a pessoa escolheu usar em vez de criar outra.
   * Nada nela é regravado (nome, setor, descrição); só o GES, se a pessoa
   * escolher um.
   */
  existenteId?: string;
  /** A pessoa confirmou que quer criar outra função mesmo havendo nome igual ou parecido. */
  confirmouDuplicidade?: boolean;
}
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

/** Funções do rascunho que entram na gravação (as que têm nome ou são reaproveitadas). */
export function funcoesValidas(r: RascunhoEstrutura): FuncaoRascunho[] {
  return r.funcoes.filter((f) => f.existenteId || nomeLimpo(f.nome));
}

/** Escolha de GES efetiva: função nova sem escolha = "depois"; reaproveitada sem escolha = "manter". */
export function escolhaDaFuncao(r: RascunhoEstrutura, f: FuncaoRascunho): EscolhaGes {
  const e = r.gesDaFuncao[f.chave];
  if (f.existenteId) return !e || e.tipo === "depois" ? { tipo: "manter" } : e;
  return !e || e.tipo === "manter" ? { tipo: "depois" } : e;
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
  const reaproveitadas = new Set<string>();
  for (const f of validas) {
    if (f.existenteId) {
      if (reaproveitadas.has(f.existenteId)) erros.push(`A função "${nomeLimpo(f.nome)}" foi escolhida duas vezes.`);
      reaproveitadas.add(f.existenteId);
      continue;
    }
    // Comparação normalizada: maiúsculas, acentos e espaços a mais não contam.
    const k = chaveDoNome(f.nome);
    if (vistos.has(k)) erros.push(`A função "${nomeLimpo(f.nome)}" está repetida na lista.`);
    vistos.add(k);
  }
  for (const g of gruposUsados(r)) {
    if (!nomeLimpo(g.nome)) erros.push("Dê um nome ao grupo novo.");
  }
  return erros;
}

/* ─── Revisão antes de gravar ───────────────────────────────────────────── */

export interface RevisaoRascunho {
  /** Impedem a gravação: precisam ser corrigidas. */
  impeditivas: string[];
  /** Decisões técnicas: a gravação exige confirmação explícita. */
  tecnicas: string[];
  /** Podem ser completadas depois; não impedem nada. */
  complementares: string[];
  /** Nomes das funções que vão ficar sem GES (para registrar na tela). */
  funcoesSemGes: string[];
}

/** Funções novas do rascunho com nome igual/parecido a uma já cadastrada e ainda sem decisão. */
export function duplicidadesSemDecisao(
  r: RascunhoEstrutura, dados: DadosEstrutura,
): { funcao: FuncaoRascunho; semelhantes: FuncaoSemelhante[] }[] {
  return funcoesValidas(r)
    .filter((f) => !f.existenteId && !f.confirmouDuplicidade)
    .map((f) => ({ funcao: f, semelhantes: funcoesSemelhantes(dados, f.nome) }))
    .filter((x) => x.semelhantes.length > 0);
}

/**
 * Tudo o que a pessoa precisa ver antes de gravar, em três categorias.
 *
 * Nada aqui é escondido nem resolvido sozinho: duplicidade sem decisão
 * bloqueia (não é a tela que escolhe entre "usar a existente" e "criar
 * outra"); função sem GES não bloqueia, mas exige confirmação.
 */
export function revisarRascunho(r: RascunhoEstrutura, dados: DadosEstrutura): RevisaoRascunho {
  const impeditivas = [...validarRascunho(r)];
  const tecnicas: string[] = [];
  const complementares: string[] = [];
  const funcoes = funcoesValidas(r);
  const gesIds = new Set(dados.ges.map((g) => g.id));
  const funcaoIds = new Set(dados.funcoes.map((f) => f.id));
  const gesDe = gesPorFuncao(dados);
  const nomeDe = (f: FuncaoRascunho) => nomeLimpo(f.nome) || dados.funcoes.find((x) => x.id === f.existenteId)?.nome || "";

  // Setor novo com o MESMO nome de um setor cadastrado: impede (use o existente).
  if (r.setor.modo === "novo") {
    const parecidos = nomesSemelhantes(r.setor.nome, dados.setores);
    const igual = parecidos.find((p) => p.tipo === "igual");
    if (igual) impeditivas.push(`Já existe o setor "${igual.item.nome}". Use o setor já cadastrado ou mude o nome.`);
    else if (parecidos.length) {
      tecnicas.push(`O setor novo "${nomeLimpo(r.setor.nome)}" tem nome parecido com: ${parecidos.map((p) => p.item.nome).join(", ")}.`);
    }
  }

  for (const d of duplicidadesSemDecisao(r, dados)) {
    impeditivas.push(
      `"${nomeLimpo(d.funcao.nome)}": já existe função com nome ${d.semelhantes[0].tipo === "igual" ? "igual" : "parecido"}. `
      + "Use a já cadastrada ou confirme que é outra função.",
    );
  }

  for (const f of funcoes) {
    if (f.existenteId && !funcaoIds.has(f.existenteId)) {
      impeditivas.push(`A função "${nomeDe(f)}" escolhida para reaproveitar não existe mais no cadastro.`);
    }
    const e = escolhaDaFuncao(r, f);
    if (e.tipo === "existente" && !gesIds.has(e.gesId)) {
      impeditivas.push(`O GES escolhido para "${nomeDe(f)}" não existe mais. Escolha de novo.`);
    }
    if (e.tipo === "novo" && !r.gruposNovos.some((g) => g.chave === e.chave)) {
      impeditivas.push(`O grupo novo escolhido para "${nomeDe(f)}" foi removido. Escolha de novo.`);
    }
    if (f.confirmouDuplicidade && funcoesSemelhantes(dados, f.nome).length) {
      tecnicas.push(`"${nomeLimpo(f.nome)}" será criada mesmo havendo função com nome igual ou parecido (você confirmou).`);
    }
    if (f.existenteId && (e.tipo === "existente" || e.tipo === "novo")) {
      const atuais = gesDe.get(f.existenteId) ?? [];
      if (atuais.length && !(e.tipo === "existente" && atuais.length === 1 && atuais[0].id === e.gesId)) {
        const destino = e.tipo === "existente" ? rotuloGes(dados.ges.find((g) => g.id === e.gesId))
          : `o grupo novo ${nomeLimpo(r.gruposNovos.find((g) => g.chave === e.chave)?.nome ?? "")}`.trim();
        tecnicas.push(`"${nomeDe(f)}" vai sair de ${atuais.map(rotuloGes).join(", ")} e entrar em ${destino}.`);
      }
    }
  }

  const funcoesSemGes = funcoes
    .filter((f) => {
      const e = escolhaDaFuncao(r, f);
      if (e.tipo === "depois") return true;
      return e.tipo === "manter" && !(gesDe.get(f.existenteId!)?.length);
    })
    .map(nomeDe);
  if (funcoesSemGes.length) {
    tecnicas.push(`${funcoesSemGes.length} função(ões) vão ficar sem GES: ${funcoesSemGes.join(", ")}. `
      + "Os riscos e EPIs do PGR não chegam a elas até você definir o grupo.");
  }

  const semDescricao = funcoes.filter((f) => (f.existenteId
    ? !textoReal(dados.funcoes.find((x) => x.id === f.existenteId)?.descricao_atividades)
    : !f.descricao.trim()));
  if (semDescricao.length) complementares.push(`${semDescricao.length} função(ões) sem descrição das atividades: ${semDescricao.map(nomeDe).join(", ")}.`);
  const grupos = gruposUsados(r);
  const semTrab = grupos.filter((g) => g.trabalhadores === null);
  if (semTrab.length) complementares.push(`${semTrab.length} grupo(s) novo(s) sem nº de trabalhadores informado.`);
  const descartados = r.gruposNovos.length - grupos.length;
  if (descartados > 0) complementares.push(`${descartados} grupo(s) novo(s) sem nenhuma função não serão criados.`);

  return { impeditivas: [...new Set(impeditivas)], tecnicas, complementares, funcoesSemGes };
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
    // Reaproveitada: já existe — não se grava nada nela, só se usa o id.
    if (f.existenteId) { ids.funcoes[f.chave] = f.existenteId; continue; }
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
    const e = escolhaDaFuncao(r, f);
    if (e.tipo === "depois" || e.tipo === "manter") continue;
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
