import { describe, expect, it } from "vitest";
import type { PendenteHistorico } from "./assinaturaComplementar";
import {
  contagemDoLote, idsMarcados, loteDoColaborador, preSelecionar, textoDaContagem,
  type EntregaNativaPendente,
} from "./assinaturaUnica";

const FUNC = "func-1";
const OUTRO = "func-2";

const nativa = (over: Partial<EntregaNativaPendente> = {}): EntregaNativaPendente => ({
  id: "n1", funcionario_id: FUNC, epi_id: "epi-1", quantidade: 1,
  data: "2026-03-10", tipo: "entrega", assinatura_colaborador: null,
  ...over,
});

const historico = (over: Partial<PendenteHistorico> = {}): PendenteHistorico => ({
  id: "h1", empresa_id: "emp", funcionario_id: FUNC, funcionario_nome: "MARIA",
  matricula: "10", data_entrega: "2022-05-03T15:00:00.000Z", epi_nome: "LUVA",
  ca: "123", quantidade: 2, motivo: "ENTREGA", excluido_em: null,
  assinatura: null, assinatura_origem_url: null,
  ...over,
});

const lote = (nativas: EntregaNativaPendente[], hist: PendenteHistorico[]) => loteDoColaborador({
  funcionarioId: FUNC,
  nativas,
  historico: hist,
  nomeEpi: () => "CAPACETE",
  caEpi: () => "111",
  rotuloMotivo: (tipo) => tipo === "substituicao" ? "Substituição" : "Entrega",
});

describe("lote da assinatura única", () => {
  it("pré-seleciona nativas e histórico do colaborador e ignora devolução, exclusão e já assinada", () => {
    const itens = lote(
      [
        nativa({ id: "n-ok" }),
        nativa({ id: "n-dev", tipo: "devolucao" }),
        nativa({ id: "n-assinada", assinatura_colaborador: "data:image/jpeg;base64,xx" }),
        nativa({ id: "n-outro", funcionario_id: OUTRO }),
      ],
      [
        historico({ id: "h-ok" }),
        historico({ id: "h-excluida", excluido_em: "2023-01-01" }),
        historico({ id: "h-assinada", assinatura: "arquivo:x" }),
        historico({ id: "h-link", assinatura_origem_url: "https://origem/a.png" }),
        historico({ id: "h-outro", funcionario_id: OUTRO }),
      ],
    );
    expect(itens.map((i) => i.id)).toEqual(["n-ok", "h-ok"]);
    expect(preSelecionar(itens)).toEqual(["atual:n-ok", "historico:h-ok"]);
    expect(itens[0]).toMatchObject({ dataOriginal: "10/03/2026", equipamento: "CAPACETE", ca: "111", motivo: "Entrega" });
    expect(itens[1]).toMatchObject({ equipamento: "LUVA", ca: "123", quantidade: 2, motivo: "ENTREGA" });
  });

  it("grava só os ids exibidos e ainda marcados", () => {
    const itens = lote([nativa({ id: "n1" }), nativa({ id: "n2" })], [historico({ id: "h1" }), historico({ id: "h2" })]);
    const marcadas = ["atual:n1", "historico:h2", "atual:nao-esta-na-lista", "historico:h-futuro"];
    expect(idsMarcados(itens, marcadas)).toEqual({ nativas: ["n1"], historico: ["h2"] });
    expect(contagemDoLote(itens, marcadas)).toEqual({ atuais: 1, historico: 1, total: 2 });
    expect(textoDaContagem(1, 1)).toBe("1 entrega atual · 1 do histórico");
  });
});
