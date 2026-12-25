import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RouteGuard } from "./RouteGuard";

const mockAuth = {
  loading: false,
  isSuperAdmin: false,
  isPrincipal: false,
  modulosPermitidos: [] as string[],
};

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockAuth,
}));

function renderGuarded(props: { moduleKey?: string; requireSuperAdmin?: boolean; requireAdmin?: boolean }) {
  return render(
    <MemoryRouter>
      <RouteGuard {...props}>
        <div>Conteúdo protegido</div>
      </RouteGuard>
    </MemoryRouter>,
  );
}

describe("RouteGuard", () => {
  beforeEach(() => {
    mockAuth.loading = false;
    mockAuth.isSuperAdmin = false;
    mockAuth.isPrincipal = false;
    mockAuth.modulosPermitidos = [];
  });

  it("bloqueia acesso direto por URL quando usuário não tem permissão no módulo", () => {
    mockAuth.modulosPermitidos = ["entregas:view"];
    renderGuarded({ moduleKey: "cadastro_usuarios" });
    expect(screen.getByText("Acesso não autorizado")).toBeInTheDocument();
    expect(screen.queryByText("Conteúdo protegido")).not.toBeInTheDocument();
  });

  it("libera acesso quando usuário possui permissão no módulo", () => {
    mockAuth.modulosPermitidos = ["entregas:view", "entregas:create"];
    renderGuarded({ moduleKey: "entregas" });
    expect(screen.getByText("Conteúdo protegido")).toBeInTheDocument();
  });

  it("Principal acessa módulos e rotas requireAdmin, mas não acessa requireSuperAdmin", () => {
    mockAuth.isPrincipal = true;
    renderGuarded({ requireAdmin: true });
    expect(screen.getByText("Conteúdo protegido")).toBeInTheDocument();

    const { unmount } = renderGuarded({ requireSuperAdmin: true });
    expect(screen.getByText("Acesso não autorizado")).toBeInTheDocument();
    unmount();
  });

  it("Super Admin acessa rotas requireSuperAdmin", () => {
    mockAuth.isSuperAdmin = true;
    renderGuarded({ requireSuperAdmin: true });
    expect(screen.getByText("Conteúdo protegido")).toBeInTheDocument();
  });
});
