import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { prefersReducedMotion } from "@/lib/motion";
import { useResolvedTheme } from "@/lib/theme";
import { Podium, Seat, type SeatState } from "@/components/booking/Seat";
import { Ticket } from "@/components/booking/Ticket";
import { Icon } from "@/components/ui/Icon";

/**
 * The hero's live product demo, built from the real seat and ticket components.
 * It plays once (about 10 s): a student rates a presenter and the day counts, then
 * books a seat while a classmate's hold flips live next to it. A Pause / Replay
 * control is always there; tabs jump to either finished scene. Reduced motion:
 * starts on the finished ticket and never plays by itself. Out of view: pauses.
 */

type Scene = "rate" | "book";

// Milliseconds before each step. The last step of a scene is its finished state.
const RATE_STEPS = [0, 700, 450, 450, 450, 450, 650, 450, 1500];
const BOOK_STEPS = [0, 900, 1100, 700, 1500, 450];
const RATE_END = RATE_STEPS.length - 1;
const BOOK_END = BOOK_STEPS.length - 1;

const CRITERIA = ["Preparation", "Nonverbals", "Clarity", "Interest", "Dynamism"];
const PICKS = [4, 3, 5, 4, 4];
const WORDS = ["", "Needs work", "Developing", "Solid", "Strong", "Excellent"];

export function HeroDemo() {
  const reduced = useRef(prefersReducedMotion()).current;
  const [scene, setScene] = useState<Scene>(reduced ? "book" : "rate");
  const [step, setStep] = useState(reduced ? BOOK_END : 0);
  const [playing, setPlaying] = useState(false);
  const [done, setDone] = useState(reduced);
  const rootRef = useRef<HTMLDivElement>(null);
  const visible = useRef(true);
  const theme = useResolvedTheme();

  // Start a moment after first paint (the headline is the LCP), unless reduced motion.
  useEffect(() => {
    if (reduced) return;
    const t = setTimeout(() => visible.current && setPlaying(true), 700);
    return () => clearTimeout(t);
  }, [reduced]);

  // Pause when scrolled out of view; resume when back (only if it was playing).
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let wasPlaying = false;
    const io = new IntersectionObserver(([e]) => {
      visible.current = e.isIntersecting;
      setPlaying((p) => {
        if (!e.isIntersecting) {
          wasPlaying = p;
          return false;
        }
        return wasPlaying || p;
      });
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // The timeline.
  useEffect(() => {
    if (!playing) return;
    const steps = scene === "rate" ? RATE_STEPS : BOOK_STEPS;
    const end = steps.length - 1;
    if (step >= end) {
      if (scene === "rate") {
        const t = setTimeout(() => {
          setScene("book");
          setStep(0);
        }, 300);
        return () => clearTimeout(t);
      }
      setPlaying(false);
      setDone(true);
      return;
    }
    const t = setTimeout(() => setStep((s) => s + 1), steps[step + 1]);
    return () => clearTimeout(t);
  }, [playing, scene, step]);

  // Hold countdown while the hold sheet is up (demo time, starts at 4:59).
  const [secs, setSecs] = useState(299);
  const holding = scene === "book" && step >= 2 && step < BOOK_END;
  useEffect(() => {
    if (!holding || !playing) return;
    const t = setInterval(() => setSecs((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [holding, playing]);

  const control = () => {
    if (playing) setPlaying(false);
    else if (done) {
      setDone(false);
      setScene("rate");
      setStep(0);
      setSecs(299);
      setPlaying(true);
    } else setPlaying(true);
  };

  const jump = (s: Scene) => {
    setPlaying(false);
    setDone(true);
    setScene(s);
    setStep(s === "rate" ? RATE_END : BOOK_END);
  };

  return (
    <div
      ref={rootRef}
      data-theme={theme}
      className="relative w-full overflow-hidden rounded-[14px] border border-border bg-background text-foreground shadow-[0_2px_4px_hsl(0_0%_0%/0.12),0_32px_64px_-24px_hsl(0_0%_0%/0.55)]"
      style={{ ["--pf-notch-bg" as string]: "hsl(var(--background))" }}
    >
      {/* Window bar: where you are, the scene tabs, live status and the play control. */}
      <div className="flex h-12 items-center gap-3 border-b border-border bg-card px-3 sm:px-4">
        <div role="group" aria-label="Demo scene" className="flex rounded-lg bg-paper-2 p-0.5">
          {(["rate", "book"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={scene === s}
              onClick={() => jump(s)}
              className={cn(
                "h-9 rounded-md px-3 text-small font-medium transition-[background-color,color] duration-1 ease-out",
                scene === s ? "bg-card text-foreground shadow-[0_0_0_1px_hsl(var(--border))]" : "text-ink-2 hover:text-foreground",
              )}
            >
              {s === "rate" ? "Rate" : "Book"}
            </button>
          ))}
        </div>
        <span className="hidden min-w-0 truncate text-small text-muted-foreground sm:inline">Section 004</span>
        <span className="ml-auto inline-flex items-center gap-1.5 text-caption font-medium text-ink-2">
          <span aria-hidden="true" className={cn("h-2 w-2 rounded-full bg-success", playing && "pf-live-dot")} />
          Live
        </span>
        <button
          type="button"
          onClick={control}
          className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-small font-medium text-foreground transition-[background-color] duration-1 ease-out hover:bg-accent"
        >
          {playing ? <PauseGlyph /> : done ? <Icon name="refresh" size={16} /> : <PlayGlyph />}
          {playing ? "Pause" : done ? "Replay" : "Play"}
          <span className="sr-only"> demo</span>
        </button>
      </div>

      <div className="relative h-[452px] sm:h-[468px]" aria-hidden="true">
        {scene === "rate" ? <RateScene step={step} /> : <BookScene step={step} secs={secs} />}
      </div>
      <p className="sr-only">
        A preview of PeerFeedback. A student rates a presenter on five criteria and the day counts toward participation. Then
        they pick an open speaking slot, hold it, confirm it and get a ticket with a confirmation code.
      </p>
    </div>
  );
}

function PlayGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="block flex-none">
      <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
    </svg>
  );
}
function PauseGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="block flex-none">
      <path d="M5 3.5h2v9H5zM9 3.5h2v9H9z" fill="currentColor" />
    </svg>
  );
}

/* ---------- Rate scene ---------- */

const QUEUE = ["Priya", "Daniel", "Jonah", "Sofia"];

function RateScene({ step }: { step: number }) {
  const rated = Math.max(0, Math.min(5, step)); // rows filled
  const pressed = step === 6;
  const counted = step >= 7;
  return (
    <div className="flex h-full flex-col px-4 pb-4 pt-4 sm:px-6 sm:pt-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-small text-ink-2">Persuasive speeches today</p>
        <p className="tnum text-caption font-medium text-muted-foreground">1 of 4 rated</p>
      </div>
      <ol className="mt-2 grid grid-cols-4 border-b border-border text-center">
        {QUEUE.map((n, i) => (
          <li key={n} className="relative pb-2 pt-1">
            <span className="tnum block text-caption text-muted-foreground">{i + 1}</span>
            <span className={cn("block text-small", i === 0 ? "font-semibold text-foreground" : "text-ink-2")}>
              {i === 0 && counted ? (
                <span className="inline-flex items-center gap-1">
                  <Icon name="check" size={14} className="text-success" />
                  {n}
                </span>
              ) : (
                n
              )}
            </span>
            {i === (counted ? 1 : 0) ? (
              <span className="absolute inset-x-3 -bottom-px h-0.5 bg-primary transition-transform duration-3 ease-out" />
            ) : null}
          </li>
        ))}
      </ol>

      <p className="mt-4 text-presenter">Priya Natarajan</p>
      <div className="mt-2 flex flex-col gap-2">
        {CRITERIA.map((c, row) => {
          const pick = row < rated ? PICKS[row] : 0;
          return (
            <div key={c} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <span className="min-w-0 text-small">
                <span className="font-semibold">{c}</span>
                <span className={cn("ml-2 text-ink-2 transition-opacity duration-2 ease-out", pick ? "opacity-100" : "opacity-0")}>
                  {pick ? `${pick} ${WORDS[pick]}` : "."}
                </span>
              </span>
              <span className="flex gap-1">
                {[1, 2, 3, 4, 5].map((k) => (
                  <span
                    key={k}
                    className={cn(
                      "tnum grid h-8 w-8 place-items-center rounded border text-small font-semibold transition-[background-color,border-color,color] duration-2 ease-out sm:h-9 sm:w-9",
                      pick === k ? "border-foreground bg-foreground text-background" : "border-input bg-card text-ink-2",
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

      <div className="mt-auto pt-4">
        {counted ? (
          <div className="pf-ticket-in flex items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-3">
            <Icon name="check-circle" size={20} className="text-success" />
            <span className="min-w-0 flex-1 text-small">
              <b className="font-semibold">Today is counted.</b> <span className="text-ink-2">8 of 10 days</span>
            </span>
            <span className="flex gap-[3px]" aria-hidden="true">
              {Array.from({ length: 10 }, (_, i) => (
                <span
                  key={i}
                  className={cn("h-4 w-1.5 rounded-[2px]", i < 8 ? "bg-foreground" : "bg-border", i === 7 && "pf-pop")}
                />
              ))}
            </span>
          </div>
        ) : (
          <span
            className={cn(
              "flex h-12 w-full items-center justify-center rounded bg-primary text-body font-semibold text-primary-foreground transition-transform duration-1 ease-out",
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

/* ---------- Book scene ---------- */

const DATES = [
  { d: "Mon, Dec 7", s: "Full" },
  { d: "Wed, Dec 9", s: "3 left" },
  { d: "Fri, Dec 11", s: "6 left" },
  { d: "Mon, Dec 14", s: "6 left" },
];

function seatsAt(step: number): SeatState[] {
  const s: SeatState[] = ["taken", "taken", "open", "open", "open", "taken", "open", "held"];
  if (step >= 1) s[4] = "held"; // a classmate holds slot 5
  if (step >= 2) s[2] = "hold"; // you hold slot 3
  if (step >= 3) s[4] = "taken"; // they book it
  if (step >= 5) s[2] = "mine";
  return s;
}

function BookScene({ step, secs }: { step: number; secs: number }) {
  const seats = seatsAt(step);
  const ticket = step >= BOOK_END;
  const sheet = step >= 2 && !ticket;
  const notice = step >= 1 && step < 4;
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  return (
    <div className="relative flex h-full flex-col overflow-hidden px-4 pt-4 sm:px-6 sm:pt-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-small font-semibold">Persuasive speech</p>
        <p className="text-caption font-medium text-muted-foreground">Booking closes Fri, Dec 4</p>
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {DATES.map((x, i) => (
          <div
            key={x.d}
            className={cn(
              "rounded-lg border px-2.5 py-2",
              i === 3 && "hidden sm:block",
              i === 1 ? "border-foreground bg-card shadow-[inset_0_0_0_1px_hsl(var(--foreground))]" : "border-border bg-card",
            )}
          >
            <span className="block truncate text-small font-semibold">{x.d}</span>
            <span className={cn("tnum block truncate text-caption", i === 0 ? "text-muted-foreground" : "text-ink-2")}>{x.s}</span>
          </div>
        ))}
      </div>

      <div className={cn("relative mt-4 transition-opacity duration-3 ease-out", ticket && "opacity-0")}>
        <Podium label="Speaking order" />
        <div className="grid grid-cols-4 gap-2">
          {seats.map((st, i) => (
            <Seat key={`${i}-${st}`} number={i + 1} state={st} flip={step > 0 && (i === 4 || i === 2)} />
          ))}
        </div>
        <div className={cn("mt-3 flex h-7 items-center gap-2 text-small text-ink-2 transition-opacity duration-2 ease-out", notice ? "opacity-100" : "opacity-0")}>
          <span className="h-2 w-2 rounded-full bg-success" />
          {step >= 3 ? "Someone just booked slot 5" : "Someone is holding slot 5"}
        </div>
      </div>

      {/* Hold sheet: rises from the bottom edge. */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 border-t border-border bg-card px-4 pb-4 pt-3 shadow-sticky transition-transform duration-3 ease-out sm:px-6",
          sheet ? "translate-y-0" : "translate-y-full",
        )}
      >
        <p className="flex items-center gap-1.5 text-small font-semibold">
          <Icon name="clock" size={16} />
          Held for you
        </p>
        <div className="mt-1 flex items-end justify-between gap-3">
          <span className="tnum text-[40px] font-semibold leading-10 tracking-[-0.02em]">{clock}</span>
          <span className="pb-0.5 text-right">
            <b className="block text-small font-semibold">Wed, Dec 9</b>
            <span className="tnum block text-caption text-ink-2">Slot 3 of 8</span>
          </span>
        </div>
        <span
          className={cn(
            "mt-3 flex h-11 w-full items-center justify-center rounded bg-primary text-body font-semibold text-primary-foreground transition-transform duration-1 ease-out",
            step === 4 && "scale-[0.97]",
          )}
        >
          Confirm booking
        </span>
      </div>

      {ticket ? (
        <div className="pf-ticket-in absolute inset-x-4 top-[108px] sm:inset-x-10">
          <p className="mb-3 flex items-center gap-1.5 text-small font-medium text-success">
            <Icon name="check-circle" size={16} />
            Booking confirmed
          </p>
          <Ticket eyebrow="Persuasive speech" title="Wed, Dec 9" meta="Slot 3 of 8, Section 004" code="8NVVK9AR" />
        </div>
      ) : null}
    </div>
  );
}
