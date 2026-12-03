import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";

export type FilterTab = {
  key: string;
  label: ReactNode;
  count?: number;
  /** When set, the tab is a link (filters that belong in the URL). */
  to?: string;
};

type FilterTabsProps = {
  label: string;
  items: ReadonlyArray<FilterTab>;
  current: string;
  /** Used for tabs without `to`. */
  onSelect?: (key: string) => void;
  className?: string;
};

const tabClass = (on: boolean) =>
  cn(
    "inline-flex h-9 items-center gap-2 whitespace-nowrap rounded px-3 text-small font-medium no-underline",
    "transition-[background-color,color] duration-1 ease-out",
    on
      ? "bg-card font-semibold text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]"
      : "text-ink-2 hover:bg-accent hover:text-foreground",
  );

function Count({ n }: { n?: number }) {
  if (n === undefined) return null;
  return <span className="tnum font-medium text-muted-foreground">{n}</span>;
}

/** Desktop filter tabs with counts (roster.html). */
export function FilterTabs({ label, items, current, onSelect, className }: FilterTabsProps) {
  return (
    <nav aria-label={label} className={cn("flex flex-wrap gap-1", className)}>
      {items.map((t) => {
        const on = t.key === current;
        return t.to ? (
          <TLink key={t.key} to={t.to} replace aria-current={on ? "page" : undefined} className={tabClass(on)}>
            {t.label}
            <Count n={t.count} />
          </TLink>
        ) : (
          <button
            key={t.key}
            type="button"
            aria-pressed={on}
            onClick={() => onSelect?.(t.key)}
            className={tabClass(on)}
          >
            {t.label}
            <Count n={t.count} />
          </button>
        );
      })}
    </nav>
  );
}
