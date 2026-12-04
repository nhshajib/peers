import { useEffect, useRef, useState, type ComponentType } from "react";
import { cn } from "@/lib/utils";
import { useReveal } from "@/lib/motion";
import { prefetchWhenIdle } from "@/lib/routes";
import { getStudentSession } from "@/lib/session/studentSession";
import { TLink } from "@/components/nav/TLink";
import { Wordmark } from "@/components/brand/Logo";
import { buttonVariants } from "@/components/ui/Button";
import { SkipLink } from "@/components/ui/SkipLink";
import { HeroDemo } from "./landing/HeroDemo";
import { DeskPreview, FeedbackPreview, GradePreview, RatePreview, TicketPreview } from "./landing/Previews";

/**
 * `/`: the public landing. A deep-ink hero with a live product demo (the seat map and
 * the rating card, built from the real components), how a class day works, what
 * students and instructors do, and a closing call to sign in.
 * A signed-in student sees "Go to your dashboard" instead of the sign-in actions.
 */

type Feature = { id: string; title: string; body: string; Preview: ComponentType };

const STUDENT_FEATURES: Feature[] = [
  {
    id: "rate",
    title: "Rate a classmate in under a minute",
    body: "Five criteria, one tap each, from Needs work to Excellent, and a comment if you have one. The next presenter is ready as soon as you submit.",
    Preview: RatePreview,
  },
  {
    id: "grade",
    title: "See your participation add up",
    body: "A day counts when you rate at least one presenter. Ten counted days is full participation credit, and the ring shows exactly where you stand.",
    Preview: GradePreview,
  },
  {
    id: "feedback",
    title: "Read the feedback on your speech",
    body: "When your instructor releases it, you see the average for each criterion and what your classmates wrote, with new comments marked.",
    Preview: FeedbackPreview,
  },
  {
    id: "book",
    title: "Book your slot like a seat",
    body: "Pick a date, tap an open slot and it is held for you while you confirm. Seats change live as classmates book, and your ticket keeps the confirmation code.",
    Preview: TicketPreview,
  },
];

const INSTRUCTOR_FEATURES = [
  { title: "Class day", body: "Show the submit code, watch ratings come in and see which presenters still need them." },
  { title: "Roster", body: "Import the class list, reset a PIN when someone forgets it and approve name fixes." },
  { title: "Release feedback", body: "Review comments the filter held back, then release feedback to the presenters you choose." },
  { title: "Insights", body: "Participation by student and speech type, so you can see who is falling behind before it is late." },
];

const STEPS = [
  { title: "Sign in with your PIN", body: "Pick your section and your name, then the 4-digit PIN you chose. You stay signed in until midnight." },
  { title: "Enter the code from class", body: "Your instructor shows a code on the screen. Enter it and rate each presenter on five criteria." },
  { title: "Book, then read your feedback", body: "Pick your speaking slot when booking opens. After your speech, the feedback shows up on your dashboard." },
];

export default function Landing() {
  const [signedIn] = useState(() => !!getStudentSession());
  const pageRef = useReveal<HTMLDivElement>();

  useEffect(() => {
    prefetchWhenIdle(signedIn ? ["studentLayout", "studentHome"] : ["signin"]);
  }, [signedIn]);

  return (
    <div ref={pageRef} className="min-h-dvh pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <SkipLink />
      <div data-theme="dark" className="bg-band text-foreground">
        <header className="mx-auto box-content flex h-16 max-w-[1200px] items-center gap-3 px-5 pt-[env(safe-area-inset-top)] lg:px-10">
          <TLink to="/" className="-ml-1 inline-flex min-h-11 items-center rounded px-1 no-underline" aria-label="PeerFeedback home">
            <Wordmark />
          </TLink>
          <nav aria-label="Sign in" className="ml-auto flex items-center gap-1 sm:gap-2">
            {signedIn ? (
              <TLink to="/dashboard" className={buttonVariants({ variant: "secondary", size: "md" })}>
                Go to your dashboard
              </TLink>
            ) : (
              <>
                <TLink
                  to="/instructor"
                  aria-label="Instructor sign in"
                  className="inline-flex min-h-11 items-center rounded px-2.5 text-small font-medium text-ink-2 no-underline transition-colors duration-1 ease-out hover:text-foreground"
                >
                  Instructor<span className="hidden sm:inline">&nbsp;sign in</span>
                </TLink>
                <TLink to="/signin" aria-label="Student sign in" className={buttonVariants({ variant: "secondary", size: "md" })}>
                  <span className="hidden sm:inline">Student sign in</span>
                  <span className="sm:hidden">Sign in</span>
                </TLink>
              </>
            )}
          </nav>
        </header>
      </div>

      <main id="main" tabIndex={-1} className="focus:outline-none">
        {/* ---------- Hero ---------- */}
        <section data-theme="dark" aria-labelledby="hero-h" className="bg-band text-foreground">
          <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 pb-16 pt-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16 lg:px-10 lg:pb-28 lg:pt-16">
            <div className="pf-stagger">
              <h1
                id="hero-h"
                style={{ ["--i" as string]: 0 }}
                className="font-display text-[40px] leading-[44px] tracking-[-0.02em] sm:text-display-l lg:text-display-xl"
              >
                Feedback for every speech, a slot for every speaker
              </h1>
              <p style={{ ["--i" as string]: 1 }} className="mt-6 max-w-[36rem] text-[18px] leading-[28px] text-ink-2 lg:text-lead">
                Students rate classmates with the code shown in class, watch their participation days add up and pick a speaking
                slot the way you pick a seat. Instructors run the class day and release the feedback.
              </p>
              <div style={{ ["--i" as string]: 2 }} className="mt-8 flex flex-col gap-3 sm:flex-row">
                {signedIn ? (
                  <TLink to="/dashboard" className={buttonVariants({ variant: "primary", size: "lg" })}>
                    Go to your dashboard
                  </TLink>
                ) : (
                  <>
                    <TLink to="/signin" className={buttonVariants({ variant: "primary", size: "lg" })}>
                      Student sign in
                    </TLink>
                    <TLink to="/instructor" className={buttonVariants({ variant: "secondary", size: "lg" })}>
                      Instructor sign in
                    </TLink>
                  </>
                )}
              </div>
            </div>
            <div className="min-w-0">
              <HeroDemo />
            </div>
          </div>
        </section>

        {/* ---------- How a class day works ---------- */}
        <section aria-labelledby="how-h" className="border-b border-border">
          <div className="mx-auto max-w-[1200px] px-5 py-20 lg:px-10 lg:py-28">
            <h2 id="how-h" className="max-w-[20ch] font-display text-display-s lg:text-display-m">
              How a class day works
            </h2>
            <ol className="mt-10 grid gap-10 lg:mt-14 lg:grid-cols-3 lg:gap-12">
              {STEPS.map((s, i) => (
                <li key={s.title} data-reveal style={{ ["--i" as string]: i }} className="border-t border-foreground pt-5">
                  <span className="tnum block font-display text-[40px] leading-[44px] text-ink-2" aria-hidden="true">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 text-[20px] font-semibold leading-7">
                    <span className="sr-only">Step {i + 1}: </span>
                    {s.title}
                  </h3>
                  <p className="mt-2 max-w-[38ch] text-ink-2">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ---------- For students ---------- */}
        <StudentFeatures />

        {/* ---------- For instructors ---------- */}
        <section aria-labelledby="ins-h" className="border-t border-border bg-paper-2/60">
          <div className="mx-auto max-w-[1200px] px-5 py-20 lg:px-10 lg:py-28">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-end lg:gap-16">
              <h2 id="ins-h" className="font-display text-display-s lg:text-display-m">
                For instructors
              </h2>
              <p className="max-w-[36rem] text-[18px] leading-[28px] text-ink-2">
                Open the day with a code, see ratings arrive per presenter, check what the comment filter held back and release
                feedback when you are ready.
              </p>
            </div>
            <div className="mt-12 lg:mt-14" aria-hidden="true">
              <DeskPreview />
            </div>
            <ul className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-10">
              {INSTRUCTOR_FEATURES.map((f, i) => (
                <li key={f.title} data-reveal style={{ ["--i" as string]: i }}>
                  <h3 className="text-h3">{f.title}</h3>
                  <p className="mt-1.5 text-small text-ink-2">{f.body}</p>
                </li>
              ))}
            </ul>
            <TLink
              to="/instructor"
              className="mt-10 inline-flex min-h-11 items-center font-medium underline decoration-1 underline-offset-[3px]"
            >
              Instructor sign in
            </TLink>
          </div>
        </section>

        {/* ---------- Closing ---------- */}
        <section data-theme="dark" aria-labelledby="end-h" className="bg-band text-foreground">
          <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-5 py-20 lg:flex-row lg:items-end lg:justify-between lg:px-10 lg:py-24">
            <h2 id="end-h" className="max-w-[18ch] font-display text-display-s lg:text-display-l">
              Your next class starts with the code on the screen
            </h2>
            <div className="flex flex-col gap-3 sm:flex-row">
              {signedIn ? (
                <TLink to="/dashboard" className={buttonVariants({ variant: "primary", size: "lg" })}>
                  Go to your dashboard
                </TLink>
              ) : (
                <>
                  <TLink to="/signin" className={buttonVariants({ variant: "primary", size: "lg" })}>
                    Student sign in
                  </TLink>
                  <TLink to="/instructor" className={buttonVariants({ variant: "secondary", size: "lg" })}>
                    Instructor sign in
                  </TLink>
                </>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1200px] flex-col gap-4 px-5 pb-[calc(env(safe-area-inset-bottom)+32px)] pt-8 sm:flex-row sm:items-center sm:justify-between lg:px-10">
        <span className="flex items-center gap-3">
          <Wordmark />
          <span className="text-small text-muted-foreground">COMM 1100</span>
        </span>
        <nav aria-label="Legal" className="-ml-2 flex flex-wrap gap-x-2 text-small">
          <TLink to="/privacy" className="inline-flex min-h-11 items-center px-2 text-ink-2 underline-offset-[3px] hover:text-foreground hover:underline">
            Privacy
          </TLink>
          <TLink to="/privacy#terms" className="inline-flex min-h-11 items-center px-2 text-ink-2 underline-offset-[3px] hover:text-foreground hover:underline">
            Terms
          </TLink>
          <TLink to="/instructor" className="inline-flex min-h-11 items-center px-2 text-ink-2 underline-offset-[3px] hover:text-foreground hover:underline">
            Instructors
          </TLink>
        </nav>
      </footer>
    </div>
  );
}

/**
 * Desktop: the four features scroll on the left while one sticky stage on the right
 * shows the preview for the feature in the middle of the screen (crossfade, 280 ms).
 * Phone: each feature carries its own preview inline.
 */
function StudentFeatures() {
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-feature]") ?? [])];
    if (!items.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.feature));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <section aria-labelledby="stu-h">
      <div className="mx-auto max-w-[1200px] px-5 py-20 lg:px-10 lg:py-28">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-end lg:gap-16">
          <h2 id="stu-h" className="font-display text-display-s lg:text-display-m">
            For students
          </h2>
          <p className="max-w-[36rem] text-[18px] leading-[28px] text-ink-2">
            One sign-in for the whole course. Most of it happens on your phone, in the few minutes after each speech.
          </p>
        </div>
        <div className="mt-12 lg:mt-8 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
          <ol ref={listRef} className="flex flex-col gap-14 lg:gap-0">
            {STUDENT_FEATURES.map((f, i) => (
              <li key={f.id} data-feature={i} className="lg:flex lg:min-h-[62vh] lg:items-center">
                <div
                  className={cn(
                    "border-l-2 pl-5 transition-[border-color] duration-3 ease-out",
                    i === active ? "border-foreground" : "border-border",
                  )}
                >
                  <h3 className="text-[22px] font-semibold leading-7 tracking-[-0.01em]">{f.title}</h3>
                  <p className="mt-2 max-w-[40ch] text-ink-2">{f.body}</p>
                </div>
                <div className="mt-6 lg:hidden" aria-hidden="true">
                  <f.Preview />
                </div>
              </li>
            ))}
          </ol>
          <div className="hidden lg:block" aria-hidden="true">
            <div className="sticky top-[calc(50vh-240px)] grid h-[480px] place-items-center">
              {STUDENT_FEATURES.map((f, i) => (
                <div
                  key={f.id}
                  className={cn(
                    "col-start-1 row-start-1 w-full max-w-[460px] transition-[opacity,transform] duration-3 ease-out",
                    i === active ? "opacity-100" : "pointer-events-none translate-y-2 opacity-0",
                  )}
                >
                  <f.Preview />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
