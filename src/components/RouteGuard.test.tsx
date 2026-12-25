import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { RouteGuard } from "./RouteGuard";

const mockAuth = {
  loading: false,
  isSuperAdmin: false,
  isPrincipal: false,
  modulosPermitidos: [] as string[],
};

const mockMfa = {
  loading: false,
  required: false,
  hasMfa: true,
  isAal2: true,
  enforced: false,
  graceDaysRemaining: 0,
  graceUntil: null,
};

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockAuth,
}));

vi.mock("@/hooks/useMfaStatus", () => ({
  useMfaStatus: () => mockMfa,
}));

function renderGuarded(props: { moduleKey?: string; requireSuperAdmin?: boolean; requireAdmin?: boolean }) {
  return render(
    <MemoryRouter initialEntries={["/backups"]}>
      <Routes>
        <Route path="/setup-mfa" element={<div>Configuração 2FA obrigatória</div>} />
        <Route
          path="*"
          element={
            <RouteGuard {...props}>
              <div>Conteúdo protegido</div>
            </RouteGuard>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("RouteGuard", () => {
  beforeEach(() => {
    mockAuth.loading = false;
    mockAuth.isSuperAdmin = false;
    mockAuth.isPrincipal = false;
    mockAuth.modulosPermitidos = [];
    mockMfa.loading = false;
    mockMfa.hasMfa = true;
    mockMfa.isAal2 = true;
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

  it("Super Admin com MFA em AAL2 acessa rotas requireSuperAdmin", () => {
    mockAuth.isSuperAdmin = true;
    mockMfa.hasMfa = true;
    mockMfa.isAal2 = true;
    renderGuarded({ requireSuperAdmin: true });
    expect(screen.getByText("Conteúdo protegido")).toBeInTheDocument();
  });

  it("Super Admin sem MFA ou em AAL1 não acessa rotas requireSuperAdmin", () => {
    mockAuth.isSuperAdmin = true;
    mockMfa.hasMfa = false;
    mockMfa.isAal2 = false;
    const { unmount } = renderGuarded({ requireSuperAdmin: true });
    expect(screen.queryByText("Conteúdo protegido")).not.toBeInTheDocument();
    unmount();

    mockMfa.hasMfa = true;
    mockMfa.isAal2 = false;
    renderGuarded({ requireSuperAdmin: true });
    expect(screen.queryByText("Conteúdo protegido")).not.toBeInTheDocument();
  });
});
