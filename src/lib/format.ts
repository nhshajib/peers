import { COURSE_TZ, courseDateOnly, formatCourseDate, parseDateOnly } from "./dateOnly";
import { serverNow } from "./serverClock";

/**
 * Display formats from DESIGN-SYSTEM.md "Copy rules": dates as "Wed, Dec 9", times as
 * "9:05 AM", always in course time (America/New_York) whatever the device's zone.
 * Times keep a no-break space before AM/PM so they never wrap apart.
 */
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: COURSE_TZ, ...o });
const timeF = fmt({ hour: "numeric", minute: "2-digit" });
const dayF = fmt({ weekday: "short", month: "short", day: "numeric" });
const shortF = fmt({ month: "short", day: "numeric" });
const longF = fmt({ weekday: "long", month: "long", day: "numeric" });

const toDate = (v: string | number | Date) => (v instanceof Date ? v : new Date(v));
const nbsp = (s: string) => s.replace(/[\u202f ](AM|PM)/, "\u00a0$1");

/** "11:00 AM" */
export const formatTime = (v: string | number | Date) => nbsp(timeF.format(toDate(v)));
/** A closing time: "midnight" for 12:00 AM (the word every screen uses), otherwise the time. */
export const untilTime = (v: string | number | Date) => {
  const t = formatTime(v);
  return t.startsWith("12:00") && t.endsWith("AM") ? "midnight" : t;
};

/** @deprecated Use `formatDate`. "Fri, Dec 4" for an instant. */
export const formatDay = (v: string | number | Date) => dayF.format(toDate(v));

/** @deprecated Use `formatDate` (student and public pages show the weekday). "Dec 2" */
export const formatShortDate = (v: string | number | Date) => shortF.format(toDate(v));

/** @deprecated Use `formatDate(v, "long")`. "Thursday, December 3" */
export const formatLongDate = (v: string | number | Date) => longF.format(toDate(v));

/**
 * "today at 3:15 PM", "tomorrow at 9:00 AM" or "Fri, Dec 4 at 11:59 PM", against
 * server time. Use where a deadline or unlock time sits inside a sentence.
 */
export function formatWhen(v: string | number | Date, now: number = serverNow()): string {
  const d = toDate(v);
  const day = courseDateOnly(d);
  const today = courseDateOnly(now);
  const tomorrow = courseDateOnly(now + 86_400_000);
  const t = formatTime(d);
  if (day === today) return `today at ${t}`;
  if (day === tomorrow) return `tomorrow at ${t}`;
  return `${formatDate(d)} at ${t}`;
}

/** @deprecated Use `formatDate`. "Wed, Dec 9" for a course date-only string ("2026-12-09"). */
export const formatSlotDate = (dateOnly: string) => formatCourseDate(dateOnly);

/** Speech types arrive as "Persuasive"; students read "Persuasive speech". */
export function speechName(name: string): string {
  const n = name.trim();
  return /speech$/i.test(n) ? n.replace(/Speech$/, "speech") : `${n} speech`;
}

/** "1 presenter", "4 presenters" */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Maya Okafor" -> "MO" */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase();
}

/** First name for friendly copy ("Comment for Daniel"). */
export const firstName = (displayName: string) => displayName.trim().split(/\s+/)[0] ?? displayName;

/** "A and B", "A, B and C" */
export function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const fullF = fmt({ weekday: "long", month: "long", day: "numeric", year: "numeric" });
const isDateOnly = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * The one date helper (DESIGN.md section 7), US order, course time zone:
 * `short` "Wed, Dec 9" (rows, toasts, strips, meta lines), `long`
 * "Wednesday, December 9, 2026" (tickets, success sheets and headers, where the date is
 * the subject). Takes a course date-only string ("2026-12-09") or an instant (ISO
 * string, epoch ms or Date). Times go through `formatTime`.
 */
export function formatDate(v: string | number | Date, kind: "short" | "long" = "short"): string {
  if (isDateOnly(v)) {
    if (kind === "short") return formatCourseDate(v);
    const d = parseDateOnly(v);
    const weekday = d.toLocaleDateString("en-US", { weekday: "long" });
    const month = d.toLocaleDateString("en-US", { month: "long" });
    return `${weekday}, ${month} ${d.getDate()}, ${d.getFullYear()}`;
  }
  return (kind === "short" ? dayF : fullF).format(toDate(v));
}

/** @deprecated Use `formatDate(d, "long")`. */
export const formatFullDate = (dateOnly: string) => formatDate(dateOnly, "long");
