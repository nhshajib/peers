import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "@/components/ui/Icon";

export type SpeechMark = "open" | "booked" | "done" | "idle";

/**
 * Speech / status row (DESIGN.md section 4): a state mark, the H3 title, one meta line and
 * exactly one trailing control. Marks: open ring (needs booking), ink check (booked),
 * success check (feedback in), hairline ring (nothing to do yet). Rows sit between hairlines.
 */
export function SpeechRow({
  mark,
  title,
  badge,
  meta,
  control,
  className,
  style,
}: {
  mark: SpeechMark;
  title: ReactNode;
  /** A quiet count next to the title ("2 new"). */
  badge?: ReactNode;
  meta: ReactNode;
  control?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <li style={style} className={cn("grid min-h-[68px] grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-x-4 border-b border-border py-3.5 last:border-b-0", className)}>
      <span
        aria-hidden="true"
        className={cn(
          "grid h-6 w-6 place-items-center self-start rounded-full border-2 mt-0.5",
          mark === "done"
            ? "border-success bg-success text-success-foreground"
            : mark === "booked"
              ? "border-foreground bg-foreground text-background"
              : mark === "open"
                ? "border-foreground"
                : "border-border",
        )}
      >
        {mark === "done" || mark === "booked" ? <Icon name="check" size={14} /> : null}
      </span>
      <div className="min-w-0">
        <h3 className="flex flex-wrap items-baseline gap-x-2 text-h3 [overflow-wrap:anywhere]">
          {title}
          {badge}
        </h3>
        <p className="mt-0.5 text-small text-ink-2 [text-wrap:pretty]">{meta}</p>
      </div>
      {control ? <span className="flex-none">{control}</span> : <span />}
    </li>
  );
}
