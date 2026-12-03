import { useLayoutEffect, type RefObject } from "react";

/**
 * While a bottom-sticky bar is on screen (rating submit bar, hold card), keep focused
 * and scrolled-to controls above it: `scroll-padding-bottom` on the root equals the
 * bar's height plus its bottom offset (the tab bar), updated when the bar resizes.
 */
export function useStickyScrollPadding(ref: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const update = () => {
      const bottom = parseFloat(getComputedStyle(el).bottom) || 0;
      root.style.scrollPaddingBottom = `${Math.ceil(el.offsetHeight + bottom + 12)}px`;
    };
    update();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
      root.style.scrollPaddingBottom = "";
    };
  }, [ref]);
}
