import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";
import Auth from "../pages/Auth";
import ResetPassword from "../pages/ResetPassword";
import { getPasswordResetRedirectUrl, clearPasswordRecoveryPending, markPasswordRecoveryPending } from "../lib/authState";
import { exigirAal2SeMfaAtivo } from "../../supabase/functions/_shared/aal2";

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  getAuthenticatorAssuranceLevel: vi.fn(),
  listFactors: vi.fn(),
  challenge: vi.fn(),
  verify: vi.fn(),
  signOut: vi.fn(),
  getSession: vi.fn(),
  updateUser: vi.fn(),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signInWithPassword: mocks.signInWithPassword,
      resetPasswordForEmail: mocks.resetPasswordForEmail,
      signOut: mocks.signOut,
      getSession: mocks.getSession,
      updateUser: mocks.updateUser,
      onAuthStateChange: mocks.onAuthStateChange,
      mfa: {
        getAuthenticatorAssuranceLevel: mocks.getAuthenticatorAssuranceLevel,
        listFactors: mocks.listFactors,
        challenge: mocks.challenge,
        verify: mocks.verify,
      },
    },
  },
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/InstallBanner", () => ({ default: () => null }));
vi.mock("@/lib/instalarPwa", () => ({ pedirInstalacao: vi.fn() }));

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  clearPasswordRecoveryPending();
  mocks.signOut.mockResolvedValue({ error: null });
});

describe("Segurança de Autenticação, Recuperação de Senha e MFA TOTP", () => {
  it("exige código TOTP no login quando conta possui fator verificado em AAL1 -> AAL2", async () => {
    mocks.signInWithPassword.mockResolvedValue({ error: null });
    mocks.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal2" },
    });
    mocks.listFactors.mockResolvedValue({
      data: { totp: [{ id: "factor-123", status: "verified" }] },
    });
    mocks.challenge.mockResolvedValue({ data: { id: "ch-1" }, error: null });
    mocks.verify.mockResolvedValue({ error: null });

    render(
      <MemoryRouter>
        <Auth />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText("seu@email.com"), {
      target: { value: "admin@empresa.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "SenhaForte@123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

    const inputTotp = await screen.findByPlaceholderText("000000");
    fireEvent.change(inputTotp, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verificar código" }));

    await waitFor(() =>
      expect(mocks.verify).toHaveBeenCalledWith({
        factorId: "factor-123",
        challengeId: "ch-1",
        code: "123456",
      }),
    );
  });

  it("aplica cooldown contra abuso na solicitação de recuperação de senha", async () => {
    mocks.resetPasswordForEmail.mockResolvedValue({ error: null });

    render(
      <MemoryRouter>
        <Auth />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Esqueci minha senha" }));
    fireEvent.change(screen.getByPlaceholderText("seu@email.com"), {
      target: { value: "admin@empresa.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar Link de Recuperação" }));

    await waitFor(() => expect(mocks.resetPasswordForEmail).toHaveBeenCalledTimes(1));

    // Segunda tentativa imediata deve ser bloqueada pelo cooldown local de 60s
    fireEvent.click(screen.getByRole("button", { name: "Esqueci minha senha" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar Link de Recuperação" }));
    expect(mocks.resetPasswordForEmail).toHaveBeenCalledTimes(1);
  });

  it("ResetPassword revoga outras sessões após atualizar senha forte e trata otp_expired / link inválido", async () => {
    window.history.replaceState({}, "", "/reset-password#error=access_denied&error_code=otp_expired");
    render(
      <MemoryRouter>
        <ResetPassword />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/Este link de recuperação expirou ou já foi utilizado/i)).toBeInTheDocument();
    cleanup();

    window.history.replaceState({}, "", "/reset-password#type=recovery");
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
    mocks.updateUser.mockResolvedValue({ error: null });
    render(
      <MemoryRouter>
        <ResetPassword />
      </MemoryRouter>,
    );
    const pwdInputs = await screen.findAllByPlaceholderText("••••••••");
    const logoImg = screen.getByAltText("SafetySoluções") as HTMLImageElement;
    expect(logoImg.getAttribute("src")).toBe("/marca/logo-256.webp");
    expect(logoImg.className).toContain("w-32 h-32 object-contain");
    fireEvent.change(pwdInputs[0], { target: { value: "NovaSenha@2026" } });
    fireEvent.change(pwdInputs[1], { target: { value: "NovaSenha@2026" } });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar Senha" }));

    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith({ password: "NovaSenha@2026" }));
    await waitFor(() => expect(mocks.signOut).toHaveBeenCalledWith({ scope: "others" }));
    window.history.replaceState({}, "", "/");
  });

  it("ResetPassword funciona mesmo quando o GoTrueClient já limpou o hash (/reset-password#) antes do componente montar", async () => {
    const recoveryPayload = Buffer.from(
      JSON.stringify({ sub: "u1", amr: [{ method: "recovery", timestamp: 1700000000 }] }),
    ).toString("base64url");
    const recoveryToken = `h.${recoveryPayload}.s`;

    window.history.replaceState({}, "", "/reset-password#");
    mocks.getSession.mockResolvedValue({
      data: { session: { access_token: recoveryToken, user: { id: "u1" } } },
    });
    mocks.updateUser.mockResolvedValue({ error: null });

    render(
      <MemoryRouter>
        <ResetPassword />
      </MemoryRouter>,
    );

    const pwdInputs = await screen.findAllByPlaceholderText("••••••••");
    const logoImg = screen.getByAltText("SafetySoluções") as HTMLImageElement;
    expect(logoImg.getAttribute("src")).toBe("/marca/logo-256.webp");
    expect(logoImg.className).toContain("w-32 h-32 object-contain");
    fireEvent.change(pwdInputs[0], { target: { value: "NovaSenha@2026" } });
    fireEvent.change(pwdInputs[1], { target: { value: "NovaSenha@2026" } });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar Senha" }));

    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith({ password: "NovaSenha@2026" }));
    await waitFor(() => expect(mocks.signOut).toHaveBeenCalledWith({ scope: "others" }));
    window.history.replaceState({}, "", "/");
  });

  it("ResetPassword bloqueia sessão comum sem sinal de recuperação", async () => {
    const normalPayload = Buffer.from(
      JSON.stringify({ sub: "u1", amr: [{ method: "password", timestamp: 1700000000 }] }),
    ).toString("base64url");
    const normalToken = `h.${normalPayload}.s`;

    window.history.replaceState({}, "", "/reset-password#");
    mocks.getSession.mockResolvedValue({
      data: { session: { access_token: normalToken, user: { id: "u1" } } },
    });

    render(
      <MemoryRouter>
        <ResetPassword />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Link de recuperação inválido ou expirado/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Atualizar Senha" })).not.toBeInTheDocument();
    window.history.replaceState({}, "", "/");
  });

  it("getPasswordResetRedirectUrl usa URL oficial fora de localhost/dev", () => {
    markPasswordRecoveryPending();
    clearPasswordRecoveryPending();
    expect(getPasswordResetRedirectUrl()).toMatch(/^http:\/\/localhost(:\d+)?\/reset-password$/);
  });

  it("exigirAal2SeMfaAtivo bloqueia AAL1 quando há fator MFA verificado e libera em AAL2", async () => {
    const mkToken = (aal: string) => {
      const payload = Buffer.from(JSON.stringify({ sub: "u1", aal })).toString("base64url");
      return `h.${payload}.s`;
    };
    const adminMock = {
      auth: {
        admin: {
          getUserById: vi.fn(async () => ({
            data: { user: { id: "u1", factors: [{ status: "verified" }] } },
            error: null,
          })),
        },
      },
    } as any;

    const r1 = await exigirAal2SeMfaAtivo(adminMock, "u1", mkToken("aal1"));
    expect(r1.ok).toBe(false);
    if (r1.ok === false) expect(r1.status).toBe(403);

    const r2 = await exigirAal2SeMfaAtivo(adminMock, "u1", mkToken("aal2"));
    expect(r2).toEqual({ ok: true });

    // Edge Functions sensíveis devem importar exigirAal2SeMfaAtivo
    for (const fn of ["admin-set-password", "create-user", "google-drive", "backup-diario"]) {
      const src = fs.readFileSync(path.resolve(__dirname, `../../supabase/functions/${fn}/index.ts`), "utf8");
      expect(src).toContain("exigirAal2SeMfaAtivo");
    }
  });
});
