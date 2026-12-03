// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { clearToasts, toast, ToastProvider } from "../Toast";

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
afterEach(() => {
  cleanup();
  act(() => clearToasts());
  vi.useRealTimers();
});


describe("Toast", () => {
  it("announces in a status region and calls undo once", () => {
    render(<ToastProvider />);
    const undo = vi.fn();
    act(() => {
      toast({ message: "Released Monday’s feedback to 4 presenters.", undo });
    });
    expect(screen.getByRole("status").textContent).toMatch("Released Monday’s feedback to 4 presenters.");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByText(/Released Monday/)).toBeNull();
  });

  it("auto-dismisses after 8 s", () => {
    render(<ToastProvider />);
    act(() => {
      toast({ message: "Saved." });
    });
    act(() => vi.advanceTimersByTime(7900));
    expect(screen.getByText("Saved.")).not.toBeNull();
    act(() => vi.advanceTimersByTime(300));
    expect(screen.queryByText("Saved.")).toBeNull();
  });

  it("pauses while hovered and resumes with the time that was left", () => {
    render(<ToastProvider />);
    act(() => {
      toast({ message: "Released to 2 presenters.", undo: () => {} });
    });
    act(() => vi.advanceTimersByTime(5000));
    fireEvent.mouseEnter(screen.getByText("Released to 2 presenters."));
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByText("Released to 2 presenters.")).not.toBeNull();
    fireEvent.mouseLeave(screen.getByText("Released to 2 presenters."));
    act(() => vi.advanceTimersByTime(2500));
    expect(screen.getByText("Released to 2 presenters.")).not.toBeNull();
    act(() => vi.advanceTimersByTime(800));
    expect(screen.queryByText("Released to 2 presenters.")).toBeNull();
  });

  it("never dismisses while focus is inside it", () => {
    render(<ToastProvider />);
    act(() => {
      toast({ message: "Moved booking to Dec 9.", undo: () => {} });
    });
    act(() => screen.getByRole("button", { name: "Undo" }).focus());
    act(() => vi.advanceTimersByTime(30000));
    expect(screen.getByText("Moved booking to Dec 9.")).not.toBeNull();
  });
});
