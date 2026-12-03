import { action } from "../_shared/http.ts";
import type { Actions } from "../_shared/http.ts";
import { A, rpc, rpcRaw } from "../_shared/rpc.ts";
import { adminClient, anonClient } from "../_shared/auth.ts";
import { HttpError } from "../_shared/errors.ts";
import { email, loginPassword, shortText } from "../_shared/validate.ts";

interface Reservation {
  allowed: boolean;
  code?: string;
}

export interface SignInResult {
  data: { session: { access_token: string; refresh_token: string; expires_at?: number; expires_in: number; token_type: string } | null; user: { id: string; email?: string } | null } | null;
  error: { status?: number; code?: string } | null;
}

/** What login needs from the outside world (replaced by fakes in the unit tests). */
export interface LoginDeps {
  rpcRaw: (fn: string, args: Record<string, ReturnType<typeof A.text>>) => Promise<unknown>;
  signIn: (email: string, password: string) => Promise<SignInResult>;
}

const defaultLoginDeps: LoginDeps = {
  rpcRaw: rpcRaw as LoginDeps["rpcRaw"],
  signIn: (em, password) => anonClient().auth.signInWithPassword({ email: em, password }) as Promise<SignInResult>,
};

/**
 * login: the attempt is RESERVED in SQL before the password is checked (IP block 30 / 24 h -> 7 days, email lock 5 / 15 min),
 * so parallel requests cannot all slip through a check that only learns about failures afterwards. Then Supabase Auth is
 * called SERVER-SIDE with the anon key and the reservation is settled: success clears the email counter, a credential failure
 * keeps the count, an Auth outage / unconfirmed email / upstream 429 gives the reservation back (not the user's fault).
 */
export async function login(ip: string | null, em: string, password: string, deps: LoginDeps = defaultLoginDeps) {
  const settle = (outcome: "success" | "failure" | "release") =>
    deps.rpcRaw("instructor_login_finish", { p_email: A.text(em), p_ip: A.inet(ip), p_outcome: A.text(outcome) });
  const pre = (await deps.rpcRaw("instructor_login_reserve", { p_email: A.text(em), p_ip: A.inet(ip) })) as Reservation;
  if (!pre?.allowed) {
    throw new HttpError(pre?.code === "ip_blocked" ? 429 : 423, pre?.code ?? "locked", "Too many failed attempts. Try again later.");
  }
  let res: SignInResult;
  try {
    res = await deps.signIn(em, password);
  } catch (e) {
    await settle("release").catch(() => {});
    throw e;
  }
  const { data, error } = res;
  if (error || !data?.session) {
    const status = error?.status ?? 0;
    if (status >= 500 || status === 0) {
      await settle("release");
      throw new HttpError(502, "auth_unavailable", "Sign-in is temporarily unavailable");
    }
    if (error?.code === "email_not_confirmed") {
      await settle("release");
      throw new HttpError(403, "email_not_confirmed", "Confirm your email first");
    }
    if (status === 429) {
      await settle("release");
      throw new HttpError(429, "rate_limited", "Too many requests. Try again later.");
    }
    await settle("failure");
    throw new HttpError(401, "invalid_credentials", "Invalid email or password");
  }
  await settle("success");
  const s = data.session;
  return {
    session: {
      access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at, expires_in: s.expires_in,
      token_type: s.token_type,
    },
    user: { id: data.user?.id ?? "", email: data.user?.email ?? em },
  };
}

export interface RedeemDeps {
  rpc: (fn: string, args: Record<string, ReturnType<typeof A.text>>) => Promise<unknown>;
  factors: {
    list: (userId: string) => Promise<{ data: { factors?: Array<{ id: string }> } | null; error: unknown }>;
    remove: (userId: string, factorId: string) => Promise<{ error: unknown }>;
  };
}

const defaultRedeemDeps: RedeemDeps = {
  rpc: rpc as RedeemDeps["rpc"],
  factors: {
    list: (userId) => adminClient().auth.admin.mfa.listFactors({ userId }) as never,
    remove: (userId, id) => adminClient().auth.admin.mfa.deleteFactor({ id, userId }) as never,
  },
};

/**
 * Backup code: verify (the code is NOT burned yet), remove every MFA factor through the admin API, and only then
 * consume the code. If removing a factor fails the code stays valid and the instructor can simply try again.
 */
export async function redeemBackupCode(ip: string | null, em: string, code: string, deps: RedeemDeps = defaultRedeemDeps) {
  const v = (await deps.rpc("backup_code_verify", { p_email: A.text(em), p_code: A.text(code), p_ip: A.inet(ip) })) as {
    user_id: string; code_id: string;
  };
  const { data, error } = await deps.factors.list(v.user_id);
  if (error) throw new HttpError(502, "auth_unavailable", "Could not update the account");
  for (const f of data?.factors ?? []) {
    const res = await deps.factors.remove(v.user_id, f.id);
    if (res.error) throw new HttpError(502, "auth_unavailable", "Could not update the account");
  }
  // a concurrent redeem of the same code consumed it first: the answer is the usual invalid_code
  await deps.rpc("backup_code_consume", { p_account: A.uuid(v.user_id), p_code: A.uuid(v.code_id), p_ip: A.inet(ip) });
  return { ok: true, factors_removed: data?.factors?.length ?? 0 };
}

export const actions: Actions = {
  login: action({ email, password: loginPassword }, ["instructor_login_reserve", "instructor_login_finish"],
    (ctx, i) => login(ctx.ip, i.email, i.password)),

  "backup_codes.generate": action({}, ["backup_codes_generate"],
    (ctx) => rpc("backup_codes_generate", { p_user: A.uuid(ctx.user!.id) }), "instructor"),

  // A valid one-time backup code removes the account's TOTP factor(s) so the instructor can sign in with the password and enrol again.
  "backup_codes.redeem": action({ email, code: shortText(32) }, ["backup_code_verify", "backup_code_consume"],
    (ctx, i) => redeemBackupCode(ctx.ip, i.email, i.code)),
};
