// Shared rate-limit helper for Edge Functions.
// Calls the public.check_rate_limit RPC using the service role key.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export interface RateLimitOptions {
  /** Unique identifier (function name + user id / ip). */
  key: string;
  /** Max calls allowed in the window. */
  limit: number;
  /** Window length in seconds. */
  windowSeconds: number;
  /** When true, DB errors/exceptions block the request instead of allowing. */
  failClosed?: boolean;
}

export interface RateLimitStrictResult {
  allowed: boolean;
  reason?: "rate_limit" | "unavailable";
}

let _admin: ReturnType<typeof createClient> | null = null;
function admin() {
  if (_admin) return _admin;
  _admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  return _admin;
}

/**
 * Fail-closed/configurable rate limit check returning detailed reason.
 */
export async function checkRateLimitStrict(opts: RateLimitOptions): Promise<RateLimitStrictResult> {
  try {
    const { data, error } = await admin().rpc("check_rate_limit", {
      _key: opts.key,
      _limit: opts.limit,
      _window_seconds: opts.windowSeconds,
    });
    if (error) {
      console.error("[rate-limit] rpc error", error);
      return opts.failClosed ? { allowed: false, reason: "unavailable" } : { allowed: true };
    }
    if (data === true) {
      return { allowed: true };
    }
    return { allowed: false, reason: "rate_limit" };
  } catch (e) {
    console.error("[rate-limit] exception", e);
    return opts.failClosed ? { allowed: false, reason: "unavailable" } : { allowed: true };
  }
}

/**
 * Returns true if the request is allowed, false if rate-limited (or unavailable when failClosed).
 */
export async function checkRateLimit(opts: RateLimitOptions): Promise<boolean> {
  const res = await checkRateLimitStrict(opts);
  return res.allowed;
}

export function clientKey(req: Request, userId: string | null, fnName: string): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  return `${fnName}:${userId ?? `ip:${ip}`}`;
}
