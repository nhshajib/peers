import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Page header (DESIGN.md section 4): optional step label, the serif title, a one-line
 * `ink-2` lede and at most one action (right on desktop, below on phone).
 */
export function PageHeader({
  step,
  title,
  lede,
  action,
  className,
}: {
  step?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6", className)}>
      <div className="min-w-0">
        {step ? <p className="mb-1 text-label text-ink-2">{step}</p> : null}
        <h1 className="text-h1 lg:text-title">{title}</h1>
        {lede ? <p className="mt-1 max-w-[65ch] text-[15px] leading-[22px] text-ink-2">{lede}</p> : null}
      </div>
      {action ? <div className="flex-none">{action}</div> : null}
    </header>
  );
}
