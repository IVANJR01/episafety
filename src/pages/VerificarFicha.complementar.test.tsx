import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import VerificarFicha from "./VerificarFicha";

const CODIGO = "ab".repeat(20);
let resposta: unknown = null;

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: resposta, error: null }),
  },
}));

function montar() {
  return render(
    <MemoryRouter initialEntries={[`/verificar/${CODIGO}`]}>
      <Routes>
        <Route path="/verificar/:codigo" element={<VerificarFicha />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("conferência da ciência complementar", () => {
  beforeEach(() => { resposta = null; });

  it("mostra a data da coleta, e a data original só como data da entrega", async () => {
    resposta = [{
      encontrado: true,
      empresa: "EMPRESA FICTICIA",
      funcionario: "MARIA S.",
      cargo: "AUXILIAR",
      data_entrega: "2022-05-03",
      assinado_em: "2026-12-21T18:04:05.000Z",
      epi: "LUVA",
      ca: "12345",
      tipo: "entrega",
      quantidade: 1,
      ciencia: "Ciência complementar no SafetySoluções",
    }];
    montar();
    expect(await screen.findByText(/Ciência complementar dada no SafetySoluções/)).toBeTruthy();
    expect(screen.getByText("03/05/2022")).toBeTruthy();
    expect(screen.getByText("Ciência complementar coletada em")).toBeTruthy();
    const coleta = new Date("2026-12-21T18:04:05.000Z");
    const esperado = `${coleta.toLocaleDateString("pt-BR")} ${coleta.toLocaleTimeString("pt-BR")}`;
    expect(screen.getByText(esperado)).toBeTruthy();
    expect(screen.queryByText("Assinatura registrada em")).toBeNull();
  });

  it("entrega nativa continua com o rótulo de assinatura registrada", async () => {
    resposta = [{
      encontrado: true,
      empresa: "EMPRESA FICTICIA",
      funcionario: "MARIA S.",
      cargo: null,
      data_entrega: "2026-09-09",
      assinado_em: "2026-09-09T12:00:00.000Z",
      epi: "PROTETOR",
      ca: "18190",
      tipo: "entrega",
      quantidade: 1,
      ciencia: null,
    }];
    montar();
    expect(await screen.findByText("Assinatura registrada em")).toBeTruthy();
    expect(screen.queryByText(/Ciência complementar/)).toBeNull();
  });
});
