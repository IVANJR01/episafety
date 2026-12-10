import { describe, it, expect } from "vitest";
import { linhasDaFicha, saldoDaLinha, type MovimentoDaFicha } from "./fichaEpiLinhas";

const CA: Record<string, string> = { plug: "5745", pff2: "38503", plug2: "5745" };
const ca = (id: string) => CA[id];
let seq = 0;
const mov = (p: Partial<MovimentoDaFicha>): MovimentoDaFicha => ({
  id: `m${++seq}`, epi_id: "plug", data: "2026-11-16", created_at: `2026-11-16T10:00:0${seq % 10}`,
  tipo: "entrega", status: "entregue", ...p,
});

describe("linhasDaFicha", () => {
  it("o caso da ficha do print: devolução vira data na linha da entrega, sem linha a mais", () => {
    const plug = mov({ epi_id: "plug", status: "devolvido", created_at: "2026-11-16T16:42:00" });
    const pff2 = mov({ epi_id: "pff2", status: "devolvido", created_at: "2026-11-16T16:42:01" });
    const devPlug = mov({ epi_id: "plug", tipo: "devolucao", status: "devolvido", data: "2026-11-17", created_at: "2026-11-17T09:00:00" });
    const devPff2 = mov({ epi_id: "pff2", tipo: "devolucao", status: "devolvido", data: "2026-11-17", created_at: "2026-11-17T09:00:01" });
    const linhas = linhasDaFicha([devPff2, devPlug, pff2, plug], ca);
    expect(linhas.map((l) => l.id)).toEqual([pff2.id, plug.id]);
    expect(linhas.every((l) => l.data_devolucao === "2026-11-17")).toBe(true);
  });

  it("a substituição continua na ficha: é uma entrega nova, com assinatura", () => {
    const velha = mov({ status: "substituido", created_at: "2026-11-01T08:00:00" });
    const nova = mov({ tipo: "substituicao", data: "2026-11-10", created_at: "2026-11-10T08:00:00" });
    const linhas = linhasDaFicha([velha, nova], ca);
    expect(linhas).toHaveLength(2);
    expect(linhas.find((l) => l.id === velha.id)!.data_devolucao).toBe("2026-11-10");
    expect(linhas.find((l) => l.id === nova.id)!.data_devolucao).toBeNull();
  });

  it("duas entregas do mesmo EPI devolvidas em dias diferentes: cada uma com a sua data", () => {
    const a = mov({ status: "devolvido", created_at: "2026-10-01T08:00:00" });
    const devA = mov({ tipo: "devolucao", status: "devolvido", data: "2026-10-05", created_at: "2026-10-05T08:00:00" });
    const b = mov({ status: "devolvido", created_at: "2026-10-06T08:00:00" });
    const devB = mov({ tipo: "devolucao", status: "devolvido", data: "2026-10-20", created_at: "2026-10-20T08:00:00" });
    const linhas = linhasDaFicha([a, devA, b, devB], ca);
    expect(linhas.map((l) => [l.id, l.data_devolucao])).toEqual([[a.id, "2026-10-05"], [b.id, "2026-10-20"]]);
  });

  it("duas entregas abertas ao mesmo tempo: cada devolução fecha uma só", () => {
    const a = mov({ status: "devolvido", created_at: "2026-10-01T08:00:00" });
    const b = mov({ status: "devolvido", created_at: "2026-10-02T08:00:00" });
    const devA = mov({ tipo: "devolucao", status: "devolvido", data: "2026-10-05", created_at: "2026-10-05T08:00:00" });
    const devB = mov({ tipo: "devolucao", status: "devolvido", data: "2026-10-20", created_at: "2026-10-20T08:00:00" });
    const linhas = linhasDaFicha([a, b, devA, devB], ca);
    expect(linhas.map((l) => [l.id, l.data_devolucao])).toEqual([[a.id, "2026-10-05"], [b.id, "2026-10-20"]]);
  });

  it("devolução anterior à entrega não fecha essa entrega", () => {
    const antiga = mov({ tipo: "devolucao", status: "devolvido", data: "2026-09-01", created_at: "2026-09-01T08:00:00" });
    const a = mov({ status: "devolvido", created_at: "2026-10-01T08:00:00" });
    const devA = mov({ tipo: "devolucao", status: "devolvido", data: "2026-10-05", created_at: "2026-10-05T08:00:00" });
    const linhas = linhasDaFicha([antiga, a, devA], ca);
    expect(linhas.find((l) => l.id === a.id)!.data_devolucao).toBe("2026-10-05");
    expect(linhas.map((l) => l.id)).toContain(antiga.id);
  });

  it("mesmo CA em cadastro de EPI diferente ainda é o mesmo EPI", () => {
    const a = mov({ epi_id: "plug", status: "devolvido", created_at: "2026-10-01T08:00:00" });
    const dev = mov({ epi_id: "plug2", tipo: "devolucao", status: "devolvido", data: "2026-10-05", created_at: "2026-10-05T08:00:00" });
    expect(linhasDaFicha([a, dev], ca).map((l) => l.id)).toEqual([a.id]);
  });

  it("devolução de outro EPI não fecha a entrega errada", () => {
    const a = mov({ epi_id: "plug", status: "devolvido", created_at: "2026-10-01T08:00:00" });
    const dev = mov({ epi_id: "pff2", tipo: "devolucao", status: "devolvido", data: "2026-10-05", created_at: "2026-10-05T08:00:00" });
    const linhas = linhasDaFicha([a, dev], ca);
    expect(linhas).toHaveLength(2);
  });

  it("devolução cuja entrega foi apagada continua aparecendo", () => {
    const dev = mov({ tipo: "devolucao", status: "devolvido", data: "2026-10-05" });
    expect(linhasDaFicha([dev], ca)).toHaveLength(1);
  });

  it("entrega ainda em uso não tem data de devolução", () => {
    expect(linhasDaFicha([mov({})], ca)[0].data_devolucao).toBeNull();
  });
});

describe("linhasDaFicha — movimentação de EPI (baixa ligada à entrega de origem)", () => {
  const base = (p: Partial<MovimentoDaFicha>): MovimentoDaFicha => mov({ quantidade: 1, ...p });

  it("entrega de 2 com perda de 1: continua aberta e mostra saldo 1", () => {
    const e = base({ id: "e", quantidade: 2, status: "ativo", created_at: "2026-11-01T08:00:00" });
    const p = base({ id: "p", tipo: "perda", status: "perdido", entrega_origem_id: "e", data: "2026-11-05", created_at: "2026-11-05T08:00:00" });
    const l = linhasDaFicha([e, p], ca);
    const linhaE = l.find((x) => x.id === "e")!;
    expect(linhaE.em_posse).toBe(1);
    expect(linhaE.data_devolucao).toBeNull();
    expect(saldoDaLinha({ quantidade: linhaE.quantidade ?? 0, em_posse: linhaE.em_posse })).toBe("1 c/ ele");
  });

  it("substituição parcial e depois do restante: a entrega fecha com a data da última", () => {
    const e = base({ id: "e", quantidade: 2, status: "substituido", created_at: "2026-11-01T08:00:00" });
    const s1 = base({ id: "s1", tipo: "substituicao", status: "ativo", entrega_origem_id: "e", data: "2026-11-05", created_at: "2026-11-05T08:00:00" });
    const s2 = base({ id: "s2", tipo: "substituicao", status: "ativo", entrega_origem_id: "e", data: "2026-11-09", created_at: "2026-11-09T08:00:00" });
    const l = linhasDaFicha([e, s1, s2], ca);
    expect(l.find((x) => x.id === "e")!.data_devolucao).toBe("2026-11-09");
    expect(l.find((x) => x.id === "e")!.em_posse).toBeNull(); // encerrada: não está mais com ele
    expect(l).toHaveLength(3); // as substituições continuam: são EPI novo, assinado
  });

  it("duas entregas do mesmo EPI: a substituição ligada à 2ª não fecha a 1ª", () => {
    const a = base({ id: "a", status: "devolvido", created_at: "2026-10-01T08:00:00" });
    const b = base({ id: "b", status: "substituido", created_at: "2026-10-02T08:00:00" });
    const s = base({ id: "s", tipo: "substituicao", status: "ativo", entrega_origem_id: "b", data: "2026-10-03", created_at: "2026-10-03T08:00:00" });
    const devA = base({ id: "dA", tipo: "devolucao", status: "devolvido", data: "2026-10-10", created_at: "2026-10-10T08:00:00" });
    const l = linhasDaFicha([a, b, s, devA], ca);
    expect(l.find((x) => x.id === "a")!.data_devolucao).toBe("2026-10-10");
    expect(l.find((x) => x.id === "b")!.data_devolucao).toBe("2026-10-03");
  });

  it("tela antiga com descarte: o registro de descarte da escolhida sai da ficha", () => {
    const x = base({ id: "x", status: "substituido", created_at: "2026-10-01T08:00:00" });
    const nova = base({ id: "n", tipo: "substituicao", status: "ativo", entrega_origem_id: "x", data: "2026-10-05", created_at: "2026-10-05T08:00:00" });
    const desc = base({ id: "d", tipo: "devolucao", status: "devolvido", quantidade: 0, data: "2026-10-05", created_at: "2026-10-05T08:00:01",
      observacao: "Descarte automático por substituição em 2026-10-05 • Entrega origem: x • Status anterior: ativo" });
    const l = linhasDaFicha([x, nova, desc], ca);
    expect(l.map((m) => m.id)).toEqual(["x", "n"]);
    expect(l.find((m) => m.id === "x")!.data_devolucao).toBe("2026-10-05");
  });

  it("sem vínculo (registros antigos), nada muda: em_posse fica vazio", () => {
    const e = base({ id: "e", quantidade: 2, status: "ativo" });
    expect(linhasDaFicha([e], ca)[0].em_posse).toBeNull();
  });
});

describe("ficha com devolução parcial ligada à entrega (revisão 4)", () => {
  it("entrega de 3 com 1 devolvida: continua na ficha com '2 c/ ele' e sem linha de devolução", () => {
    const e = mov({ id: "e", quantidade: 3, status: "ativo", created_at: "2026-11-01T08:00:00", data: "2026-11-01" });
    const d = mov({ id: "d", tipo: "devolucao", status: "devolvido", quantidade: 1, entrega_origem_id: "e", data: "2026-11-05", created_at: "2026-11-05T08:00:00" });
    const linhas = linhasDaFicha([e, d], ca);
    expect(linhas.map((l) => l.id)).toEqual(["e"]);
    expect(linhas[0].em_posse).toBe(2);
    expect(linhas[0].data_devolucao).toBeNull();
    expect(saldoDaLinha({ quantidade: 3, em_posse: linhas[0].em_posse })).toBe("2 c/ ele");
  });

  it("devolvida em duas vezes: a data de devolução é a da última, e nenhuma linha de devolução sobra", () => {
    const e = mov({ id: "e", quantidade: 3, status: "devolvido", created_at: "2026-11-01T08:00:00", data: "2026-11-01" });
    const d1 = mov({ id: "d1", tipo: "devolucao", status: "devolvido", quantidade: 1, entrega_origem_id: "e", data: "2026-11-05", created_at: "2026-11-05T08:00:00" });
    const d2 = mov({ id: "d2", tipo: "devolucao", status: "devolvido", quantidade: 2, entrega_origem_id: "e", data: "2026-11-20", created_at: "2026-11-20T08:00:00" });
    const linhas = linhasDaFicha([e, d1, d2], ca);
    expect(linhas.map((l) => [l.id, l.data_devolucao])).toEqual([["e", "2026-11-20"]]);
  });

  it("substituição da tela antiga ligada pelo gatilho + descarte ligado: a antiga fecha na data da troca; o descarte sai", () => {
    const velha = mov({ id: "v", status: "substituido", created_at: "2026-11-01T08:00:00", data: "2026-11-01" });
    const nova = mov({ id: "n", tipo: "substituicao", status: "ativo", entrega_origem_id: "v", data: "2026-11-10", created_at: "2026-11-10T08:00:00" });
    const desc = mov({ id: "x", tipo: "devolucao", status: "devolvido", quantidade: 0, entrega_origem_id: "v", data: "2026-11-10", created_at: "2026-11-10T08:00:01" });
    const linhas = linhasDaFicha([velha, nova, desc], ca);
    expect(linhas.map((l) => [l.id, l.data_devolucao])).toEqual([["v", "2026-11-10"], ["n", null]]);
  });

  it("devolução ligada a uma entrega que não está na ficha (apagada) continua aparecendo", () => {
    const d = mov({ id: "d", tipo: "devolucao", status: "devolvido", quantidade: 1, entrega_origem_id: "sumiu" });
    expect(linhasDaFicha([d], ca).map((l) => l.id)).toEqual(["d"]);
  });
});
