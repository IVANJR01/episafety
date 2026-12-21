import { describe, it, expect } from "vitest";
import {
  buscarGlobal,
  destinoDoColaborador,
  formatarCpfParaBusca,
  mascararCpf,
  type ContextoBusca,
} from "./buscaGlobal";

/**
 * A busca global consulta o banco com o CPF no formato gravado e só
 * pergunta pelas entidades que o menu libera. Estes testes seguram as
 * duas regras: sem elas o termo com dígitos não acha o colaborador, e
 * um módulo sem Visualizar ainda dispararia a consulta.
 */

type Chamada = { tabela: string; filtros: string[] };

function clienteFalso(opcoes: {
  chamadas: Chamada[];
  dados?: Record<string, unknown[]>;
  falhar?: string;
}) {
  return {
    from(tabela: string) {
      const chamada: Chamada = { tabela, filtros: [] };
      opcoes.chamadas.push(chamada);
      const e: any = {
        select: () => e,
        eq: (coluna: string, valor: string) => { chamada.filtros.push(`eq:${coluna}:${valor}`); return e; },
        in: (coluna: string, valor: string[]) => { chamada.filtros.push(`in:${coluna}:${valor.join(",")}`); return e; },
        ilike: (coluna: string, valor: string) => { chamada.filtros.push(`ilike:${coluna}:${valor}`); return e; },
        or: (filtro: string) => { chamada.filtros.push(`or:${filtro}`); return e; },
        not: (coluna: string, operador: string, valor: unknown) => { chamada.filtros.push(`not:${coluna}:${operador}:${valor}`); return e; },
        limit: () => e,
        abortSignal: () => e,
        then: (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => {
          if (opcoes.falhar === tabela) {
            return Promise.resolve({ data: null, error: { message: "falhou" } }).then(ok, falha);
          }
          return Promise.resolve({ data: opcoes.dados?.[tabela] ?? [], error: null }).then(ok, falha);
        },
      };
      return e;
    },
  };
}

const ctxBase = (canAccess: (k: string) => boolean, empresaId = "e1"): ContextoBusca => ({
  empresaId,
  empresaScopeIds: [empresaId],
  isSuperAdmin: false,
  canAccess,
  empresas: [{ id: "e1", nome: "Empresa Um" }, { id: "e2", nome: "Empresa Dois" }],
});

describe("CPF da busca global", () => {
  it("converte termo parcial só com dígitos para o formato gravado", () => {
    expect(formatarCpfParaBusca("12345678")).toBe("123.456.78");
    expect(formatarCpfParaBusca("123.456.789-00")).toBe("123.456.789-00");
    expect(formatarCpfParaBusca("Ana")).toBeNull();
  });

  it("mascara o CPF e não devolve o número inteiro", () => {
    expect(mascararCpf("123.456.789-00")).toBe("***.456.789-**");
    expect(mascararCpf("123.456.789-00")).not.toContain("123");
    expect(mascararCpf("123.456.789-00")).not.toContain("00");
  });

  it("consulta o colaborador com o CPF pontuado, não só com os dígitos", async () => {
    const chamadas: Chamada[] = [];
    await buscarGlobal(
      clienteFalso({
        chamadas,
        dados: {
          funcionarios: [{ id: "f1", nome: "ANA TESTE", matricula: "M1", cpf: "123.456.789-00" }],
        },
      }),
      "12345678",
      ctxBase((k) => k === "cadastro_funcionarios"),
    );
    const consulta = chamadas.find((c) => c.tabela === "funcionarios");
    expect(consulta?.filtros.some((f) => f.includes("123.456.78"))).toBe(true);
    expect(consulta?.filtros.some((f) => f.includes("12345678") && !f.includes("123.456.78"))).toBe(false);
  });
});

describe("permissão da busca global", () => {
  it("não envia consulta de entidade sem Visualizar", async () => {
    const chamadas: Chamada[] = [];
    const grupos = await buscarGlobal(
      clienteFalso({ chamadas, dados: { funcionarios: [] } }),
      "ana",
      ctxBase((k) => k === "cadastro_funcionarios"),
    );
    expect(chamadas.map((c) => c.tabela)).toEqual(["funcionarios"]);
    expect(grupos.map((g) => g.entidade)).toEqual(["colaborador"]);
  });

  it("sem arquivo digital, o colaborador abre a lista de cadastro", () => {
    expect(destinoDoColaborador("f1", () => false)).toBe("/cadastro/funcionarios");
    expect(destinoDoColaborador("f1", (k) => k === "arquivo_digital")).toBe("/arquivo-digital/dossie/f1");
  });
});

describe("empresa ativa e erro parcial", () => {
  it("filtra colaborador, PGR e documento pelo escopo, e ASO pela empresa ativa", async () => {
    const chamadas: Chamada[] = [];
    await buscarGlobal(
      clienteFalso({ chamadas }),
      "ana",
      {
        ...ctxBase(() => true, "e2"),
        empresaScopeIds: ["e2", "filial"],
      },
    );
    const aso = chamadas.filter((c) => c.tabela === "asos");
    expect(aso.length).toBeGreaterThan(0);
    expect(aso.every((c) => c.filtros.includes("eq:empresa_id:e2"))).toBe(true);
    const funcionario = chamadas.find((c) => c.tabela === "funcionarios" && c.filtros.some((f) => f.startsWith("or:")));
    expect(funcionario?.filtros).toContain("in:empresa_id:e2,filial");
  });

  it("CPF só com dígitos não compara a versão do PGR com o número inteiro", async () => {
    const chamadas: Chamada[] = [];
    await buscarGlobal(
      clienteFalso({ chamadas }),
      "11122233344",
      ctxBase((k) => k === "pgr"),
    );
    const pgr = chamadas.find((c) => c.tabela === "pgr_documentos");
    expect(pgr?.filtros.some((f) => f.includes("versao.eq.11122233344"))).toBe(false);
  });

  it("erro de uma entidade não apaga o resultado das outras", async () => {
    const grupos = await buscarGlobal(
      clienteFalso({
        chamadas: [],
        falhar: "asos",
        dados: {
          funcionarios: [{ id: "f1", nome: "ANA TESTE", matricula: "M1", cpf: "123.456.789-00" }],
        },
      }),
      "ana",
      ctxBase((k) => k === "cadastro_funcionarios" || k === "aso"),
    );
    const colaborador = grupos.find((g) => g.entidade === "colaborador");
    const aso = grupos.find((g) => g.entidade === "aso");
    expect(colaborador?.erro).toBe(false);
    expect(colaborador?.itens[0]?.titulo).toBe("ANA TESTE");
    expect(colaborador?.itens[0]?.detalhe).toContain("***");
    expect(aso?.erro).toBe(true);
    expect(aso?.itens).toEqual([]);
  });
});
