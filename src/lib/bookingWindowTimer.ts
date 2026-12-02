import { serverNow } from "./serverClock";

/**
 * setTimeout overflows above 2^31-1 ms (about 24.8 days) and fires at once.
 * Every long wait goes through these helpers instead.
 */
export const MAX_TIMEOUT_MS = 2_147_483_647;
const SAFE_CHUNK_MS = 24 * 24 * 60 * 60 * 1000; // 24 days

/**
 * Call `onClose` when server time reaches `closeAtMs`. Long waits are split into
 * chunks below the overflow limit. Returns a cancel function.
 */
export function armBookingCloseTimer(
  closeAtMs: number,
  onClose: () => void,
  now: () => number = serverNow,
): () => void {
  let handle: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;

  const schedule = () => {
    if (cancelled) return;
    const remaining = closeAtMs - now();
    if (remaining <= 0) {
      onClose();
      return;
    }
    handle = setTimeout(schedule, Math.min(remaining, SAFE_CHUNK_MS));
  };

  schedule();
  return () => {
    cancelled = true;
    if (handle !== undefined) clearTimeout(handle);
  };
}

/** True once a hold's expiry time has passed in server time. */
export function isHoldExpired(expiresAt: string | number | null | undefined, now: number = serverNow()): boolean {
  if (expiresAt == null) return true;
  const ms = typeof expiresAt === "number" ? expiresAt : Date.parse(expiresAt);
  if (Number.isNaN(ms)) return true;
  return now >= ms;
}

/** Whole seconds left on a hold (0 when expired). */
export function holdSecondsLeft(expiresAt: string | number | null | undefined, now: number = serverNow()): number {
  if (expiresAt == null) return 0;
  const ms = typeof expiresAt === "number" ? expiresAt : Date.parse(expiresAt);
  if (Number.isNaN(ms)) return 0;
  return Math.max(0, Math.ceil((ms - now) / 1000));
}
