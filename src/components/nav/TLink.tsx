import { forwardRef, type MouseEvent, type ReactNode } from "react";
import { Link, useNavigate, type LinkProps } from "react-router-dom";
import { prefetchRoute, routeKeyForPath } from "@/lib/routes";
import { withViewTransition } from "./transition";

type Props = LinkProps & { prefetchData?: () => void; back?: boolean; children?: ReactNode };

/**
 * A router link that (1) prefetches the target page's code and optional data on
 * hover, focus and touch, and (2) animates the page change with a View Transition.
 * Modifier clicks (new tab) keep normal browser behaviour.
 */
export const TLink = forwardRef<HTMLAnchorElement, Props>(function TLink(
  { to, onClick, onMouseEnter, onFocus, onTouchStart, prefetchData, back, replace, state, ...rest },
  ref,
) {
  const navigate = useNavigate();
  const href = typeof to === "string" ? to : to.pathname ?? "";

  const warm = () => {
    const key = routeKeyForPath(href);
    if (key) prefetchRoute(key);
    prefetchData?.();
  };

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (rest.target && rest.target !== "_self") return;
    e.preventDefault();
    withViewTransition(() => navigate(to, { replace, state }), back ? "back" : "forward");
  };

  return (
    <Link
      ref={ref}
      to={to}
      replace={replace}
      state={state}
      onClick={handleClick}
      onMouseEnter={(e) => { warm(); onMouseEnter?.(e); }}
      onFocus={(e) => { warm(); onFocus?.(e); }}
      onTouchStart={(e) => { warm(); onTouchStart?.(e); }}
      {...rest}
    />
  );
});

/** Programmatic navigation with the same transition. */
export function useTransitionNavigate() {
  const navigate = useNavigate();
  return (to: string, opts?: { replace?: boolean; back?: boolean }) =>
    withViewTransition(() => navigate(to, { replace: opts?.replace }), opts?.back ? "back" : "forward");
}
