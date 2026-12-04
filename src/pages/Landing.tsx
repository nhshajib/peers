import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { prefersReducedMotion, useInView, useReveal, useScrollFrame } from "@/lib/motion";
import { prefetchWhenIdle } from "@/lib/routes";
import { useResolvedTheme } from "@/lib/theme";
import { getStudentSession } from "@/lib/session/studentSession";
import { TLink } from "@/components/nav/TLink";
import { Wordmark } from "@/components/brand/Logo";
import { buttonVariants } from "@/components/ui/Button";
import { SkipLink } from "@/components/ui/SkipLink";
import { HeroDemo } from "./landing/HeroDemo";
import { BookPreview, ClassDayPreview, FeedbackPreview, GradePreview, RatingPreview } from "./landing/Previews";

/**
 * `/`: the public landing. A deep-ink hero with the product playing once (rating card,
 * seat map and ticket in layers), one horizontal timeline from booking to feedback, a
 * pinned student story (Rate, Grade, Feedback, Book) with the product at 60 % width,
 * the instructor's class day, and a closing call to sign in.
 * Every link has its own name (no repeated "Student sign in" for screen-reader lists).
 * A signed-in student sees the way to the dashboard instead of sign in.
 */

const wrap = "mx-auto box-content max-w-[1200px] px-5 sm:px-8 lg:px-10";

export default function Landing() {
  const [signedIn] = useState(() => !!getStudentSession());
  const pageRef = useReveal<HTMLDivElement>();

  useEffect(() => {
    document.title = "PeerFeedback: peer feedback and speaking slots for COMM 1100";
    prefetchWhenIdle(signedIn ? ["studentLayout", "studentHome"] : ["signin"]);
    return () => {
      document.title = "PeerFeedback";
    };
  }, [signedIn]);

  return (
    <div ref={pageRef} className="min-h-dvh overflow-x-clip pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <SkipLink />
      <div data-theme="dark" className="bg-band text-foreground">
        <header className={cn(wrap, "flex h-16 items-center gap-3 pt-[env(safe-area-inset-top)] sm:h-[72px]")}>
          <TLink to="/" className="-ml-1 mr-auto inline-flex min-h-11 items-center rounded px-1 no-underline" aria-label="PeerFeedback home">
            <Wordmark />
          </TLink>
          <nav aria-label="Sign in" className="flex items-center gap-1 sm:gap-3">
            {signedIn ? (
              <TLink to="/dashboard" className={cn(buttonVariants({ variant: "primary", size: "md" }), "px-3.5 sm:px-4")}>
                Dashboard
              </TLink>
            ) : (
              <>
                <TLink
                  to="/instructor"
                  className="inline-flex min-h-11 items-center rounded px-2 text-small font-medium text-ink-2 no-underline transition-colors duration-1 ease-out hover:text-foreground sm:text-body"
                >
                  Instructor<span className="sr-only sm:not-sr-only">&nbsp;sign in</span>
                </TLink>
                <TLink to="/signin" aria-label="Student sign in" className={cn(buttonVariants({ variant: "primary", size: "md" }), "px-3.5 sm:px-4")}>
                  <span className="sm:hidden">Sign in</span>
                  <span className="hidden sm:inline">Student sign in</span>
                </TLink>
              </>
            )}
          </nav>
        </header>
      </div>

      <main id="main" tabIndex={-1} className="focus:outline-none">
        <Hero signedIn={signedIn} />
        <Timeline />
        <Students />
        <Instructors />
        <Closing signedIn={signedIn} />
      </main>

      <footer className="border-t border-border">
        <div className={cn(wrap, "flex flex-col gap-3 py-8 sm:flex-row sm:items-center sm:justify-between")}>
          <span className="flex flex-col gap-1">
            <Wordmark />
            <span className="text-small text-ink-2">Peer feedback for COMM 1100 public speaking</span>
          </span>
          <nav aria-label="Legal" className="-ml-2 flex flex-wrap gap-x-2 text-small">
            <TLink to="/privacy" className="inline-flex min-h-11 items-center px-2 text-ink-2 underline-offset-[3px] hover:text-foreground hover:underline">
              Privacy
            </TLink>
            <TLink to="/privacy#terms" className="inline-flex min-h-11 items-center px-2 text-ink-2 underline-offset-[3px] hover:text-foreground hover:underline">
              Terms
            </TLink>
          </nav>
        </div>
      </footer>
    </div>
  );
}

/* ---------- Hero ---------- */

function Hero({ signedIn }: { signedIn: boolean }) {
  return (
    <section data-theme="dark" aria-labelledby="hero-h" className="bg-band text-foreground">
      <div className={cn(wrap, "grid gap-12 pb-14 pt-8 sm:pt-12 lg:grid-cols-12 lg:gap-10 lg:pb-20 lg:pt-14")}>
        <div className="pf-stagger lg:col-span-5 lg:self-center lg:pb-12">
          <h1
            id="hero-h"
            style={{ ["--i" as string]: 0 }}
            className="pf-lcp max-w-[14ch] text-[clamp(40px,5.2vw,72px)] leading-[1.03] tracking-[-0.026em]"
          >
            Speeches rated by the room. Slots booked like seats.
          </h1>
          <p style={{ ["--i" as string]: 1 }} className="mt-6 max-w-[44ch] text-[18px] leading-[28px] text-ink-2">
            Students rate classmates with the code shown in class, watch their participation days add up and pick a speaking slot
            the way you pick a seat. Instructors run the class day and release the feedback.
          </p>
          <div style={{ ["--i" as string]: 2 }} className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            {signedIn ? (
              <TLink to="/dashboard" className={cn(buttonVariants({ variant: "primary", size: "lg" }), "sm:px-7")}>
                Open your dashboard
              </TLink>
            ) : (
              <>
                <TLink to="/signin" className={cn(buttonVariants({ variant: "primary", size: "lg" }), "sm:px-7")}>
                  Sign in with your PIN
                </TLink>
                <TLink to="/instructor" className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "bg-transparent sm:px-6")}>
                  For instructors
                </TLink>
              </>
            )}
          </div>
          <p style={{ ["--i" as string]: 3 }} className="mt-5 text-small text-ink-2">
            {signedIn ? "You are signed in on this browser until midnight." : "Students sign in with their section, name and a 4-digit PIN. No email needed."}
          </p>
        </div>
        <div className="min-w-0 lg:col-span-7">
          <HeroDemo />
        </div>
      </div>
    </section>
  );
}

/* ---------- One timeline across the page: booking to feedback ---------- */

const STOPS = [
  { t: "Book your slot", d: "When booking opens, pick a date and a slot for each speech, the way you pick a seat. Move or cancel until it closes." },
  { t: "Enter the class code", d: "Your instructor shows a code on the screen. Sign in with your PIN and today’s presenters appear in speaking order." },
  { t: "Rate each speech", d: "Five criteria, one tap each. Rate one presenter and the day counts toward participation." },
  { t: "Read your feedback", d: "When your instructor releases it: the class average for each criterion and the comments they approved." },
];

function Timeline() {
  const list = useRef<HTMLOListElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  // The rule through the stops draws itself as the section scrolls through (scaleX, scaleY on phones).
  useScrollFrame((vh) => {
    const el = list.current;
    const ln = line.current;
    if (!el || !ln) return;
    const r = el.getBoundingClientRect();
    const p = prefersReducedMotion() ? 1 : Math.max(0, Math.min(1, (vh * 0.9 - r.top) / (r.height + vh * 0.3)));
    ln.style.transform = window.innerWidth >= 1024 ? `scaleX(${p.toFixed(3)})` : `scaleY(${p.toFixed(3)})`;
  });

  return (
    <section aria-labelledby="how-h" className={cn(wrap, "py-20 lg:py-28")}>
      <div className="grid gap-5 lg:grid-cols-12 lg:gap-10">
        <h2 id="how-h" className="font-display text-[clamp(32px,3.6vw,48px)] leading-[1.08] tracking-[-0.02em] lg:col-span-6">
          From booking a slot to reading your feedback
        </h2>
        <p className="max-w-[48ch] text-[18px] leading-[28px] text-ink-2 lg:col-span-5 lg:col-start-8 lg:pt-2">
          Nothing to install. It runs in the browser you already have, sized for a phone held in one hand while the next speaker sets
          up.
        </p>
      </div>
      <ol ref={list} className="relative mt-12 grid gap-10 pl-16 lg:mt-16 lg:grid-cols-4 lg:gap-10 lg:pl-0 lg:pt-16">
        <span aria-hidden="true" className="absolute bottom-3 left-[21px] top-3 w-px bg-border lg:bottom-auto lg:left-0 lg:right-0 lg:top-[21px] lg:h-px lg:w-auto">
          <span ref={line} className="block h-full w-full origin-top bg-foreground lg:origin-left" style={{ transform: "scaleY(0)" }} />
        </span>
        {STOPS.map((s, i) => (
          <li key={s.t} data-reveal style={{ ["--i" as string]: i }} className="relative">
            <span
              aria-hidden="true"
              className="tnum absolute -left-16 top-0 grid h-11 w-11 place-items-center rounded-full border border-foreground bg-background font-display text-[18px] lg:-top-16 lg:left-0"
            >
              {i + 1}
            </span>
            <h3 className="text-[20px] font-semibold leading-7">
              <span className="sr-only">Step {i + 1}: </span>
              {s.t}
            </h3>
            <p className="mt-2 max-w-[34ch] text-ink-2">{s.d}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ---------- Students: a pinned story on desktop, stacked on phones ---------- */

type Chapter = { key: string; tab: string; title: string; body: string; points: string[] };

const CHAPTERS: Chapter[] = [
  {
    key: "rate",
    tab: "Rate",
    title: "Rate a speech in under a minute",
    body: "Five criteria, one tap each, and a word for every score, from 1 Needs work to 5 Excellent. Add a comment if you have something useful to say.",
    points: ["Presenters appear in speaking order", "Comments pass a filter and your instructor before anyone reads them"],
  },
  {
    key: "grade",
    tab: "Grade",
    title: "Know where your grade stands",
    body: "Each class day you rate counts once. Ten counted days is full participation credit, and your dashboard shows exactly how many you have.",
    points: ["One rating is enough to count the day", "The count updates the moment you submit"],
  },
  {
    key: "feedback",
    tab: "Feedback",
    title: "Read what the room thought",
    body: "When your instructor releases your feedback, you see the class average for each criterion and every comment they approved, without names.",
    points: ["New feedback is marked on your dashboard", "Report a comment if it crosses a line"],
  },
  {
    key: "book",
    tab: "Book",
    title: "Book your slot like a seat",
    body: "Every date and every slot in speaking order, updating live as classmates book. Tap an open slot to hold it, confirm before the timer runs out, and keep the ticket.",
    points: ["Full date? Join the waitlist", "Move or cancel while booking is open"],
  },
];

function ChapterPreview({ k, play, className }: { k: string; play: boolean; className?: string }) {
  if (k === "rate") return <RatingPreview play={play} className={className} />;
  if (k === "grade") return <GradePreview play={play} className={className} />;
  if (k === "feedback") return <FeedbackPreview play={play} className={className} />;
  return <BookPreview play={play} className={className} />;
}

function Students() {
  const theme = useResolvedTheme();
  const [active, setActive] = useState(0);
  const [played, setPlayed] = useState<Set<number>>(() => new Set());
  const refs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = Number((e.target as HTMLElement).dataset.i);
          setActive(i);
          setPlayed((p) => (p.has(i) ? p : new Set(p).add(i)));
        }
      },
      { rootMargin: "-40% 0px -40% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  const jump = (i: number) => {
    refs.current[i]?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
  };

  return (
    <section aria-labelledby="stu-h" className="border-t border-border">
      <div className={cn(wrap, "pt-20 lg:pt-28")}>
        <div className="grid gap-5 lg:grid-cols-12 lg:gap-10">
          <h2 id="stu-h" className="font-display text-[clamp(32px,3.6vw,48px)] leading-[1.08] tracking-[-0.02em] lg:col-span-5">
            For students
          </h2>
          <p className="max-w-[52ch] text-[18px] leading-[28px] text-ink-2 lg:col-span-6 lg:col-start-7 lg:pt-2">
            Four things you do here: rate classmates, watch your days count, read your feedback, and book the slot you speak in.
          </p>
        </div>

        <div className="lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-12">
          <div>
            {CHAPTERS.map((c, i) => (
              <article
                key={c.key}
                ref={(el) => (refs.current[i] = el)}
                data-i={i}
                aria-labelledby={`ch-${c.key}`}
                className="flex flex-col justify-center border-b border-border py-14 last:border-b-0 lg:min-h-[52vh] lg:border-b-0 lg:py-10"
              >
                <div
                  className={cn(
                    "transition-[border-color] duration-3 ease-out lg:border-l-2 lg:pl-7",
                    active === i ? "lg:border-foreground" : "lg:border-border",
                  )}
                >
                  <h3 id={`ch-${c.key}`} className="font-display text-[clamp(26px,2.4vw,34px)] leading-[1.15] tracking-[-0.015em]">
                    {c.title}
                  </h3>
                  <p className="mt-4 max-w-[44ch] text-[17px] leading-[27px] text-ink-2">{c.body}</p>
                  <ul role="list" className="mt-5 flex flex-col gap-2 text-small">
                    {c.points.map((p) => (
                      <li key={p} className="flex items-start gap-2.5">
                        <span aria-hidden="true" className="mt-[9px] h-px w-3 flex-none bg-foreground" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
                {/* Phones: the preview sits under its text, no pinning. */}
                <div data-theme={theme} className="mt-8 rounded-[16px] bg-paper-2 p-4 text-foreground sm:p-6 lg:hidden">
                  <ChapterPreview k={c.key} play={played.has(i)} className="mx-auto max-w-[460px]" />
                </div>
              </article>
            ))}
          </div>

          <div className="hidden lg:block">
            <div className="sticky top-0 flex h-dvh max-h-[860px] flex-col justify-center py-10">
              <div className="flex items-center gap-1" role="group" aria-label="Jump to a part of the student story">
                {CHAPTERS.map((c, i) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => jump(i)}
                    aria-current={active === i ? "step" : undefined}
                    className={cn(
                      "relative h-11 px-3 text-small font-medium transition-colors duration-1 ease-out",
                      active === i ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {c.tab}
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute inset-x-3 bottom-1.5 h-0.5 origin-left bg-foreground transition-transform duration-3 ease-out",
                        active === i ? "scale-x-100" : "scale-x-0",
                      )}
                    />
                  </button>
                ))}
              </div>
              {/* The stage: 60 % of the width, the product larger than life on a quiet surface. */}
              <div data-theme={theme} className="mt-4 grid h-[600px] place-items-center rounded-[20px] bg-paper-2 px-10 text-foreground" aria-hidden="true">
                {CHAPTERS.map((c, i) => (
                  <div
                    key={c.key}
                    className={cn(
                      "w-full max-w-[540px] transition-[opacity,transform] duration-3 ease-out [grid-area:1/1]",
                      active === i ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0",
                    )}
                  >
                    <ChapterPreview k={c.key} play={played.has(i)} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- Instructors ---------- */

const TOOLS = [
  { t: "Class day", d: "Show the submit code, watch ratings arrive per presenter, and see who has booked." },
  { t: "Roster", d: "Import the class list, fix names students report, and reset a PIN when someone forgets it." },
  { t: "Release feedback", d: "Review the comments the filter held back, tick the presenters you are ready for, and release." },
  { t: "Insights", d: "Participation by student and speech type, so you see who is falling behind before it is late." },
];

function Instructors() {
  const theme = useResolvedTheme();
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box);
  return (
    <section aria-labelledby="ins-h" className="border-y border-border bg-paper-2">
      <div className={cn(wrap, "grid gap-12 py-20 lg:grid-cols-12 lg:gap-10 lg:py-28")}>
        <div className="lg:col-span-5">
          <h2 id="ins-h" className="font-display text-[clamp(32px,3.6vw,48px)] leading-[1.08] tracking-[-0.02em]">
            For instructors
          </h2>
          <p className="mt-5 max-w-[44ch] text-[18px] leading-[28px] text-ink-2">
            Run the class day from one screen, then decide when each presenter’s feedback goes out.
          </p>
          <dl className="mt-10 border-t border-rule-strong">
            {TOOLS.map((t) => (
              <div key={t.t} className="grid gap-1 border-b border-border py-4 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-6">
                <dt className="font-semibold">{t.t}</dt>
                <dd className="text-ink-2">{t.d}</dd>
              </div>
            ))}
          </dl>
          <TLink to="/instructor" className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "mt-8")}>
            Open the instructor dashboard
          </TLink>
        </div>
        <div ref={box} data-theme={theme} className="text-foreground lg:col-span-7 lg:pl-6 lg:pt-2">
          <div data-reveal>
            <ClassDayPreview play={seen} />
          </div>
          <p className="sr-only">Preview: the class day screen with the submit code, 17 of 24 rated, 21 of 24 booked, and a release table.</p>
        </div>
      </div>
    </section>
  );
}

/* ---------- Closing ---------- */

function Closing({ signedIn }: { signedIn: boolean }) {
  return (
    <section data-theme="dark" aria-labelledby="end-h" className="bg-band text-foreground">
      <div className={cn(wrap, "grid gap-10 py-20 lg:grid-cols-12 lg:items-end lg:py-28")}>
        <h2 id="end-h" data-reveal className="font-display text-[clamp(36px,5vw,68px)] leading-[1.04] tracking-[-0.025em] lg:col-span-8">
          Pick your slot before the dates fill up.
        </h2>
        <div data-reveal style={{ ["--i" as string]: 1 }} className="flex flex-col gap-3 lg:col-span-4 lg:items-end">
          {signedIn ? (
            <TLink to="/dashboard/book-slot" className={cn(buttonVariants({ variant: "primary", size: "lg" }), "sm:px-7")}>
              Book your slot
            </TLink>
          ) : (
            <TLink to="/signin" className={cn(buttonVariants({ variant: "primary", size: "lg" }), "sm:px-7")}>
              Sign in and pick a slot
            </TLink>
          )}
          <p className="text-small text-ink-2">Booking opens when your instructor sets the dates.</p>
        </div>
      </div>
    </section>
  );
}
