import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "@/components/ui/Icon";

/**
 * One speaking slot drawn as a seat in the running order. Used by the booking page
 * (as a button) and by the landing demo (as a plain box). State is always said in
 * words under the number; colour is never the only signal.
 */
export type SeatState = "open" | "held" | "taken" | "mine" | "hold";

export const seatWord: Record<SeatState, string> = {
  open: "Open",
  held: "Held",
  taken: "Taken",
  mine: "Yours",
  hold: "Your hold",
};

export function seatClasses(state: SeatState, interactive = false) {
  return cn(
    "relative flex h-[68px] w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border text-center",
    "transition-[background-color,border-color,color,transform] duration-1 ease-out",
    state === "open" && "border-input bg-card text-foreground",
    state === "open" && interactive && "hover:border-foreground hover:bg-accent active:scale-[0.97]",
    state === "held" && "pf-hatch border-border bg-paper-2 text-muted-foreground",
    state === "taken" && "border-transparent bg-muted text-muted-foreground",
    state === "mine" && "border-foreground bg-foreground text-background",
    state === "hold" && "border-2 border-primary bg-primary-soft text-foreground",
  );
}

export function SeatFace({ number, state, extra }: { number: number; state: SeatState; extra?: ReactNode }) {
  return (
    <>
      <span className={cn("tnum text-[20px] font-semibold leading-6", state === "taken" && "line-through decoration-1")}>{number}</span>
      <span
        className={cn(
          "inline-flex items-center gap-1 text-caption font-medium",
          state === "hold" ? "text-primary" : state === "mine" ? "text-background" : "text-muted-foreground",
          state === "open" && "text-ink-2",
        )}
      >
        {state === "mine" ? <Icon name="check" size={14} /> : null}
        {seatWord[state]}
      </span>
      {extra}
    </>
  );
}

/** Static seat (landing demo, legend). */
export function Seat({ number, state, flip, className }: { number: number; state: SeatState; flip?: boolean; className?: string }) {
  return (
    <div className={cn(seatClasses(state), flip && "pf-seat-flip", className)}>
      <SeatFace number={number} state={state} />
    </div>
  );
}

/** The legend under a seat map: a small swatch per state with its word. */
export function SeatLegend({ states = ["open", "held", "taken", "mine", "hold"], className }: { states?: SeatState[]; className?: string }) {
  return (
    <ul role="list" aria-label="Seat legend" className={cn("flex flex-wrap gap-x-4 gap-y-2 text-small text-ink-2", className)}>
      {states.map((s) => (
        <li key={s} className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "h-4 w-4 rounded-sm border",
              s === "open" && "border-input bg-card",
              s === "held" && "pf-hatch border-border bg-paper-2",
              s === "taken" && "border-transparent bg-muted",
              s === "mine" && "border-foreground bg-foreground",
              s === "hold" && "border-2 border-primary bg-primary-soft",
            )}
          />
          {s === "held" ? "Held by someone" : s === "taken" ? "Booked" : seatWord[s]}
        </li>
      ))}
    </ul>
  );
}

/** The "front of the room" line above a seat map: the podium the order runs from. */
export function Podium({ label = "Podium" }: { label?: string }) {
  return (
    <div aria-hidden="true" className="mb-4 flex flex-col items-center gap-1.5">
      <svg viewBox="0 0 300 14" preserveAspectRatio="none" className="h-3 w-4/5 text-input">
        <path d="M2 12 Q150 -4 298 12" stroke="currentColor" strokeWidth="1.5" fill="none" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="text-caption font-medium text-muted-foreground">{label}</span>
    </div>
  );
}
