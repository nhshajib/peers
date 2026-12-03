import { action } from "../_shared/http.ts";
import type { Actions } from "../_shared/http.ts";
import { rpcAction, usr } from "../_shared/builders.ts";
import { A, rateLimit, rpc } from "../_shared/rpc.ts";
import { adminClient, anonClient, env } from "../_shared/auth.ts";
import { fromHex, open, seal } from "../_shared/crypto.ts";
import { fail, HttpError } from "../_shared/errors.ts";
import { docType, email, loginPassword } from "../_shared/validate.ts";
import { z } from "../_shared/deps.ts";

/** What sa_invite_add reports: invited (new), reactivated (was revoked; the Auth user still exists), already_active. */
export interface InviteRow {
  ok: boolean;
  email: string;
  status: "invited" | "reactivated" | "already_active";
  accepted_user_id: string | null;
}

export interface InviteDeps {
  invite: (email: string, redirectTo: string) => Promise<{ error: unknown }>;
  unban: (userId: string) => Promise<{ error: unknown }>;
  recovery: (email: string, redirectTo: string) => Promise<{ error: unknown }>;
}

const defaultInviteDeps: InviteDeps = {
  invite: (em, redirectTo) => adminClient().auth.admin.inviteUserByEmail(em, { redirectTo }),
  // revoking banned the Auth user (876000 h); inviting again must lift that, or the instructor could never sign in
  unban: (id) => adminClient().auth.admin.updateUserById(id, { ban_duration: "none" }),
  recovery: (em, redirectTo) => anonClient().auth.resetPasswordForEmail(em, { redirectTo }),
};

/**
 * inviteUserByEmail fails for an address that already has an Auth user, which is exactly the situation after a revoke
 * (the user and its ban stay). A re-invite therefore lifts the ban and sends a password-recovery link instead.
 */
export async function deliverInvite(r: InviteRow, em: string, redirectTo: string, deps: InviteDeps = defaultInviteDeps): Promise<void> {
  if (r.status === "already_active") throw new HttpError(409, "already_active", "This instructor already has access.");
  if (r.status === "reactivated" && r.accepted_user_id) {
    const un = await deps.unban(r.accepted_user_id);
    if (un.error) throw new HttpError(502, "invite_email_failed", "Access was restored in the database but the sign-in ban could not be lifted. Try again.", { saved: true });
    const { error } = await deps.recovery(em, redirectTo);
    if (error) throw new HttpError(502, "invite_email_failed", "Access was restored but the e-mail could not be sent. Try again.", { saved: true });
    return;
  }
  const { error } = await deps.invite(em, redirectTo);
  if (error) throw new HttpError(502, "invite_email_failed", "The invitation was saved but the e-mail could not be sent. Try again.", { saved: true });
}

const label = z.string().trim().min(1).max(80).regex(/^[\w .:@\/-]+$/);
const vaultAad = (l: string) => `vault:${l}`;

export const actions: Actions = {
  // whitelist row first (SQL checks is_super_admin), then the e-mail through Auth (invitation, or a recovery link for a re-invite)
  invite: action({ email, is_super_admin: z.boolean().optional() }, ["sa_invite_add"], async (ctx, i) => {
    const r = (await rpc("sa_invite_add", { p_user: A.uuid(ctx.user!.id), p_email: A.text(i.email), p_is_super: A.bool(i.is_super_admin) })) as InviteRow;
    await deliverInvite(r, i.email, `${env("SITE_URL").replace(/\/+$/, "")}/instructor/email-verified`);
    return { ...r, invited: true };
  }),
  revoke: action({ email }, ["sa_invite_revoke"], async (ctx, i) => {
    const r = (await rpc("sa_invite_revoke", { p_user: A.uuid(ctx.user!.id), p_email: A.text(i.email) })) as { accepted_user_id: string | null };
    if (r.accepted_user_id) {
      // block the login as well (best effort: SQL already refuses a revoked instructor)
      await adminClient().auth.admin.updateUserById(r.accepted_user_id, { ban_duration: "876000h" }).catch(() => {});
    }
    return r;
  }),
  list_instructors: rpcAction("sa_instructors_list", {}, (c) => ({ p_user: usr(c) })),

  "legal.publish": rpcAction("legal_publish", { doc_type: docType, body_md: z.string().min(1).max(200_000) },
    (c, i) => ({ p_user: usr(c), p_doc_type: A.text(i.doc_type), p_body_md: A.text(i.body_md) })),
  "legal.history": rpcAction("legal_history", { doc_type: docType }, (c, i) => ({ p_user: usr(c), p_doc_type: A.text(i.doc_type) })),

  "vault.list": rpcAction("vault_list", {}, (c) => ({ p_user: usr(c) })),
  "vault.put": action({ label, secret: z.string().min(1).max(8000) }, ["vault_put"], async (ctx, i) => {
    const s = await seal("VAULT_KEY", i.secret, vaultAad(i.label));
    return rpc("vault_put", {
      p_user: A.uuid(ctx.user!.id), p_label: A.text(i.label), p_ciphertext: A.bytea(s.ciphertext), p_nonce: A.bytea(s.nonce), p_key_version: A.int(s.version),
    });
  }),
  "vault.delete": rpcAction("vault_delete", { label }, (c, i) => ({ p_user: usr(c), p_label: A.text(i.label) })),
  // reveal needs a fresh password check and, when the account has MFA, an aal2 session. Audited in SQL (vault_reveal).
  "vault.reveal": action({ label, password: loginPassword }, ["vault_reveal", "rl_hit"], async (ctx, i) => {
    const u = ctx.user!;
    if (u.hasVerifiedFactor && u.aal !== "aal2") fail(403, "mfa_required", "Complete the second factor first");
    await rateLimit("vault_reveal", u.id, 5, "15 minutes", "15 minutes");
    const em = u.email;
    if (!em) throw new HttpError(403, "forbidden", "Forbidden");
    const { error } = await anonClient().auth.signInWithPassword({ email: em, password: i.password });
    if (error) throw new HttpError(401, "invalid_credentials", "Password is not correct");
    const r = (await rpc("vault_reveal", { p_user: A.uuid(u.id), p_label: A.text(i.label) })) as {
      label: string; ciphertext_hex: string; nonce_hex: string; key_version: number;
    };
    let secret: string;
    try {
      secret = await open("VAULT_KEY", r.key_version, fromHex(r.nonce_hex), fromHex(r.ciphertext_hex), vaultAad(r.label));
    } catch {
      throw new HttpError(500, "vault_unreadable", "The entry cannot be decrypted with the current key");
    }
    return { label: r.label, secret };
  }),
};
