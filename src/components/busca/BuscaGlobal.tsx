import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { isOnline } from "@/lib/offlineStorage";
import {
  BUSCA_DEBOUNCE_MS,
  BUSCA_MIN_CHARS,
  ROTULO_DA_ENTIDADE,
  TELA_DA_ENTIDADE,
  buscarEntidade,
  buscarGlobal,
  entidadesPermitidas,
  type ContextoBusca,
  type EmpresaBusca,
  type EntidadeBusca,
  type GrupoBusca,
  type ItemBusca,
} from "@/lib/buscaGlobal";
import { cn } from "@/lib/utils";

interface BuscaGlobalProps {
  canAccess: (moduleKey: string) => boolean;
  empresaId: string | null;
  empresaScopeIds: string[];
  isSuperAdmin: boolean;
  empresas: EmpresaBusca[];
  empresaAtivaNome: string;
  onTrocarEmpresa: (id: string) => void;
  className?: string;
}

export function BuscaGlobal({
  canAccess,
  empresaId,
  empresaScopeIds,
  isSuperAdmin,
  empresas,
  empresaAtivaNome,
  onTrocarEmpresa,
  className,
}: BuscaGlobalProps) {
  const navigate = useNavigate();
  const listaId = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const geracao = useRef(0);
  const abortar = useRef<AbortController | null>(null);

  const permitidas = useMemo(() => entidadesPermitidas(canAccess), [canAccess]);
  const chavePermitidas = permitidas.join(",");
  const [termo, setTermo] = useState("");
  const [termoBuscado, setTermoBuscado] = useState("");
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const [grupos, setGrupos] = useState<GrupoBusca[]>([]);
  const [online, setOnline] = useState(() => isOnline());

  const ctx: ContextoBusca = useMemo(() => ({
    empresaId,
    empresaScopeIds,
    isSuperAdmin,
    canAccess,
    empresas,
  }), [empresaId, empresaScopeIds, isSuperAdmin, canAccess, empresas]);

  useEffect(() => {
    const atualizar = () => setOnline(isOnline());
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, []);

  useEffect(() => {
    const fechar = (evento: MouseEvent) => {
      if (!raiz.current?.contains(evento.target as Node)) setAberto(false);
    };
    document.addEventListener("mousedown", fechar);
    return () => document.removeEventListener("mousedown", fechar);
  }, []);

  const escopo = empresaScopeIds.join(",");
  const chaveEmpresas = empresas.map((e) => `${e.id}:${e.nome}`).join("|");

  useEffect(() => {
    const limpo = termo.trim();
    geracao.current += 1;
    abortar.current?.abort();
    setGrupos([]);
    setTermoBuscado("");
    setAtivo(0);
    if (!online || limpo.length < BUSCA_MIN_CHARS || permitidas.length === 0) return;
    const atual = geracao.current;
    const timer = window.setTimeout(() => {
      const controle = new AbortController();
      abortar.current = controle;
      setGrupos(permitidas.map((entidade) => ({ entidade, itens: [], carregando: true, erro: false })));
      setAberto(true);
      buscarGlobal(supabase, limpo, ctx, controle.signal).then((resultado) => {
        if (geracao.current !== atual || controle.signal.aborted) return;
        setGrupos(resultado);
        setTermoBuscado(limpo);
        setAtivo(0);
      });
    }, BUSCA_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      abortar.current?.abort();
    };
  }, [termo, online, empresaId, escopo, chaveEmpresas, chavePermitidas, isSuperAdmin, canAccess]);

  const itensVisiveis = grupos.flatMap((g) => g.itens);
  const total = itensVisiveis.length;
  const carregando = grupos.some((g) => g.carregando);
  const houveErro = grupos.some((g) => g.erro);
  const vazio = aberto && termoBuscado.length >= BUSCA_MIN_CHARS && !carregando && total === 0 && !houveErro;

  const escolher = (item: ItemBusca) => {
    setAberto(false);
    setTermo("");
    if (item.entidade === "empresa" && item.empresaId) {
      onTrocarEmpresa(item.empresaId);
      return;
    }
    if (item.href) navigate(item.href);
  };

  const tentarDeNovo = async (entidade: EntidadeBusca) => {
    const limpo = termo.trim();
    if (limpo.length < BUSCA_MIN_CHARS) return;
    const atual = geracao.current;
    setGrupos((atuais) => atuais.map((g) => (g.entidade === entidade ? { ...g, carregando: true, erro: false } : g)));
    const grupo = await buscarEntidade(entidade, supabase, limpo, ctx);
    if (geracao.current !== atual) return;
    setGrupos((atuais) => atuais.map((g) => (g.entidade === entidade ? grupo : g)));
  };

  if (permitidas.length === 0) return null;

  const anuncio = !online
    ? "Busca disponível só com internet"
    : carregando
      ? "Buscando"
      : aberto && termoBuscado
        ? `${total} resultado${total === 1 ? "" : "s"}`
        : "";

  return (
    <div ref={raiz} className={cn("relative w-full max-w-md", className)}>
      <label className="sr-only" htmlFor={`${listaId}-campo`}>Busca global</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          id={`${listaId}-campo`}
          type="search"
          role="combobox"
          aria-expanded={aberto}
          aria-controls={listaId}
          aria-autocomplete="list"
          aria-activedescendant={aberto && itensVisiveis[ativo] ? `${listaId}-${itensVisiveis[ativo].entidade}-${itensVisiveis[ativo].id}` : undefined}
          autoComplete="off"
          disabled={!online}
          placeholder={online ? "Buscar colaborador, ASO, empresa…" : "Busca disponível só com internet"}
          value={termo}
          onChange={(e) => {
            setTermo(e.target.value);
            setAberto(true);
          }}
          onFocus={() => { if (termo.trim().length >= BUSCA_MIN_CHARS) setAberto(true); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setAberto(false);
              return;
            }
            if (!aberto || itensVisiveis.length === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setAtivo((i) => (i + 1) % itensVisiveis.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setAtivo((i) => (i - 1 + itensVisiveis.length) % itensVisiveis.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const item = itensVisiveis[ativo];
              if (item) escolher(item);
            }
          }}
          className="h-11 w-full rounded-md border border-input bg-background pl-8 pr-3 text-base outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 md:h-9 md:text-sm"
        />
      </div>
      <div className="sr-only" aria-live="polite">{anuncio}</div>
      {aberto && online && termo.trim().length >= BUSCA_MIN_CHARS && (
        <div
          id={listaId}
          role="listbox"
          className="absolute right-0 z-50 mt-1 max-h-80 w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {grupos.map((grupo) => (
            <div key={grupo.entidade} className="py-1">
              <div className="flex items-center justify-between px-2 py-1 text-xs font-medium text-muted-foreground">
                <span>{ROTULO_DA_ENTIDADE[grupo.entidade]}</span>
                <a
                  href={TELA_DA_ENTIDADE[grupo.entidade]}
                  className="text-primary hover:underline"
                  onClick={(e) => {
                    e.preventDefault();
                    setAberto(false);
                    navigate(TELA_DA_ENTIDADE[grupo.entidade]);
                  }}
                >
                  Ver todos
                </a>
              </div>
              {grupo.carregando && (
                <p className="px-2 py-1.5 text-sm text-muted-foreground">Buscando…</p>
              )}
              {grupo.erro && (
                <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm">
                  <span>Não foi possível buscar em {ROTULO_DA_ENTIDADE[grupo.entidade]}</span>
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => tentarDeNovo(grupo.entidade)}
                  >
                    Tentar de novo
                  </button>
                </div>
              )}
              {!grupo.carregando && !grupo.erro && grupo.itens.map((item) => {
                const indice = itensVisiveis.findIndex((i) => i.entidade === item.entidade && i.id === item.id);
                const selecionado = indice === ativo;
                return (
                  <button
                    key={`${item.entidade}-${item.id}`}
                    id={`${listaId}-${item.entidade}-${item.id}`}
                    type="button"
                    role="option"
                    aria-selected={selecionado}
                    className={cn(
                      "flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left text-sm",
                      selecionado ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                    )}
                    onMouseEnter={() => setAtivo(indice)}
                    onClick={() => escolher(item)}
                  >
                    <span className="font-medium">{item.titulo}</span>
                    {item.detalhe && <span className="text-xs text-muted-foreground">{item.detalhe}</span>}
                  </button>
                );
              })}
            </div>
          ))}
          {vazio && (
            <p className="px-2 py-3 text-sm text-muted-foreground">
              Nenhum resultado para “{termoBuscado}” na empresa {empresaAtivaNome || "ativa"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
