// Identity extraction. Students: opaque session token from `x-student-session` (validated in SQL by app.require_student on
// every RPC). Instructors: Supabase Auth JWT verified with auth.getUser(jwt) (a network call to Auth, so revoked sessions fail).
import { createClient } from "./deps.ts";
import type { SupabaseClient } from "./deps.ts";
import { ConfigError, fail } from "./errors.ts";

const TOKEN_RE = /^[0-9a-f]{64}$/;

export function studentToken(req: Request): string {
  const t = req.headers.get("x-student-session");
  if (!t || !TOKEN_RE.test(t)) return fail(401, "session_invalid", "Missing or malformed session");
  return t;
}

export interface InstructorUser {
  id: string;
  email: string | null;
  jwt: string;
  /** authenticator assurance level from the JWT: aal1 or aal2 */
  aal: string;
  /** true when the user has at least one verified MFA factor */
  hasVerifiedFactor: boolean;
}

export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new ConfigError(`${name} is not set`);
  return v;
}

let anon: SupabaseClient | null = null;
/** Stateless client with the anon key (never persists sessions). */
export function anonClient(): SupabaseClient {
  anon ??= createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return anon;
}
let admin: SupabaseClient | null = null;
/** Service-role client. Only for auth.admin.* in super-admin, instructor-api.delete_account and instructor-auth backup codes. */
export function adminClient(): SupabaseClient {
  admin ??= createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return admin;
}

export function bearer(req: Request): string {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(h);
  if (!m) return fail(401, "unauthorized", "Missing bearer token");
  return m[1];
}

export function jwtClaim(jwt: string, claim: string): unknown {
  try {
    const payload = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")))[claim];
  } catch {
    return undefined;
  }
}

export async function instructorUser(req: Request): Promise<InstructorUser> {
  const jwt = bearer(req);
  const { data, error } = await anonClient().auth.getUser(jwt);
  if (error || !data?.user) return fail(401, "unauthorized", "Invalid or expired session");
  const u = data.user;
  const factors = (u.factors ?? []) as Array<{ status?: string }>;
  return {
    id: u.id,
    email: u.email ?? null,
    jwt,
    aal: String(jwtClaim(jwt, "aal") ?? "aal1"),
    hasVerifiedFactor: factors.some((f) => f.status === "verified"),
  };
}
