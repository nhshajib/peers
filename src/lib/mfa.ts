import { supabase } from "@/integrations/supabase/client";

/**
 * Two-step sign-in (TOTP) for instructors, on Supabase Auth MFA. The server refuses every
 * instructor action with 403 mfa_required until a session with a verified factor reaches aal2.
 */

/** The verified authenticator to challenge when this session still needs its code step, else null. */
export async function pendingFactor(): Promise<string | null> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return null;
  if (data.currentLevel === "aal2" || data.nextLevel !== "aal2") return null;
  const f = await supabase.auth.mfa.listFactors();
  return f.data?.totp.find((x) => x.status === "verified")?.id ?? null;
}

/**
 * Checks a 6-digit code against the factor; on success the session is upgraded to aal2.
 * Supabase refuses a verify that comes from a different IP than its challenge
 * (mfa_ip_address_mismatch), which happens when a phone switches networks; that is retried.
 */
export async function verifyCode(factorId: string, code: string): Promise<"ok" | "wrong" | "error"> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (!error) return "ok";
    const c = (error as { code?: string }).code ?? "";
    if (c === "mfa_ip_address_mismatch") continue;
    if (c === "mfa_verification_failed" || c === "mfa_challenge_expired" || /invalid.*code|code.*invalid/i.test(error.message))
      return "wrong";
    return "error";
  }
  return "error";
}

export type TotpStatus = { enabled: boolean; factorId: string | null; pendingIds: string[] };

export async function totpStatus(): Promise<TotpStatus> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  const verified = data.totp.find((f) => f.status === "verified");
  const pendingIds = (data.all ?? []).filter((f) => f.factor_type === "totp" && f.status !== "verified").map((f) => f.id);
  return { enabled: !!verified, factorId: verified?.id ?? null, pendingIds };
}

/** Starts setup: returns the QR code (SVG data) and the text secret for manual entry. */
export async function startEnroll(): Promise<{ factorId: string; qr: string; secret: string }> {
  // Leftover unverified factors from an abandoned setup block a new one with the same name.
  const s = await totpStatus();
  for (const id of s.pendingIds) await supabase.auth.mfa.unenroll({ factorId: id });
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}`,
  });
  if (error || !data) throw error ?? new Error("enroll_failed");
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

export async function cancelEnroll(factorId: string): Promise<void> {
  await supabase.auth.mfa.unenroll({ factorId });
}

export async function turnOff(factorId: string): Promise<void> {
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) throw error;
  // The session token still says aal2 with a factor that is gone; refresh it.
  await supabase.auth.refreshSession();
}
