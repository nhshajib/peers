import { flushSync } from "react-dom";

type VTDocument = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Run a navigation inside a View Transition when the browser supports it.
 * Only elements with `view-transition-name: page` animate (bars stay still).
 */
export function withViewTransition(update: () => void, direction: "forward" | "back" = "forward") {
  const doc = document as VTDocument;
  if (!doc.startViewTransition || reduced()) {
    update();
    return;
  }
  document.documentElement.dataset.nav = direction;
  const t = doc.startViewTransition(() => flushSync(update));
  t.finished.finally(() => delete document.documentElement.dataset.nav);
}

export const supportsViewTransitions = () => typeof (document as VTDocument).startViewTransition === "function";
