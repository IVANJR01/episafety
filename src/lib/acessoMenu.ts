import { canAccessModule } from "@/lib/permissions";

export interface ContextoAcessoMenu {
  isSuperAdmin: boolean;
  isPrincipal: boolean;
  modulosPermitidos: string[];
}

/**
 * Mesma regra do menu lateral: super admin e principal entram em tudo;
 * os demais dependem de Visualizar no módulo.
 */
export function podeAcessarMenu(moduleKey: string, ctx: ContextoAcessoMenu): boolean {
  if (ctx.isSuperAdmin || ctx.isPrincipal) return true;
  // Portal RH: aceita chave nova `portal_rh`, legado `rh`, ou compat por `aso`.
  if (moduleKey === "portal_rh") {
    return canAccessModule(ctx.modulosPermitidos, "portal_rh")
      || canAccessModule(ctx.modulosPermitidos, "rh")
      || canAccessModule(ctx.modulosPermitidos, "aso");
  }
  // Extintores: aceita permissão direta ou herda de inspeções
  if (moduleKey === "extintores") {
    return canAccessModule(ctx.modulosPermitidos, "extintores")
      || canAccessModule(ctx.modulosPermitidos, "inspecoes_se");
  }
  return canAccessModule(ctx.modulosPermitidos, moduleKey);
}
