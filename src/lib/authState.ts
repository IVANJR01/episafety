import type { Session, User } from "@supabase/supabase-js";
import { loadCachedSession } from "@/lib/authSessionCache";

export const OFFICIAL_SITE_URL = "https://safetysolucoes.com";
const PASSWORD_RECOVERY_STORAGE_KEY = "episafety_password_recovery";

export function getPasswordResetRedirectUrl(): string {
  if (typeof window !== "undefined") {
    const { hostname, origin } = window.location;
    const isLocalHost = hostname === "localhost" || hostname === "127.0.0.1";
    if (import.meta.env.DEV || isLocalHost) {
      return `${origin}/reset-password`;
    }
  }
  return `${OFFICIAL_SITE_URL}/reset-password`;
}

export function hasRecoveryAmr(accessToken?: string | null): boolean {
  if (!accessToken || typeof accessToken !== "string") return false;
  const parts = accessToken.split(".");
  if (parts.length < 2) return false;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    const payload = JSON.parse(json) as { amr?: Array<{ method?: string } | string> };
    if (!Array.isArray(payload.amr)) return false;
    return payload.amr.some((entry) =>
      typeof entry === "string" ? entry === "recovery" : entry?.method === "recovery"
    );
  } catch {
    return false;
  }
}

export function markPasswordRecoveryPending(): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(PASSWORD_RECOVERY_STORAGE_KEY, "1");
    }
  } catch {}
}

export function isPasswordRecoveryPending(): boolean {
  try {
    if (typeof sessionStorage !== "undefined") {
      return sessionStorage.getItem(PASSWORD_RECOVERY_STORAGE_KEY) === "1";
    }
  } catch {}
  return false;
}

export function clearPasswordRecoveryPending(): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(PASSWORD_RECOVERY_STORAGE_KEY);
    }
  } catch {}
}

export function resolveOfflineSession(session: Session | null, user: User | null) {
  if (session?.user || user) {
    return {
      session,
      user: session?.user ?? user,
    };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return loadCachedSession();
  }

  return { session: null, user: null };
}