import React, { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, FileSpreadsheet, ListTree, Loader2, Plus, RefreshCw, Search, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useEstruturaEmpresa } from "@/hooks/useEstruturaEmpresa";
import { AlvoPendencia, filtrarArvore } from "@/lib/estruturaEmpresa";
import { IndicadoresEstrutura } from "./IndicadoresEstrutura";
import { ArvoreEstrutura } from "./ArvoreEstrutura";
import { PendenciasEstrutura } from "./PendenciasEstrutura";
import { AlvoEdicao, PainelEstrutura } from "./PainelEstrutura";
import { CadastroGuiado } from "./CadastroGuiado";

/**
 * Modo simples da Estrutura da Empresa: tudo numa tela só.
 *
 * Em cima, os números e as três ações. Embaixo, a árvore (o que existe) ao
 * lado das pendências (o que falta). Editar abre um painel lateral; cadastrar
 * abre o cadastro guiado. Nenhuma aba para trocar.
 */
export function EstruturaSimples({ onAbrirAvancado }: { onAbrirAvancado: (aba?: string) => void }) {
  const navigate = useNavigate();
  const estrutura = useEstruturaEmpresa();
  const { nucleo, dados, arvore, pendencias, indicadores } = estrutura;

  const [busca, setBusca] = useState("");
  const [abertos, setAbertos] = useState<Set<string> | true>(new Set());
  const [painel, setPainel] = useState<AlvoEdicao | null>(null);
  const [guiado, setGuiado] = useState<{ aberto: boolean; setorId: string | null }>({ aberto: false, setorId: null });
  const [importar, setImportar] = useState(false);
  const pendenciasRef = useRef<HTMLDivElement>(null);
  const arvoreRef = useRef<HTMLDivElement>(null);

  const arvoreVisivel = useMemo(() => filtrarArvore(arvore, busca), [arvore, busca]);

  const alternar = (id: string) => setAbertos((prev) => {
    const atual = prev === true ? new Set(arvore.setores.map((s) => s.setor.id)) : new Set(prev);
    if (atual.has(id)) atual.delete(id); else atual.add(id);
    return atual;
  });

  const corrigir = (alvo: AlvoPendencia) => {
    if (alvo.tipo === "limpeza") navigate("/cadastro/limpeza");
    else if (alvo.tipo === "colaboradores") navigate("/cadastro/funcionarios");
    else setPainel(alvo.tipo === "setor" ? { tipo: "setor", id: alvo.id } : alvo);
  };

  const rolar = (ref: React.RefObject<HTMLElement>) => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  if (nucleo.isLoading && dados.setores.length === 0) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Carregando a estrutura…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {nucleo.erroCarregamento && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <span>Parte da estrutura não carregou. O que aparece abaixo pode estar incompleto — não é sinal de cadastro vazio.</span>
          <Button size="sm" variant="outline" onClick={() => nucleo.recarregar()}>
            <RefreshCw className="mr-1 h-4 w-4" aria-hidden /> Tentar de novo
          </Button>
        </div>
      )}

      <IndicadoresEstrutura indicadores={indicadores} onVerPendencias={() => rolar(pendenciasRef)} />

      <div className="grid gap-3 sm:grid-cols-3">
        <AcaoPrincipal icone={Wand2} titulo="Montar estrutura" texto="Setor, funções e GES em um só cadastro guiado."
          destaque onClick={() => setGuiado({ aberto: true, setorId: null })} />
        <AcaoPrincipal icone={FileSpreadsheet} titulo="Importar planilha" texto="Várias funções de uma vez, a partir do Excel."
          onClick={() => setImportar(true)} />
        <AcaoPrincipal icone={ListTree} titulo="Consultar estrutura completa" texto="Abrir todos os setores com suas funções e GES."
          onClick={() => { setBusca(""); setAbertos(true); rolar(arvoreRef); }} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div ref={arvoreRef} className="order-2 min-w-0 space-y-3 lg:order-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg font-semibold">Estrutura</h2>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
              <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar setor, função ou GES…"
                className="pl-8" aria-label="Buscar na estrutura" />
            </div>
            <Button variant="outline" size="sm" onClick={() => setAbertos(abertos === true ? new Set() : true)}>
              {abertos === true ? "Recolher tudo" : "Abrir tudo"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setPainel({ tipo: "ges" })}>
              <Plus className="mr-1 h-4 w-4" aria-hidden /> GES
            </Button>
          </div>
          <ArvoreEstrutura
            arvore={arvoreVisivel} dados={dados}
            abertos={busca.trim() ? true : abertos}
            onAlternar={alternar}
            onAbrir={(a) => setPainel(a.tipo === "setor" ? { tipo: "setor", id: a.id } : a)}
            onAdicionarFuncoes={(setorId) => setGuiado({ aberto: true, setorId })}
          />
        </div>

        <aside ref={pendenciasRef} className="order-1 space-y-3 lg:order-2 lg:sticky lg:top-4 lg:self-start" aria-label="Pendências">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden /> O que falta
          </h2>
          <PendenciasEstrutura pendencias={pendencias} onCorrigir={corrigir} />
        </aside>
      </div>

      <PainelEstrutura
        alvo={painel} estrutura={estrutura} onFechar={() => setPainel(null)} onTrocar={setPainel}
        onAdicionarFuncoes={(setorId) => { setPainel(null); setGuiado({ aberto: true, setorId }); }}
      />
      <CadastroGuiado aberto={guiado.aberto} setorInicial={guiado.setorId} estrutura={estrutura}
        onFechar={() => setGuiado({ aberto: false, setorId: null })} />

      {/* Importação com prévia é da Fase 3. Até lá, a tela diz isso — e
          aponta o recurso que já existe, em vez de fingir que importou. */}
      <Dialog open={importar} onOpenChange={setImportar}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Importar planilha</DialogTitle>
            <DialogDescription>
              A importação de Excel/CSV com modelo para baixar e prévia antes de gravar ainda não está pronta.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Hoje dá para colar uma lista de funções de uma vez no modo avançado, na aba Funções → “Colar em lote”.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportar(false)}>Fechar</Button>
            <Button onClick={() => { setImportar(false); onAbrirAvancado("funcoes"); }}>Abrir “Colar em lote”</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AcaoPrincipal({ icone: Icone, titulo, texto, onClick, destaque }: {
  icone: React.ElementType; titulo: string; texto: string; onClick: () => void; destaque?: boolean;
}) {
  return (
    <button type="button" onClick={onClick}
      className={destaque
        ? "flex items-start gap-3 rounded-xl bg-primary p-4 text-left text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        : "flex items-start gap-3 rounded-xl border bg-card p-4 text-left shadow-sm transition hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"}>
      <Icone className={destaque ? "mt-0.5 h-5 w-5 shrink-0" : "mt-0.5 h-5 w-5 shrink-0 text-primary"} aria-hidden />
      <span>
        <span className="block font-semibold">{titulo}</span>
        <span className={destaque ? "block text-sm text-primary-foreground/85" : "block text-sm text-muted-foreground"}>{texto}</span>
      </span>
    </button>
  );
}
