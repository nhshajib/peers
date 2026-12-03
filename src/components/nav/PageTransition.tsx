import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { supportsViewTransitions } from "./transition";

/**
 * Wraps page content. With View Transitions the browser animates it (named "page").
 * Without them, the content fades and rises with the Web Animations API.
 * It never remounts the outlet (blueprint rule 7: forms and tabs keep their state).
 */
export function PageTransition({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const navType = useNavigationType();
  const first = useRef(true);

  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    const el = ref.current;
    if (!el || supportsViewTransitions()) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dy = navType === "POP" ? -8 : 8;
    el.animate(
      [{ opacity: 0, transform: `translate3d(0, ${dy}px, 0)` }, { opacity: 1, transform: "none" }],
      { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
  }, [pathname, navType]);

  return (
    <div ref={ref} className={className} style={{ viewTransitionName: "page" } as React.CSSProperties}>
      {children}
    </div>
  );
}
