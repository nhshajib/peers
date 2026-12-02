import { afterEach, describe, expect, it, vi } from "vitest";
import { armBookingCloseTimer, holdSecondsLeft, isHoldExpired } from "../bookingWindowTimer";

describe("bookingWindowTimer", () => {
  afterEach(() => vi.useRealTimers());

  it("does not fire early for a close time 60 days away", () => {
    vi.useFakeTimers();
    let now = 0;
    const clock = () => now;
    const onClose = vi.fn();
    const sixtyDays = 60 * 24 * 60 * 60 * 1000;
    armBookingCloseTimer(sixtyDays, onClose, clock);
    now = 30 * 24 * 60 * 60 * 1000;
    vi.advanceTimersByTime(30 * 24 * 60 * 60 * 1000);
    expect(onClose).not.toHaveBeenCalled();
    now = sixtyDays;
    vi.advanceTimersByTime(30 * 24 * 60 * 60 * 1000);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("fires immediately when already closed, and can be cancelled", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    armBookingCloseTimer(-1, onClose, () => 0);
    expect(onClose).toHaveBeenCalledTimes(1);
    const later = vi.fn();
    const cancel = armBookingCloseTimer(1000, later, () => 0);
    cancel();
    vi.advanceTimersByTime(5000);
    expect(later).not.toHaveBeenCalled();
  });

  it("checks hold expiry against the given server time", () => {
    expect(isHoldExpired("2026-01-01T00:00:10Z", Date.parse("2026-01-01T00:00:05Z"))).toBe(false);
    expect(isHoldExpired("2026-01-01T00:00:10Z", Date.parse("2026-01-01T00:00:10Z"))).toBe(true);
    expect(isHoldExpired(null)).toBe(true);
    expect(holdSecondsLeft("2026-01-01T00:00:10Z", Date.parse("2026-01-01T00:00:05Z"))).toBe(5);
  });
});
