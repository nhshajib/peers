// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/lib/api/http";
import { _resetServerClock, serverNow } from "@/lib/serverClock";
import { _resetStudentSessionForTests } from "@/lib/session/studentSession";
import { clearToasts } from "@/components/ui/Toast";
import { formatFullDate, formatSlotDate } from "@/lib/format";
import { renderPage, signInForTest, stubMatchMedia } from "./harness";

const bk = vi.hoisted(() => ({
  picker: vi.fn(),
  slots: vi.fn(),
  lock: vi.fn(),
  unlock: vi.fn(),
  unlockAll: vi.fn(),
  book: vi.fn(),
  bookMakeup: vi.fn(),
  cancel: vi.fn(),
  reschedule: vi.fn(),
  myBookings: vi.fn(),
  myWaitlists: vi.fn(),
  joinWaitlist: vi.fn(),
  leaveWaitlist: vi.fn(),
}));
vi.mock("@/lib/api/student", () => ({ studentBooking: bk, studentApi: {}, studentAuth: {} }));

import BookSlotPage from "../student/BookSlotPage";
import { HoldCard } from "../student/booking/HoldCard";
import { formatClock, holdAnnouncement, holdStage } from "../student/booking/hold";
import { applySlotEvent, connectSupabase, isSlotEvent, slotChannel } from "../student/booking/realtime";

const TYPE = "pers";
const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
};
const slot = (id: string, date: string, n: number, status: "available" | "locked" | "booked", mine = false) => ({
  id,
  slot_date: date,
  slot_number: n,
  status,
  held_by_me: false,
  lock_expires_at: null as string | null,
  booked_by_me: mine,
});
const booking = {
  booking_id: "b1",
  status: "active" as const,
  speech_type_id: TYPE,
  speech_type: "Persuasive",
  slot_id: "s1",
  slot_date: day(3),
  slot_number: 1,
  original_speech_type_id: null,
  missed_speech_types: [],
  booked_by: "student",
  created_at: new Date().toISOString(),
  cancelled_at: null,
};
const pickerType = (over: Record<string, unknown> = {}) => ({
  speech_type_id: TYPE,
  name: "Persuasive",
  is_makeup: false,
  state: "open",
  opens_at: null,
  closes_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  open_slots: 3,
  my_bookings: [],
  max_slots_per_student: 1,
  allow_multi_slot: false,
  hold_seconds: 120,
  sequential_day_lock: false,
  makeup_remaining: [],
  ...over,
});
const slotsResult = (slots: ReturnType<typeof slot>[], my: (typeof booking)[] = []) => ({
  speech_type_id: TYPE,
  speech_type: "Persuasive",
  is_makeup: false,
  config: { opens_at: null, closes_at: null, hold_seconds: 120, allow_multi_slot: false, sequential_day_lock: false, max_slots_per_student: 1 },
  slots,
  my_bookings: my,
  makeup_remaining: [],
});

beforeEach(() => {
  stubMatchMedia();
  sessionStorage.clear();
  _resetStudentSessionForTests();
  _resetServerClock();
  signInForTest();
  bk.myWaitlists.mockResolvedValue({ waitlists: [] });
  bk.unlockAll.mockResolvedValue({ ok: true, released: 0 });
});
afterEach(() => {
  cleanup();
  act(() => clearToasts());
  vi.clearAllMocks();
  vi.useRealTimers();
  _resetServerClock();
});

describe("hold countdown", () => {
  it("counts down from the server's lock_expires_at using serverNow, not the device clock", () => {
    vi.useFakeTimers();
    // The device clock is 10 minutes slow: the server is 600 s ahead.
    _resetServerClock(600_000);
    const expiresAt = new Date(serverNow() + 90_000).toISOString();
    const onExpire = vi.fn();
    render(
      <HoldCard
        hold={{ slotId: "s", date: day(2), slotNumber: 3, slotsInDay: 6, expiresAt }}
        totalSeconds={120}
        confirming={false}
        onConfirm={() => undefined}
        onRelease={() => undefined}
        onHoldAgain={() => undefined}
        onExpire={onExpire}
      />,
    );
    // Device time would say 11:30 left; server time says 1:30.
    expect(screen.getByRole("timer").textContent).toBe("1:30");
    // Calm until the last 30 seconds: no amber warning at 1:30.
    expect(screen.getByText("Held for you")).toBeTruthy();

    act(() => vi.advanceTimersByTime(61_010)); // ticks land just after each second boundary
    expect(screen.getByRole("timer").textContent).toBe("0:29");
    expect(screen.getByText("Under 30 seconds left")).toBeTruthy();
    expect(onExpire).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(30_000));
    expect(screen.getByRole("timer").textContent).toBe("0:00");
    expect(screen.getByText("Hold ended")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hold again" })).toBeTruthy();
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("re-reads the server clock when a throttled tab becomes visible again", () => {
    vi.useFakeTimers();
    const expiresAt = new Date(serverNow() + 100_000).toISOString();
    render(
      <HoldCard
        hold={{ slotId: "s", date: day(2), slotNumber: 3, slotsInDay: 6, expiresAt }}
        totalSeconds={120}
        confirming={false}
        onConfirm={() => undefined}
        onRelease={() => undefined}
        onHoldAgain={() => undefined}
      />,
    );
    expect(screen.getByRole("timer").textContent).toBe("1:40");
    // 40 s pass in the background without any timer firing (throttled tab).
    vi.setSystemTime(Date.now() + 40_000);
    expect(screen.getByRole("timer").textContent).toBe("1:40");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByRole("timer").textContent).toBe("1:00");
  });

  it("going from pending to held never flashes Hold ended or fires expiry", () => {
    const onExpire = vi.fn();
    const props = {
      totalSeconds: 120,
      confirming: false,
      onConfirm: () => undefined,
      onRelease: () => undefined,
      onHoldAgain: () => undefined,
      onExpire,
    };
    const hold = { slotId: "s", date: day(2), slotNumber: 3, slotsInDay: 6 };
    const { rerender } = render(<HoldCard {...props} hold={{ ...hold, expiresAt: null }} />);
    expect(screen.getByText("Holding…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Confirm booking" }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<HoldCard {...props} hold={{ ...hold, expiresAt: new Date(serverNow() + 120_000).toISOString() }} />);
    expect(screen.getByRole("timer").textContent).toBe("2:00");
    expect(screen.queryByText("Hold ended")).toBeNull();
    expect(onExpire).not.toHaveBeenCalled();
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toMatch("Slot held for you on");
  });

  it("drains with scaleX and speaks only at minutes and stage changes", () => {
    expect(holdStage(121)).toBe("ok");
    expect(holdStage(119)).toBe("ok");
    expect(holdStage(31)).toBe("ok");
    expect(holdStage(30)).toBe("warn");
    expect(holdStage(0)).toBe("ended");
    expect(formatClock(222)).toBe("3:42");
    const prev = { stage: "ok" as const, minute: 4 };
    expect(holdAnnouncement(prev, 199, "Wed, Dec 9")).toBe("");
    expect(holdAnnouncement(prev, 180, "Wed, Dec 9")).toBe("3 minutes left on your hold for Wed, Dec 9.");
    expect(holdAnnouncement({ stage: "ok", minute: 1 }, 30, "Wed, Dec 9")).toMatch("30 seconds left");
    expect(holdAnnouncement({ stage: "warn", minute: 1 }, 0, "Wed, Dec 9")).toMatch("Your hold ended");
  });
});

describe("booking page", () => {
  it("holds the seat the student taps, confirms, and shows the success sheet then the ticket", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    const booked = { ...booking, slot_id: "s2", slot_date: day(2), slot_number: 2 };
    bk.slots.mockImplementation(async () =>
      bk.book.mock.calls.length
        ? slotsResult([slot("s1", day(2), 1, "booked"), slot("s2", day(2), 2, "booked", true), slot("s3", day(3), 1, "booked")], [booked])
        : slotsResult([slot("s1", day(2), 1, "booked"), slot("s2", day(2), 2, "available"), slot("s3", day(3), 1, "booked")]),
    );
    bk.lock.mockImplementation(async () => ({ ok: true, slot_id: "s2", lock_expires_at: new Date(serverNow() + 120_000).toISOString(), server_now: "" }));
    bk.book.mockResolvedValue({ ok: true, booking: booked, booking_id: "b1" });
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    // Slot 1 on that day is taken, so it is not a button; slot 2 is.
    expect(await screen.findByRole("button", { name: `Hold slot 2 on ${formatSlotDate(day(2))}` })).toBeTruthy();
    expect(screen.queryByRole("button", { name: `Hold slot 1 on ${formatSlotDate(day(2))}` })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `Hold slot 2 on ${formatSlotDate(day(2))}` }));
    expect(bk.lock).toHaveBeenCalledWith(expect.anything(), "s2");
    // A full day in the date strip offers the waitlist instead of seats.
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${formatSlotDate(day(3))} Full`) }));
    expect(screen.getByRole("button", { name: /^Join the waitlist for/ })).toBeTruthy();
    const confirm = await screen.findByRole("button", { name: "Confirm booking" });
    await waitFor(() => expect((confirm as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(confirm);
    // A success sheet says what happened with the specifics, focus on its title.
    const sheet = await screen.findByRole("dialog", { name: "You’re booked" });
    expect(sheet.textContent).toContain(`Persuasive speech, ${formatFullDate(day(2))}, slot 2.`);
    expect(within(sheet).getByRole("button", { name: /Add to calendar/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/confirmation code/i);
    fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Closing lands on the booking, now shown as the ticket.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Your booking" })));
    expect(document.querySelector(".pf-ticket")?.textContent).toContain(formatSlotDate(day(2)));
  });

  it("reschedule moves the booking directly and never takes a hold first", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType({ state: "booked", my_bookings: [booking] })] });
    bk.slots.mockResolvedValue(
      slotsResult([slot("s1", day(3), 1, "booked", true), slot("s4", day(4), 1, "available"), slot("s5", day(4), 2, "available")], [booking]),
    );
    bk.reschedule.mockResolvedValue({ ok: true, booking: { ...booking, slot_id: "s4", slot_date: day(4), slot_number: 1 } });
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: `/dashboard/book-slot?type=${TYPE}` });
    expect(await screen.findByRole("heading", { name: "Your booking" })).toBeTruthy();
    // A booked student is not offered holds.
    expect(screen.queryByRole("button", { name: /^Hold slot \d+ on/ })).toBeNull();
    // The seat map waits under Change slot.
    expect(screen.queryByRole("heading", { name: "Choose a new slot" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change slot for your Persuasive speech" }));
    fireEvent.click(await screen.findByRole("button", { name: `Move your booking to slot 1 on ${formatSlotDate(day(4))}` }));
    // Asks first, naming both slots.
    const ask = await screen.findByRole("dialog");
    expect(ask.textContent).toContain(
      `Move your Persuasive speech from ${formatSlotDate(day(3))}, slot 1 to ${formatSlotDate(day(4))}, slot 1?`,
    );
    expect(bk.reschedule).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Move booking" }));
    await waitFor(() => expect(bk.reschedule).toHaveBeenCalledWith(expect.anything(), "b1", "s4"));
    expect(bk.lock).not.toHaveBeenCalled();
    const done = await screen.findByRole("dialog", { name: "Booking moved" });
    expect(done.textContent).toContain(`Persuasive speech, now ${formatFullDate(day(4))}, slot 1.`);
  });

  it("explains slot_taken on reschedule and refreshes the dates", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType({ state: "booked", my_bookings: [booking] })] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(3), 1, "booked", true), slot("s4", day(4), 1, "available")], [booking]));
    bk.reschedule.mockRejectedValue(new ApiError(409, "slot_taken", ""));
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: `/dashboard/book-slot?type=${TYPE}` });
    fireEvent.click(await screen.findByRole("button", { name: "Change slot for your Persuasive speech" }));
    const calls = bk.slots.mock.calls.length;
    fireEvent.click(await screen.findByRole("button", { name: /^Move your booking to/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Move booking" }));
    expect(await screen.findByText(/Someone else just took that slot/)).toBeTruthy();
    await waitFor(() => expect(bk.slots.mock.calls.length).toBeGreaterThan(calls));
    expect(bk.lock).not.toHaveBeenCalled();
  });

  it("cancels only after the dialog is confirmed", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType({ state: "booked", my_bookings: [booking] })] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(3), 1, "booked", true)], [booking]));
    bk.cancel.mockResolvedValue({ ok: true });
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: `/dashboard/book-slot?type=${TYPE}` });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel your Persuasive speech booking" }));
    expect(bk.cancel).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch(`Cancel your Persuasive speech on ${formatSlotDate(day(3))}, slot 1?`);
    expect(dialog.textContent).toMatch(/next student/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel booking" }));
    await waitFor(() => expect(bk.cancel).toHaveBeenCalledWith(expect.anything(), "b1"));
    expect(await screen.findByText(/^Cancelled your Persuasive speech booking for .*, slot 1\. The slot goes to the next student\.$/)).toBeTruthy();
  });

  it("releases holds when the student leaves the page", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s2", day(2), 1, "available")]));
    bk.lock.mockResolvedValue({ ok: true, slot_id: "s2", lock_expires_at: new Date(serverNow() + 120_000).toISOString(), server_now: "" });
    const { unmount } = renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    fireEvent.click(await screen.findByRole("button", { name: /^Hold slot \d+ on/ }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Confirm booking" }) as HTMLButtonElement).disabled).toBe(false));
    unmount();
    expect(bk.unlockAll).toHaveBeenCalledTimes(1);
    expect(bk.unlockAll).toHaveBeenCalledWith(expect.objectContaining({ keepalive: true }));
  });

  it("still releases on leave when the hold request is in flight", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s2", day(2), 1, "available")]));
    bk.lock.mockReturnValue(new Promise(() => undefined)); // never answers before the student leaves
    const { unmount } = renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    fireEvent.click(await screen.findByRole("button", { name: /^Hold slot \d+ on/ }));
    expect(bk.lock).toHaveBeenCalledTimes(1);
    unmount();
    expect(bk.unlockAll).toHaveBeenCalledWith(expect.objectContaining({ keepalive: true }));
  });

  it("does not release anything on leave when no hold was asked for", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s2", day(2), 1, "available")]));
    const { unmount } = renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    await screen.findByRole("button", { name: /^Hold slot \d+ on/ });
    unmount();
    expect(bk.unlockAll).not.toHaveBeenCalled();
  });

  it("shows the waitlist place in a callout with Leave waitlist", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType({ state: "full" })] });
    bk.slots.mockResolvedValue(slotsResult([slot("s9", day(2), 1, "booked")]));
    bk.myWaitlists.mockResolvedValue({
      waitlists: [{ waitlist_id: "w1", speech_type_id: TYPE, speech_type: "Persuasive", desired_date: day(2), current_booking_id: null, created_at: "", position: 1 }],
    });
    bk.leaveWaitlist.mockResolvedValue({ ok: true });
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    expect(await screen.findByText(new RegExp(`You are on the waitlist for ${formatSlotDate(day(2))}, number 1`))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: `Leave the waitlist for ${formatSlotDate(day(2))}` }));
    // Leaving gives up the place, so it asks first.
    const ask = await screen.findByRole("dialog");
    expect(bk.leaveWaitlist).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Leave waitlist" }));
    await waitFor(() => expect(bk.leaveWaitlist).toHaveBeenCalledWith(expect.anything(), "w1"));
    expect(await screen.findByText(/^Left the waitlist for/)).toBeTruthy();
  });
});

type DevRT = { channels: () => string[]; emit: (p: unknown, c?: string) => number; setStatus: (s: string) => void };
const rt = () => (window as unknown as { __pfRealtime: DevRT }).__pfRealtime;

// jsdom has no WAAPI: record seat flips instead.
const animateSpy = vi.fn();
beforeEach(() => {
  animateSpy.mockClear();
  (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (this: HTMLElement, ...args: unknown[]) {
    animateSpy(this, ...args);
    return { cancel() {}, finished: Promise.resolve() };
  };
});
afterEach(() => {
  delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
});
const spoken = () => document.querySelector("[data-live-spoken]")?.textContent ?? "";
const liveLine = () => document.querySelector("[data-live-line]")?.textContent ?? "";
const flippedSlots = () => animateSpy.mock.calls.map(([el]) => (el as HTMLElement).getAttribute("data-slot-id")).filter(Boolean);

describe("live seats (realtime broadcast)", () => {
  it("subscribes to the section channel and flips a seat when a classmate holds it, without a reload", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(2), 1, "available"), slot("s2", day(2), 2, "available")]));
    const { unmount } = renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    const seat2 = `Hold slot 2 on ${formatSlotDate(day(2))}`;
    await screen.findByRole("button", { name: seat2 });
    await waitFor(() => expect(rt().channels()).toEqual(["section:sec-4:pers"]));
    expect(await screen.findByText("Live")).toBeTruthy();
    const calls = bk.slots.mock.calls.length;

    // The student is looking at slot 2 when someone else holds it.
    screen.getByRole("button", { name: seat2 }).focus();
    act(() => {
      rt().emit({ slot_id: "s2", status: "locked", date: day(2) });
    });
    expect(screen.queryByRole("button", { name: seat2 })).toBeNull();
    expect(document.querySelector('[data-slot-id="s2"]')?.textContent).toContain("Held");
    // Shown under the seats and spoken, since it is the seat the student was on.
    expect(document.querySelector("[data-live-line]")?.textContent).toMatch(/Someone just took slot 2/);
    expect(spoken()).toMatch(/Someone just took slot 2/);
    // The seat flips over (rotateX) once it shows its new state, with transform and opacity only.
    expect(animateSpy).toHaveBeenCalled();
    for (const [, keyframes] of animateSpy.mock.calls) {
      for (const k of keyframes as Keyframe[]) {
        expect(Object.keys(k).filter((p) => !["transform", "opacity", "offset", "easing"].includes(p))).toEqual([]);
      }
    }
    // No refetch for the event itself (the debounced confirmation comes later).
    expect(bk.slots.mock.calls.length).toBe(calls);

    // Booked by them: the seat reads Taken.
    act(() => {
      rt().emit({ slot_id: "s2", status: "booked", date: day(2) });
    });
    expect(document.querySelector('[data-slot-id="s2"]')?.textContent).toContain("Taken");

    // After a burst, one full refetch confirms the picture.
    await waitFor(() => expect(bk.slots.mock.calls.length).toBeGreaterThan(calls), { timeout: 2500 });

    unmount();
    expect(rt().channels()).toEqual([]);
  });

  it("says live updates are paused when the connection drops (polling takes over)", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(2), 1, "available")]));
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    await screen.findByText("Live");
    act(() => rt().setStatus("paused"));
    expect(screen.getByText("Live updates paused")).toBeTruthy();
  });

  it("ignores events for other channels", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(2), 1, "available")]));
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    const seat = `Hold slot 1 on ${formatSlotDate(day(2))}`;
    await screen.findByRole("button", { name: seat });
    await screen.findByText("Live");
    act(() => {
      rt().emit({ slot_id: "s1", status: "locked", date: day(2) }, "section:other:pers");
    });
    expect(screen.getByRole("button", { name: seat })).toBeTruthy();
  });

  it("shows waitlist counts on full dates in the strip", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue({ ...slotsResult([slot("s1", day(2), 1, "booked"), slot("s2", day(3), 1, "available")]), waitlist_counts: { [day(2)]: 2 } });
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    expect(await screen.findByText("Full, 2 on the waitlist")).toBeTruthy();
    expect(screen.getByText("0 of 1 taken")).toBeTruthy();
  });
});

describe("live seats: missed events and the student's own changes", () => {
  it("refetches the slots every time the channel becomes live (first subscribe and each reconnect)", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(2), 1, "available")]));
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    await screen.findByRole("button", { name: `Hold slot 1 on ${formatSlotDate(day(2))}` });
    await screen.findByText("Live");
    // The first subscribe: the first load is not cancelled or repeated.
    await new Promise((r) => setTimeout(r, 50));
    expect(bk.slots).toHaveBeenCalledTimes(1);
    act(() => rt().setStatus("paused"));
    expect(screen.getByText("Live updates paused")).toBeTruthy();
    // Every reconnect fetches what was missed, exactly once.
    act(() => rt().setStatus("live"));
    await waitFor(() => expect(bk.slots).toHaveBeenCalledTimes(2));
    act(() => rt().setStatus("paused"));
    act(() => rt().setStatus("live"));
    await waitFor(() => expect(bk.slots).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 50));
    expect(bk.slots).toHaveBeenCalledTimes(3);
  });

  it("a classmate's change flips the seat and shows a line that screen readers are not told about", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(2), 1, "available"), slot("s2", day(2), 2, "available")]));
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    await screen.findByRole("button", { name: `Hold slot 1 on ${formatSlotDate(day(2))}` });
    await screen.findByText("Live");
    act(() => {
      rt().emit({ slot_id: "s1", status: "booked", date: day(2) });
    });
    expect(flippedSlots()).toEqual(["s1"]);
    const line = screen.getByText("Slot 1 taken just now");
    expect(line.closest('[aria-live]')).toBeNull();
    expect(line.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(spoken()).toBe("");
    // The last open seat on the date goes: that is spoken.
    act(() => {
      rt().emit({ slot_id: "s2", status: "locked", date: day(2) });
    });
    expect(spoken()).toBe("No open slots left on this date.");
    expect(document.querySelector("[data-live-spoken]")?.getAttribute("aria-live")).toBe("polite");
  });

  it("the student's own hold never shows the 'someone took it' notice or flips the seat", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(2), 1, "available"), slot("s2", day(2), 2, "available")]));
    let answer: (v: unknown) => void = () => undefined;
    bk.lock.mockReturnValue(new Promise((r) => (answer = r)));
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    const seat = await screen.findByRole("button", { name: `Hold slot 2 on ${formatSlotDate(day(2))}` });
    await screen.findByText("Live");
    seat.focus(); // the student is looking at slot 2
    fireEvent.click(seat);
    // The trigger's broadcast for our own hold arrives before lock_slot answers...
    act(() => {
      rt().emit({ slot_id: "s2", status: "locked", date: day(2) });
    });
    // ...and again after it answers.
    await act(async () => {
      answer({ ok: true, slot_id: "s2", lock_expires_at: new Date(serverNow() + 120_000).toISOString(), server_now: "" });
    });
    act(() => {
      rt().emit({ slot_id: "s2", status: "locked", date: day(2) });
    });
    expect(screen.queryByText(/Someone just took/)).toBeNull();
    expect(screen.queryByText(/just now/)).toBeNull();
    expect(flippedSlots()).not.toContain("s2");
    expect(document.querySelector('[data-slot-id="s2"]')?.textContent).toContain("Your hold");
  });

  it("the student's own move updates both seats at once and never reads as someone else's", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType({ state: "booked", my_bookings: [booking] })] });
    bk.slots.mockResolvedValue(
      slotsResult([slot("s1", day(3), 1, "booked", true), slot("s4", day(3), 2, "available"), slot("s5", day(3), 3, "available")], [booking]),
    );
    bk.reschedule.mockResolvedValue({ ok: true, booking: { ...booking, slot_id: "s4", slot_number: 2 } });
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: `/dashboard/book-slot?type=${TYPE}` });
    fireEvent.click(await screen.findByRole("button", { name: "Change slot for your Persuasive speech" }));
    await screen.findByText("Live");
    const target = await screen.findByRole("button", { name: `Move your booking to slot 2 on ${formatSlotDate(day(3))}` });
    // A classmate first takes the seat the student was on (slot 3): that is spoken.
    screen.getByRole("button", { name: `Move your booking to slot 3 on ${formatSlotDate(day(3))}` }).focus();
    act(() => {
      rt().emit({ slot_id: "s5", status: "locked", date: day(3) });
    });
    expect(spoken()).toMatch(/Someone just took slot 3/);
    animateSpy.mockClear();
    target.focus(); // watching the seat we are about to move to
    // Refetches stay in flight from here on, so what shows is the page's own cache update.
    bk.slots.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(target);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Move booking" }));
    await waitFor(() => expect(bk.reschedule).toHaveBeenCalledWith(expect.anything(), "b1", "s4"));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Booking moved" })).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Reschedule is atomic on the server: no hold is ever taken for a move.
    expect(bk.lock).not.toHaveBeenCalled();
    // The seat map folds away after the move; open it again to look at the seats.
    fireEvent.click(screen.getByRole("button", { name: "Change slot for your Persuasive speech" }));
    // The new seat is ours and the old one is open, before any refetch.
    expect(document.querySelector('[data-slot-id="s4"]')?.textContent).toContain("Yours");
    expect(document.querySelector('[data-slot-id="s1"]')?.textContent).toContain("Open");
    // The triggers echo our own move.
    act(() => {
      rt().emit({ slot_id: "s4", status: "booked", date: day(3) });
      rt().emit({ slot_id: "s1", status: "available", date: day(3) });
    });
    expect(screen.queryByText(/Someone just took/)).toBeNull();
    expect(screen.queryByText(/just now|open again/)).toBeNull();
    expect(flippedSlots()).toEqual([]);
    // The earlier line is gone from the screen and from the spoken region.
    expect(liveLine()).toBe("");
    expect(spoken()).toBe("");
  });
});

describe("releasing a hold", () => {
  const expires = () => new Date(serverNow() + 120_000).toISOString();
  /** A tiny server: the slots answer reflects which seat we hold. */
  const server = (held: { id: string | null }) => {
    bk.slots.mockImplementation(async () =>
      slotsResult([
        slot("s1", day(2), 1, "available"),
        held.id === "s2" ? { ...slot("s2", day(2), 2, "locked"), held_by_me: true, lock_expires_at: expires() } : slot("s2", day(2), 2, "available"),
        slot("s3", day(2), 3, "available"),
      ]),
    );
  };
  const seat2 = () => `Hold slot 2 on ${formatSlotDate(day(2))}`;

  it("never comes back while the unlock is in flight and classmates' events arrive", async () => {
    const held = { id: null as string | null };
    server(held);
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.lock.mockImplementation(async () => {
      held.id = "s2";
      return { ok: true, slot_id: "s2", lock_expires_at: expires(), server_now: "" };
    });
    let unlocked: (v: unknown) => void = () => undefined;
    bk.unlock.mockImplementation(() => new Promise((r) => (unlocked = r)));
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    fireEvent.click(await screen.findByRole("button", { name: seat2() }));
    await screen.findByText("Live");
    await waitFor(() => expect((screen.getByRole("button", { name: "Confirm booking" }) as HTMLButtonElement).disabled).toBe(false));
    await waitFor(() => expect(document.querySelector('[data-slot-id="s2"]')?.textContent).toContain("Your hold"));

    fireEvent.click(screen.getByRole("button", { name: "Release hold" }));
    expect(bk.unlock).toHaveBeenCalledWith(expect.anything(), "s2");
    // The seat reads open at once.
    expect(screen.queryByRole("timer")).toBeNull();
    expect(await screen.findByRole("button", { name: seat2() })).toBeTruthy();
    // The server still says we hold s2 (unlock in flight); a classmate's event and a
    // reconnect refetch both land meanwhile.
    act(() => {
      rt().emit({ slot_id: "s1", status: "locked", date: day(2) });
    });
    act(() => rt().setStatus("paused"));
    const calls = bk.slots.mock.calls.length;
    act(() => rt().setStatus("live"));
    await waitFor(() => expect(bk.slots.mock.calls.length).toBeGreaterThan(calls));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirm booking" })).toBeNull();

    // The unlock answers and its echo arrives: still no hold, the seat is open.
    held.id = null;
    await act(async () => unlocked({ ok: true }));
    act(() => {
      rt().emit({ slot_id: "s2", status: "available", date: day(2) });
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.getByRole("button", { name: seat2() })).toBeTruthy();
    expect(liveLine()).not.toMatch(/Slot 2/);

    // Our echo is spent: a classmate taking the seat right after shows and flips.
    act(() => {
      rt().emit({ slot_id: "s2", status: "locked", date: day(2) });
    });
    expect(liveLine()).toBe("Slot 2 held just now");
    expect(flippedSlots()).toContain("s2");
  });

  it("released while the hold request is in flight: gives the seat back as soon as the hold lands", async () => {
    const held = { id: null as string | null };
    server(held);
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    let locked: (v: unknown) => void = () => undefined;
    bk.lock.mockImplementation(
      () =>
        new Promise((r) => {
          locked = (v) => {
            held.id = "s2";
            r(v);
          };
        }),
    );
    bk.unlock.mockImplementation(async () => {
      held.id = null;
      return { ok: true };
    });
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    fireEvent.click(await screen.findByRole("button", { name: seat2() }));
    expect(screen.getByText("Holding…")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Release hold" }));
    expect(bk.unlock).not.toHaveBeenCalled();

    // The server grants the hold after the student let go: it is released at once.
    await act(async () => locked({ ok: true, slot_id: "s2", lock_expires_at: expires(), server_now: "" }));
    await waitFor(() => expect(bk.unlock).toHaveBeenCalledWith(expect.anything(), "s2"));
    await waitFor(() => expect(screen.getByRole("button", { name: seat2() })).toBeTruthy());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.queryByText("Holding…")).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirm booking" })).toBeNull();
  });
});

describe("realtime helpers", () => {
  it("applies an event to the cached slots and clears my flags when they no longer apply", () => {
    const base = slotsResult([{ ...slot("a", day(2), 1, "locked"), held_by_me: true, lock_expires_at: "x" } as never, slot("b", day(2), 2, "available")]);
    const expired = applySlotEvent(base as never, { slot_id: "a", status: "available", date: day(2) });
    expect(expired?.slots[0]).toMatchObject({ status: "available", held_by_me: false, lock_expires_at: null });
    expect(applySlotEvent(base as never, { slot_id: "b", status: "available", date: day(2) })).toBe(base);
    expect(applySlotEvent(base as never, { slot_id: "zz", status: "booked", date: day(2) })).toBeNull();
    expect(isSlotEvent({ slot_id: "a", status: "locked", date: "2026-12-09" })).toBe(true);
    expect(isSlotEvent({ slot_id: "a", status: "deleted", date: "2026-12-09" })).toBe(false);
    expect(slotChannel("sec", "type")).toBe("section:sec:type");
  });

  it("subscribes through Supabase Realtime broadcast and maps the channel status", async () => {
    const handlers: Record<string, (m: { payload: unknown }) => void> = {};
    let statusCb: (s: string) => void = () => undefined;
    const channel = {
      on: vi.fn((_t: string, f: { event: string }, cb: (m: { payload: unknown }) => void) => {
        handlers[f.event] = cb;
        return channel;
      }),
      subscribe: vi.fn((cb: (s: string) => void) => {
        statusCb = cb;
        return channel;
      }),
    };
    const removeChannel = vi.fn();
    const ctor = vi.fn();
    vi.doMock("@supabase/supabase-js", () => ({
      RealtimeClient: class {
        constructor(url: string, opts: unknown) {
          ctor(url, opts);
        }
        channel = vi.fn(() => channel);
        removeChannel = removeChannel;
      },
    }));
    const events: unknown[] = [];
    const statuses: string[] = [];
    const off = await connectSupabase("section:s:t", (e) => events.push(e), (s) => statuses.push(s), { url: "https://x.supabase.co", key: "anon" });
    expect(ctor).toHaveBeenCalledWith("wss://x.supabase.co/realtime/v1", { params: { apikey: "anon" } });
    expect(channel.on).toHaveBeenCalledWith("broadcast", { event: "slot" }, expect.any(Function));
    statusCb("SUBSCRIBED");
    handlers.slot({ payload: { slot_id: "a", status: "booked", date: "2026-12-09" } });
    handlers.slot({ payload: { nope: true } });
    statusCb("CHANNEL_ERROR");
    expect(statuses).toEqual(["live", "paused"]);
    expect(events).toEqual([{ slot_id: "a", status: "booked", date: "2026-12-09" }]);
    off();
    expect(removeChannel).toHaveBeenCalledWith(channel);

    const none: string[] = [];
    await connectSupabase("c", () => undefined, (s) => none.push(s), {});
    expect(none).toEqual(["paused"]);
  });
});
