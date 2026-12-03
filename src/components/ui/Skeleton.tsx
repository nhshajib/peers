import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A static paper-2 block at the final size of what it stands in for. No shimmer. */
export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden="true" className={cn("block rounded-sm bg-paper-2", className)} style={style} />;
}

type LoadingRegionProps = {
  loading: boolean;
  /** Spoken while loading: "Loading students". */
  label: string;
  /** Placeholder at the final layout size, so nothing jumps when data arrives. */
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
};

/**
 * Keeps the layout while data loads: `aria-busy` on the region, a hidden status,
 * then the content fades in over 160 ms in place.
 */
export function LoadingRegion({ loading, label, skeleton, children, className }: LoadingRegionProps) {
  return (
    <div aria-busy={loading || undefined} className={className}>
      {loading ? (
        <>
          <span role="status" className="sr-only">
            {label}
          </span>
          {skeleton}
        </>
      ) : (
        <div className="fade-in">{children}</div>
      )}
    </div>
  );
}

/** Rows of skeleton blocks at a list's final row height. */
export function SkeletonRows({ rows = 3, rowHeight = 56 }: { rows?: number; rowHeight?: number }) {
  return (
    <ul role="list" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex items-center gap-3 border-b border-border" style={{ height: rowHeight }}>
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="ml-auto h-4 w-16" />
        </li>
      ))}
    </ul>
  );
}
