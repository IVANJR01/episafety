import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migracao = fs.readFileSync(
  path.resolve(__dirname, "../../supabase/migrations/20261223120000_onda3_seguranca_permissoes_rls.sql"),
  "utf8",
);

const rollback = fs.readFileSync(
  path.resolve(__dirname, "../../supabase/pendentes/ONDA3_ROLLBACK.sql"),
  "utf8",
);

const testesSql = fs.readFileSync(
  path.resolve(__dirname, "../../supabase/pendentes/ONDA3_TESTES.sql"),
  "utf8",
);

describe("Onda 3 — Migração de Segurança Backend e RLS (P1–P5)", () => {
  it("P1: é idempotente — faz DROP POLICY IF EXISTS para todas as policies Onda3 criadas", () => {
    const criadas = [...migracao.matchAll(/CREATE POLICY "([^"]+)"/g)].map((m) => m[1]);
    expect(criadas.length).toBeGreaterThanOrEqual(18);
    for (const nome of criadas) {
      expect(migracao).toContain(`DROP POLICY IF EXISTS "${nome}"`);
    }
  });

  it("P2: adiciona contrato_id em entregas com trigger seguro e isolamento estrito entre contratos", () => {
    expect(migracao).toContain("ADD COLUMN IF NOT EXISTS contrato_id uuid REFERENCES public.contratos(id)");
    expect(migracao).toContain("entregas_default_contrato_id()");
    expect(migracao).toContain("OR entregas.contrato_id = public.user_contrato_id(auth.uid())");
  });

  it("P3: todas as policies Onda3 UPDATE possuem WITH CHECK explícito (incl. contrato de empresa autorizada)", () => {
    const blocosUpdate = [
      "Onda3 update entregas",
      "Onda3 update contratos",
      "Onda3 update contrato_epis",
      "Onda3 update contrato_epis_movimentacoes",
    ];
    for (const nome of blocosUpdate) {
      const idx = migracao.indexOf(`CREATE POLICY "${nome}"`);
      expect(idx).toBeGreaterThan(-1);
      const trecho = migracao.slice(idx, migracao.indexOf(";", idx));
      expect(trecho).toContain("WITH CHECK (");
    }
    const idxEntregasUpd = migracao.indexOf('CREATE POLICY "Onda3 update entregas"');
    const trechoEntregasUpd = migracao.slice(idxEntregasUpd, migracao.indexOf(";", idxEntregasUpd));
    expect(trechoEntregasUpd.slice(trechoEntregasUpd.indexOf("WITH CHECK ("))).toContain("public.contratos c");
    expect(migracao).toContain("CREATE OR REPLACE FUNCTION public.get_user_empresa_id(");
    expect(migracao).toContain("CREATE OR REPLACE FUNCTION public.is_in_user_company_tree(");
    expect(migracao).toContain("CREATE OR REPLACE FUNCTION public.is_active_empresa(");
  });

  it("P4: remove a policy anônima e policies permissivas extras de entregas/contratos", () => {
    expect(migracao).toContain('DROP POLICY IF EXISTS "Anon can check email" ON public.usuarios_liberados');
    expect(migracao).toContain('DROP POLICY IF EXISTS "Tenant read entregas by contract" ON public.entregas');
    expect(migracao).toContain('DROP POLICY IF EXISTS "Tenant read entregas from parent company" ON public.entregas');
    expect(migracao).toContain('DROP POLICY IF EXISTS "Tenant read entregas by employee" ON public.entregas');
    expect(migracao).toContain('DROP POLICY IF EXISTS "Tenant read contratos" ON public.contratos');
    expect(migracao).toContain('DROP POLICY IF EXISTS "Contract user read contrato_epis" ON public.contrato_epis');
    expect(migracao).toContain('DROP POLICY IF EXISTS "Contract user read contrato_epis_movimentacoes" ON public.contrato_epis_movimentacoes');
    expect(migracao).toContain('CREATE POLICY "Principal full access contrato_epis"');
    expect(migracao).toContain('CREATE POLICY "Principal full access contrato_epis_movimentacoes"');
  });

  it("P5: rollback SQL é executável, separado dos testes e restaura funções e policies anteriores", () => {
    const idxDropFn = rollback.indexOf("DROP FUNCTION IF EXISTS public.is_empresa_do_usuario");
    expect(idxDropFn).toBeGreaterThan(-1);
    const antesDropFn = rollback.slice(0, idxDropFn);
    expect(antesDropFn).toContain('DROP POLICY IF EXISTS "Onda3 read entregas"');
    expect(antesDropFn).toContain('DROP POLICY IF EXISTS "Principal full access contratos company tree"');
    expect(antesDropFn).toContain('DROP POLICY IF EXISTS "Principal full access contrato_epis"');
    expect(antesDropFn).toContain('DROP POLICY IF EXISTS "Principal full access contrato_epis_movimentacoes"');
    expect(antesDropFn).toContain('DROP POLICY IF EXISTS "ler historico importado"');
    expect(rollback).not.toMatch(/DROP\s+FUNCTION.*CASCADE/i);
    expect(rollback).toContain("CREATE OR REPLACE FUNCTION public.get_user_empresa_id(");
    expect(rollback).toContain("CREATE OR REPLACE FUNCTION public.is_in_user_company_tree(");
    expect(rollback).toContain("CREATE OR REPLACE FUNCTION public.is_active_empresa(");
    expect(rollback).toContain("CREATE OR REPLACE FUNCTION public.is_super_admin(");
    expect(rollback).toContain("CREATE OR REPLACE FUNCTION public.is_principal(");
    expect(rollback).toContain("CREATE OR REPLACE FUNCTION public.has_permission(");
    expect(rollback).toContain('CREATE POLICY "Principal full access contrato_epis"');
    expect(rollback).toContain('CREATE POLICY "Tenant read usuarios_liberados"');
    expect(rollback).toContain('CREATE POLICY "Tenant insert usuarios_liberados"');
    expect(rollback).toContain('CREATE POLICY "Tenant update usuarios_liberados"');
    expect(rollback).toContain('CREATE POLICY "Tenant delete usuarios_liberados"');
    expect(rollback).toContain('CREATE POLICY "Tenant read entregas"');
    expect(rollback).toContain('CREATE POLICY "Tenant read entregas by contract"');
    expect(rollback).toContain('CREATE POLICY "Tenant read contratos"');
    expect(rollback).toContain('CREATE POLICY "Contract user read contrato_epis"');
    expect(rollback).toContain('CREATE POLICY "Tenant read contrato_epis"');
    expect(rollback).toContain('CREATE POLICY "Tenant insert contrato_epis"');
    expect(rollback).toContain('CREATE POLICY "Tenant update contrato_epis"');
    expect(rollback).toContain('CREATE POLICY "Tenant delete contrato_epis"');
    expect(rollback).toContain('CREATE POLICY "Tenant read contrato_epis by unidade"');
    expect(rollback).toContain('CREATE POLICY "ler historico importado"');
    expect(rollback).toContain("bypasses de RLS por");
    expect(testesSql).toContain("ROLLBACK;");
    expect(testesSql).toContain("v_entrega_null");
    expect(testesSql).toContain("UPDATE public.profiles");
    expect(testesSql).toContain("INSERT INTO public.usuario_empresas");
    expect(testesSql).toContain("controle positivo");
    expect(testesSql).not.toContain("COMMIT;");
  });
});
