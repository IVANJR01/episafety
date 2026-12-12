import React from "react";
import { useSearchParams } from "react-router-dom";
import { Network } from "lucide-react";
import { cn } from "@/lib/utils";
import { EstruturaOcupacionalTab } from "@/components/documentacao/EstruturaOcupacionalTab";
import { EstruturaSimples } from "@/components/estrutura/EstruturaSimples";

export type ModoEstrutura = "simples" | "avancado";

/**
 * Qual modo abrir.
 *
 * O simples é o padrão. O avançado abre quando pedido (?modo=avancado) ou
 * quando o endereço já aponta uma aba da tela antiga (?aba=ges, ?subaba=…):
 * são os links que outras telas usam — "voltar para a lista de GES" da tela
 * de Riscos e EPIs, o redirecionamento de /cadastro/ghe — e eles precisam
 * continuar caindo onde sempre caíram.
 */
export function modoDaEstrutura(params: URLSearchParams): ModoEstrutura {
  const modo = params.get("modo");
  if (modo === "avancado") return "avancado";
  if (modo === "simples") return "simples";
  return params.get("aba") || params.get("subaba") ? "avancado" : "simples";
}

/** Cadastros → Estrutura: Estrutura da Empresa, em modo simples ou avançado. */
export default function EstruturaEmpresaPage() {
  const [params, setParams] = useSearchParams();
  const modo = modoDaEstrutura(params);

  const trocar = (novo: ModoEstrutura, aba?: string) => {
    const p = new URLSearchParams(params);
    p.delete("aba");
    p.delete("subaba");
    if (novo === "avancado") {
      p.set("modo", "avancado");
      if (aba) p.set("aba", aba);
    } else {
      p.delete("modo");
    }
    setParams(p);
  };

  return (
    <div className="tela-larga space-y-6 p-4 pb-10 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
            <Network className="h-6 w-6 text-primary" aria-hidden />
            Estrutura da Empresa
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Organize os estabelecimentos, setores, funções e grupos de exposição da empresa em um só lugar.
          </p>
        </div>
        <div className="inline-flex rounded-lg bg-muted p-1" role="radiogroup" aria-label="Modo da tela">
          {(["simples", "avancado"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={modo === m} onClick={() => trocar(m)}
              className={cn("rounded-md px-3 py-1.5 text-sm font-medium transition",
                modo === m ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {m === "simples" ? "Modo simples" : "Modo avançado"}
            </button>
          ))}
        </div>
      </div>

      {modo === "avancado"
        ? <EstruturaOcupacionalTab />
        : <EstruturaSimples onAbrirAvancado={(aba) => trocar("avancado", aba)} />}
    </div>
  );
}
