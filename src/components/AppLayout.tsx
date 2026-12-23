import { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, LogOut, Building2, ChevronDown, Crown, X, Download, RefreshCw, PanelLeftClose, PanelLeftOpen, User, ChevronsUpDown } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { podeAcessarMenu } from "@/lib/acessoMenu";
import { BuscaGlobal } from "@/components/busca/BuscaGlobal";
import { versaoParaMostrar } from "@/lib/verificarAtualizacao";
import { forceAppUpdate } from "@/lib/appUpdate";
import SuporteButton from "@/components/SuporteButton";
import TermsAcceptanceBanner from "@/components/TermsAcceptanceBanner";
import { pedirInstalacao } from "@/lib/instalarPwa";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  MODULOS_MENU, MODULO_ADMIN, ATALHOS_CELULAR, itemAtivo, moduloDoItem,
  type ItemMenu, type ModuloMenu,
} from "@/lib/menuNavegacao";
import { AppShell } from "@/components/layout/AppShell";
import { CabecalhoPagina } from "@/components/layout/CabecalhoPagina";
import { DensidadeToggle } from "@/components/layout/DensidadeToggle";

interface EmpresaSwitcherInfo {
  nome: string;
  empresa_pai_id: string | null;
}

/*
 * A árvore do menu mora em src/lib/menuNavegacao.ts. Este arquivo só a
 * desenha: módulos recolhíveis (um aberto por vez), item ativo pela rota,
 * barra recolhível no computador e gaveta no celular.
 */

const CHAVE_RECOLHIDO = "menu-lateral-recolhido";

function lerRecolhido(): boolean {
  try { return localStorage.getItem(CHAVE_RECOLHIDO) === "1"; } catch { return false; }
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { signOut, user, modulosPermitidos, isSuperAdmin, isPrincipal, empresaId, empresasIds, empresaScopeIds, setActiveEmpresaId } = useAuth();
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showInstallButton, setShowInstallButton] = useState(false);
  const [faturasAlerta, setFaturasAlerta] = useState(0);
  const [checking, setChecking] = useState(false);
  const [empresasInfo, setEmpresasInfo] = useState<Record<string, EmpresaSwitcherInfo>>({});

  // Load empresa names for the switcher
  const showEmpresaSwitcher = empresasIds.length > 0 || isSuperAdmin || isPrincipal;
  useEffect(() => {
    if (empresasIds.length === 0) return;
    supabase.from("empresa_config").select("id, nome, empresa_pai_id").in("id", empresasIds).then(({ data }) => {
      if (data) {
        const map: Record<string, EmpresaSwitcherInfo> = {};
        data.forEach((e: any) => {
          map[e.id] = {
            nome: e.nome,
            empresa_pai_id: e.empresa_pai_id || null,
          };
        });
        setEmpresasInfo(map);
      }
    });
  }, [empresasIds]);

  const empresasSwitcherIds = useMemo(() => {
    if (!isSuperAdmin && !isPrincipal) return empresasIds;

    // Administradores alternam somente entre matrizes. Filiais continuam
    // dentro do escopo da matriz e permanecem disponíveis nos módulos.
    return empresasIds.filter((id) => {
      const empresa = empresasInfo[id];
      return empresa && !empresa.empresa_pai_id;
    });
  }, [empresasIds, empresasInfo, isSuperAdmin, isPrincipal]);

  const empresaSelecionadaId = useMemo(() => {
    if (!empresaId || (!isSuperAdmin && !isPrincipal)) return empresaId;
    return empresasInfo[empresaId]?.empresa_pai_id || empresaId;
  }, [empresaId, empresasInfo, isSuperAdmin, isPrincipal]);

  useEffect(() => {
    if (!empresaId || (!isSuperAdmin && !isPrincipal)) return;
    const matrizId = empresasInfo[empresaId]?.empresa_pai_id;
    if (matrizId && matrizId !== empresaId) {
      setActiveEmpresaId(matrizId);
    }
  }, [empresaId, empresasInfo, isSuperAdmin, isPrincipal, setActiveEmpresaId]);

  // Busca contagem de faturas pendentes/vencidas para o badge no sidebar
  // Ocultado temporariamente a pedido do cliente (módulo não está sendo usado/cobrado).
  /*
  useEffect(() => {
    if (!isSuperAdmin && !isPrincipal) return;
    async function checkFaturas() {
      const { data } = await (supabase.from as any)("faturas")
        .select("id, situacao, data_vencimento")
        .in("situacao", ["aberto", "vencido"]);
      if (data) {
        setFaturasAlerta(data.length);
      }
    }
    checkFaturas();
  }, [isSuperAdmin, isPrincipal]);
  */

  const canAccess = useCallback(
    (moduleKey: string) => podeAcessarMenu(moduleKey, { isSuperAdmin, isPrincipal, modulosPermitidos }),
    [isSuperAdmin, isPrincipal, modulosPermitidos],
  );

  const empresasDaBusca = useMemo(
    () => empresasSwitcherIds.map((id) => ({ id, nome: empresasInfo[id]?.nome || id })),
    [empresasSwitcherIds, empresasInfo],
  );
  const [cabecalhoEstreito, setCabecalhoEstreito] = useState(() => window.innerWidth < 1024);
  useEffect(() => {
    const mql = window.matchMedia("(max-width: 1023px)");
    const atualizar = () => setCabecalhoEstreito(window.innerWidth < 1024);
    mql.addEventListener("change", atualizar);
    atualizar();
    return () => mql.removeEventListener("change", atualizar);
  }, []);
  const buscaGlobal = (
    <BuscaGlobal
      canAccess={canAccess}
      empresaId={empresaId}
      empresaScopeIds={empresaScopeIds}
      isSuperAdmin={isSuperAdmin}
      empresas={empresasDaBusca}
      empresaAtivaNome={empresasInfo[empresaId || ""]?.nome || ""}
      onTrocarEmpresa={setActiveEmpresaId}
    />
  );

  // Só o que a pessoa pode abrir; módulo sem item visível some inteiro.
  const filtrar = (m: ModuloMenu): ModuloMenu => ({ ...m, itens: m.itens.filter((i) => canAccess(i.moduleKey)) });
  const modulosVisiveis = MODULOS_MENU.map(filtrar).filter((m) => m.itens.length > 0);
  const adminVisivel = filtrar(MODULO_ADMIN);

  const ativo = itemAtivo(location.pathname, location.search);
  const moduloAtivo = moduloDoItem(ativo);

  // Um módulo aberto por vez: o da tela atual, até a pessoa abrir outro.
  const [aberto, setAberto] = useState<string | null>(moduloAtivo?.id ?? null);
  useEffect(() => {
    if (moduloAtivo) setAberto(moduloAtivo.id);
  }, [moduloAtivo?.id]);

  // Barra recolhida (só no computador): ícones com dica ao passar o mouse.
  const [recolhido, setRecolhido] = useState<boolean>(lerRecolhido);
  const alternarRecolhido = () => {
    setRecolhido((r) => {
      try { localStorage.setItem(CHAVE_RECOLHIDO, r ? "0" : "1"); } catch { /* sem armazenamento */ }
      return !r;
    });
  };
  // A gaveta do celular sempre abre expandida.
  const compacto = recolhido && !mobileOpen;

  // Bottom nav items for mobile
  const bottomNavItems = ATALHOS_CELULAR.filter((i) => canAccess(i.moduleKey));

  useEffect(() => {
    // Captura o evento beforeinstallprompt para usar no botão de instalação
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
      setShowInstallButton(true);
    };

    window.addEventListener("beforeinstallprompt", handler);

    // Verifica se já está instalado
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as any).standalone === true;
    if (isStandalone) {
      setShowInstallButton(false);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    const resultado = await pedirInstalacao(installPrompt);
    setInstallPrompt(null);
    if (resultado === "aceito") setShowInstallButton(false);
  };

  const handleCheckUpdate = async () => {
    setChecking(true);
    try {
      toast.info("Limpando cache e carregando a versão mais recente...");
      await forceAppUpdate();
    } catch {
      toast.error("Erro ao verificar atualizações");
    } finally {
      setChecking(false);
    }
  };

  return (
    <AppShell
      overlay={(
        <>
          <TermsAcceptanceBanner />
          {mobileOpen && (
            <div className="fixed inset-0 z-40 bg-foreground/30 lg:hidden" onClick={() => setMobileOpen(false)} />
          )}
        </>
      )}
      sidebar={(
      <>
      {/* Menu lateral: fixo no computador (recolhível), gaveta no celular. */}
      <aside className={`fixed lg:static inset-y-0 left-0 z-[60] w-[272px] max-w-[85vw] ${compacto ? "lg:w-[72px]" : "lg:w-[256px]"} shrink-0 bg-sidebar text-sidebar-foreground transform transition-[transform,width] duration-200 lg:translate-x-0 flex flex-col ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <div className={`flex items-center border-b border-sidebar-border ${compacto ? "justify-center px-2 py-4" : "justify-between px-4 py-4"}`}>
          <Link to="/" onClick={() => setMobileOpen(false)} className="flex items-center gap-2.5 min-w-0" title="SafetySoluções">
            <img alt="SafetySoluções" className="w-9 h-9 object-contain shrink-0" src="/marca/logo-256.webp" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
            {!compacto && (
              <div className="leading-tight min-w-0">
                <p className="font-bold text-[15px] tracking-tight text-sidebar-primary-foreground truncate">SafetySoluções</p>
                <p className="text-[10px] text-sidebar-foreground/50 font-medium">SST</p>
              </div>
            )}
          </Link>
          <button onClick={() => setMobileOpen(false)} className="lg:hidden inline-flex h-11 w-11 items-center justify-center text-sidebar-foreground/60 hover:text-sidebar-foreground" aria-label="Fechar menu">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className={`py-3 space-y-1 flex-1 overflow-y-auto sidebar-scroll ${compacto ? "px-2" : "px-3"}`} aria-label="Menu principal">
          {modulosVisiveis.map((m) => (
            <GrupoDoMenu
              key={m.id}
              modulo={m}
              ativo={ativo}
              aberto={aberto === m.id}
              compacto={compacto}
              onAlternar={() => setAberto(aberto === m.id ? null : m.id)}
              onExpandir={() => { alternarRecolhido(); setAberto(m.id); }}
              onNavegar={() => setMobileOpen(false)}
            />
          ))}

          {(adminVisivel.itens.length > 0 || isSuperAdmin) && (
            <div className="pt-3 mt-3 border-t border-sidebar-border space-y-1">
              {adminVisivel.itens.length > 0 && (
                <GrupoDoMenu
                  modulo={adminVisivel}
                  ativo={ativo}
                  aberto={aberto === adminVisivel.id}
                  compacto={compacto}
                  discreto
                  onAlternar={() => setAberto(aberto === adminVisivel.id ? null : adminVisivel.id)}
                  onExpandir={() => { alternarRecolhido(); setAberto(adminVisivel.id); }}
                  onNavegar={() => setMobileOpen(false)}
                />
              )}
              {isSuperAdmin && (
                <ComDica texto="Painel Admin" ativo={compacto}>
                  <Link
                    to="/admin"
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-2.5 rounded-lg text-sm font-medium transition-colors text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground ${compacto ? "justify-center p-2.5" : "px-3 py-2"}`}
                  >
                    <Crown className="w-4 h-4 shrink-0" />
                    {!compacto && <span className="truncate flex-1">Painel Admin</span>}
                  </Link>
                </ComDica>
              )}
            </div>
          )}
        </nav>

        <div className={`border-t border-sidebar-border space-y-2 ${compacto ? "p-2" : "p-2.5"}`}>
          {(showEmpresaSwitcher || isSuperAdmin) && (compacto ? (
            <ComDica texto={empresasInfo[empresaSelecionadaId || ""]?.nome || "Empresa ativa"} ativo>
              <button onClick={alternarRecolhido} className="flex w-full justify-center p-2.5 rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground" aria-label="Empresa ativa">
                <Building2 className="w-4 h-4" />
              </button>
            </ComDica>
          ) : (
            <div className="space-y-1">
              <label className="text-[11px] uppercase font-medium tracking-wide text-sidebar-foreground/65 px-1">
                Empresa ativa
              </label>
              <select
                value={empresaSelecionadaId || ""}
                onChange={(e) => setActiveEmpresaId(e.target.value)}
                className="w-full text-xs bg-sidebar-accent text-sidebar-foreground rounded-md px-2.5 py-2 border border-sidebar-border focus:outline-none focus:ring-1 focus:ring-primary truncate font-medium"
                title="Alternar empresa ativa"
              >
                {!empresaSelecionadaId && <option value="">Selecione...</option>}
                {empresasSwitcherIds.map(id => (
                  <option key={id} value={id}>
                    {empresasInfo[id]?.nome || id}
                  </option>
                ))}
              </select>
            </div>
          ))}

          <div className={compacto ? "flex flex-col items-center gap-1" : "flex items-center gap-1"}>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Conta e preferências"
                  title={user?.email || "Conta e preferências"}
                  className={`flex items-center gap-2 rounded-lg text-xs text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors ${compacto ? "w-full justify-center p-2.5" : "flex-1 min-w-0 px-2.5 py-2 min-h-[44px] lg:min-h-0"}`}
                >
                  <div className="w-6 h-6 rounded-full bg-sidebar-accent border border-sidebar-border flex items-center justify-center shrink-0">
                    <User className="w-3.5 h-3.5 text-sidebar-foreground/80" aria-hidden="true" />
                  </div>
                  {!compacto && (
                    <>
                      <span className="truncate flex-1 text-left font-medium">{user?.email || "Conta"}</span>
                      <ChevronsUpDown className="w-3.5 h-3.5 text-sidebar-foreground/55 shrink-0" aria-hidden="true" />
                    </>
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent side="top" align="start" sideOffset={8} className="w-64 p-2 space-y-1.5">
                <div className="px-2 py-1.5 border-b border-border">
                  <p className="text-xs font-medium text-foreground truncate" title={user?.email || undefined}>
                    {user?.email}
                  </p>
                  <button
                    type="button"
                    onClick={handleCheckUpdate}
                    disabled={checking}
                    className="mt-1 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                    title="Atualizar para a versão mais recente"
                  >
                    <RefreshCw className={`w-3 h-3 ${checking ? "animate-spin" : ""}`} aria-hidden="true" />
                    <span>Versão v{versaoParaMostrar()}</span>
                  </button>
                </div>

                <div className="px-1">
                  <DensidadeToggle className="text-foreground hover:bg-accent hover:text-foreground min-h-[44px] lg:min-h-0 px-2.5 rounded-md font-medium" />
                </div>

                {showInstallButton && (
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    className="flex items-center gap-2 w-full px-2.5 py-2 min-h-[44px] lg:min-h-0 rounded-md text-xs font-medium text-foreground hover:bg-accent transition-colors"
                  >
                    <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Instalar App</span>
                  </button>
                )}

                <div className="px-1">
                  <SuporteButton variant="sidebar" className="text-foreground hover:bg-accent hover:text-foreground" />
                </div>

                <div className="flex items-center gap-2 px-2.5 py-1 text-xs text-muted-foreground border-t border-border pt-2">
                  <Link to="/termos" onClick={() => setMobileOpen(false)} className="hover:text-foreground hover:underline">Termos</Link>
                  <span>·</span>
                  <Link to="/privacidade" onClick={() => setMobileOpen(false)} className="hover:text-foreground hover:underline">Privacidade</Link>
                </div>

                <button
                  type="button"
                  onClick={signOut}
                  className="flex items-center gap-2 w-full px-2.5 py-2 min-h-[44px] lg:min-h-0 rounded-md text-xs font-medium text-destructive hover:bg-destructive/10 transition-colors"
                >
                  <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Sair</span>
                </button>
              </PopoverContent>
            </Popover>

            <ComDica texto={recolhido ? "Expandir menu" : "Recolher menu"} ativo>
              <button
                type="button"
                onClick={alternarRecolhido}
                className="hidden lg:inline-flex items-center justify-center h-9 w-9 rounded-lg text-sidebar-foreground/65 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors shrink-0"
                aria-label={recolhido ? "Expandir menu" : "Recolher menu"}
              >
                {recolhido ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
              </button>
            </ComDica>
          </div>
        </div>
      </aside>
      </>
      )}
      mobileHeader={(
        <>
        {/* Safe area superior (iOS/Capacitor) sem desperdiçar altura fixa fora do notch */}
        <div className="sticky top-0 z-40 h-[env(safe-area-inset-top,0px)] bg-background lg:hidden" />

        {/* Mobile top header — hierarquia limpa: Menu + Marca | Busca + Empresa (alvos >= 44px) */}
        <header className="sticky top-[env(safe-area-inset-top,0px)] z-30 flex items-center justify-between gap-2 px-3 py-1.5 bg-background border-b border-border lg:hidden">
          <div className="flex items-center gap-1.5 shrink-0">
            <button onClick={() => setMobileOpen(true)} className="inline-flex h-11 w-11 items-center justify-center -ml-2 rounded-md text-foreground hover:bg-muted" aria-label="Abrir menu">
              <Menu className="w-5 h-5" />
            </button>
            <Link to="/" className="flex items-center gap-2" aria-label="Início SafetySoluções">
              <img alt="SafetySoluções" className="w-7 h-7 object-contain shrink-0" src="/marca/logo-256.webp" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
              <div className="hidden flex-col sm:flex">
                <span className="font-bold text-xs leading-none">SafetySoluções</span>
                <span className="text-[11px] text-muted-foreground">Multiempresa</span>
              </div>
            </Link>
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
            {cabecalhoEstreito ? buscaGlobal : null}
            {showEmpresaSwitcher && (
              <select
                value={empresaId || ""}
                onChange={(e) => setActiveEmpresaId(e.target.value)}
                aria-label="Alternar empresa ativa"
                className="h-11 min-h-11 min-w-[7.5rem] max-w-[42vw] truncate rounded-md border border-border bg-muted/60 px-2.5 text-base focus:outline-none focus:ring-1 focus:ring-primary"
              >
                {empresasSwitcherIds.map(id => (
                  <option key={id} value={id}>
                    {empresasInfo[id]?.nome || "..."}
                  </option>
                ))}
              </select>
            )}
          </div>
        </header>
        </>
      )}
      pageHeader={(
        <CabecalhoPagina
          modulo={moduloAtivo?.label}
          titulo={ativo?.label}
          actions={cabecalhoEstreito ? null : buscaGlobal}
        />
      )}
      bottomNav={(
      <nav className="fixed bottom-0 left-0 right-0 z-50 bg-background/95 backdrop-blur-sm border-t border-border lg:hidden pb-[env(safe-area-inset-bottom,0px)]">
        <div className="flex items-stretch justify-around">
          {bottomNavItems.map((item) => {
            // Mesma regra do menu lateral: acende o atalho do item ativo.
            const active = ativo?.path === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex flex-col items-center justify-center gap-0.5 py-2.5 px-1 flex-1 text-[10px] font-medium transition-colors ${
                  active
                    ? "text-primary"
                    : "text-muted-foreground"
                }`}
              >
                <item.icon className={`w-5 h-5 ${active ? "text-primary" : ""}`} />
                <span className="truncate max-w-[60px]">{item.label}</span>
              </Link>
            );
          })}
          <button
            onClick={() => setMobileOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 py-2.5 px-1 flex-1 text-[10px] font-medium transition-colors ${
              mobileOpen
                ? "text-primary"
                : "text-muted-foreground"
            }`}
          >
            <Menu className="w-5 h-5" />
            <span>Mais</span>
          </button>
        </div>
      </nav>
      )}
    >
        {/* `app-content` existe para o CSS soltar o teto de 1280px nas telas
            que são planilha, não formulário — ver index.css. */}
        <div className="app-content mx-auto w-full max-w-7xl p-4 lg:p-8">{children}</div>
    </AppShell>
  );
}

/** Dica ao lado do ícone, só quando o menu está recolhido. */
function ComDica({ texto, ativo, children }: { texto: string; ativo: boolean; children: React.ReactNode }) {
  if (!ativo) return <>{children}</>;
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" className="text-xs">{texto}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Um módulo do menu.
 *
 * Com um item só, vira link direto (não faz sentido abrir um grupo para
 * mostrar uma opção). Recolhido, mostra só o ícone; clicar expande o menu
 * já com este módulo aberto.
 */
function GrupoDoMenu({
  modulo, ativo, aberto, compacto, discreto, onAlternar, onExpandir, onNavegar,
}: {
  modulo: ModuloMenu;
  ativo: ItemMenu | null;
  aberto: boolean;
  compacto: boolean;
  discreto?: boolean;
  onAlternar: () => void;
  onExpandir: () => void;
  onNavegar: () => void;
}) {
  const contemAtivo = !!ativo && modulo.itens.includes(ativo);
  const Icone = modulo.icon;
  const base = "flex items-center gap-2.5 w-full rounded-lg text-sm font-medium transition-colors";
  const cor = contemAtivo
    ? "bg-sidebar-accent text-sidebar-primary-foreground"
    : discreto
      ? "text-sidebar-foreground/55 hover:bg-sidebar-accent hover:text-sidebar-foreground"
      : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground";
  // Marca discreta do módulo ativo: um traço laranja à esquerda.
  const marca = contemAtivo ? "relative before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-full before:bg-primary" : "";

  const unico = modulo.itens.length === 1 ? modulo.itens[0] : null;

  if (unico) {
    return (
      <ComDica texto={modulo.label} ativo={compacto}>
        <Link
          to={unico.path}
          onClick={onNavegar}
          aria-current={contemAtivo ? "page" : undefined}
          className={`${base} ${cor} ${marca} ${compacto ? "justify-center p-2.5" : "px-3 py-2"}`}
        >
          <Icone className={`w-[18px] h-[18px] shrink-0 ${contemAtivo ? "text-primary" : ""}`} />
          {!compacto && <span className="truncate">{modulo.label}</span>}
        </Link>
      </ComDica>
    );
  }

  if (compacto) {
    return (
      <ComDica texto={modulo.label} ativo>
        <button onClick={onExpandir} aria-label={modulo.label} className={`${base} ${cor} ${marca} justify-center p-2.5`}>
          <Icone className={`w-[18px] h-[18px] shrink-0 ${contemAtivo ? "text-primary" : ""}`} />
        </button>
      </ComDica>
    );
  }

  return (
    <div>
      <button onClick={onAlternar} aria-expanded={aberto} className={`${base} ${cor} ${marca} px-3 py-2`}>
        <Icone className={`w-[18px] h-[18px] shrink-0 ${contemAtivo ? "text-primary" : ""}`} />
        <span className="truncate flex-1 text-left">{modulo.label}</span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 opacity-60 transition-transform ${aberto ? "rotate-180" : ""}`} />
      </button>
      {aberto && (
        <div className="mt-0.5 mb-1 ml-[22px] space-y-0.5 border-l border-sidebar-border pl-2.5">
          {modulo.itens.map((item) => {
            const eAtivo = ativo === item;
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={onNavegar}
                aria-current={eAtivo ? "page" : undefined}
                className={`block rounded-md px-2.5 py-1.5 text-[13px] transition-colors truncate ${
                  eAtivo
                    ? "bg-primary/15 text-primary font-semibold"
                    : "text-sidebar-foreground/65 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
