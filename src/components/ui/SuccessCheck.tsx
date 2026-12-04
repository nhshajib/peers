import { cn } from "@/lib/utils";

/**
 * The success mark: a filled ring settles in (200 ms), then the check draws in two
 * strokes (120 ms, then 200 ms). Transform and opacity only; reduced motion shows the
 * final frame. Decorative: the words next to it say what happened.
 */
export function SuccessCheck({ size = 56, className }: { size?: number; className?: string }) {
  // Drawn at 56 px and scaled as one piece, so the strokes keep their proportions.
  const scale = size / 56;
  return (
    <span aria-hidden="true" className={cn("relative block flex-none", className)} style={{ width: size, height: size }}>
      <span className="absolute left-0 top-0 block h-14 w-14" style={scale === 1 ? undefined : { transform: `scale(${scale})`, transformOrigin: "0 0" }}>
        <span className="pf-check relative block h-14 w-14 rounded-full bg-success text-success-foreground">
          <span className="pf-check-leg is-a" style={{ left: 17, top: 27, width: 12, transform: "rotate(45deg)" }}>
            <span />
          </span>
          <span className="pf-check-leg is-b" style={{ left: 24, top: 34, width: 20, transform: "rotate(-50deg)" }}>
            <span />
          </span>
        </span>
      </span>
    </span>
  );
}
