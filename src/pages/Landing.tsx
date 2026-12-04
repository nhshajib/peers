import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { prefetchWhenIdle } from "@/lib/routes";
import { getStudentSession, type StudentSession } from "@/lib/session/studentSession";
import { TLink } from "@/components/nav/TLink";
import { Wordmark } from "@/components/brand/Logo";
import { buttonVariants } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SkipLink } from "@/components/ui/SkipLink";
import { HeroMoment } from "./home/HeroMoment";
import { SignInCard } from "./home/SignInCard";

/**
 * `/`: one screen. An ink band says what PeerFeedback is for a student (one headline,
 * one paragraph, one product moment that plays once) and the student sign-in sits beside
 * it on wide screens, right under it on phones. The band's lower edge is a stage edge:
 * on wide screens the rating card hangs over it and the slot ticket feeds out of it, and
 * the sign-in card overlaps it from the right.
 *
 * `/signin` redirects here (keeping `state.from` and `state.reason`), so the dashboard
 * guard and the session keeper land students on this form. A signed-in student sees the
 * way to the dashboard in place of the form.
 */

// One column grid for every row, so header, hero, card and footer share edges.
// Phone: 20 px gutters (32 from 640 px). Wide: the hero column, a 48 px gap and a 400 px
// sign-in column; from 1280 px a 64 px gap and 440 px.
const cols =
  "grid grid-cols-[20px_minmax(0,1fr)_20px] sm:grid-cols-[32px_minmax(0,1fr)_32px] lg:grid-cols-[minmax(40px,1fr)_minmax(0,660px)_48px_400px_minmax(40px,1fr)] xl:grid-cols-[minmax(40px,1fr)_minmax(0,660px)_64px_440px_minmax(40px,1fr)]";

export default function Landing() {
  // Read once: signing in on this page must not swap the form out during the success tick.
  const [session] = useState<StudentSession | null>(getStudentSession);

  useEffect(() => {
    document.title = "PeerFeedback: rate speeches and book your slot";
    // Where a student goes next, either way: the dashboard.
    prefetchWhenIdle(["studentLayout", "studentHome"]);
    return () => {
      document.title = "PeerFeedback";
    };
  }, []);

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <SkipLink />
      <header data-theme="dark" className={cn(cols, "bg-band pt-[env(safe-area-inset-top)] text-foreground")}>
        <div className="col-start-2 flex h-14 items-center gap-3 lg:col-[2/5] lg:h-[72px]">
          <span className="mr-auto">
            <Wordmark />
          </span>
          <TLink
            to="/instructor"
            className="-mr-2 inline-flex min-h-11 items-center rounded px-2 text-small text-ink-2 no-underline transition-colors duration-1 ease-out hover:text-foreground"
          >
            Instructor sign in
          </TLink>
        </div>
      </header>

      <main id="main" tabIndex={-1} className={cn(cols, "flex-1 grid-rows-[auto_1fr] focus:outline-none")}>
        {/* The band continues under the hero and stops 128 px short on wide screens (HeroMoment EDGE). */}
        <div aria-hidden="true" className="col-[1/-1] row-start-1 bg-band lg:mb-32" />

        <section
          data-theme="dark"
          aria-labelledby="home-h"
          className="col-start-2 row-start-1 min-w-0 pb-6 pt-3 text-foreground sm:pt-6 lg:pb-0 lg:pt-10"
        >
          <div className="pf-stagger">
            <h1
              id="home-h"
              className="pf-lcp max-w-[15ch] text-[30px] leading-[34px] tracking-[-0.02em] sm:text-[42px] sm:leading-[46px] lg:text-[clamp(46px,4.2vw,60px)] lg:leading-[1.06] lg:tracking-[-0.025em]"
            >
              Rate today’s speeches, then book your own
            </h1>
            <p
              style={{ ["--i" as string]: 1 }}
              className="mt-3 max-w-[48ch] text-ink-2 sm:text-[18px] sm:leading-7 lg:mt-5"
            >
              Enter the class code, rate each classmate who speaks, and the day counts toward your grade. Read the feedback
              left for you and book the slot you speak in.
            </p>
          </div>
          <HeroMoment className="mt-5 sm:mt-6 lg:mt-10" />
        </section>

        <section
          aria-label={session ? "Your account" : "Student sign in"}
          className={cn(
            // Phones: tall enough that the footer starts below the fold, so the form growing as
            // sections load never moves anything on screen (CLS).
            // Once the student is past step 1 the form gets a full screen, so it can rise to the top.
            "col-start-2 row-start-2 min-h-[480px] w-full min-w-0 max-w-[480px] self-start pb-10 pt-6 has-[[data-rise]]:min-h-[calc(100dvh-12px)]",
            "lg:col-start-4 lg:row-[1/3] lg:mt-6 lg:min-h-0 lg:max-w-none lg:has-[[data-rise]]:min-h-0 lg:rounded-lg lg:border lg:border-border lg:bg-card lg:p-8 lg:shadow-overlay",
          )}
        >
          {session ? <SignedIn session={session} /> : <SignInCard />}
        </section>
      </main>

      <footer className={cn(cols, "border-t border-border")}>
        <div className="col-start-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 text-small lg:col-[2/5]">
          <span className="text-ink-2">COMM 1100 public speaking</span>
          <nav aria-label="Legal" className="-mr-2 flex gap-1">
            <TLink to="/privacy" className="inline-flex min-h-11 items-center px-2 text-ink-2 underline-offset-[3px] hover:text-foreground hover:underline">
              Privacy
            </TLink>
            <TLink to="/terms" className="inline-flex min-h-11 items-center px-2 text-ink-2 underline-offset-[3px] hover:text-foreground hover:underline">
              Terms
            </TLink>
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** A student already signed in on this browser: their name and the way in. */
function SignedIn({ session }: { session: StudentSession }) {
  const s = session.student;
  return (
    <div className="pf-step-in">
      <p className="flex items-center gap-1.5 text-small font-semibold text-success">
        <Icon name="check-circle" size={16} />
        Signed in on this browser
      </p>
      <h2 className="mt-3 font-display text-h1">{s.display_name}</h2>
      <p className="mt-1 text-ink-2">{s.section_name}. You stay signed in until midnight tonight.</p>
      <TLink to="/dashboard" className={cn(buttonVariants({ variant: "primary", size: "lg", block: true }), "mt-6")}>
        Go to your dashboard
      </TLink>
    </div>
  );
}
