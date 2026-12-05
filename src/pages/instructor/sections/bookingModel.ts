import { COURSE_TZ } from "@/lib/dateOnly";
import type { AdminBooking, SlotRow } from "@/lib/queries/instructor/sections";

/* ---------- the day-by-day grid ---------- */

export type CellState = "booked" | "held" | "open";
export type Cell = { slot: SlotRow; state: CellState; booking: AdminBooking | null };
export type Day = { date: string; cells: Cell[]; booked: number; held: number; open: number; past: boolean };

/**
 * Joins the slots of one speech type with its active bookings into days.
 * A slot locked past its expiry counts as open (the server treats it the same way).
 */
export function buildDays(slots: SlotRow[], bookings: AdminBooking[], today: string, now: number): Day[] {
  const bySlot = new Map(bookings.filter((b) => b.status === "active").map((b) => [b.slot_id, b]));
  const days = new Map<string, Day>();
  const sorted = [...slots].sort((a, b) => (a.slot_date === b.slot_date ? a.slot_number - b.slot_number : a.slot_date < b.slot_date ? -1 : 1));
  for (const slot of sorted) {
    let d = days.get(slot.slot_date);
    if (!d) {
      d = { date: slot.slot_date, cells: [], booked: 0, held: 0, open: 0, past: slot.slot_date < today };
      days.set(slot.slot_date, d);
    }
    const booking = bySlot.get(slot.id) ?? null;
    const held = !booking && slot.status === "locked" && !!slot.lock_expires_at && Date.parse(slot.lock_expires_at) > now;
    const state: CellState = booking || slot.status === "booked" ? "booked" : held ? "held" : "open";
    d.cells.push({ slot, state, booking });
    d[state] += 1;
  }
  return [...days.values()];
}

/** "4 of 6 booked", "Full", "3 booked, 1 held" */
export function daySummary(d: Day): string {
  const total = d.cells.length;
  if (d.open === 0 && d.held === 0) return "Full";
  if (d.held > 0) return `${d.booked} booked, ${d.held} held`;
  return `${d.booked} of ${total} booked`;
}

/* ---------- booking window state ---------- */

export type WindowState = "off" | "unset" | "upcoming" | "open" | "closed";

export function windowState(c: { enabled: boolean; opens_at: string | null; closes_at: string | null }, now: number): WindowState {
  if (!c.enabled) return "off";
  if (c.opens_at && Date.parse(c.opens_at) > now) return "upcoming";
  if (c.closes_at && Date.parse(c.closes_at) <= now) return "closed";
  if (!c.opens_at && !c.closes_at) return "unset";
  return "open";
}

/* ---------- course-time <-> datetime-local ---------- */

function offsetMinutes(instant: number): number {
  const name =
    new Intl.DateTimeFormat("en-US", { timeZone: COURSE_TZ, timeZoneName: "longOffset" })
      .formatToParts(new Date(instant))
      .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = name.match(/GMT([+-])(\d{2}):(\d{2})/);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/** "2026-12-09T23:59" read as New York wall time -> ISO instant. Empty -> null. */
export function courseLocalToIso(local: string): string | null {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // two passes settle the offset around a daylight-saving change
  let t = guess - offsetMinutes(guess) * 60_000;
  t = guess - offsetMinutes(t) * 60_000;
  return new Date(t).toISOString();
}

/** ISO instant -> "2026-12-09T23:59" in New York wall time, for a datetime-local input. */
export function isoToCourseLocal(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = new Date(t + offsetMinutes(t) * 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/* ---------- dates for slot generation ---------- */

const dayNum = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};
const fromDayNum = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** Every date from `from` to `to` (inclusive) whose weekday (0 = Sunday) is in `weekdays`. Capped at `max`. */
export function expandDates(from: string, to: string, weekdays: ReadonlySet<number>, max = 120): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return [];
  const a = dayNum(from);
  const b = dayNum(to);
  const out: string[] = [];
  for (let n = a; n <= b && out.length < max + 1; n++) {
    const wd = new Date(n * 86_400_000).getUTCDay();
    if (weekdays.has(wd)) out.push(fromDayNum(n));
  }
  return out;
}

/** Hold lengths offered in the rules form (the API allows 30 to 900 seconds). */
export const HOLD_OPTIONS = [30, 60, 120, 180, 300, 600, 900] as const;
export const holdLabel = (s: number) => (s < 60 ? `${s} seconds` : s === 60 ? "1 minute" : `${Math.round(s / 60)} minutes`);
