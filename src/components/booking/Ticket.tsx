import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A speaking-slot ticket: the event half (speech, date, slot) above a perforated
 * tear line, the stub half (confirmation code and actions) below. Purely visual;
 * the booking page and the landing demo fill it.
 */
export function Ticket({
  eyebrow,
  title,
  meta,
  code,
  codeAction,
  footer,
  className,
  titleSlot,
}: {
  /** Small line above the date, like "Persuasive speech". */
  eyebrow: ReactNode;
  /** The date, large. */
  title?: ReactNode;
  /** Replaces the default title element (the booking page passes a focusable heading). */
  titleSlot?: ReactNode;
  meta: ReactNode;
  code: string;
  codeAction?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("pf-ticket rounded-lg border border-border bg-card shadow-[0_1px_2px_hsl(40_6%_10%/0.06),0_12px_32px_-16px_hsl(40_6%_10%/0.28)]", className)}>
      <div className="px-5 pb-5 pt-4">
        <div className="text-small font-medium text-ink-2">{eyebrow}</div>
        {titleSlot ?? <p className="mt-1 font-display text-[26px] leading-8 tracking-[-0.015em]">{title}</p>}
        <div className="tnum mt-1 text-small text-ink-2">{meta}</div>
      </div>
      <div className="pf-ticket-perf" aria-hidden="true" />
      <div className="flex items-center justify-between gap-3 px-5 pb-4 pt-4">
        <span className="min-w-0">
          <span className="block text-label text-ink-2">Confirmation code</span>
          <span className="mono block text-[24px] font-semibold leading-8">{code}</span>
        </span>
        {codeAction}
      </div>
      {footer ? <div className="border-t border-border px-5 py-3">{footer}</div> : null}
    </div>
  );
}
