import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A speaking-slot ticket: the event half (speech, date, slot) above a perforated tear
 * line, then an optional stub (actions or a note). Purely visual; the booking pages and
 * the success sheet fill it. A booking is described by speech, full date and slot number.
 */
export function Ticket({
  eyebrow,
  title,
  meta,
  stub,
  footer,
  className,
  titleSlot,
}: {
  /** Small line above the date, like "Persuasive speech". */
  eyebrow: ReactNode;
  /** The date, large. */
  title?: ReactNode;
  /** Replaces the default title element (a page passes a focusable heading). */
  titleSlot?: ReactNode;
  meta: ReactNode;
  /** Below the tear line. */
  stub?: ReactNode;
  /** Below the stub, behind a hairline (an error line, a note). */
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("pf-ticket rounded-lg border border-border bg-card", className)}>
      <div className="px-5 pb-4 pt-4">
        <div className="text-small font-medium text-ink-2">{eyebrow}</div>
        {titleSlot ?? <p className="mt-1 font-display text-[24px] leading-8 tracking-[-0.015em] [text-wrap:balance]">{title}</p>}
        <div className="tnum mt-1 text-small text-ink-2">{meta}</div>
      </div>
      {stub ? (
        <>
          <div className="pf-ticket-perf" aria-hidden="true" />
          <div className="px-5 py-3">{stub}</div>
        </>
      ) : null}
      {footer ? <div className="border-t border-border px-5 py-3">{footer}</div> : null}
    </div>
  );
}
