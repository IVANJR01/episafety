/*
 * O que aparece enquanto uma página abre — e se ela não puder abrir.
 *
 * Esqueleto com a altura do destino, para a troca de tela não empurrar o
 * layout. Spinner fica só na ação que a pessoa disparou (salvar, gerar PDF).
 */
import { CloudOff, RefreshCw } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";

export function EsqueletoDePagina() {
  return (
    <div className="space-y-6" role="status" aria-live="polite" aria-label="Carregando página">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
      </div>
      <Skeleton className="h-10 w-full max-w-md rounded-lg" />
      <EsqueletoTabela linhas={5} />
    </div>
  );
}

export function EsqueletoTabela({ linhas = 6, colunas = 5 }: { linhas?: number; colunas?: number }) {
  return (
    <div className="overflow-hidden rounded-md border border-border" role="status" aria-label="Carregando tabela">
      <div className="grid gap-3 border-b bg-muted/60 px-3 py-2" style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))` }}>
        {Array.from({ length: colunas }).map((_, i) => <Skeleton key={i} className="h-3 w-3/4" />)}
      </div>
      <div className="divide-y">
        {Array.from({ length: linhas }).map((_, r) => (
          <div key={r} className="grid gap-3 px-3 py-2.5" style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))` }}>
            {Array.from({ length: colunas }).map((_, c) => <Skeleton key={c} className="h-4 w-full" />)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function EsqueletoDocumento() {
  return (
    <div className="space-y-4" role="status" aria-live="polite" aria-label="Carregando documento">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-9 w-32" />
      </div>
      <Skeleton className="h-10 w-full max-w-xl" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-3 rounded-lg border p-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
        <div className="space-y-3 rounded-lg border p-4">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </div>
    </div>
  );
}

export function EsqueletoTelaCheia() {
  return (
    <div className="min-h-screen bg-background p-6">
      <EsqueletoDePagina />
    </div>
  );
}

export function PaginaIndisponivel({ semConexao }: { semConexao: boolean }) {
  const Icone = semConexao ? CloudOff : RefreshCw;
  return (
    <div className="flex min-h-[50vh] items-center justify-center px-4" role="alert">
      <div className="max-w-sm text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          <Icone className="h-6 w-6 text-muted-foreground" />
        </div>
        <h2 className="text-base font-semibold text-foreground">
          {semConexao ? "Página indisponível sem conexão" : "Não foi possível abrir esta página"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {semConexao
            ? "Ela estará disponível assim que a internet voltar."
            : "Verifique sua conexão e tente novamente."}
        </p>
        {!semConexao && (
          <Button variant="outline" size="sm" className="mt-4" onClick={() => window.location.reload()}>
            <RefreshCw className="mr-1.5 h-4 w-4" /> Recarregar
          </Button>
        )}
      </div>
    </div>
  );
}

export const PaginaSemConexao = () => <PaginaIndisponivel semConexao />;
export const PaginaComFalha = () => <PaginaIndisponivel semConexao={false} />;
