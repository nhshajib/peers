import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  title?: ReactNode;
  /** Say why it is empty and what to do, in the screen's voice. */
  children: ReactNode;
  action?: ReactNode;
  /** `section` opens with a 1 px ink rule (feedback.html); `row` sits inside a table frame. */
  variant?: "section" | "row";
  headingLevel?: 2 | 3;
  className?: string;
};

export function EmptyState({ title, children, action, variant = "section", headingLevel = 2, className }: EmptyStateProps) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <div
      className={cn(
        variant === "section" ? "border-t border-foreground py-4" : "px-4 py-6",
        className,
      )}
    >
      {title ? <H className={headingLevel === 2 ? "text-h2" : "text-h3"}>{title}</H> : null}
      <p className={cn("text-small text-ink-2", title && "mt-1")}>{children}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}
