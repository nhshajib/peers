import { useSyncExternalStore } from "react";
import { courseDateOnly } from "@/lib/dateOnly";
import { serverNow } from "@/lib/serverClock";

/**
 * Today's submit code, remembered for the tab (sessionStorage) once the server
 * accepted it. Home uses it to know whether today is counted and how many people
 * present; Rate skips the code step when the student comes back. It is the class
 * code shown on the projector, not a secret, and it is scoped to the student id.
 */
export type SubmitCode = {
  code: string;
  speechTypeId: string;
  speechTypeName: string;
  /** Course date the code is for ("YYYY-MM-DD"). */
  validOn: string;
  /** ISO time the code stops working. */
  expiresAt: string;
};

const key = (sid: string) => `pf-submit-code:${sid}`;
const listeners = new Set<() => void>();
const cache = new Map<string, SubmitCode | null>();

function isLive(c: SubmitCode | null, now = serverNow()): c is SubmitCode {
  return !!c && Date.parse(c.expiresAt) > now && c.validOn === courseDateOnly(now);
}

function read(sid: string): SubmitCode | null {
  if (cache.has(sid)) return cache.get(sid) ?? null;
  let v: SubmitCode | null = null;
  try {
    const raw = sessionStorage.getItem(key(sid));
    v = raw ? (JSON.parse(raw) as SubmitCode) : null;
  } catch {
    v = null;
  }
  cache.set(sid, v);
  return v;
}

/** The remembered code if it still works today (server time), else null. */
export function getSubmitCode(sid: string | null | undefined): SubmitCode | null {
  if (!sid) return null;
  const c = read(sid);
  return isLive(c) ? c : null;
}

export function rememberSubmitCode(sid: string, c: SubmitCode) {
  cache.set(sid, c);
  try {
    sessionStorage.setItem(key(sid), JSON.stringify(c));
  } catch {
    /* private mode: memory only */
  }
  listeners.forEach((l) => l());
}

export function forgetSubmitCode(sid: string) {
  cache.set(sid, null);
  try {
    sessionStorage.removeItem(key(sid));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useSubmitCode(sid: string | null | undefined): SubmitCode | null {
  // Snapshot is the stored object (stable identity); liveness is checked on read.
  const stored = useSyncExternalStore(
    subscribe,
    () => (sid ? read(sid) : null),
    () => null,
  );
  return isLive(stored) ? stored : null;
}

export function _resetSubmitCodesForTests() {
  cache.clear();
  listeners.clear();
}
