import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const SEGMENTS = 10;
const GAP_DEG = 5;

function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const rad = (d: number) => ((d - 90) * Math.PI) / 180;
  const p = (d: number) => `${(cx + r * Math.cos(rad(d))).toFixed(2)} ${(cy + r * Math.sin(rad(d))).toFixed(2)}`;
  return `M ${p(a0)} A ${r} ${r} 0 0 1 ${p(a1)}`;
}

/**
 * The ten participation days as a ring of ten segments (a tally, not a percentage).
 * Counted days are ink, today's open day is the red pencil, the rest are hairlines.
 * Segments fade in one after another (opacity only); the centre holds the figure.
 */
export function DaysRing({
  score,
  todayIndex = -1,
  size,
  stroke = 12,
  animate = true,
  children,
  className,
}: {
  score: number;
  /** Segment to mark as today (not yet counted); -1 for none. */
  todayIndex?: number;
  /** Pixel size; leave it out to size the ring with `className` (one ring, responsive). */
  size?: number;
  stroke?: number;
  animate?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const c = 60;
  const r = 60 - stroke / 2 - 1;
  const step = 360 / SEGMENTS;
  return (
    <div className={cn("relative grid flex-none place-items-center", className)} style={size ? { width: size, height: size } : undefined}>
      <svg viewBox="0 0 120 120" width={size ?? "100%"} height={size ?? "100%"} aria-hidden="true" focusable="false" className="absolute inset-0">
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const on = i < score;
          const today = i === todayIndex && !on;
          return (
            <path
              key={i}
              d={arc(c, c, r, i * step + GAP_DEG / 2, (i + 1) * step - GAP_DEG / 2)}
              fill="none"
              strokeWidth={stroke}
              strokeLinecap="butt"
              className={cn(on && animate && "pf-seg")}
              style={{
                stroke: on ? "hsl(var(--foreground))" : today ? "hsl(var(--primary))" : "hsl(var(--border))",
                animationDelay: on && animate ? `${120 + i * 70}ms` : undefined,
              }}
            />
          );
        })}
      </svg>
      <div className="relative text-center">{children}</div>
    </div>
  );
}
