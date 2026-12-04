// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { stubMatchMedia } from "./harness";
import { HeroDemo } from "../landing/HeroDemo";

// A controllable IntersectionObserver: the test says when the hero is on screen.
let report: (visible: boolean) => void = () => undefined;
class FakeIO {
  constructor(private cb: IntersectionObserverCallback) {}
  observe() {
    report = (v) => this.cb([{ isIntersecting: v } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    report(false); // the page opened scrolled past the hero (restored scroll)
  }
  disconnect() {}
  unobserve() {}
  takeRecords() {
    return [];
  }
}

beforeEach(() => {
  stubMatchMedia();
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", FakeIO);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("hero demo", () => {
  it("starts the first time it comes on screen, not on a timer while it is off screen", () => {
    render(<HeroDemo />);
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByText("Demo paused")).toBeTruthy();
    act(() => report(true));
    act(() => vi.advanceTimersByTime(700));
    expect(screen.getByText("Playing a short demo")).toBeTruthy();
    // Off screen again: it pauses; back on screen: it resumes.
    act(() => report(false));
    expect(screen.getByText("Demo paused")).toBeTruthy();
    act(() => report(true));
    expect(screen.getByText("Playing a short demo")).toBeTruthy();
  });
});
