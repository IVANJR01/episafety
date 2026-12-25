import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User, Session } from "@supabase/supabase-js";
import { setCacheUserScope, setCacheEmpresaScope, clearAllCachedData } from "@/lib/offlineStorage";
import { clearCachedSession, loadCachedSession, saveCachedSession } from "@/lib/authSessionCache";
import {
  resolveOfflineSession,
  hasRecoveryAmr,
  markPasswordRecoveryPending,
  isPasswordRecoveryPending,
  clearPasswordRecoveryPending,
} from "@/lib/authState";
import { purgeQueryCache } from "@/lib/queryClient";
import { fecharTodosOsCanais } from "@/lib/realtimeTabelas";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  authorized: boolean;
  modulosPermitidos: string[];
  empresaId: string | null;
  contratoId: string | null;
  isSuperAdmin: boolean;
  isPrincipal: boolean;
  isPasswordRecovery: boolean;
  clearPasswordRecovery: () => void;
  signOut: () => Promise<void>;
  /** All empresa IDs this user can access (multi-empresa) */
  empresasIds: string[];
  /** Switch the active empresa context */
  setActiveEmpresaId: (id: string) => void;
  /** Effective empresa scope for client-side filtering (matriz + filiais).
   *  Used mainly for Super Admin (whose RLS policy returns everything).
   *  Empty array = sem filtro adicional. */
  empresaScopeIds: string[];
}

const AuthContext = createContext<AuthContextType>({
  user: null, session: null, loading: true, authorized: true, modulosPermitidos: [], empresaId: null, contratoId: null, isSuperAdmin: false, isPrincipal: false, isPasswordRecovery: false, clearPasswordRecovery: () => {}, signOut: async () => {},
  empresasIds: [], setActiveEmpresaId: () => {}, empresaScopeIds: [],
});

export const useAuth = () => useContext(AuthContext);

const AUTH_CACHE_KEY_PREFIX = "offline_auth_cache";
const ACTIVE_EMPRESA_KEY = "active_empresa_id";

type AuthCache = {
  authorized: boolean;
  modulos: string[];
  empresaId: string | null;
  contratoId: string | null;
  isSuperAdmin: boolean;
  isPrincipal: boolean;
  empresasIds?: string[];
};

function getAuthCacheKey(email?: string | null) {
  return `${AUTH_CACHE_KEY_PREFIX}:${email?.toLowerCase().trim() || "anonymous"}`;
}

function saveAuthCache(email: string | undefined, data: AuthCache) {
  if (!email) return;
  try { localStorage.setItem(getAuthCacheKey(email), JSON.stringify(data)); } catch {}
}

function clearAuthCache(email?: string | null) {
  try {
    if (email) localStorage.removeItem(getAuthCacheKey(email));
    clearLegacyAuthCache();
  } catch {}
}

function loadAuthCache(email: string | undefined): AuthCache | null {
  if (!email) return null;
  try {
    const raw = localStorage.getItem(getAuthCacheKey(email));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function clearLegacyAuthCache() {
  try { localStorage.removeItem(AUTH_CACHE_KEY_PREFIX); } catch {}
}

function loadActiveEmpresaId(): string | null {
  try { return localStorage.getItem(ACTIVE_EMPRESA_KEY); } catch { return null; }
}

function saveActiveEmpresaId(id: string | null) {
  try {
    if (id) localStorage.setItem(ACTIVE_EMPRESA_KEY, id);
    else localStorage.removeItem(ACTIVE_EMPRESA_KEY);
  } catch {}
}

async function checkAuthorized(email: string | undefined): Promise<{ authorized: boolean; modulos: string[]; isPrincipal: boolean; contratoId: string | null }> {
  if (!email) return { authorized: false, modulos: [], isPrincipal: false, contratoId: null };
  try {
    const { data, error } = await (supabase.from as any)("usuarios_liberados")
      .select("id, modulos_permitidos, is_principal, contrato_id, ativo")
      .eq("email", email.toLowerCase())
      .maybeSingle();

    if (error) throw error;

    if (data) {
      if (data.ativo === false) {
        return { authorized: false, modulos: [], isPrincipal: false, contratoId: null };
      }
      return {
        authorized: true,
        modulos: data.modulos_permitidos || [],
        isPrincipal: !!data.is_principal,
        contratoId: data.contrato_id || null,
      };
    }

    return { authorized: false, modulos: [], isPrincipal: false, contratoId: null };
  } catch {
    const cached = loadAuthCache(email);
    if (cached) return { authorized: cached.authorized, modulos: cached.modulos, isPrincipal: cached.isPrincipal || false, contratoId: cached.contratoId || null };
    return { authorized: false, modulos: [], isPrincipal: false, contratoId: null };
  }
}

async function loadProfile(userId: string, email?: string): Promise<{ empresaId: string | null }> {
  try {
    const { data } = await (supabase.from as any)("profiles")
      .select("empresa_id")
      .eq("user_id", userId)
      .limit(1);
    if (data && data.length > 0 && data[0].empresa_id) {
      return { empresaId: data[0].empresa_id };
    }
    if (email) {
      const { data: ulData } = await (supabase.from as any)("usuarios_liberados")
        .select("empresa_id")
        .eq("email", email.toLowerCase())
        .limit(1);
      if (ulData && ulData.length > 0 && ulData[0].empresa_id) {
        await (supabase.from as any)("profiles")
          .update({ empresa_id: ulData[0].empresa_id })
          .eq("user_id", userId);
        return { empresaId: ulData[0].empresa_id };
      }
    }
  } catch {}
  return { empresaId: null };
}

async function loadUserEmpresas(email: string | undefined): Promise<string[]> {
  if (!email) return [];
  try {
    const { data } = await (supabase.from as any)("usuario_empresas")
      .select("empresa_id")
      .eq("email", email.toLowerCase());
    if (data && data.length > 0) {
      return data.map((d: any) => d.empresa_id).filter(Boolean);
    }
  } catch {}
  return [];
}

async function checkSuperAdmin(userId: string): Promise<boolean> {
  // Prefer the server-side RPC so malformed PostgREST role filters cannot
  // block the dashboard for an otherwise valid super administrator.
  try {
    const { data, error } = await (supabase.rpc as any)("is_super_admin", { _user_id: userId });
    if (!error && data === true) return true;
  } catch {
    // Older environments may not expose this RPC; use the legacy lookup below.
  }

  try {
    const { data } = await (supabase.from as any)("user_roles")
      .select("role")
      .eq("user_id", userId)
      .in("role", ["super_admin", "superadmin", "admin"])
      .limit(1);
    if (data && data.length > 0) return true;
  } catch {}
  return false;
}

const ESCOPO_SALVO_PREFIX = "empresa_escopo:";
function lerEscopoSalvo(empresaId: string): string[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(ESCOPO_SALVO_PREFIX + empresaId) || "null");
    return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string") ? v : null;
  } catch { return null; }
}
function salvarEscopo(empresaId: string, escopo: string[]) {
  try { localStorage.setItem(ESCOPO_SALVO_PREFIX + empresaId, JSON.stringify(escopo)); } catch { /* sem espaço */ }
}
const mesmoEscopo = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(true);
  const [modulosPermitidos, setModulosPermitidos] = useState<string[]>([]);
  const [empresaId, setEmpresaId] = useState<string | null>(null);
  const [contratoId, setContratoId] = useState<string | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isPrincipal, setIsPrincipal] = useState(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(() => isPasswordRecoveryPending());
  const [empresasIds, setEmpresasIds] = useState<string[]>([]);
  const [empresaScopeIds, setEmpresaScopeIds] = useState<string[]>([]);

  const clearPasswordRecovery = useCallback(() => {
    clearPasswordRecoveryPending();
    setIsPasswordRecovery(false);
  }, []);

  const setActiveEmpresaId = useCallback((id: string) => {
    if (!id) return;
    if (!(empresasIds.includes(id) || isSuperAdmin || isPrincipal)) return;
    if (id === empresaId) return;
    saveActiveEmpresaId(id);
    setEmpresaId(id);
    try { purgeQueryCache(); } catch {}
    // A cópia no aparelho NÃO é apagada: cada empresa tem a sua gaveta
    // (setCacheEmpresaScope). Apagar tudo aqui deixava o celular sem nada
    // offline depois de uma simples troca de empresa.
    // Os canais de Realtime são por tabela e não sabem de empresa. Trocando de
    // empresa eles seriam reabertos pelas telas novas de qualquer jeito;
    // fechá-los aqui evita o aviso da empresa antiga chegar no meio da troca.
    try { fecharTodosOsCanais(); } catch {}
  }, [empresasIds, isSuperAdmin, isPrincipal, empresaId]);

  /*
   * O cache no aparelho passa a ter uma gaveta por empresa.
   *
   * Antes era uma gaveta por usuário: cada empresa sobrescrevia o retrato da
   * anterior na mesma chave. Precisa ser aplicado ANTES de qualquer leitura,
   * senão a tela lê a gaveta errada no primeiro render.
   */
  //
  // Aplicado durante a renderização, e não num useEffect: os efeitos das
  // telas (filhas) rodam ANTES do efeito deste provedor, e elas liam a
  // gaveta da empresa anterior — ou nenhuma — no primeiro momento.
  useMemo(() => setCacheEmpresaScope(empresaScopeIds), [empresaScopeIds]);

  // Resolve empresa scope (matriz + todas as filiais da mesma árvore) para isolamento estrito por empresa.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!empresaId) { setEmpresaScopeIds([]); return; }
      /*
       * O escopo (matriz + filiais) também é o nome da gaveta da cópia
       * offline. Sem internet a busca abaixo falha e o escopo virava só
       * [empresaId] — outra gaveta, vazia: "Nenhuma entrega registrada"
       * com as entregas guardadas no aparelho. Agora o último escopo visto
       * com internet fica salvo e vale enquanto o servidor não responde.
       */
      const salvo = lerEscopoSalvo(empresaId);
      if (salvo) setEmpresaScopeIds(salvo);
      try {
        const { data: current, error: e1 } = await (supabase.from as any)("empresa_config")
          .select("id, empresa_pai_id")
          .eq("id", empresaId)
          .limit(1);
        if (cancelled) return;
        if (e1) throw e1;
        const rootId = current?.[0]?.empresa_pai_id || empresaId;

        const { data: tree, error: e2 } = await (supabase.from as any)("empresa_config")
          .select("id")
          .or(`id.eq.${rootId},empresa_pai_id.eq.${rootId}`);
        if (cancelled) return;
        if (e2) throw e2;
        const scope = (tree || []).map((f: any) => f.id as string);
        const escopo = scope.length > 0 ? Array.from(new Set([empresaId, rootId, ...scope])) : [empresaId];
        salvarEscopo(empresaId, escopo);
        setEmpresaScopeIds((atual) => (mesmoEscopo(atual, escopo) ? atual : escopo));
      } catch {
        if (!cancelled && !salvo) setEmpresaScopeIds([empresaId]);
      }
    })();
    return () => { cancelled = true; };
  }, [empresaId]);

  // Sincroniza empresa ativa no banco (tabela user_active_empresa) para que
  // a RLS "ciente da empresa ativa" (is_active_empresa) veja a mesma coisa
  // que o header. Sem isso, o banco não sabe qual empresa está selecionada
  // e módulos migrados (Exames) ficariam vazios ou com fallback.
  useEffect(() => {
    if (!user?.id || !empresaId) return;
    let cancelled = false;
    (async () => {
      try {
        await (supabase.from as any)("user_active_empresa").upsert(
          { user_id: user.id, empresa_id: empresaId },
          { onConflict: "user_id" }
        );
      } catch { /* best effort — fallback do banco cuida do resto */ }
      if (cancelled) return;
    })();
    return () => { cancelled = true; };
  }, [user?.id, empresaId]);

  const applySignedOutState = useCallback(() => {
    setUser(null);
    setSession(null);
    setAuthorized(true);
    setModulosPermitidos([]);
    setEmpresaId(null);
    setContratoId(null);
    setIsSuperAdmin(false);
    setIsPrincipal(false);
    setEmpresasIds([]);
  }, []);

  const handleAuthCheck = useCallback(async (currentUser: User | null) => {
    const applyCachedState = (cached: AuthCache | null) => {
      if (!cached) {
        setAuthorized(false);
        setModulosPermitidos([]);
        setEmpresaId(null);
        setContratoId(null);
        setIsSuperAdmin(false);
        setIsPrincipal(false);
        setEmpresasIds([]);
        return;
      }

      const cachedEmpresas = cached.empresasIds || (cached.empresaId ? [cached.empresaId] : []);
      setAuthorized(cached.authorized);
      setModulosPermitidos(cached.modulos);
      setContratoId(cached.contratoId || null);
      setIsSuperAdmin(cached.isSuperAdmin);
      setIsPrincipal(cached.isPrincipal || false);
      setEmpresasIds(cachedEmpresas);

      // Resolve active empresa
      const saved = loadActiveEmpresaId();
      if (saved && cachedEmpresas.includes(saved)) {
        setEmpresaId(saved);
      } else {
        setEmpresaId(cached.empresaId || cachedEmpresas[0] || null);
      }
    };

    clearLegacyAuthCache();

    if (currentUser) {
      try {
        if (!navigator.onLine) {
          applyCachedState(loadAuthCache(currentUser.email));
        } else {
          const authCheckTimeout = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("auth check timeout")), 5000)
          );
          const [authResult, profileResult, superAdmin, userEmpresas] = await Promise.race([
            Promise.all([
              checkAuthorized(currentUser.email),
              loadProfile(currentUser.id, currentUser.email),
              checkSuperAdmin(currentUser.id),
              loadUserEmpresas(currentUser.email),
            ]),
            authCheckTimeout.then(() => { throw new Error("timeout"); }),
          ]) as [Awaited<ReturnType<typeof checkAuthorized>>, Awaited<ReturnType<typeof loadProfile>>, boolean, string[]];

          // Build empresas list: merge profile empresa + usuario_empresas
          let allEmpresas = Array.from(new Set([
            ...(profileResult.empresaId ? [profileResult.empresaId] : []),
            ...userEmpresas,
          ]));

          const isSuper = superAdmin;
          const isEmpresaAdmin = isSuper || authResult.isPrincipal;
          if (isSuper || (authResult.isPrincipal && allEmpresas.length === 0) || allEmpresas.length === 0) {
            try {
              const { data: allEmp } = await (supabase.from as any)("empresa_config")
                .select("id")
                .order("nome");
              if (allEmp && allEmp.length > 0) {
                allEmpresas = Array.from(new Set([...allEmpresas, ...allEmp.map((e: any) => e.id as string)]));
              }
            } catch {}
          }

          // Resolve active empresa
          const saved = loadActiveEmpresaId();
          const activeEmpresa = (saved && allEmpresas.includes(saved))
            ? saved
            : (profileResult.empresaId || allEmpresas[0] || null);

          const isAuthorized = isSuper || authResult.authorized;
          const nextState: AuthCache = {
            authorized: isAuthorized,
            modulos: isEmpresaAdmin ? [] : authResult.modulos,
            empresaId: activeEmpresa,
            contratoId: isEmpresaAdmin ? null : authResult.contratoId,
            isSuperAdmin: isSuper,
            isPrincipal: authResult.isPrincipal,
            empresasIds: allEmpresas,
          };

          const prevCache = loadAuthCache(currentUser.email);
          const mudouEscopoOuPermissao = Boolean(
            prevCache && (
              prevCache.authorized !== nextState.authorized ||
              prevCache.isSuperAdmin !== nextState.isSuperAdmin ||
              prevCache.isPrincipal !== nextState.isPrincipal ||
              prevCache.contratoId !== nextState.contratoId ||
              JSON.stringify(prevCache.modulos || []) !== JSON.stringify(nextState.modulos)
            )
          );

          if (!isAuthorized) {
            clearAuthCache(currentUser.email);
            clearAllCachedData();
            purgeQueryCache();
            saveActiveEmpresaId(null);
          } else {
            if (mudouEscopoOuPermissao) {
              clearAllCachedData();
              purgeQueryCache();
            }
            saveAuthCache(currentUser.email, nextState);
          }

          setAuthorized(nextState.authorized);
          setModulosPermitidos(nextState.modulos);
          setEmpresaId(nextState.empresaId);
          setContratoId(nextState.contratoId);
          setIsSuperAdmin(nextState.isSuperAdmin);
          setIsPrincipal(nextState.isPrincipal);
          setEmpresasIds(allEmpresas);

          // Each visited screen now warms its own scoped cache. Preloading the whole
          // application here created dozens of concurrent requests during login and
          // competed with the dashboard's critical data.
        }
      } catch {
        applyCachedState(loadAuthCache(currentUser.email));
      }
    } else {
      applySignedOutState();
    }
    setLoading(false);
  }, [applySignedOutState]);

  /**
   * Quem já está autenticado agora.
   *
   * O supabase-js reemite `SIGNED_IN` quando a aba volta ao foco e a sessão é
   * revalidada — mesmo usuário, nenhuma mudança real. O código tratava isso
   * como login novo: `setLoading(true)` e refazia a checagem. Enquanto
   * `loading` é true, o App troca a árvore inteira por um spinner — TODOS os
   * componentes desmontam. Quem estava com o formulário de solicitação aberto
   * voltava para a listagem e perdia o que tinha digitado, só por ter ido a
   * outra janela e voltado.
   *
   * Ref, e não state, de propósito: isto é usado dentro do callback do
   * listener e não pode causar re-render nem entrar em dependência de efeito.
   */
  const usuarioAtualIdRef = useRef<string | null>(null);


  /**
   * Troca o estado `user` só quando o id muda de verdade.
   *
   * O Supabase entrega um objeto `user` recém-desserializado a cada evento de
   * auth — inclusive quando a aba só volta ao foco e revalida a MESMA sessão.
   * `AuthContext.Provider` passa esse objeto direto no `value`, sem useMemo,
   * então toda troca de referência derruba a identidade de `user` para TODOS
   * os consumidores do contexto no app inteiro. Quem tiver `user` (o objeto,
   * não `user.id`) numa dependência de efeito — como aconteceu na Solicitação
   * de Materiais — reexecuta esse efeito a cada evento, e se o efeito troca
   * estado, o ciclo se realimenta: um formulário aberto pode entrar em
   * milhares de renders por segundo e travar a aba, sem lançar erro nenhum
   * (não há o que um Error Boundary capture aqui).
   *
   * Corrige a causa no ponto de entrada, em vez de caçar cada tela que lê
   * `user` do jeito errado: com o updater funcional, o React sempre compara
   * contra o estado mais recente (não há closure velha), e a referência de
   * `user` só muda quando é de fato outra pessoa (ou logout/login).
   */
  const trocarUsuarioSeMudou = (novo: User | null) => {
    setUser((atual) => (atual?.id && novo?.id && atual.id === novo.id ? atual : novo));
  };

  useEffect(() => {
    const cached = loadCachedSession();

    if (cached.user) {
      setCacheUserScope(cached.user.id);
      setSession(cached.session);
      setUser(cached.user);
      usuarioAtualIdRef.current = cached.user.id;
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const next = resolveOfflineSession(session, session?.user ?? null);

      if (event === "SIGNED_OUT") {
        usuarioAtualIdRef.current = null;
        clearPasswordRecoveryPending();
        setIsPasswordRecovery(false);
        clearCachedSession();
        saveActiveEmpresaId(null);
        setCacheUserScope(null);
        setLoading(false);
        applySignedOutState();
        return;
      }

      if (event === "PASSWORD_RECOVERY" || hasRecoveryAmr(next.session?.access_token)) {
        markPasswordRecoveryPending();
        setIsPasswordRecovery(true);
      }

      if (next.session) {
        saveCachedSession(next.session);
      }

      // CRITICAL: scope offline cache to current user to prevent cross-tenant data leaks.
      const scopeChanged = setCacheUserScope(next.user?.id ?? null);
      if (scopeChanged) {
        // New user (or sign-out) — purge React Query cache too.
        purgeQueryCache();
      }

      setSession(next.session);
      trocarUsuarioSeMudou(next.user);

      if (event === "TOKEN_REFRESHED") {
        return;
      }

      // Mesmo usuário que já estava logado: nada mudou de fato. Atualiza a
      // sessão e segue — derrubar a árvore aqui é o que fazia o formulário
      // aberto sumir ao voltar de outra janela.
      const mesmoUsuario = !!next.user?.id && next.user.id === usuarioAtualIdRef.current;
      if (mesmoUsuario) {
        return;
      }
      usuarioAtualIdRef.current = next.user?.id ?? null;

      setLoading(true);
      setTimeout(() => {
        handleAuthCheck(next.user ?? null);
      }, 0);
    });

    Promise.race([
      supabase.auth.getSession(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 4000)),
    ])
      .then(({ data: { session } }: any) => {
        const next = resolveOfflineSession(session, session?.user ?? null);

        if (next.session) {
          saveCachedSession(next.session);
          if (hasRecoveryAmr(next.session.access_token) || isPasswordRecoveryPending()) {
            markPasswordRecoveryPending();
            setIsPasswordRecovery(true);
          }
        } else {
          clearPasswordRecoveryPending();
          setIsPasswordRecovery(false);
        }

        setCacheUserScope(next.user?.id ?? null);
        setSession(next.session);
        trocarUsuarioSeMudou(next.user);
        usuarioAtualIdRef.current = next.user?.id ?? null;
        handleAuthCheck(next.user ?? null);
      })
      .catch(() => {
        const fallback = loadCachedSession();
        setCacheUserScope(fallback.user?.id ?? null);
        setSession(fallback.session);
        trocarUsuarioSeMudou(fallback.user);
        usuarioAtualIdRef.current = fallback.user?.id ?? null;
        handleAuthCheck(fallback.user ?? null);
      });

    const handleOnline = () => {
      supabase.auth.refreshSession().then(({ data: { session } }) => {
        if (session) {
          saveCachedSession(session);
          setCacheUserScope(session.user?.id ?? null);
          setSession(session);
          trocarUsuarioSeMudou(session.user);
          handleAuthCheck(session.user);
        }
      }).catch(() => {});
    };

    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("online", handleOnline);
      subscription.unsubscribe();
    };
  }, [applySignedOutState, handleAuthCheck]);

  const signOut = async () => {
    // Limpa estado local PRIMEIRO para garantir que a UI reage mesmo se o
    // servidor retornar 403 (sessão já invalidada) ou estiver offline.
    clearAuthCache(user?.email);
    clearCachedSession();
    saveActiveEmpresaId(null);
    clearAllCachedData();
    purgeQueryCache();
    try { fecharTodosOsCanais(); } catch {}
    setCacheUserScope(null);
    applySignedOutState();

    // scope: 'local' evita chamar /logout no servidor; remove apenas a sessão
    // local. Evita o loop de 403 "session_not_found" visto nos logs.
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // ignora qualquer erro: o estado local já foi limpo acima.
    }

    // Força navegação dura para descartar qualquer estado em memória de
    // contextos/queries de outros componentes.
    if (typeof window !== "undefined") {
      window.location.replace("/login");
    }
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, authorized, modulosPermitidos, empresaId, contratoId, isSuperAdmin, isPrincipal, isPasswordRecovery, clearPasswordRecovery, signOut, empresasIds, setActiveEmpresaId, empresaScopeIds }}>
      {children}
    </AuthContext.Provider>
  );
}
