// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@/lib/api/http";
import { _resetServerClock, serverNow } from "@/lib/serverClock";
import { _resetStudentSessionForTests } from "@/lib/session/studentSession";
import { clearToasts } from "@/components/ui/Toast";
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
  lock_expires_at: null,
  booked_by_me: mine,
});
const booking = {
  booking_id: "b1",
  confirmation_code: "8NVVK9AR",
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
    expect(screen.getByText("Under 2 minutes left")).toBeTruthy();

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
    expect(holdStage(120)).toBe("warn");
    expect(holdStage(30)).toBe("urgent");
    expect(holdStage(0)).toBe("ended");
    expect(formatClock(222)).toBe("3:42");
    const prev = { stage: "ok" as const, minute: 4 };
    expect(holdAnnouncement(prev, 199, "Wed, Dec 9")).toBe("");
    expect(holdAnnouncement(prev, 180, "Wed, Dec 9")).toBe("3 minutes left on your hold for Wed, Dec 9.");
    expect(holdAnnouncement({ stage: "warn", minute: 1 }, 30, "Wed, Dec 9")).toMatch("30 seconds left");
    expect(holdAnnouncement({ stage: "urgent", minute: 1 }, 0, "Wed, Dec 9")).toMatch("Your hold ended");
  });
});

describe("booking page", () => {
  it("holds the first open slot of a day, then confirms and shows the confirmation code", async () => {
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
    fireEvent.click(await screen.findByRole("button", { name: /^Hold a slot on/ }));
    expect(bk.lock).toHaveBeenCalledWith(expect.anything(), "s2");
    // Full day offers the waitlist instead.
    expect(screen.getByRole("button", { name: /^Join the waitlist for/ })).toBeTruthy();
    const confirm = await screen.findByRole("button", { name: "Confirm booking" });
    await waitFor(() => expect((confirm as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(confirm);
    expect(await screen.findByRole("heading", { name: "Booking confirmed" })).toBeTruthy();
    expect(screen.getByText("8NVVK9AR")).toBeTruthy();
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
    expect(screen.queryByRole("button", { name: /^Hold a slot on/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Move to another date" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Move your booking to/ }));
    await waitFor(() => expect(bk.reschedule).toHaveBeenCalledWith(expect.anything(), "b1", "s4"));
    expect(bk.lock).not.toHaveBeenCalled();
    expect(await screen.findByText(/^Moved your Persuasive speech to/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  });

  it("explains slot_taken on reschedule and refreshes the dates", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType({ state: "booked", my_bookings: [booking] })] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(3), 1, "booked", true), slot("s4", day(4), 1, "available")], [booking]));
    bk.reschedule.mockRejectedValue(new ApiError(409, "slot_taken", ""));
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: `/dashboard/book-slot?type=${TYPE}` });
    fireEvent.click(await screen.findByRole("button", { name: "Move to another date" }));
    const calls = bk.slots.mock.calls.length;
    fireEvent.click(await screen.findByRole("button", { name: /^Move your booking to/ }));
    expect(await screen.findByText(/Someone else just took that slot/)).toBeTruthy();
    await waitFor(() => expect(bk.slots.mock.calls.length).toBeGreaterThan(calls));
    expect(bk.lock).not.toHaveBeenCalled();
  });

  it("cancels only after the dialog is confirmed", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType({ state: "booked", my_bookings: [booking] })] });
    bk.slots.mockResolvedValue(slotsResult([slot("s1", day(3), 1, "booked", true)], [booking]));
    bk.cancel.mockResolvedValue({ ok: true });
    renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: `/dashboard/book-slot?type=${TYPE}` });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel booking" }));
    expect(bk.cancel).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch("Cancel your Persuasive speech booking?");
    fireEvent.click(screen.getAllByRole("button", { name: "Cancel booking" }).at(-1)!);
    await waitFor(() => expect(bk.cancel).toHaveBeenCalledWith(expect.anything(), "b1"));
    expect(await screen.findByText(/^Cancelled your Persuasive speech booking/)).toBeTruthy();
  });

  it("releases holds when the student leaves the page", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType()] });
    bk.slots.mockResolvedValue(slotsResult([slot("s2", day(2), 1, "available")]));
    bk.lock.mockResolvedValue({ ok: true, slot_id: "s2", lock_expires_at: new Date(serverNow() + 120_000).toISOString(), server_now: "" });
    const { unmount } = renderPage(<BookSlotPage />, { path: "/dashboard/book-slot", route: "/dashboard/book-slot" });
    fireEvent.click(await screen.findByRole("button", { name: /^Hold a slot on/ }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Confirm booking" }) as HTMLButtonElement).disabled).toBe(false));
    unmount();
    expect(bk.unlockAll).toHaveBeenCalledTimes(1);
  });
});
