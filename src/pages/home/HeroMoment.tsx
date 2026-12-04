import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { prefersReducedMotion, useReducedMotion } from "@/lib/motion";
import { useResolvedTheme } from "@/lib/theme";
import { Icon } from "@/components/ui/Icon";

/**
 * The home hero's one product moment, drawn in code with the app's tokens. It plays once
 * (about 3.4 s, so it needs no pause control): a classmate's speech is rated on the five
 * criteria, the rating goes in and the day counts (7 to 8 of 10), then a speaking-slot
 * ticket prints out from under the ink band in three short feeds, like a ticket printer.
 *
 * Wide screens: a rating card and a ticket that straddle the band's lower edge (the page
 * pulls the band up by EDGE px, and the ticket comes out of exactly that edge).
 * Phones: the same timeline as a compact strip inside the band, above the sign-in form.
 * Reduced motion: the finished frame, never playing. Pictures only (aria-hidden), with
 * one sentence for screen readers.
 */

/** How far the moment hangs below the ink band on wide screens (px). Shared with the page. */
export const EDGE = 128;
/** Height of the wide moment (px): the rating card (about 336 px) fits inside it. */
const H = 340;

const CRITERIA = ["Preparation", "Nonverbals", "Clarity", "Interest", "Dynamism"];
const WORDS = ["Needs work", "Developing", "Solid", "Strong", "Excellent"];
const PICKS = [4, 3, 5, 4, 4];

// Milliseconds before each step. 1 to 5 fill a criterion, 6 presses Submit, 7 is
// submitted (the day counts), 8 to 10 feed the ticket out a third at a time.
const WAIT = [0, 700, 240, 240, 240, 240, 320, 240, 560, 280, 280];
const END = WAIT.length - 1;

function useTimeline() {
  const reduced = useReducedMotion();
  const [step, setStep] = useState(() => (prefersReducedMotion() ? END : 0));
  useEffect(() => {
    if (reduced) {
      setStep(END);
      return;
    }
    if (step >= END) return;
    const t = window.setTimeout(() => setStep((s) => s + 1), WAIT[step + 1]);
    return () => window.clearTimeout(t);
  }, [step, reduced]);
  return step;
}

export function HeroMoment({ className }: { className?: string }) {
  const step = useTimeline();
  const theme = useResolvedTheme();
  const filled = Math.min(step, 5);
  const submitted = step >= 7;
  const feed = Math.max(0, step - 7); // 0 to 3 thirds of the ticket out
  const props = { filled, pressed: step === 6, submitted, feed };

  return (
    <div className={className}>
      <p className="sr-only">
        A preview: a student rates a classmate’s speech on five criteria and the day counts, 8 of 10 days. Then a ticket
        prints for their own speaking slot, Wednesday, December 9, slot 3.
      </p>
      {/* The cards follow the page theme; the band around them stays ink. */}
      <div data-theme={theme} aria-hidden="true" className="pf-moment text-foreground">
        <Strip {...props} className="lg:hidden" />
        <Wide {...props} className="hidden lg:block" />
      </div>
    </div>
  );
}

type Props = { filled: number; pressed: boolean; submitted: boolean; feed: number; className?: string };

const surface = "pf-surface border border-border bg-card text-card-foreground";
// Hidden until it starts to feed, so its shadow never shows at the slot before then.
const feedStyle = (feed: number) => ({ transform: `translate3d(0, ${((feed - 3) / 3) * 100}%, 0)`, opacity: feed ? 1 : 0 });

/* ---------- Wide: rating card and ticket on the band's edge ---------- */

function Wide({ filled, pressed, submitted, feed, className }: Props) {
  return (
    <div className={cn("relative", className)} style={{ height: H }}>
      <div className={cn(surface, "w-[272px] rounded-[10px] p-4 shadow-overlay xl:w-[300px]")}>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-caption text-ink-2">Presenter 2 of 4</p>
          <p className="text-caption text-ink-2">Today</p>
        </div>
        <p className="text-[19px] font-semibold leading-6">Daniel Reyes</p>
        <div className="mt-2.5 flex flex-col gap-1.5">
          {CRITERIA.map((c, i) => {
            const v = i < filled ? PICKS[i] : 0;
            return (
              <div key={c} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                <span className="min-w-0">
                  <span className="block truncate text-small font-medium leading-5">{c}</span>
                  <span className="block h-4 whitespace-nowrap text-[12px] leading-4 text-ink-2">{v ? `${v} ${WORDS[v - 1]}` : ""}</span>
                </span>
                <span className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((k) => (
                    <span
                      key={k}
                      className={cn(
                        "tnum grid h-6 w-6 place-items-center rounded-[4px] border text-[12px] font-semibold transition-[background-color,color,border-color] duration-2 ease-out",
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
        <div className="mt-3 flex h-9 items-center">
          {submitted ? (
            <span className="pf-note-in flex items-center gap-1.5 text-small font-semibold text-success">
              <Icon name="check-circle" size={16} />
              <span className="tnum">Today counts, 8 of 10 days</span>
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

      {/* The ticket feeds out from under the band: its clip starts exactly at the band's edge. */}
      {/* 20 px of clip padding on three sides keeps the soft shadow from being cut square. */}
      <div className="absolute left-[284px] w-[276px] overflow-hidden px-5 pb-5 xl:left-[312px]" style={{ top: H - EDGE, height: EDGE + 20 + 8 }}>
        <div className="transition-transform duration-3 ease-out" style={feedStyle(feed)}>
          <div className="pf-ticket-shadow">
          <div className="pf-surface pf-seat rounded-b-[10px] bg-card text-card-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))] [--notch-y:84px] [--notch:8px]">
            <div className="h-[84px] px-4 pt-3">
              <p className="text-caption text-ink-2">Your speaking slot</p>
              <p className="font-display text-[22px] leading-7">Wed, Dec 9</p>
              <p className="tnum text-small text-ink-2">Persuasive speech, slot 3 of 8</p>
            </div>
            <div className="mx-4 flex h-[44px] items-center justify-between border-t border-dashed border-input">
              <span className="text-caption text-ink-2">Confirmation</span>
              <span className="mono text-small font-semibold">8NVVK9AR</span>
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Phone: a compact strip inside the band ---------- */

function Strip({ filled, submitted, feed, className }: Props) {
  return (
    <div className={cn("flex h-[72px] max-w-[520px] items-stretch gap-3", className)}>
      <div className={cn(surface, "flex min-w-0 flex-1 flex-col justify-between rounded-[8px] px-3 py-2")}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-small font-semibold">Daniel Reyes</span>
          {submitted ? (
            <span key="done" className="pf-note-in flex flex-none items-center gap-1 text-caption font-semibold text-success">
              <Icon name="check" size={14} />
              <span className="tnum">8 of 10 days</span>
            </span>
          ) : (
            <span className="tnum flex-none text-caption text-ink-2">{filled} of 5 rated</span>
          )}
        </div>
        <div className="flex gap-1">
          {CRITERIA.map((c, i) => {
            const v = i < filled ? PICKS[i] : 0;
            return (
              <span
                key={c}
                className={cn(
                  "tnum grid h-7 w-7 place-items-center rounded-[4px] border text-[12px] font-semibold transition-[background-color,color,border-color] duration-2 ease-out",
                  v ? "border-foreground bg-foreground text-background" : "border-input",
                )}
              >
                {v || ""}
              </span>
            );
          })}
        </div>
      </div>
      {/* A thin slot line; the ticket feeds out below it. */}
      <div className="w-[124px] flex-none">
        <div className="h-0.5 rounded-full bg-[hsl(40_8%_30%)]" />
        <div className="h-[68px] overflow-hidden">
          <div className="transition-transform duration-3 ease-out" style={feedStyle(feed)}>
            <div className="pf-surface pf-seat mx-1 rounded-b-[8px] bg-card px-2.5 text-card-foreground [--notch-y:42px] [--notch:6px]">
              <div className="h-[42px] pt-1.5">
                <p className="text-caption text-ink-2">Your slot</p>
                <p className="font-display text-[15px] leading-5">Wed, Dec 9</p>
              </div>
              <p className="tnum flex h-[24px] items-center border-t border-dashed border-input text-caption">Slot 3 of 8</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
