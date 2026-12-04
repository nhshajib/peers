import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/** Motion helpers: CSS and WAAPI only (no animation library). */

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
