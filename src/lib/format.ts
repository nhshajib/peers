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

/** "Fri, Dec 4" for an instant. For a date-only string use `formatCourseDate`. */
export const formatDay = (v: string | number | Date) => dayF.format(toDate(v));

/** "Dec 2" */
export const formatShortDate = (v: string | number | Date) => shortF.format(toDate(v));

/** "Thursday, December 3" */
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
  return `${formatDay(d)} at ${t}`;
}

/** "Wed, Dec 9" for a course date-only string ("2026-12-09"). */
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

/**
 * The one date helper for course dates ("2026-12-09"), US order:
 * `short` "Wed, Dec 9" (rows, toasts, strips), `long` "Wednesday, December 9, 2026"
 * (tickets and success sheets, where the date is the subject).
 */
export function formatDate(dateOnly: string, kind: "short" | "long" = "short"): string {
  if (kind === "short") return formatCourseDate(dateOnly);
  const d = parseDateOnly(dateOnly);
  const weekday = d.toLocaleDateString("en-US", { weekday: "long" });
  const month = d.toLocaleDateString("en-US", { month: "long" });
  return `${weekday}, ${month} ${d.getDate()}, ${d.getFullYear()}`;
}

/** "Wednesday, December 9, 2026". Same as `formatDate(d, "long")`. */
export const formatFullDate = (dateOnly: string) => formatDate(dateOnly, "long");
