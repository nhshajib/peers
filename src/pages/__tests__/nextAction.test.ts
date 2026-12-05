import { describe, expect, it } from "vitest";
import { nextAction } from "@/pages/student/DashboardHome";

const type = (state: string, extra: Record<string, unknown> = {}) =>
  ({ speech_type_id: "t", name: "Persuasive", is_makeup: false, state, open_slots: 2, closes_at: "2026-12-06T04:59:00Z", my_bookings: [], ...extra }) as never;
const speech = (state: string, booked = false, newCount = 0) =>
  ({ id: "t", name: "Persuasive", type: type(state), booking: booked ? ({ booking_id: "b" } as never) : undefined, feedback: [], newCount });

describe("dashboard next action", () => {
  it("rates first when the code is known and today is not counted", () => {
    expect(nextAction({ codeKnown: true, counted: false, speeches: [speech("open")] }).kind).toBe("rate");
  });
  it("books an open speech next", () => {
    expect(nextAction({ codeKnown: false, counted: true, speeches: [speech("open")] }).kind).toBe("book");
  });
  it("sends a full, unbooked speech to the waitlist instead of saying nothing is due", () => {
    expect(nextAction({ codeKnown: false, counted: true, speeches: [speech("full")] }).kind).toBe("waitlist");
  });
  it("never says nothing is due when booking data failed to load", () => {
    expect(nextAction({ codeKnown: false, counted: true, speeches: [], bookingFailed: true }).kind).toBe("unknown");
  });
  it("only claims every speech is booked when it is", () => {
    expect(nextAction({ codeKnown: false, counted: true, speeches: [speech("upcoming")] })).toEqual({ kind: "none", allBooked: false });
    expect(nextAction({ codeKnown: false, counted: true, speeches: [speech("open", true)] })).toEqual({ kind: "none", allBooked: true });
  });
  it("points to new feedback when nothing needs booking", () => {
    expect(nextAction({ codeKnown: false, counted: true, speeches: [speech("open", true, 3)] }).kind).toBe("feedback");
  });
});
