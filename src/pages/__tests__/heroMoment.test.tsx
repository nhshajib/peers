// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { stubMatchMedia } from "./harness";
import { HeroMoment } from "../home/HeroMoment";

/** The ticket feeds (wide and strip): their translate. */
const feeds = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>("[style*='translate3d']")].map((el) => el.style.transform);
const out = "translate3d(0, 0%, 0)";
/** Each step schedules the next after it renders, so time moves in small acts. */
const play = (ms: number) => {
  for (let t = 0; t < ms; t += 20) act(() => vi.advanceTimersByTime(20));
};

beforeEach(() => {
  stubMatchMedia();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("home hero moment", () => {
  it("plays once in under 5 s: the rating fills, the day counts, then the ticket feeds out and stays", () => {
    const { container } = render(<HeroMoment />);
    expect(container.textContent).toContain("Submit rating");
    expect(feeds(container)).toHaveLength(2);
    expect(feeds(container).every((t) => t.includes("-100%"))).toBe(true);
    play(3500);
    expect(container.textContent).toContain("Today counts");
    expect(container.textContent).not.toContain("Submit rating");
    expect(feeds(container).every((t) => t === out)).toBe(true);
    play(5000);
    expect(feeds(container).every((t) => t === out)).toBe(true);
  });

  it("shows the finished frame at once with reduced motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("reduce"),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }));
    const { container } = render(<HeroMoment />);
    expect(container.textContent).toContain("Today counts");
    expect(feeds(container).every((t) => t === out)).toBe(true);
  });

  it("is a picture for screen readers, with one sentence that says what it shows", () => {
    const { container } = render(<HeroMoment />);
    expect(container.querySelector("[aria-hidden='true']")).toBeTruthy();
    expect(container.querySelector(".sr-only")?.textContent).toMatch(/rates a classmate’s speech/);
  });
});
