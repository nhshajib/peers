/**
 * A random id for this browser, kept in localStorage and sent with student requests (x-device-id). It lets the
 * instructor see when one phone checked in two students; it is not a fingerprint and holds nothing about the person.
 * Without storage (private mode) a per-tab id is used, so the check-in still works.
 */
const KEY = "pf.device";
let memory: string | null = null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function deviceId(): string {
  try {
    const v = localStorage.getItem(KEY);
    if (v && UUID.test(v)) return v;
    const id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    memory ??= crypto.randomUUID();
    return memory;
  }
}
