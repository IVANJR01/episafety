/**
 * Regras do passo a passo de movimentação de EPI (Entrega, Substituição,
 * Perda e Dano), no modelo de campo: escolher o trabalhador, o tipo, o
 * EPI, preencher os dados, conferir, colher a assinatura e só então
 * gravar.
 *
 * Aqui não há banco, nem React. A tela pergunta o que mostrar e o que
 * falta; a gravação é uma única chamada à função do banco
 * `registrar_movimentacao_epi` (supabase/pendentes/MOVIMENTACAO_EPI.sql),
 * que grava tudo de uma vez ou nada.
 */
import { situacaoDoCa } from "./validadeDoCa";

export type TipoDeMovimentacao = "entrega" | "substituicao" | "perda" | "dano";

export const TIPOS_DE_MOVIMENTACAO: {
  value: TipoDeMovimentacao;
  label: string;
  descricao: string;
}[] = [
  { value: "entrega", label: "Entrega", descricao: "Primeira entrega de um EPI ao trabalhador." },
  { value: "substituicao", label: "Substituição", descricao: "Troca de um EPI que ele já recebeu por um novo." },
  { value: "perda", label: "Perda", descricao: "O trabalhador perdeu ou extraviou um EPI que recebeu." },
  { value: "dano", label: "Dano", descricao: "Um EPI que ele recebeu está danificado." },
];

export function rotuloDoTipo(tipo: TipoDeMovimentacao): string {
  return TIPOS_DE_MOVIMENTACAO.find((t) => t.value === tipo)?.label ?? tipo;
}

/** Os passos, na ordem em que aparecem. */
export const PASSOS = ["trabalhador", "tipo", "epi", "dados", "conferencia", "assinatura"] as const;
export type Passo = (typeof PASSOS)[number];

export const TITULO_DO_PASSO: Record<Passo, string> = {
  trabalhador: "Trabalhador",
  tipo: "Movimentação",
  epi: "Equipamento",
  dados: "Dados",
  conferencia: "Conferência",
  assinatura: "Assinatura",
};

/** Os rótulos de cada campo, conforme o tipo. */
export function rotulosDosCampos(tipo: TipoDeMovimentacao) {
  return {
    data: {
      entrega: "Data da entrega",
      substituicao: "Data da substituição",
      perda: "Data da ocorrência",
      dano: "Data da ocorrência",
    }[tipo],
    /** Entrega não tem motivo: a tela fica só com o essencial. */
    motivo: {
      entrega: null,
      substituicao: "Motivo da substituição",
      perda: "Motivo da perda",
      dano: "Descrição do dano",
    }[tipo],
  };
}

/** Substituição, perda e dano partem de um EPI que o trabalhador já tem. */
export function precisaDeEntregaAnterior(tipo: TipoDeMovimentacao): boolean {
  return tipo !== "entrega";
}

/** Entrega e substituição tiram EPI novo do estoque. */
export function saiDoEstoque(tipo: TipoDeMovimentacao): boolean {
  return tipo === "entrega" || tipo === "substituicao";
}

/** Frase da conferência sobre o que acontece com o estoque. */
export function efeitoNoEstoque(tipo: TipoDeMovimentacao): string {
  switch (tipo) {
    case "entrega":
      return "Sai do estoque a quantidade entregue.";
    case "substituicao":
      return "Sai do estoque o EPI novo. O anterior fica como substituído e não volta ao estoque.";
    case "perda":
      return "Nada volta ao estoque: o EPI perdido fica registrado na ficha do trabalhador.";
    case "dano":
      return "O EPI danificado não volta ao estoque disponível; fica registrado na ficha do trabalhador.";
  }
}

export interface EpiEscolhido {
  /** Id que vai para o banco (o original, quando o da tela é cópia de contrato). */
  id: string;
  nome: string;
  ca?: string | null;
  validade?: string | null;
  estoque?: number | null;
}

export interface EntregaEmPosse {
  id: string;
  epi_id: string;
  quantidade: number;
  data: string;
  tipo: string;
  status: string;
  funcionario_id: string;
}

/**
 * O que o trabalhador tem em mãos: entregas ativas que ainda não foram
 * encerradas. Devolução, perda e dano nunca entram — são registros de
 * saída da posse, não posse.
 */
export function episEmPosse<T extends EntregaEmPosse>(entregas: T[], funcionarioId: string): T[] {
  return entregas.filter(
    (e) =>
      e.funcionario_id === funcionarioId &&
      e.status === "ativo" &&
      (e.tipo === "entrega" || e.tipo === "substituicao"),
  );
}

export interface Rascunho {
  funcionarioId: string;
  tipo: TipoDeMovimentacao | null;
  /** EPI entregue (entrega) ou EPI novo (substituição). */
  epi: EpiEscolhido | null;
  /** Entrega anterior (substituição, perda e dano). */
  anterior: EntregaEmPosse | null;
  quantidade: string;
  data: string;
  motivo: string;
}

/** Hoje no calendário local, AAAA-MM-DD. */
export function hojeLocal(agora: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`;
}

/**
 * O que impede de avançar a partir de um passo. Devolve null quando pode
 * seguir; senão a frase que a tela mostra.
 */
export function impedimentoDoPasso(passo: Passo, r: Rascunho, hoje: string = hojeLocal()): string | null {
  switch (passo) {
    case "trabalhador":
      return r.funcionarioId ? null : "Escolha o trabalhador.";
    case "tipo":
      return r.tipo ? null : "Escolha o tipo de movimentação.";
    case "epi": {
      if (!r.tipo) return "Escolha o tipo de movimentação.";
      if (precisaDeEntregaAnterior(r.tipo) && !r.anterior) {
        return r.tipo === "substituicao" ? "Escolha o EPI anterior." : "Escolha o EPI.";
      }
      if (saiDoEstoque(r.tipo)) {
        if (!r.epi) return r.tipo === "substituicao" ? "Escolha o novo EPI." : "Escolha o EPI.";
        if (situacaoDoCa(r.epi.validade, hoje).nivel === "vencido") {
          return "Este EPI está com o CA vencido e não pode ser entregue (NR-06). Escolha outro ou corrija a validade no cadastro.";
        }
      }
      return null;
    }
    case "dados": {
      if (!r.tipo) return "Escolha o tipo de movimentação.";
      const q = Number(r.quantidade);
      if (!Number.isInteger(q) || q < 1) return "Informe uma quantidade inteira, a partir de 1.";
      if (q > 9999) return "Quantidade grande demais.";
      if ((r.tipo === "perda" || r.tipo === "dano") && r.anterior && q > r.anterior.quantidade) {
        return `O trabalhador recebeu ${r.anterior.quantidade} unidade(s) deste EPI.`;
      }
      if (saiDoEstoque(r.tipo) && r.epi && typeof r.epi.estoque === "number" && q > r.epi.estoque) {
        return `Estoque insuficiente: há ${Math.max(r.epi.estoque, 0)} unidade(s) disponível(is).`;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.data)) return "Informe a data.";
      if (r.data > hoje) return "A data não pode ser futura.";
      if (r.anterior && r.data < r.anterior.data) return "A data não pode ser anterior à entrega do EPI.";
      if (rotulosDosCampos(r.tipo).motivo && !r.motivo.trim()) {
        return `Preencha: ${rotulosDosCampos(r.tipo).motivo}.`;
      }
      return null;
    }
    case "conferencia":
      return null;
    case "assinatura":
      return null;
  }
}

/** O primeiro passo que ainda tem pendência, ou null se tudo está pronto. */
export function primeiroPassoPendente(r: Rascunho, hoje?: string): Passo | null {
  for (const p of PASSOS) if (impedimentoDoPasso(p, r, hoje)) return p;
  return null;
}

/** Argumentos da função do banco `registrar_movimentacao_epi`. */
export function argumentosDoRegistro(entrada: {
  rascunho: Rascunho;
  chave: string;
  empresaId: string;
  unidadeOrigemId?: string | null;
  assinatura: string;
  nomeAssinatura: string;
}) {
  const r = entrada.rascunho;
  if (!r.tipo) throw new Error("Tipo de movimentação não escolhido");
  const epiId = saiDoEstoque(r.tipo) ? r.epi?.id : r.anterior?.epi_id;
  if (!epiId) throw new Error("EPI não escolhido");
  return {
    _chave: entrada.chave,
    _tipo: r.tipo,
    _funcionario_id: r.funcionarioId,
    _empresa_id: entrada.empresaId,
    _epi_id: epiId,
    _entrega_origem_id: precisaDeEntregaAnterior(r.tipo) ? r.anterior?.id ?? null : null,
    _quantidade: Number(r.quantidade),
    _data: r.data,
    _motivo: rotulosDosCampos(r.tipo).motivo ? r.motivo.trim() : null,
    _unidade_origem_id: entrada.unidadeOrigemId || entrada.empresaId,
    _assinatura: entrada.assinatura,
    _nome_assinatura: entrada.nomeAssinatura,
  };
}

/**
 * O erro do banco em português para a tela. A função do banco já devolve
 * a frase pronta; aqui só se trata o caso de ela ainda não existir.
 */
export function mensagemDoErro(erro: { code?: string; message?: string } | null | undefined): string {
  if (!erro) return "Erro desconhecido.";
  const msg = erro.message || "";
  if (erro.code === "PGRST202" || erro.code === "42883" || /registrar_movimentacao_epi/.test(msg) && /not find|does not exist|não existe/i.test(msg)) {
    return "Esta função ainda não foi instalada no banco de dados. Fale com o administrador.";
  }
  return msg || "Não foi possível registrar a movimentação.";
}
