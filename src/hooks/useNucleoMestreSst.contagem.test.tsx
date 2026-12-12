import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { chaveDoSetor } from "@/lib/sstEstrutura";

/**
 * Colaboradores por setor, no nível do hook (a coluna "Colaboradores" da
 * lista de setores).
 *
 * Caso real: a funcionária do GES-03 foi salva com setor LIMPEZA e mesmo
 * assim a lista mostrava LIMPEZA com 0. A contagem precisa olhar o GES da
 * pessoa na estrutura, não só o texto do cadastro.
 *
 * Banco simulado; dados fictícios.
 */

const funcionarios = [
  // No GES-03: o texto ainda é o antigo, mas a estrutura diz LIMPEZA.
  { id: "p1", setor: "SERVIÇOS GERAIS", ghe_id: "g3" },
  // Sem GES: vale o texto do cadastro.
  { id: "p2", setor: "Loja", ghe_id: null },
];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => {
      const b: any = {};
      for (const m of ["select", "eq", "in", "order", "is", "not", "neq", "limit"]) b[m] = () => b;
      b.then = (ok: any, falha: any) =>
        Promise.resolve({ data: tabela === "funcionarios" ? funcionarios : [], error: null }).then(ok, falha);
      return b;
    },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ empresaId: "emp-ficticia", empresasIds: ["emp-ficticia"], isSuperAdmin: false, empresaScopeIds: ["emp-ficticia"] }),
}));
const tabelas: Record<string, unknown[]> = {
  sst_setores: [{ id: "s-lim", nome: "LIMPEZA", empresa_id: "emp-ficticia" }, { id: "s-loja", nome: "LOJA", empresa_id: "emp-ficticia" }],
  sst_funcoes: [{ id: "f-aux", nome: "AUXILIAR DE SERVIÇOS GERAIS", setor_id: "s-lim", empresa_id: "emp-ficticia" }],
  ghe_funcoes: [{ ghe_id: "g3", funcao_id: "f-aux" }],
};
vi.mock("@/hooks/useSupabaseData", () => ({
  useSupabaseQuery: (tabela: string) => ({
    data: tabelas[tabela] ?? [], isLoading: false, error: null, refetch: () => undefined,
  }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/offlineStorage", () => ({ getCachedData: () => [], setCachedData: vi.fn() }));

import { useNucleoMestreSst } from "./useNucleoMestreSst";

describe("contagem de colaboradores por setor", () => {
  it("quem está no GES do setor conta no setor, mesmo com o texto antigo no cadastro", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useNucleoMestreSst(), { wrapper });
    await waitFor(() =>
      expect(result.current.contagemTrabalhadoresPorSetor.get(chaveDoSetor("LIMPEZA"))).toBe(1));
    expect(result.current.contagemTrabalhadoresPorSetor.get(chaveDoSetor("LOJA"))).toBe(1);
    expect(result.current.contagemTrabalhadoresPorSetor.get(chaveDoSetor("SERVIÇOS GERAIS"))).toBeUndefined();
  });

  it("ao abrir a tela, busca os funcionários de novo, mesmo com lista recente no cache", async () => {
    // Cache de segundos atrás, de antes de a pessoa salvar o funcionário.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    qc.setQueryData(["sst-funcionarios-ativos", "emp-ficticia"], []);
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useNucleoMestreSst(), { wrapper });
    await waitFor(() =>
      expect(result.current.contagemTrabalhadoresPorSetor.get(chaveDoSetor("LIMPEZA"))).toBe(1));
  });
});
