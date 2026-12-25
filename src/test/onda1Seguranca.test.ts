import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ler = (rel: string) => fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");

describe("Onda 1 — Segurança, Principal vs Super Admin, Rotas e Cache", () => {
  it("AuthContext não promove is_principal a isSuperAdmin e limpa cache ao revogar ou sair", () => {
    const auth = ler("contexts/AuthContext.tsx");
    expect(auth).not.toContain("const isSuper = superAdmin || authResult.isPrincipal");
    expect(auth).not.toMatch(/checkSuperAdmin[\s\S]*is_principal/);
    expect(auth).toContain("clearAuthCache(user?.email)");
    expect(auth).toContain("clearAuthCache(currentUser.email)");
    expect(auth).toContain("mudouEscopoOuPermissao");
  });

  it("UsuariosLiberados não enfileira alterações de acesso na fila offline", () => {
    const ul = ler("pages/UsuariosLiberados.tsx");
    expect(ul).not.toContain("addToSyncQueue");
    expect(ul).toContain("Operação disponível apenas online");
  });

  it("App.tsx protege rotas internas com RouteGuard e separa Entregas/Fichas/Histórico", () => {
    const app = ler("App.tsx");
    expect(app).toContain('<RouteGuard moduleKey="entregas">');
    expect(app).toContain('<RouteGuard moduleKey="cadastro_usuarios">');
    expect(app).toContain('<RouteGuard requireSuperAdmin><Backups /></RouteGuard>');
    expect(app).toContain('<RouteGuard requireAdmin><Faturas /></RouteGuard>');

    const entregas = ler("pages/Entregas.tsx");
    expect(entregas).toContain('pode("fichas_aba")');
    expect(entregas).toContain('pode("historico_aba")');
    expect(entregas).toContain('pode("assinar_historico")');
  });
});
