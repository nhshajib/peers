/**
 * Course calendar helpers. The course always runs on New York time,
 * whatever timezone the viewer's device is in.
 */
export const COURSE_TZ = "America/New_York";

const ymdFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: COURSE_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The course (New York) calendar date of an instant, as "YYYY-MM-DD". */
export function courseDateOnly(instant: Date | number = Date.now()): string {
  return ymdFormatter.format(typeof instant === "number" ? new Date(instant) : instant);
}

/**
 * Parse a date-only string ("YYYY-MM-DD") safely. Appending T12:00:00 keeps the
 * value on the same calendar day in every timezone.
 */
export function parseDateOnly(dateOnly: string): Date {
  return new Date(`${dateOnly.slice(0, 10)}T12:00:00`);
}

function dayNumber(dateOnly: string): number {
  const [y, m, d] = dateOnly.slice(0, 10).split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** Whole calendar days from today (course time) until `dateOnly`. Negative if past. */
export function calendarDaysUntil(dateOnly: string, now: Date | number = Date.now()): number {
  return dayNumber(dateOnly) - dayNumber(courseDateOnly(now));
}

/** True if `dateOnly` is before today in course time. */
export function isPastCourseDate(dateOnly: string, now: Date | number = Date.now()): boolean {
  return calendarDaysUntil(dateOnly, now) < 0;
}

/** Offset in minutes of New York from UTC at `instant` (e.g. -300 or -240). */
function courseOffsetMinutes(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: COURSE_TZ,
    timeZoneName: "longOffset",
  }).formatToParts(instant);
  const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const match = name.match(/GMT([+-])(\d{2}):(\d{2})/);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3]));
}

/** The next midnight in course time after `now`, as an epoch-ms timestamp. */
export function nextCourseMidnight(now: Date | number = Date.now()): number {
  const nowDate = typeof now === "number" ? new Date(now) : now;
  const today = courseDateOnly(nowDate);
  const [y, m, d] = today.split("-").map(Number);
  const utcMidnightGuess = Date.UTC(y, m - 1, d + 1);
  // Midnight in New York = UTC midnight minus the offset in force at that moment.
  const offset = courseOffsetMinutes(new Date(utcMidnightGuess));
  return utcMidnightGuess - offset * 60_000;
}

/** Format a date-only string for display, e.g. "Tue, Sep 9". */
export function formatCourseDate(
  dateOnly: string,
  options: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" },
): string {
  return parseDateOnly(dateOnly).toLocaleDateString("en-US", options);
}
