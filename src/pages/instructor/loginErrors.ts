import { ApiError } from "@/lib/api/http";
import { formatWhen } from "@/lib/format";

/**
 * Every instructor-auth failure turned into one sentence on what happened and one on
 * what to do next (supabase/functions/README.md, instructor-auth). Errors do not
 * apologize and never blame the person.
 */
export type LoginProblem = {
  code: string;
  /** Short headline for the callout. */
  title: string;
  /** What to do next, in plain words. */
  body: string;
  /** The field the problem belongs to, so it can be marked invalid and focused. */
  field?: "email" | "password" | "code";
  /** Offer the "Forgot password" path right in the message. */
  offerReset?: boolean;
};

const codeOf = (e: unknown) => (e instanceof ApiError ? e.code : null);

export function loginProblem(e: unknown, now: number = Date.now()): LoginProblem {
  const code = codeOf(e);
  switch (code) {
    case "invalid_credentials":
      return {
        code,
        title: "Email or password is not right",
        body: "Check both and try again. After 5 misses in 15 minutes, sign-in pauses for 15 minutes.",
        field: "password",
        offerReset: true,
      };
    case "locked": {
      const until = e instanceof ApiError && typeof e.extras.locked_until === "string" ? e.extras.locked_until : null;
      return {
        code,
        title: "Sign-in is paused for this account",
        body: until
          ? `Too many wrong passwords. You can try again ${formatWhen(until, now)}, or reset your password now.`
          : "Too many wrong passwords. Wait 15 minutes and try again, or reset your password now.",
        offerReset: true,
      };
    }
    case "ip_blocked":
      return {
        code,
        title: "Sign-in is blocked on this network",
        body: "Too many failed sign-ins came from this network, so it is blocked for 7 days. Use another network, such as your phone's connection, or ask the site administrator to clear it.",
      };
    case "email_not_confirmed":
      return {
        code,
        title: "This email address is not confirmed yet",
        body: "Open the invitation email and follow its link. It confirms the address and lets you choose a password. If the link has expired, ask the site administrator for a new invitation.",
        field: "email",
      };
    case "auth_unavailable":
    case "busy":
    case "internal_error":
    case "http_500":
    case "http_502":
    case "http_503":
      return {
        code: code ?? "auth_unavailable",
        title: "Sign-in is not available right now",
        body: "The sign-in service did not answer. This does not count as a failed attempt. Wait a minute and try again.",
      };
    case "rate_limited":
    case "ip_throttled":
      return {
        code,
        title: "Too many attempts",
        body: "Wait a few minutes before trying again.",
      };
    case "network_error":
    case "timeout":
      return {
        code,
        title: "No connection",
        body: "The sign-in request did not reach the server. Check your connection and try again.",
      };
    case "invalid_input":
      return {
        code,
        title: "Check the email address",
        body: "Enter the full email address your account uses, like name@university.edu, and your password.",
        field: "email",
      };
    default:
      return {
        code: code ?? "unknown",
        title: "Sign-in did not finish",
        body: "Try again. If it keeps happening, reload the page.",
      };
  }
}

/** Backup code redemption (backup_codes.redeem): 403 invalid_code, 429 rate_limited, 502 when the factor could not be removed. */
export function backupCodeProblem(e: unknown): LoginProblem {
  const code = codeOf(e);
  switch (code) {
    case "invalid_code":
      return {
        code,
        title: "That backup code did not work",
        body: "Check the email and the code. Each code works once; try another one from your saved list.",
        field: "code",
      };
    case "rate_limited":
      return {
        code,
        title: "Too many backup code attempts",
        body: "Backup codes can be tried 5 times an hour. Wait an hour and try again.",
      };
    case "network_error":
    case "timeout":
      return loginProblem(e);
    case "invalid_input":
      return {
        code,
        title: "Check the email and code",
        body: "Enter the email your account uses and one backup code exactly as it was shown.",
        field: "code",
      };
    case "auth_unavailable":
    case "http_502":
      return {
        code,
        title: "Two-step sign-in could not be removed",
        body: "Your code was not used up. Wait a minute and try the same code again.",
      };
    default:
      return {
        code: code ?? "unknown",
        title: "The backup code was not checked",
        body: "Try again. If it keeps happening, reload the page.",
      };
  }
}

/** Where to go after signing in: back to the instructor page the guard sent us from, else the dashboard. */
export function afterSignIn(from: string | undefined): string {
  if (from && /^\/instructor\/[a-z]/.test(from) && !from.startsWith("/instructor/reset-password")) return from;
  return "/instructor/dashboard";
}
