import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

const sql = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261221121000_rls_rh_emissao_aso.sql"),
  "utf-8",
);
const sqlSemComentario = sql
  .split("\n")
  .filter((linha) => !linha.trim().startsWith("--"))
  .join("\n");
const portal = readFileSync(resolve(process.cwd(), "src/pages/rh/PortalRH.tsx"), "utf-8");

describe("RLS da emissão de ASO pela conta só RH", () => {
  it("libera locais, médicos, insert e leitura só do ASO criado pela própria conta", () => {
    expect(sql).toContain("locais_emissao_select_rh_v5");
    expect(sql).toContain("aso_medicos_select_rh_v5");
    expect(sql).toContain("asos_insert_rh_v5");
    expect(sql).toContain("asos_select_rh_proprio_v5");
    expect(sql).toContain("aso_riscos_insert_rh_v5");
    expect(sql).toContain("aso_riscos_select_rh_v5");
    expect(sql).toContain("aso_exames_insert_rh_v5");
    expect(sql).toContain("aso_exames_select_rh_v5");
    expect(sql).toContain("'rh:view'");
    expect(sql).toContain("'rh:create'");
    const insertAso = sql.slice(sql.indexOf("create policy asos_insert_rh_v5"), sql.indexOf("create policy asos_select_rh_proprio_v5"));
    expect(insertAso).toContain("created_by = (select auth.uid())");
    expect(insertAso).toContain("'rh:create'");
    expect(sql).toContain("is_active_empresa");
  });

  it("não concede módulo técnico nem mexe na validade do ASO", () => {
    expect(sqlSemComentario).not.toMatch(/aso:(view|create|edit|delete)/);
    expect(sqlSemComentario).not.toContain("portal_rh:");
    expect(sqlSemComentario).not.toContain("validadeAso");
    expect(sqlSemComentario).not.toContain("has_aso_full_access");
  });

  it("completa created_by com auth.uid() quando o insert vem vazio", () => {
    expect(sql).toContain("asos_preencher_created_by");
    expect(sql).toContain("new.created_by := auth.uid()");
    expect(portal).toContain("created_by: user?.id || null");
  });
});
