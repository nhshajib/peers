import { action } from "../_shared/http.ts";
import type { Actions } from "../_shared/http.ts";
import { A, rpc, rpcRaw } from "../_shared/rpc.ts";
import { adminClient, anonClient } from "../_shared/auth.ts";
import { HttpError } from "../_shared/errors.ts";
import { email, loginPassword, shortText } from "../_shared/validate.ts";

interface Precheck {
  allowed: boolean;
  code?: string;
}

/**
 * login: IP block (30 failures / 24 h -> 7 days) and email lock (5 / 15 min) are checked first, then Supabase Auth is called
 * SERVER-SIDE with the anon key and the outcome is recorded. Only genuine credential failures count; an Auth outage does not.
 */
export async function login(ip: string | null, em: string, password: string) {
  const pre = (await rpcRaw("instructor_login_precheck", { p_email: A.text(em), p_ip: A.inet(ip) })) as Precheck;
  if (!pre?.allowed) {
    throw new HttpError(pre?.code === "ip_blocked" ? 429 : 423, pre?.code ?? "locked", "Too many failed attempts. Try again later.");
  }
  const { data, error } = await anonClient().auth.signInWithPassword({ email: em, password });
  if (error || !data?.session) {
    const status = (error as { status?: number } | null)?.status ?? 0;
    if (status >= 500 || status === 0) throw new HttpError(502, "auth_unavailable", "Sign-in is temporarily unavailable");
    const code = (error as { code?: string } | null)?.code;
    if (code === "email_not_confirmed") throw new HttpError(403, "email_not_confirmed", "Confirm your email first");
    if (status === 429) throw new HttpError(429, "rate_limited", "Too many requests. Try again later.");
    await rpcRaw("instructor_login_record", { p_email: A.text(em), p_ip: A.inet(ip), p_ok: A.bool(false) });
    throw new HttpError(401, "invalid_credentials", "Invalid email or password");
  }
  await rpcRaw("instructor_login_record", { p_email: A.text(em), p_ip: A.inet(ip), p_ok: A.bool(true) });
  const s = data.session;
  return {
    session: {
      access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at, expires_in: s.expires_in,
      token_type: s.token_type,
    },
    user: { id: data.user.id, email: data.user.email ?? em },
  };
}

export const actions: Actions = {
  login: action({ email, password: loginPassword }, ["instructor_login_precheck", "instructor_login_record"],
    (ctx, i) => login(ctx.ip, i.email, i.password)),

  "backup_codes.generate": action({}, ["backup_codes_generate"],
    (ctx) => rpc("backup_codes_generate", { p_user: A.uuid(ctx.user!.id) }), "instructor"),

  // A valid one-time backup code removes the account's TOTP factor(s) so the instructor can sign in with the password and enrol again.
  "backup_codes.redeem": action({ email, code: shortText(32) }, ["backup_code_redeem"], async (ctx, i) => {
    const r = (await rpc("backup_code_redeem", { p_email: A.text(i.email), p_code: A.text(i.code), p_ip: A.inet(ctx.ip) })) as {
      user_id: string;
    };
    const admin = adminClient();
    const { data, error } = await admin.auth.admin.mfa.listFactors({ userId: r.user_id });
    if (error) throw new HttpError(502, "auth_unavailable", "Could not update the account");
    for (const f of data?.factors ?? []) {
      const res = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: r.user_id });
      if (res.error) throw new HttpError(502, "auth_unavailable", "Could not update the account");
    }
    return { ok: true, factors_removed: data?.factors?.length ?? 0 };
  }),
};
