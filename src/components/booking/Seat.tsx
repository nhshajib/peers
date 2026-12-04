import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { Icon, type IconName } from "@/components/ui/Icon";

/**
 * One speaking slot drawn as a ticket stub: the slot number above a perforation, the
 * state in words on the stub below it (colour is never the only signal). Used by the
 * booking page (inside a button) and by the landing previews (static).
 *
 * open: free; held: a classmate holds it (it may free up); taken: booked by a classmate;
 * mine: your booking; hold: your hold.
 */
export type SeatState = "open" | "held" | "taken" | "mine" | "hold";

/** The one set of words, shared by the seats and the legend. */
export const seatWord: Record<SeatState, string> = {
  open: "Open",
  held: "Held",
  taken: "Taken",
  mine: "Yours",
  hold: "Your hold",
};

const seatIcon: Partial<Record<SeatState, IconName>> = { held: "clock", hold: "clock", mine: "check" };

const face: Record<SeatState, string> = {
  open: "bg-card text-foreground shadow-[inset_0_0_0_1px_hsl(var(--input))]",
  held: "bg-paper-2 text-ink-2 shadow-[inset_0_0_0_1px_hsl(var(--border))]",
  taken: "bg-paper-2 text-muted-foreground",
  mine: "bg-foreground text-background",
  hold: "bg-primary-soft text-foreground shadow-[inset_0_0_0_2px_hsl(var(--primary))]",
};

export type SeatSize = "lg" | "sm";

export function seatClasses(state: SeatState, { size = "lg", interactive = false }: { size?: SeatSize; interactive?: boolean } = {}) {
  return cn(
    "pf-seat relative flex w-full min-w-0 select-none flex-col justify-start overflow-hidden text-left",
    "transition-[background-color,color,box-shadow] duration-2 ease-out",
    size === "lg" ? "h-[88px] rounded-[8px] lg:h-[96px]" : "h-[60px] rounded-[6px] [--notch:4.5px] [--notch-y:58%]",
    face[state],
    interactive &&
      state === "open" &&
      "cursor-pointer hover:bg-accent hover:shadow-[inset_0_0_0_1.5px_hsl(var(--foreground))] disabled:cursor-not-allowed disabled:hover:bg-card",
  );
}

/** The inside of a seat. `stubRef` lets the booking page tear the stub off on confirm. */
export function SeatFace({
  number,
  state,
  size = "lg",
  stubClassName,
}: {
  number: number;
  state: SeatState;
  size?: SeatSize;
  stubClassName?: string;
}) {
  const icon = seatIcon[state];
  const lg = size === "lg";
  return (
    <>
      {/* Pattern on the top part only, so the word on the stub keeps full contrast. */}
      {state === "taken" || state === "held" ? (
        <span aria-hidden="true" className={cn("absolute inset-x-0 top-0 h-[var(--notch-y)]", state === "taken" ? "pf-hatch" : "pf-dots")} />
      ) : null}
      <span className={cn("relative flex h-[var(--notch-y)] flex-none flex-col justify-center", lg ? "px-3.5" : "px-2.5")}>
        {lg ? <span className={cn("block text-caption", state === "mine" ? "text-background" : "text-ink-2")}>Slot</span> : null}
        <span className={cn("tnum block font-display leading-none", lg ? "text-[30px]" : "text-[19px]")}>{number}</span>
      </span>
      <span aria-hidden="true" className="pf-seat-perf" />
      <span
        className={cn(
          "absolute inset-x-0 bottom-0 flex h-[calc(100%-var(--notch-y))] items-center gap-1 font-medium",
          lg ? "px-3.5 text-caption" : "px-2.5 text-[11px] leading-4",
          state === "hold" ? "text-primary" : state === "mine" ? "text-background" : state === "open" ? "text-ink-2" : "text-muted-foreground",
          stubClassName,
        )}
      >
        {icon ? <Icon name={icon} size={14} /> : null}
        {seatWord[state]}
      </span>
    </>
  );
}

/** Static seat (landing previews, 404). */
export function Seat({
  number,
  state,
  size = "sm",
  className,
  style,
}: {
  number: number;
  state: SeatState;
  size?: SeatSize;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span className={cn(seatClasses(state, { size }), className)} data-seat={state} style={style}>
      <SeatFace number={number} state={state} size={size} />
    </span>
  );
}

/** The legend: a small stub per state with the same word the seats use. */
export function SeatLegend({ states = ["open", "held", "taken", "mine", "hold"], className }: { states?: SeatState[]; className?: string }) {
  return (
    <ul role="list" aria-label="Seat legend" className={cn("flex flex-wrap gap-x-3 gap-y-2 text-caption text-ink-2 sm:gap-x-4 sm:text-small", className)}>
      {states.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5 whitespace-nowrap sm:gap-2">
          <span aria-hidden="true" className={cn("relative block h-3.5 w-5 flex-none overflow-hidden rounded-[3px] sm:h-4 sm:w-6", face[s])}>
            {s === "taken" ? <span className="pf-hatch absolute inset-0" /> : s === "held" ? <span className="pf-dots absolute inset-0" /> : null}
          </span>
          {seatWord[s]}
        </li>
      ))}
    </ul>
  );
}
