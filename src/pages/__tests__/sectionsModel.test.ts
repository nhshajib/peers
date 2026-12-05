import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/http";
import { buildDays, courseLocalToIso, daySummary, expandDates, isoToCourseLocal, windowState } from "../instructor/sections/bookingModel";
import { fieldProblem, formProblem, problem } from "../instructor/sections/problems";
import type { AdminBooking, SlotRow } from "@/lib/queries/instructor/sections";

// Every code the sections, terms, speech types and booking-admin actions can return (README + migrations).
const CODES = [
  "section_exists", "invalid_name", "semester_required", "invalid_student_view_fields", "section_not_found",
  "semester_exists", "invalid_semester", "semester_not_found",
  "speech_type_exists", "speech_type_not_found", "speech_type_in_use",
  "invalid_config", "invalid_makeup_limit", "makeup_limits_only_for_makeup", "booking_not_configured",
  "invalid_slots", "slot_not_found", "slot_taken", "slot_in_past", "same_slot",
  "booking_not_found", "student_not_in_section", "max_slots_reached", "has_regular_booking", "original_type_only_for_makeup",
  "makeup_requires_one_original_type", "makeup_type_not_offered", "makeup_capacity_full", "makeup_duplicate_original_type",
  "invalid_original_type", "earlier_days_open", "booking_closed", "same_booking", "type_mismatch",
  "window_still_open", "makeup_not_auto_assignable", "waitlist_entry_not_found",
  "targets_required", "invalid_parts", "same_section",
  "forbidden", "invalid_input", "rate_limited", "network_error", "timeout", "busy", "unauthorized",
];
const GENERIC = problem("something_new").text;

describe("sections problem mapping", () => {
  it.each(CODES)("maps %s to its own plain sentence with a next step", (code) => {
    const p = problem(new ApiError(409, code, code));
    expect(p.code).toBe(code);
    expect(p.text).not.toBe(GENERIC);
    expect(p.text).toMatch(/\.$/);
    expect(p.text).not.toContain("_");
  });

  it("falls back to a generic sentence for unknown codes and plain errors", () => {
    expect(problem(new Error("x")).text).toBe(GENERIC);
    expect(problem("copy_failed").code).toBe("copy_failed");
  });

  it("routes field problems to the field and the rest to the form", () => {
    const named = problem(new ApiError(409, "section_exists", ""));
    expect(fieldProblem(named, "name")).toMatch(/already have a section/);
    expect(formProblem(named, ["name"])).toBeUndefined();
    // a field that is not on this form shows at form level instead of disappearing
    expect(formProblem(named, ["dates"])).toMatch(/already have a section/);
    const general = problem(new ApiError(409, "slot_taken", ""));
    expect(fieldProblem(general, "name")).toBeUndefined();
    expect(formProblem(general, ["name"])).toMatch(/Someone booked/);
  });
});

const slot = (id: string, date: string, n: number, status: SlotRow["status"] = "available", lock: string | null = null): SlotRow => ({
  id, slot_date: date, slot_number: n, status, lock_expires_at: lock,
});
const booking = (slot_id: string, name: string): AdminBooking => ({
  booking_id: `b-${slot_id}`, status: "active", speech_type_id: "t", speech_type: "Persuasive", slot_id, slot_date: "", slot_number: 0,
  original_speech_type_id: null, missed_speech_types: [], booked_by: "student", created_at: "", cancelled_at: null, student_id: `s-${slot_id}`, student_name: name,
});

describe("booking grid", () => {
  const now = Date.parse("2026-12-04T15:00:00Z");
  it("groups slots by day in order and joins bookings and live holds", () => {
    const days = buildDays(
      [
        slot("c", "2026-12-07", 2, "locked", "2026-12-04T15:01:00Z"),
        slot("a", "2026-12-07", 1, "booked"),
        slot("d", "2026-12-07", 3, "locked", "2026-12-04T14:00:00Z"), // expired hold counts as open
        slot("e", "2026-12-03", 1, "booked"),
      ],
      [booking("a", "Ada"), booking("e", "Eve")],
      "2026-12-04",
      now,
    );
    expect(days.map((d) => d.date)).toEqual(["2026-12-03", "2026-12-07"]);
    expect(days[0].past).toBe(true);
    const dec7 = days[1];
    expect(dec7.cells.map((c) => [c.slot.slot_number, c.state])).toEqual([[1, "booked"], [2, "held"], [3, "open"]]);
    expect(dec7.cells[0].booking?.student_name).toBe("Ada");
    expect(daySummary(dec7)).toBe("1 booked, 1 held");
    expect(daySummary(days[0])).toBe("Full");
  });

  it("states the window", () => {
    const base = { enabled: true, opens_at: null, closes_at: null };
    expect(windowState({ ...base, enabled: false }, now)).toBe("off");
    expect(windowState(base, now)).toBe("unset");
    expect(windowState({ ...base, opens_at: "2026-12-05T00:00:00Z" }, now)).toBe("upcoming");
    expect(windowState({ ...base, closes_at: "2026-12-04T14:59:00Z" }, now)).toBe("closed");
    expect(windowState({ ...base, closes_at: "2026-12-06T00:00:00Z" }, now)).toBe("open");
  });
});

describe("course time inputs", () => {
  it("reads datetime-local values as New York wall time, both sides of daylight saving", () => {
    expect(courseLocalToIso("2026-12-09T23:59")).toBe("2026-12-10T04:59:00.000Z"); // EST, UTC-5
    expect(courseLocalToIso("2027-04-01T09:05")).toBe("2027-04-01T13:05:00.000Z"); // EDT, UTC-4
    expect(courseLocalToIso("")).toBeNull();
    expect(isoToCourseLocal("2026-12-10T04:59:00Z")).toBe("2026-12-09T23:59");
    expect(isoToCourseLocal("2027-04-01T13:05:00+00:00")).toBe("2027-04-01T09:05");
    expect(isoToCourseLocal(null)).toBe("");
  });

  it("expands a range to the chosen weekdays", () => {
    // Mon Dec 7 to Sun Dec 13, Mon/Wed/Fri
    expect(expandDates("2026-12-07", "2026-12-13", new Set([1, 3, 5]))).toEqual(["2026-12-07", "2026-12-09", "2026-12-11"]);
    expect(expandDates("2026-12-09", "2026-12-07", new Set([1, 2, 3]))).toEqual([]);
    expect(expandDates("2026-01-01", "2027-12-31", new Set([0, 1, 2, 3, 4, 5, 6])).length).toBe(121); // capped at max + 1
  });
});
