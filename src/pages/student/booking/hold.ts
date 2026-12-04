import { useEffect, useState } from "react";
import { holdSecondsLeft } from "@/lib/bookingWindowTimer";
import { serverNow } from "@/lib/serverClock";

/** Hold card stages (DESIGN-SYSTEM.md "Hold card"). */
export type HoldStage = "ok" | "warn" | "urgent" | "ended";

export function holdStage(secondsLeft: number): HoldStage {
  if (secondsLeft <= 0) return "ended";
  if (secondsLeft <= 30) return "urgent";
  if (secondsLeft <= 120) return "warn";
  return "ok";
}

/** "3:42" */
export const formatClock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

/**
 * Seconds left on a hold, from the server's `lock_expires_at` and `serverNow()` (never
 * the device clock). Ticks once a second, aligned to the second boundary of the expiry,
 * and stops at 0. Local tick, server truth: it never waits on the network.
 */
export function useHoldCountdown(expiresAt: string | null): number {
  const [state, setState] = useState(() => ({ at: expiresAt, left: holdSecondsLeft(expiresAt, serverNow()) }));
  // A new expiry is read during render, so the first frame never shows a stale 0:00.
  let left = state.left;
  if (state.at !== expiresAt) {
    left = holdSecondsLeft(expiresAt, serverNow());
    setState({ at: expiresAt, left });
  }
  useEffect(() => {
    if (!expiresAt) return;
    const end = Date.parse(expiresAt);
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = serverNow();
      const s = holdSecondsLeft(end, now);
      setState({ at: expiresAt, left: s });
      if (s <= 0) return;
      // Next whole-second boundary before the expiry.
      const ms = (end - now) % 1000 || 1000;
      t = setTimeout(tick, ms + 5);
    };
    tick();
    // Background tabs throttle timers: re-read the server clock when the page shows again.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(t);
      tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [expiresAt]);
  return left;
}

/**
 * What the polite live region says: once a minute and at each stage change, never
 * every second. Returns "" when nothing new should be spoken.
 */
export function holdAnnouncement(
  prev: { stage: HoldStage; minute: number } | null,
  secondsLeft: number,
  where: string,
): string {
  const stage = holdStage(secondsLeft);
  const minute = Math.ceil(secondsLeft / 60);
  if (!prev) return `Slot held for you on ${where}. ${formatSpoken(secondsLeft)} left to confirm.`;
  if (stage !== prev.stage) {
    if (stage === "warn") return `Under 2 minutes left on your hold for ${where}.`;
    if (stage === "urgent") return `30 seconds left. Confirm now to keep ${where}.`;
    if (stage === "ended") return `Your hold ended. The slot on ${where} is open to others again.`;
  }
  if (stage !== "ended" && minute !== prev.minute && secondsLeft > 0) {
    return `${minute === 1 ? "1 minute" : `${minute} minutes`} left on your hold for ${where}.`;
  }
  return "";
}

function formatSpoken(s: number) {
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m && r) return `${m} minute${m === 1 ? "" : "s"} ${r} seconds`;
  if (m) return `${m} minute${m === 1 ? "" : "s"}`;
  return `${r} seconds`;
}
