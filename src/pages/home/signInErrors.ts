import { isApiError } from "@/lib/api/http";
import { formatWhen } from "@/lib/format";

/** Every sign-in failure in plain words. `pin` marks the PIN field invalid (and clears it). */
export function signInError(e: unknown): { text: string; pin: boolean; locked?: string } {
  if (!isApiError(e)) return { text: "Sign-in failed. Try again in a moment.", pin: false };
  switch (e.code) {
    case "invalid_credentials": {
      const left = typeof e.extras.attempts_left === "number" ? e.extras.attempts_left : null;
      if (left === null) return { text: "That PIN didn’t match. Check it and try again.", pin: true };
      if (left <= 0) return { text: "That PIN didn’t match, and your account is now locked for 24 hours.", pin: true };
      return {
        text: `That PIN didn’t match. ${left === 1 ? "1 try" : `${left} tries`} left before your account locks for 24 hours.`,
        pin: true,
      };
    }
    case "locked": {
      const until = typeof e.extras.locked_until === "string" ? e.extras.locked_until : null;
      return {
        text: until
          ? `Your account is locked until ${formatWhen(until)} after 5 wrong PINs. Ask for a PIN reset to get in sooner.`
          : "Your account is locked after 5 wrong PINs. Ask for a PIN reset to get in sooner.",
        pin: false,
        locked: until ?? "",
      };
    }
    case "weak_pin":
      return { text: "That PIN is too easy to guess. Choose one that is not a repeat or a sequence, like 1111 or 1234.", pin: true };
    case "ip_throttled":
    case "rate_limited":
    case "ip_blocked":
      return { text: "Too many sign-in attempts from this network. Wait 15 minutes, then try again.", pin: false };
    case "sign_in_disabled":
      return { text: "Sign-in is turned off for your section right now. Ask your instructor when it opens.", pin: false };
    case "already_claimed":
      return { text: "This name already has a PIN. Enter that PIN to sign in.", pin: false };
    case "claim_code_invalid":
      return { text: "That claim code didn’t match. Check it with your instructor and try again.", pin: false };
    case "network_error":
      return { text: "You appear to be offline. Check your connection and try again.", pin: false };
    case "timeout":
      return { text: "The server took too long to answer. Try again.", pin: false };
    default:
      return { text: "Sign-in failed. Try again in a moment.", pin: false };
  }
}
