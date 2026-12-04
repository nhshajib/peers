import type React from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/** Motion helpers: CSS, WAAPI and IntersectionObserver only (no animation library). */

const query = "(prefers-reduced-motion: reduce)";
const mql = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query) : null);

export function prefersReducedMotion(): boolean {
  return !!mql()?.matches;
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = mql();
      m?.addEventListener?.("change", cb);
      return () => m?.removeEventListener?.("change", cb);
    },
    prefersReducedMotion,
    () => false,
  );
}

/**
 * Counts from 0 (or the last value) up to `target` over `ms`, ease-out. Text-only
 * updates, once per frame. Reduced motion: jumps straight to the target.
 */
export function useCountUp(target: number, ms = 700): number {
  const [value, setValue] = useState(() => (prefersReducedMotion() ? target : 0));
  const from = useRef(value);
  useEffect(() => {
    if (prefersReducedMotion() || from.current === target) {
      from.current = target;
      setValue(target);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const frame = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = Math.round(a + (target - a) * eased);
      setValue(v);
      if (p < 1) raf = requestAnimationFrame(frame);
      else from.current = target;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

/**
 * Scroll reveal: every `[data-reveal]` inside `root` gets `data-shown` when it enters
 * the viewport (once). The page is marked `.js-reveal` so content is never hidden
 * without JS. Reduced motion: everything shows at once (CSS also forces it).
 */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const els = [...root.querySelectorAll<HTMLElement>("[data-reveal]")];
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      els.forEach((el) => el.setAttribute("data-shown", ""));
      return;
    }
    document.documentElement.classList.add("js-reveal");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.setAttribute("data-shown", "");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.12 },
    );
    els.forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      document.documentElement.classList.remove("js-reveal");
    };
  }, []);
  return ref;
}

/** Plays a WAAPI animation unless the student asked for reduced motion. */
export function animate(el: Element | null, keyframes: Keyframe[], ms = 200) {
  if (!el || prefersReducedMotion() || typeof (el as HTMLElement).animate !== "function") return;
  (el as HTMLElement).animate(keyframes, { duration: ms, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
}

/**
 * A seat that changed because of someone else: it flips over on its top edge (rotateX,
 * 240 ms, the one ease-out curve). Reduced motion: a short crossfade instead.
 */
export function flipSeat(el: Element | null) {
  if (!el || typeof (el as HTMLElement).animate !== "function") return;
  if (prefersReducedMotion()) {
    (el as HTMLElement).animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 200, easing: "linear" });
    return;
  }
  (el as HTMLElement).animate(
    [
      { transform: "perspective(520px) rotateX(-80deg)", opacity: 0.5 },
      { transform: "perspective(520px) rotateX(0deg)", opacity: 1 },
    ],
    { duration: 240, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  );
}

/** True once the element has entered the viewport (or at once without IntersectionObserver). */
export function useInView<T extends Element>(ref: React.RefObject<T>, rootMargin = "0px 0px -12% 0px"): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin]);
  return inView;
}

type ScrollFn = (vh: number) => void;
const scrollFns = new Set<ScrollFn>();
let ticking = false;
function onScrollFrame() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const vh = window.innerHeight;
    scrollFns.forEach((f) => f(vh));
  });
}

/**
 * Runs `fn` on scroll and resize, at most once per frame, shared by every caller. `fn`
 * writes transforms directly, so scrolling never re-renders React.
 */
export function useScrollFrame(fn: ScrollFn, enabled = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const f: ScrollFn = (vh) => ref.current(vh);
    if (scrollFns.size === 0) {
      window.addEventListener("scroll", onScrollFrame, { passive: true });
      window.addEventListener("resize", onScrollFrame, { passive: true });
    }
    scrollFns.add(f);
    f(window.innerHeight);
    return () => {
      scrollFns.delete(f);
      if (scrollFns.size === 0) {
        window.removeEventListener("scroll", onScrollFrame);
        window.removeEventListener("resize", onScrollFrame);
      }
    };
  }, [enabled]);
}

/** Depth on scroll is a desktop nicety: wide screen, fine pointer, motion allowed. */
export const parallaxAllowed = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches &&
  !prefersReducedMotion();
