/** First focusable element on every page; hidden until focused. Targets `<main id="main" tabIndex={-1}>`. */
export function SkipLink() {
  return (
    <a
      href="#main"
      className="fixed -top-24 left-3 z-[100] rounded bg-foreground px-3.5 py-2.5 font-semibold text-background no-underline focus-visible:top-2 focus-visible:outline-foreground"
    >
      Skip to main content
    </a>
  );
}
