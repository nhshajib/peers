import { describe, expect, it } from "vitest";
import { calendarDaysUntil, courseDateOnly, isPastCourseDate, nextCourseMidnight, parseDateOnly } from "../dateOnly";

describe("dateOnly", () => {
  it("uses New York date, not UTC, late in the evening", () => {
    // 2026-09-10 02:30 UTC is still Sept 9 in New York (EDT, UTC-4)
    expect(courseDateOnly(new Date("2026-09-10T02:30:00Z"))).toBe("2026-09-09");
  });
  it("parses date-only strings at noon so the day never shifts", () => {
    expect(parseDateOnly("2026-03-08").getDate()).toBe(8);
  });
  it("counts calendar days in course time", () => {
    const now = new Date("2026-09-10T02:30:00Z"); // Sept 9 NY
    expect(calendarDaysUntil("2026-09-09", now)).toBe(0);
    expect(calendarDaysUntil("2026-09-10", now)).toBe(1);
    expect(calendarDaysUntil("2026-09-08", now)).toBe(-1);
    expect(isPastCourseDate("2026-09-08", now)).toBe(true);
  });
  it("finds next New York midnight in summer (EDT) and winter (EST)", () => {
    expect(nextCourseMidnight(new Date("2026-07-01T15:00:00Z"))).toBe(Date.parse("2026-07-02T04:00:00Z"));
    expect(nextCourseMidnight(new Date("2026-12-01T15:00:00Z"))).toBe(Date.parse("2026-12-02T05:00:00Z"));
  });
  it("handles the DST switch day", () => {
    // 2026-11-01 is the fall-back day; midnight Nov 2 NY is EST (UTC-5)
    expect(nextCourseMidnight(new Date("2026-11-01T12:00:00Z"))).toBe(Date.parse("2026-11-02T05:00:00Z"));
  });
});
