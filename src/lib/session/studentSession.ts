import { useSyncExternalStore } from "react";
import type { StudentAuthResult, StudentProfile } from "@/lib/api/student";
import { serverNow } from "@/lib/serverClock";

/**
 * Student session: an opaque server token kept in sessionStorage (gone when the
 * tab closes). The server sets expiry to min(12 h, next New York midnight); the
 * client only mirrors it, comparing against server time.
 */

export type StudentSession = { token: string; expiresAt: number; student: StudentProfile };

const KEY = "pf-student-session";
let current: StudentSession | null = read();
const listeners = new Set<() => void>();

function read(): StudentSession | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as StudentSession;
    if (typeof s?.token !== "string" || !/^[0-9a-f]{64}$/.test(s.token) || !(s.expiresAt > Date.now())) return null;
    return s;
  } catch {
    return null;
  }
}

function emit() {
  listeners.forEach((l) => l());
}

export function setStudentSession(r: StudentAuthResult) {
  current = { token: r.token, expiresAt: Date.parse(r.expires_at), student: r.student };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* private mode: session lives in memory only */
  }
  emit();
}

/** Keep the profile fresh (name correction approved, section renamed) without re-signing in. */
export function updateStudentProfile(student: StudentProfile, expiresAtIso?: string) {
  if (!current) return;
  const expiresAt = expiresAtIso ? Date.parse(expiresAtIso) : current.expiresAt;
  if (current.student.display_name === student.display_name && current.student.section_name === student.section_name && expiresAt === current.expiresAt) return;
  setStudentSession({ token: current.token, expires_at: new Date(expiresAt).toISOString(), server_now: "", student });
}

export function clearStudentSession() {
  if (!current) return;
  current = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  emit();
}

export function getStudentSession(): StudentSession | null {
  if (current && current.expiresAt <= serverNow()) clearStudentSession();
  return current;
}

export function getStudentToken(): string | null {
  return getStudentSession()?.token ?? null;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useStudentSession(): StudentSession | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

export function _resetStudentSessionForTests() {
  current = null;
  listeners.clear();
}
