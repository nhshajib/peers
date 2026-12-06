// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IdleTimeout } from "../instructor/IdleTimeout";

describe("instructor idle sign-out", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("warns after the idle period, then signs out", () => {
    const out = vi.fn();
    render(<IdleTimeout onTimeout={out} idleMs={10_000} warningS={5} />);
    act(() => void vi.advanceTimersByTime(9_000));
    expect(screen.queryByText("Still there?")).toBeNull();
    act(() => void vi.advanceTimersByTime(2_000));
    expect(screen.getByText("Still there?")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(5_000));
    expect(out).toHaveBeenCalledTimes(1);
  });

  it("stays signed in when the instructor answers the warning", () => {
    const out = vi.fn();
    render(<IdleTimeout onTimeout={out} idleMs={10_000} warningS={5} />);
    act(() => void vi.advanceTimersByTime(11_000));
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    act(() => void vi.advanceTimersByTime(6_000));
    expect(out).not.toHaveBeenCalled();
    expect(screen.queryByText("Still there?")).toBeNull();
  });
});
