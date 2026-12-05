import { isApiError } from "@/lib/api/http";

/**
 * Plain words and a next step for every error code the profile, legal and super-admin actions
 * can answer (supabase/functions/README.md plus the SQL in migrations 1300, 1600 and 2600).
 * `field` says which input the message belongs under, when it belongs to one.
 */
export type AccountProblem = { message: string; field?: "display_name" | "time_zone" | "key" | "email" | "password" | "body" | "label" };

const byCode: Record<string, AccountProblem> = {
  // profile
  invalid_time_zone: { field: "time_zone", message: "That time zone is not recognised. Pick one from the list." },
  invalid_provider: { message: "One of the AI providers is not supported. Reload the page and try again." },
  // delete account, revoke
  last_super_admin: {
    message:
      "You are the only site administrator, so this would leave nobody able to invite instructors or publish terms. Make another instructor a site administrator first.",
  },
  auth_delete_failed: {
    message: "Your courses were deleted but your sign-in could not be removed. Write to the site administrator to finish it.",
  },
  // AI keys and models
  no_key: { field: "key", message: "No key is saved for this provider. Add a key first." },
  provider_unavailable: { message: "The provider did not answer. Check that the key is valid, then try again in a minute." },
  // invites
  invalid_email: { field: "email", message: "That does not look like an email address. Check it and try again." },
  already_active: { field: "email", message: "This instructor already has access. Nothing was sent." },
  invite_email_failed: {
    message: "Access was saved but the email could not be sent. Use Send again on their row in a minute.",
  },
  invite_not_found: { message: "That instructor is not on the list any more. Reload the list." },
  // legal
  invalid_doc_type: { message: "That document type is not supported. Reload the page and try again." },
  invalid_body: { field: "body", message: "The document is empty or longer than 200,000 characters." },
  // vault
  mfa_required: { message: "Revealing a secret needs your second sign-in step. Sign out, sign in with it, then try again." },
  invalid_credentials: { field: "password", message: "That password is not correct. Type your sign-in password again." },
  vault_entry_not_found: { message: "That entry is not in the vault any more. Reload the list." },
  vault_unreadable: { message: "This entry cannot be decrypted with the current vault key. Ask whoever rotated the key for the old one." },
  // shared
  forbidden: { message: "Only the site administrator can do this." },
  rate_limited: { message: "Too many tries in a short time. Wait a few minutes and try again." },
  busy: { message: "The server is busy. Try again in a moment." },
  timeout: { message: "The server took too long to answer. Try again." },
  internal_error: { message: "Something went wrong on the server. Try again; if it keeps happening, note the time and tell the site administrator." },
};

export function accountProblem(e: unknown, fallback = "That did not work. Try again."): AccountProblem {
  if (!isApiError(e)) return { message: fallback };
  if (e.status === 0) return { message: "No connection. Check your connection and try again." };
  if (e.code === "invalid_input") {
    // Zod lists the field paths in the message ("key: String must contain at least 8 character(s)")
    const m = e.message.toLowerCase();
    if (m.includes("email")) return byCode.invalid_email;
    if (m.includes("key")) return { field: "key", message: "That key looks wrong: keys are 8 to 300 characters with no spaces." };
    if (m.includes("label")) return { field: "label", message: "Use up to 80 letters, numbers, spaces and . : @ / - _" };
    if (m.includes("display_name")) return { field: "display_name", message: "Use up to 80 characters." };
    if (m.includes("body_md")) return byCode.invalid_body;
    return { message: fallback };
  }
  return byCode[e.code] ?? { message: fallback };
}

/** Errors from supabase.auth.updateUser({ password }). */
export function passwordChangeProblem(err: { code?: string; name?: string; status?: number } | null): string | null {
  if (!err) return null;
  if (err.code === "same_password") return "That is your current password. Choose a different one.";
  if (err.code === "weak_password") return "That password is too easy to guess. Try a longer one, such as a short sentence.";
  if (err.code === "reauthentication_needed") return "For safety, sign out and sign in again, then change your password.";
  if (err.name === "AuthRetryableFetchError") return "The password was not saved: no connection. Check your connection and try again.";
  if (err.name === "AuthSessionMissingError" || err.status === 401) return "Your session ended. Sign in again, then change your password.";
  return "The password was not saved. Try again in a minute.";
}

export const MIN_PASSWORD = 12;

/** The 12-character rule in words. */
export function newPasswordProblem(pw: string, confirm: string): { field: "password" | "confirm"; message: string } | null {
  if (pw.trim().length === 0) return { field: "password", message: "Enter a new password." };
  if (pw.length < MIN_PASSWORD)
    return { field: "password", message: `Use at least ${MIN_PASSWORD} characters. You have ${pw.length}. A short sentence works well.` };
  if (confirm !== pw) return { field: "confirm", message: "The two passwords are different. Type the same password in both." };
  return null;
}

/** "Delete account" asks for the email typed back; case and outer spaces do not matter. */
export const deleteConfirmMatches = (typed: string, email: string | null | undefined) =>
  !!email && typed.trim().toLowerCase() === email.trim().toLowerCase();

/** Backup codes as a text file: one code per line, with what they are for. */
export function backupCodesText(codes: string[], email: string | null | undefined, when: Date = new Date()): string {
  const day = when.toISOString().slice(0, 10);
  return [
    `PeerFeedback instructor backup codes${email ? ` for ${email}` : ""}`,
    `Created ${day}. Each code works once. Creating new codes cancels these.`,
    "",
    ...codes,
    "",
  ].join("\n");
}
