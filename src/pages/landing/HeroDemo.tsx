import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { parallaxAllowed, prefersReducedMotion, useScrollFrame } from "@/lib/motion";
import { useResolvedTheme } from "@/lib/theme";
import type { SeatState } from "@/components/booking/Seat";
import { Icon } from "@/components/ui/Icon";
import { RatingCard, SeatMapCard, TicketStub } from "./Previews";

/**
 * The hero's product moment: three layers with depth (the booking screen, a rating card
 * over its left edge, the ticket over its foot), driven by one timeline that plays once
 * (about 9 s). A student rates a presenter and the day counts; a classmate holds slot 6
 * and the seat flips; the student holds slot 3, confirms, the stub tears into a ticket;
 * slot 6 is booked. Pause / Replay is always there; it pauses off screen. Reduced
 * motion: the finished frame, never playing by itself.
 */

// Milliseconds before each step. The last step is the finished frame.
const STEPS = [0, 700, 260, 260, 260, 260, 500, 900, 1000, 1500, 260, 1300];
const END = STEPS.length - 1;
const START: SeatState[] = ["taken", "taken", "open", "held", "open", "open", "taken", "open"];

function seatsAt(step: number): SeatState[] {
  const s = [...START];
  if (step >= 7) s[5] = "held"; // a classmate holds slot 6
  if (step >= 8) s[2] = "hold"; // you hold slot 3
  if (step >= 10) s[2] = "mine"; // confirmed
  if (step >= 11) s[5] = "taken"; // they book slot 6
  return s;
}

export function HeroDemo() {
  const reduced = useRef(prefersReducedMotion()).current;
  const [step, setStep] = useState(reduced ? END : 0);
  const [playing, setPlaying] = useState(false);
  const [done, setDone] = useState(reduced);
  const rootRef = useRef<HTMLDivElement>(null);
  const visible = useRef(true);
  const started = useRef(reduced); // the demo has run (or been played) at least once
  const theme = useResolvedTheme();

  // Start the first time the hero is on screen (a moment after, so the headline paints
  // first), also when the page opens scrolled past it and the student scrolls back.
  // Afterwards: pause when scrolled out of view, resume when back (only if it was playing).
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      if (!reduced) setPlaying(true);
      return;
    }
    let wasPlaying = false;
    let startTimer: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver(([e]) => {
      visible.current = e.isIntersecting;
      if (!started.current) {
        clearTimeout(startTimer);
        if (e.isIntersecting)
          startTimer = setTimeout(() => {
            if (!visible.current || started.current) return;
            started.current = true;
            setPlaying(true);
          }, 600);
        return;
      }
      setPlaying((p) => {
        if (!e.isIntersecting) {
          wasPlaying = p;
          return false;
        }
        return wasPlaying || p;
      });
    });
    io.observe(el);
    return () => {
      clearTimeout(startTimer);
      io.disconnect();
    };
  }, [reduced]);

  // The timeline.
  useEffect(() => {
    if (!playing) return;
    if (step >= END) {
      setPlaying(false);
      setDone(true);
      return;
    }
    const t = setTimeout(() => setStep((s) => s + 1), STEPS[step + 1]);
    return () => clearTimeout(t);
  }, [playing, step]);

  // Hold countdown while the hold is up (demo time, starts at 1:59).
  const [secs, setSecs] = useState(119);
  const holding = step >= 8 && step < 10;
  useEffect(() => {
    if (!holding || !playing) return;
    const t = setInterval(() => setSecs((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [holding, playing]);

  const control = () => {
    started.current = true;
    if (playing) setPlaying(false);
    else if (done) {
      setDone(false);
      setStep(0);
      setSecs(119);
      setPlaying(true);
    } else setPlaying(true);
  };

  // Depth on desktop: the three layers drift at slightly different rates (transform only).
  const seatLayer = useRef<HTMLDivElement>(null);
  const rateLayer = useRef<HTMLDivElement>(null);
  const ticketLayer = useRef<HTMLDivElement>(null);
  const [parallax] = useState(parallaxAllowed);
  useScrollFrame((vh) => {
    const y = window.scrollY;
    if (y > vh * 1.2) return;
    const set = (el: HTMLDivElement | null, k: number) => {
      if (el) el.style.transform = `translate3d(0, ${(-y * k).toFixed(1)}px, 0)`;
    };
    set(seatLayer.current, 0.03);
    set(rateLayer.current, 0.1);
    set(ticketLayer.current, 0.16);
  }, parallax);

  const seats = seatsAt(step);
  const filled = Math.max(0, Math.min(5, step));
  const ticket = step >= 10;
  const notice = step === 7 ? "Slot 6 held just now" : step >= 11 ? "Slot 6 taken just now" : null;
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

  const footer =
    step >= 8 && step < 10 ? (
      <div key="hold" className="pf-note-in flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-small font-semibold">
            <Icon name="clock" size={14} />
            Held for you
          </span>
          <span className="tnum text-caption text-ink-2">{clock} left, slot 3</span>
        </span>
        <span
          className={cn(
            "inline-flex h-10 items-center rounded-[6px] bg-primary-fill px-4 text-small font-semibold text-primary-fill-foreground transition-transform duration-1 ease-out",
            step === 9 && "scale-[0.97]",
          )}
        >
          Confirm booking
        </span>
      </div>
    ) : step >= 10 ? (
      <div key="done" className="pf-note-in flex h-10 items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-small font-semibold text-success">
          <Icon name="check-circle" size={16} />
          Booked, slot 3
        </span>
        <span className="mono text-small font-semibold">8NVVK9AR</span>
      </div>
    ) : (
      <p className="flex h-10 items-center text-small text-ink-2">Tap an open slot to hold it</p>
    );

  return (
    <div ref={rootRef} className="relative">
      <p className="sr-only">
        A preview of PeerFeedback. A student rates a presenter on five criteria and the day counts toward participation. On the
        booking screen for Wednesday, December 9, a classmate takes slot 6 while the student holds slot 3, confirms it and gets a
        ticket with a confirmation code.
      </p>
      {/* The previews follow the page theme; the band around them stays ink. */}
      <div data-theme={theme} className="pf-preview relative mx-auto max-w-[480px] text-foreground lg:mx-0 lg:h-[540px] lg:max-w-none">
        <div ref={seatLayer} className="lg:absolute lg:right-0 lg:top-0 lg:w-[452px]">
          <SeatMapCard seats={seats} yours={2} tearing={step === 10} notice={notice} footer={footer} live={playing} />
        </div>
        <div ref={rateLayer} className="hidden lg:absolute lg:right-[436px] lg:top-[176px] lg:z-10 lg:block lg:w-[284px]">
          <RatingCard filled={filled} done={step >= 6} pressed={step === 5} />
        </div>
        <div ref={ticketLayer} className="absolute -bottom-12 right-3 z-10 lg:bottom-auto lg:right-[28px] lg:top-[392px]">
          <TicketStub show={ticket} className={ticket ? "pf-ticket-in" : undefined} />
        </div>
      </div>
      <div className="mt-16 flex items-center justify-end gap-3 lg:mt-2">
        <span className="text-small text-ink-2">{done ? "Demo finished" : playing ? "Playing a short demo" : "Demo paused"}</span>
        <button
          type="button"
          onClick={control}
          className="inline-flex h-11 items-center gap-1.5 rounded-[6px] border border-input px-3 text-small font-medium text-foreground transition-[background-color] duration-1 ease-out hover:bg-accent"
        >
          {playing ? <PauseGlyph /> : done ? <Icon name="refresh" size={16} /> : <PlayGlyph />}
          {playing ? "Pause" : done ? "Replay" : "Play"}
          <span className="sr-only"> demo</span>
        </button>
      </div>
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
