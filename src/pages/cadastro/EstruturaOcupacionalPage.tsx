import React from "react";
import { EstruturaOcupacionalTab } from "@/components/documentacao/EstruturaOcupacionalTab";
import { Network } from "lucide-react";

/**
 * Página principal de Estrutura Ocupacional & GES do Cadastro Mestre.
 *
 * Desacoplada da Central de Documentação SST para que o usuário gerencie
 * a estrutura mestre da empresa (Estabelecimentos, Setores, Funções e GES)
 * sem poluição visual de catálogos de laudos (PGR, PCMSO, LTCAT) que pertencem
 * exclusivamente à Gestão SST.
 */
export default function EstruturaOcupacionalPage() {
  return (
    <div className="tela-larga p-4 md:p-6 space-y-6 pb-10">
      <div className="border-b pb-4">
        {/* A trilha (Cadastros / Estrutura) vem do menu, no topo do layout. */}
        <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
          <Network className="h-6 w-6 text-primary" />
          Estrutura
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Setores, funções e grupos de exposição (GES) da empresa — usados no PGR, PCMSO, ASO e EPIs.
        </p>
      </div>

      <div className="pt-2">
        <EstruturaOcupacionalTab />
      </div>
    </div>
  );
}
