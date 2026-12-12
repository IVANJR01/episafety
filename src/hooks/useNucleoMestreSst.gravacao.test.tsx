import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Gravação e exclusão da estrutura, no nível do hook.
 *
 * O que precisa valer:
 *  - com `exigirPersistencia`, recusa do banco ou queda de conexão viram ERRO
 *    (e nada vai para o cache do navegador fingindo estar salvo);
 *  - sem a opção, as outras telas continuam como estavam (cache local);
 *  - exclusão com erro, ou que não apagou linha nenhuma, não diz "removido".
 *
 * Banco simulado; dados fictícios. Nenhum banco real é acessado.
 */

type Resposta = { data: unknown; error: unknown } | (() => never);
const respostas = new Map<string, Resposta>();
const operacoes: string[] = [];

function construtor(tabela: string) {
  let op = "select";
  const b: any = {};
  for (const m of ["select", "eq", "in", "order", "single", "maybeSingle", "not", "neq", "limit"]) {
    b[m] = () => b;
  }
  for (const m of ["upsert", "delete", "insert", "update"]) {
    b[m] = () => { op = m; operacoes.push(`${tabela}:${m}`); return b; };
  }
  b.then = (ok: any, falha: any) => {
    const r = respostas.get(`${tabela}:${op}`);
    if (typeof r === "function") {
      try { r(); } catch (e) { return Promise.reject(e).then(ok, falha); }
    }
    return Promise.resolve(r ?? { data: op === "select" ? [] : null, error: null }).then(ok, falha);
  };
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (t: string) => construtor(t) },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ empresaId: "emp-ficticia", empresasIds: ["emp-ficticia"], isSuperAdmin: false, empresaScopeIds: ["emp-ficticia"] }),
}));
const vazio = { data: [], isLoading: false, error: null, refetch: () => undefined };
const estabelecimentos = {
  ...vazio, data: [{ id: "e-1", nome: "Matriz Fictícia", tipo: "proprio", empresa_id: "emp-ficticia" }],
};
vi.mock("@/hooks/useSupabaseData", () => ({
  useSupabaseQuery: (tabela: string) => (tabela === "sst_estabelecimentos" ? estabelecimentos : vazio),
}));
const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
const setCachedData = vi.fn();
vi.mock("@/lib/offlineStorage", () => ({
  getCachedData: () => [],
  setCachedData: (...a: unknown[]) => setCachedData(...a),
}));

import { useNucleoMestreSst } from "./useNucleoMestreSst";

const montar = (opcoes?: { exigirPersistencia?: boolean }) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(() => useNucleoMestreSst(opcoes), { wrapper }).result;
};

const recusa = { data: null, error: { message: "new row violates row-level security policy", code: "42501" } };
const semRede = { data: null, error: { message: "TypeError: Failed to fetch", details: "" } };
const titulos = () => toast.mock.calls.map((c) => c[0]?.title);

beforeEach(() => {
  cleanup();
  respostas.clear();
  operacoes.length = 0;
  toast.mockReset();
  setCachedData.mockReset();
});

describe("gravação com exigirPersistencia (tela antiga)", () => {
  it("banco recusa a função: erro, nada no cache, nenhum 'Sucesso'", async () => {
    respostas.set("sst_funcoes:upsert", recusa);
    respostas.set("aso_funcoes:upsert", recusa);
    const r = montar({ exigirPersistencia: true });
    await act(async () => {
      await expect(r.current.saveFuncao({ nome: "Overloquista" } as any)).rejects.toMatchObject({
        message: expect.stringMatching(/row-level security/),
      });
    });
    expect(setCachedData).not.toHaveBeenCalled();
    expect(titulos()).not.toContain("Sucesso");
    expect(titulos()).toContain("Erro ao salvar função");
  });

  it("queda de conexão no setor: erro, nada no cache", async () => {
    respostas.set("sst_setores:upsert", semRede);
    respostas.set("aso_setores:upsert", semRede);
    const r = montar({ exigirPersistencia: true });
    await act(async () => {
      await expect(r.current.saveSetor({ nome: "EXPEDIÇÃO" } as any)).rejects.toBeTruthy();
    });
    expect(setCachedData).not.toHaveBeenCalled();
    expect(titulos()).not.toContain("Sucesso");
  });

  it("vale também para estabelecimento, ambiente, processo e GES", async () => {
    for (const t of ["sst_estabelecimentos", "empresa_config", "sst_ambientes", "sst_processos", "sst_ges", "ghe_ges"]) {
      respostas.set(`${t}:upsert`, recusa);
    }
    const r = montar({ exigirPersistencia: true });
    await act(async () => {
      await expect(r.current.saveEstabelecimento({ nome: "Filial Fictícia", tipo: "proprio" } as any)).rejects.toBeTruthy();
      await expect(r.current.saveAmbiente({ nome: "Galpão" } as any)).rejects.toBeTruthy();
      await expect(r.current.saveProcesso({ nome: "Corte" } as any)).rejects.toBeTruthy();
      await expect(r.current.saveGes({ codigo: "GES-09", nome: "Teste" } as any)).rejects.toBeTruthy();
    });
    expect(setCachedData).not.toHaveBeenCalled();
    expect(titulos()).not.toContain("Sucesso");
  });

  it("banco aceita: devolve o registro gravado e avisa sucesso", async () => {
    respostas.set("sst_funcoes:upsert", { data: { id: "f-1", nome: "Overloquista" }, error: null });
    const r = montar({ exigirPersistencia: true });
    let salva: any;
    await act(async () => { salva = await r.current.saveFuncao({ nome: "Overloquista" } as any); });
    expect(salva).toEqual({ id: "f-1", nome: "Overloquista" });
    expect(setCachedData).not.toHaveBeenCalled();
    expect(titulos()).toContain("Sucesso");
  });
});

describe("sem a opção (outras telas, comportamento mantido)", () => {
  it("recusa do banco ainda cai no cache local", async () => {
    respostas.set("sst_funcoes:upsert", recusa);
    respostas.set("aso_funcoes:upsert", recusa);
    const r = montar();
    await act(async () => { await r.current.saveFuncao({ nome: "Overloquista" } as any); });
    expect(setCachedData).toHaveBeenCalledWith("sst_funcoes", expect.any(Array));
  });
});

describe("exclusão conferida", () => {
  it("erro do banco ao excluir setor: rejeita e avisa erro, não 'removido'", async () => {
    respostas.set("sst_setores:delete", { data: null, error: { message: "permission denied for table sst_setores" } });
    const r = montar({ exigirPersistencia: true });
    await act(async () => {
      await expect(r.current.deleteSetor("s-1")).rejects.toMatchObject({ message: expect.stringMatching(/permission denied/) });
    });
    expect(titulos()).toContain("Erro ao remover");
    expect(titulos()).not.toContain("Sucesso");
    // Com a primeira etapa falhando, a tabela antiga nem é tocada.
    expect(operacoes).not.toContain("aso_setores:delete");
  });

  it("nada apagado (linha escondida pela regra de acesso): rejeita", async () => {
    respostas.set("sst_funcoes:delete", { data: [], error: null });
    respostas.set("aso_funcoes:delete", { data: [], error: null });
    const r = montar({ exigirPersistencia: true });
    await act(async () => {
      await expect(r.current.deleteFuncao("f-1")).rejects.toMatchObject({ message: expect.stringMatching(/Nada foi removido/) });
    });
    expect(titulos()).not.toContain("Sucesso");
  });

  it("setor só na tabela antiga: conta como removido", async () => {
    respostas.set("sst_setores:delete", { data: [], error: null });
    respostas.set("aso_setores:delete", { data: [{ id: "s-1" }], error: null });
    const r = montar({ exigirPersistencia: true });
    await act(async () => { await r.current.deleteSetor("s-1"); });
    expect(titulos()).toContain("Sucesso");
  });

  it("estabelecimento: se a primeira exclusão falha, empresa_config NÃO é tocada", async () => {
    respostas.set("sst_estabelecimentos:delete", { data: null, error: { message: "permission denied" } });
    const r = montar({ exigirPersistencia: true });
    await act(async () => {
      await expect(r.current.deleteEstabelecimento("e-1")).rejects.toBeTruthy();
    });
    expect(operacoes).toContain("sst_estabelecimentos:delete");
    expect(operacoes).not.toContain("empresa_config:delete");
  });

  it("estabelecimento próprio sem erro: apaga também o espelho em empresa_config", async () => {
    respostas.set("sst_estabelecimentos:delete", { data: [{ id: "e-1" }], error: null });
    respostas.set("empresa_config:delete", { data: [{ id: "e-1" }], error: null });
    const r = montar({ exigirPersistencia: true });
    await act(async () => { await r.current.deleteEstabelecimento("e-1"); });
    expect(operacoes).toEqual(expect.arrayContaining(["sst_estabelecimentos:delete", "empresa_config:delete"]));
    expect(titulos()).toContain("Sucesso");
  });

  it("ambiente e processo: erro do banco vira erro", async () => {
    respostas.set("sst_ambientes:delete", { data: null, error: { message: "falhou" } });
    respostas.set("sst_processos:delete", { data: null, error: { message: "falhou" } });
    const r = montar({ exigirPersistencia: true });
    await act(async () => {
      await expect(r.current.deleteAmbiente("a-1")).rejects.toBeTruthy();
      await expect(r.current.deleteProcesso("p-1")).rejects.toBeTruthy();
    });
    expect(titulos()).not.toContain("Sucesso");
  });
});
