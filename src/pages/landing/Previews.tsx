import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { flipSeat, prefersReducedMotion, useCountUp } from "@/lib/motion";
import { DaysRing } from "@/components/progress/DaysRing";
import { Seat, type SeatState } from "@/components/booking/Seat";
import { Icon } from "@/components/ui/Icon";

/**
 * Product previews for the landing page, drawn with the app's own tokens and parts
 * (the real seat stubs, the day ring). They are pictures: aria-hidden, nothing
 * focusable, each paired with a sentence in the page that says what it shows.
 */

export const WORDS = ["Needs work", "Developing", "Solid", "Strong", "Excellent"];
export const CRITERIA = ["Preparation", "Nonverbals", "Clarity", "Interest", "Dynamism"];
const PICKS = [4, 3, 5, 4, 4];

const surface = "pf-surface rounded-[12px] border border-border bg-card text-card-foreground shadow-overlay";

/* ---------- Seats ---------- */

/**
 * A row of seat stubs in speaking order. A seat that a classmate changes flips over
 * (rotateX, 240 ms); `yours` marks the one the demo student acts on, which lifts instead.
 */
export function SeatGrid({ seats, yours = -1, tearing = false }: { seats: SeatState[]; yours?: number; tearing?: boolean }) {
  const refs = useRef<(HTMLSpanElement | null)[]>([]);
  const prev = useRef(seats);
  useEffect(() => {
    seats.forEach((s, i) => {
      if (prev.current[i] !== s && i !== yours) flipSeat(refs.current[i]);
    });
    prev.current = seats;
  }, [seats, yours]);
  return (
    <div className="grid grid-cols-4 gap-2">
      {seats.map((s, i) => (
        <span key={i} className="pf-seat-wrap block" data-lift={i === yours && (s === "hold" || tearing) ? "" : undefined}>
          <span ref={(el) => (refs.current[i] = el)} className="relative block">
            <Seat number={i + 1} state={s} />
            {i === yours && tearing ? (
              <span className="pf-tear absolute inset-x-0 bottom-0 flex h-[42%] items-center gap-1 rounded-b-[6px] bg-primary-soft px-2.5 text-[11px] font-medium leading-4 text-primary">
                Your hold
              </span>
            ) : null}
          </span>
        </span>
      ))}
    </div>
  );
}

const DATES = [
  { d: "Mon, Dec 7", cap: 8, taken: 8, note: "Full, 2 waiting" },
  { d: "Wed, Dec 9", cap: 8, taken: 0, note: "" },
  { d: "Fri, Dec 11", cap: 8, taken: 3, note: "3 of 8 taken" },
];

/** The booking screen in small: date tiles with capacity bars, the lectern, the seats. */
export function SeatMapCard({
  seats,
  yours = -1,
  tearing = false,
  notice,
  footer,
  live = true,
  className,
}: {
  seats: SeatState[];
  yours?: number;
  tearing?: boolean;
  notice?: string | null;
  footer?: React.ReactNode;
  live?: boolean;
  className?: string;
}) {
  const taken = seats.filter((s) => s !== "open").length;
  return (
    <div aria-hidden="true" className={cn(surface, "p-4 sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold leading-5">Persuasive speech</p>
          <p className="text-small text-ink-2">Pick a date, then a slot</p>
        </div>
        <span className="flex items-center gap-1.5 text-caption font-semibold text-foreground">
          <span className={cn("h-2 w-2 rounded-full bg-success", live && "pf-live-dot")} />
          Live
        </span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {DATES.map((d, i) => {
          const on = i === 1;
          const t = on ? taken : d.taken;
          return (
            <span
              key={d.d}
              className={cn(
                "flex min-w-0 flex-col rounded-[6px] border px-2 pb-1.5 pt-1",
                on ? "border-foreground shadow-[inset_0_0_0_1px_hsl(var(--foreground))]" : "border-border",
              )}
            >
              <span className="truncate text-caption font-semibold">{d.d}</span>
              <span className="mt-1 flex h-1 gap-px">
                {Array.from({ length: d.cap }, (_, k) => (
                  <span
                    key={k}
                    className={cn(
                      "min-w-0 flex-1 rounded-[1px] transition-[background-color] duration-2 ease-out",
                      on && k === yours && (seats[k] === "mine" || seats[k] === "hold")
                        ? "bg-primary"
                        : (on ? seats[k] !== "open" : k < t)
                          ? "bg-foreground"
                          : "bg-border",
                    )}
                  />
                ))}
              </span>
              <span className="tnum mt-1 truncate text-[11px] leading-4 text-ink-2">{on ? `${t} of 8 taken` : d.note}</span>
            </span>
          );
        })}
      </div>
      <div className="mt-3 flex h-9 items-center justify-between rounded-[6px] bg-foreground px-3 text-background">
        <span className="font-display text-[15px] leading-5">Lectern · Wed, Dec 9</span>
        <span className="tnum text-caption text-background/80">{8 - taken} of 8 open</span>
      </div>
      <div className="mt-3">
        <SeatGrid seats={seats} yours={yours} tearing={tearing} />
      </div>
      <p className="mt-2 h-5 text-caption text-ink-2">
        {notice ? (
          <span key={notice} className="pf-note-in inline-block">
            {notice}
          </span>
        ) : null}
      </p>
      {footer !== undefined ? <div className="mt-1 h-[58px] border-t border-border pt-3">{footer}</div> : null}
    </div>
  );
}

/* ---------- Rating card ---------- */

/** One presenter's rating, `filled` criteria answered; `done` shows the submitted state. */
export function RatingCard({
  filled,
  done,
  name = "Daniel Reyes",
  order = "2 of 4",
  pressed = false,
  className,
}: {
  filled: number;
  done: boolean;
  name?: string;
  order?: string;
  pressed?: boolean;
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={cn(surface, "p-4", className)}>
      <p className="text-caption text-ink-2">Presenter {order}</p>
      <p className="text-[19px] font-semibold leading-6">{name}</p>
      <div className="mt-2.5 flex flex-col gap-1.5">
        {CRITERIA.map((c, i) => {
          const v = i < filled ? PICKS[i] : 0;
          return (
            <div key={c} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
              <span className="min-w-0">
                <span className="block truncate text-small font-medium leading-5">{c}</span>
                <span className="block h-4 whitespace-nowrap text-[11px] leading-4 text-ink-2">{v ? `${v} ${WORDS[v - 1]}` : ""}</span>
              </span>
              <span className="flex gap-1">
                {[1, 2, 3, 4, 5].map((k) => (
                  <span
                    key={k}
                    className={cn(
                      "tnum grid h-6 w-6 place-items-center rounded-[4px] border text-[11px] font-semibold transition-[background-color,color,border-color] duration-2 ease-out",
                      k === v ? "border-foreground bg-foreground text-background" : "border-input text-ink-2",
                    )}
                  >
                    {k}
                  </span>
                ))}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-2.5 flex h-9 items-center">
        {done ? (
          <span className="pf-note-in flex items-center gap-1.5 text-small font-semibold text-success">
            <Icon name="check-circle" size={16} />
            Rating submitted, today counts
          </span>
        ) : (
          <span
            className={cn(
              "flex h-9 w-full items-center justify-center rounded-[6px] bg-primary-fill text-small font-semibold text-primary-fill-foreground transition-transform duration-1 ease-out",
              pressed && "scale-[0.97]",
            )}
          >
            Submit rating
          </span>
        )}
      </div>
    </div>
  );
}

/** Chapter version: fills once when `play` turns on (reduced motion: already filled). */
export function RatingPreview({ play, className }: { play: boolean; className?: string }) {
  const [filled, setFilled] = useState(() => (prefersReducedMotion() ? 6 : 0));
  useEffect(() => {
    if (!play || prefersReducedMotion()) return;
    const ts = [0, 1, 2, 3, 4, 5].map((i) => window.setTimeout(() => setFilled(i + 1), 400 + i * 260));
    return () => ts.forEach(clearTimeout);
  }, [play]);
  return <RatingCard filled={Math.min(filled, 5)} done={filled > 5} name="Priya Natarajan" order="1 of 4" className={className} />;
}

/* ---------- Ticket ---------- */

export function TicketStub({ show = true, className }: { show?: boolean; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pf-surface pf-seat w-[228px] rounded-[10px] bg-card text-card-foreground shadow-overlay [--notch-y:64%] [--notch:8px] transition-[opacity,transform] duration-3 ease-out",
        show ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0",
        className,
      )}
    >
      <div className="px-4 pb-3 pt-3.5">
        <p className="text-caption text-ink-2">Persuasive speech</p>
        <p className="font-display text-[22px] leading-7">Wed, Dec 9</p>
        <p className="tnum text-small text-ink-2">Slot 3 of 8, Section 004</p>
      </div>
      <div className="mx-3 border-t border-dashed border-input" />
      <div className="flex items-center justify-between px-4 pb-3 pt-2.5">
        <span className="text-caption text-ink-2">Code</span>
        <span className="mono text-small font-semibold">8NVVK9AR</span>
      </div>
    </div>
  );
}

/* ---------- Grade (day ring) ---------- */

export function GradePreview({ play, className }: { play: boolean; className?: string }) {
  const n = useCountUp(play ? 7 : 0, 900);
  return (
    <div aria-hidden="true" className={cn(surface, "p-5 sm:p-6", className)}>
      <div className="flex items-center gap-5 sm:gap-7">
        <DaysRing score={play ? 7 : 0} todayIndex={7} animate={play} stroke={10} className="h-[112px] w-[112px] sm:h-[168px] sm:w-[168px]">
          <span className="block text-center">
            <span className="tnum block font-display text-[34px] leading-none sm:text-[52px]">{n}</span>
            <span className="mt-1 block text-caption text-ink-2">of 10</span>
          </span>
        </DaysRing>
        <div className="min-w-0">
          <p className="font-display text-[21px] leading-7 sm:text-[26px] sm:leading-8">7 of 10 days. 3 to go.</p>
          <p className="mt-1.5 text-small text-ink-2">Rate one presenter on a class day and the day counts.</p>
        </div>
      </div>
      <p className="mt-5 flex items-start gap-2 border-t border-border pt-3.5 text-small">
        <Icon name="check-circle" size={16} className="mt-0.5 text-success" />
        Today is counted. You rated 4 of 4 presenters.
      </p>
    </div>
  );
}

/* ---------- Feedback ---------- */

const AVG = [4.4, 3.8, 4.6, 4.1, 3.6];

export function FeedbackPreview({ play, className }: { play: boolean; className?: string }) {
  return (
    <div aria-hidden="true" className={cn(surface, "p-5 sm:p-6", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[17px] font-semibold">Informative speech</p>
        <span className="text-caption text-ink-2">Released Dec 1</span>
      </div>
      <p className="text-small text-ink-2">12 classmates rated it</p>
      <div className="mt-4 flex flex-col gap-3">
        {CRITERIA.map((c, i) => (
          <div key={c} className="grid grid-cols-[92px_minmax(0,1fr)_76px] items-center gap-3 text-small">
            <span className="truncate">{c}</span>
            <span className="h-1.5 overflow-hidden rounded-[2px] bg-border">
              <span
                className="block h-full origin-left bg-foreground transition-transform ease-out"
                style={{ transform: `scaleX(${play ? AVG[i] / 5 : 0})`, transitionDuration: "600ms", transitionDelay: `${i * 70}ms` }}
              />
            </span>
            <span className="tnum whitespace-nowrap text-right font-medium">
              {AVG[i].toFixed(1)} <span className="text-ink-2">{WORDS[Math.round(AVG[i]) - 1]}</span>
            </span>
          </div>
        ))}
      </div>
      <figure className="mt-5 border-t border-border pt-3.5">
        <blockquote className="text-small">“Clear structure. The opening story made the topic land.”</blockquote>
        <figcaption className="mt-1 text-caption text-ink-2">A classmate, approved by your instructor</figcaption>
      </figure>
    </div>
  );
}

/* ---------- Book chapter: the settled seat map plus the ticket ---------- */

const BOOKED: SeatState[] = ["taken", "taken", "mine", "held", "open", "taken", "taken", "open"];
const START: SeatState[] = ["taken", "taken", "open", "held", "open", "open", "taken", "open"];

export function BookPreview({ play, className }: { play: boolean; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("relative", className)}>
      <SeatMapCard seats={play ? BOOKED : START} yours={2} live={false} notice={play ? "Slot 6 taken just now" : null} />
      <TicketStub show={play} className="relative -mt-8 ml-auto mr-4 sm:-mr-6" />
    </div>
  );
}

/* ---------- Instructor: class day ---------- */

const ROWS = [
  { name: "Priya Natarajan", n: 22, held: 0, on: true },
  { name: "Daniel Reyes", n: 21, held: 2, on: true },
  { name: "Jonah Whitfield", n: 19, held: 0, on: false },
  { name: "Sofia Marchetti", n: 17, held: 1, on: false },
];

export function ClassDayPreview({ play, className }: { play: boolean; className?: string }) {
  const rated = useCountUp(play ? 17 : 0, 900);
  const booked = useCountUp(play ? 21 : 0, 900);
  return (
    <div aria-hidden="true" className={cn(surface, "overflow-hidden", className)}>
      <div className="flex items-center gap-2 border-b border-border bg-paper-2 px-4 py-2.5">
        <span className="text-caption font-medium text-ink-2">Class day, Section 004</span>
      </div>
      <div className="p-4 sm:p-5">
        <div className="grid grid-cols-3 divide-x divide-border rounded-[6px] border border-border">
          <div className="px-3 py-2.5">
            <p className="text-caption text-ink-2">Submit code</p>
            <p className="mono text-[20px] font-semibold leading-7 sm:text-[24px]">5ZBS7V</p>
            <p className="text-[11px] font-medium text-foreground sm:text-caption">Closes 11:00 AM</p>
          </div>
          <div className="px-3 py-2.5">
            <p className="text-caption text-ink-2">Rated</p>
            <p className="tnum font-display text-[24px] leading-7 sm:text-[30px] sm:leading-9">
              {rated} <span className="font-sans text-small text-ink-2">of 24</span>
            </p>
          </div>
          <div className="px-3 py-2.5">
            <p className="text-caption text-ink-2">Booked</p>
            <p className="tnum font-display text-[24px] leading-7 sm:text-[30px] sm:leading-9">
              {booked} <span className="font-sans text-small text-ink-2">of 24</span>
            </p>
          </div>
        </div>
        <table className="mt-4 w-full text-left text-small">
          <thead>
            <tr className="border-b border-rule-strong text-label text-ink-2">
              <th className="w-8 pb-2 font-medium" />
              <th className="pb-2 font-medium">Presenter</th>
              <th className="pb-2 text-right font-medium">Ratings</th>
              <th className="hidden pb-2 text-right font-medium sm:table-cell">Held back</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.name} className="border-b border-border">
                <td className="py-2">
                  <span className={cn("grid h-4 w-4 place-items-center rounded-sm border", r.on ? "border-foreground bg-foreground text-background" : "border-input")}>
                    {r.on ? <Icon name="check" size={14} /> : null}
                  </span>
                </td>
                <td className="truncate py-2 font-medium">{r.name}</td>
                <td className="tnum py-2 text-right">{r.n}</td>
                <td className="tnum hidden py-2 text-right text-ink-2 sm:table-cell">{r.held ? `${r.held} comments` : "None"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-caption text-ink-2">2 selected</span>
          <span className="inline-flex h-9 items-center rounded-[6px] bg-primary-fill px-3.5 text-small font-semibold text-primary-fill-foreground">
            Release to 2 presenters
          </span>
        </div>
      </div>
    </div>
  );
}
