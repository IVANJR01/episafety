import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { BuscaGlobal } from "./BuscaGlobal";

/**
 * A busca do cabeçalho só consulta depois do debounce, some quando o
 * perfil não vê nenhuma entidade, e descarta o resultado da empresa
 * anterior quando a empresa ativa muda.
 */

const CHAMADAS: { tabela: string; filtros: string[] }[] = [];
let FALHAR: string | null = null;
let EMPRESA_DADOS = "e1";

vi.mock("@/lib/offlineStorage", () => ({
  isOnline: () => true,
}));

vi.mock("@/integrations/supabase/client", () => {
  const consulta = (tabela: string) => {
    const registro = { tabela, filtros: [] as string[] };
    CHAMADAS.push(registro);
    const e: any = {
      select: () => e,
      eq: (coluna: string, valor: string) => { registro.filtros.push(`eq:${coluna}:${valor}`); return e; },
      in: (coluna: string, valor: string[]) => { registro.filtros.push(`in:${coluna}:${String(valor)}`); return e; },
      ilike: (coluna: string, valor: string) => { registro.filtros.push(`ilike:${coluna}:${valor}`); return e; },
      or: (filtro: string) => { registro.filtros.push(`or:${filtro}`); return e; },
      not: () => e,
      limit: () => e,
      abortSignal: () => e,
      then: (ok: (v: unknown) => unknown) => {
        if (FALHAR === tabela) return Promise.resolve({ data: null, error: { message: "falhou" } }).then(ok);
        const dados = tabela === "funcionarios"
          ? (EMPRESA_DADOS === "e1"
            ? [{ id: "f1", nome: "ANA TESTE", matricula: "M1", cpf: "123.456.789-00" }]
            : [{ id: "f2", nome: "BRUNO OUTRA", matricula: "M2", cpf: "987.654.321-00" }])
          : [];
        return Promise.resolve({ data: dados, error: null }).then(ok);
      },
    };
    return e;
  };
  return { supabase: { from: (t: string) => consulta(t) } };
});

const liberar = (...modulos: string[]) => (chave: string) => modulos.includes(chave);

function montar(props: Partial<React.ComponentProps<typeof BuscaGlobal>> = {}) {
  return render(
    <MemoryRouter>
      <BuscaGlobal
        canAccess={props.canAccess ?? liberar("cadastro_funcionarios", "aso")}
        empresaId={props.empresaId ?? "e1"}
        empresaScopeIds={props.empresaScopeIds ?? ["e1"]}
        isSuperAdmin={false}
        empresas={[{ id: "e1", nome: "Empresa Um" }, { id: "e2", nome: "Empresa Dois" }]}
        empresaAtivaNome={props.empresaAtivaNome ?? "Empresa Um"}
        onTrocarEmpresa={props.onTrocarEmpresa ?? (() => {})}
      />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  CHAMADAS.length = 0;
  FALHAR = null;
  EMPRESA_DADOS = "e1";
});

afterEach(() => {
  cleanup();
});

async function esperarBusca() {
  await new Promise((resolve) => setTimeout(resolve, 350));
}

describe("BuscaGlobal", () => {
  it("não mostra o campo quando o perfil não vê nenhuma entidade", () => {
    montar({ canAccess: () => false });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("acha o colaborador pelo CPF digitado só com dígitos e mostra o CPF mascarado", async () => {
    montar({ canAccess: liberar("cadastro_funcionarios") });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "12345678" } });
    await esperarBusca();
    expect(await screen.findByText("ANA TESTE")).toBeInTheDocument();
    expect(screen.getByText(/\*\*\*\.456\.789-\*\*/)).toBeInTheDocument();
    expect(screen.queryByText("123.456.789-00")).not.toBeInTheDocument();
    expect(CHAMADAS.some((c) => c.filtros.some((f) => f.includes("123.456.78")))).toBe(true);
  });

  it("não consulta entidade sem permissão", async () => {
    montar({ canAccess: liberar("cadastro_funcionarios") });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "ana" } });
    await esperarBusca();
    await screen.findByText("ANA TESTE");
    expect(CHAMADAS.map((c) => c.tabela)).toEqual(["funcionarios"]);
  });

  it("trocar a empresa ativa descarta o resultado da empresa anterior", async () => {
    const tela = montar({ canAccess: liberar("cadastro_funcionarios") });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "ana" } });
    await esperarBusca();
    expect(await screen.findByText("ANA TESTE")).toBeInTheDocument();

    EMPRESA_DADOS = "e2";
    tela.rerender(
      <MemoryRouter>
        <BuscaGlobal
          canAccess={liberar("cadastro_funcionarios")}
          empresaId="e2"
          empresaScopeIds={["e2"]}
          isSuperAdmin={false}
          empresas={[{ id: "e1", nome: "Empresa Um" }, { id: "e2", nome: "Empresa Dois" }]}
          empresaAtivaNome="Empresa Dois"
          onTrocarEmpresa={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText("ANA TESTE")).not.toBeInTheDocument();
    await esperarBusca();
    await waitFor(() => {
      expect(screen.queryByText("ANA TESTE")).not.toBeInTheDocument();
    });
    expect(CHAMADAS.some((c) => c.filtros.includes("in:empresa_id:e2"))).toBe(true);
  });

  it("erro de uma entidade não esconde as outras e oferece tentar de novo", async () => {
    FALHAR = "asos";
    montar({ canAccess: liberar("cadastro_funcionarios", "aso") });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "ana" } });
    await esperarBusca();
    expect(await screen.findByText("ANA TESTE")).toBeInTheDocument();
    expect(screen.getByText("Não foi possível buscar em ASO")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });
});
