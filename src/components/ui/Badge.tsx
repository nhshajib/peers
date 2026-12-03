import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The "new" marker only ("2 new", "New"), at most one per row. Everything else
 * is a StatusLabel. 22 px, 4 px radius, neutral.
 */
export function Badge({ children = "New", className }: { children?: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center whitespace-nowrap rounded-sm bg-secondary px-1.5 text-caption font-semibold leading-none text-ink-2",
        className,
      )}
    >
      {children}
    </span>
  );
}
