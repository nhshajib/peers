import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Wordmark } from "@/components/brand/Logo";
import { buttonVariants } from "@/components/ui/Button";
import { SkipLink } from "@/components/ui/SkipLink";
import { getStudentSession } from "@/lib/session/studentSession";

const wrap = "mx-auto box-content w-full max-w-[1200px] px-5 sm:px-8 lg:px-10";

/**
 * Any unknown path: a calm page with a ticket for a slot that is not on the running
 * order ("Slot ?"). The header and the content share one grid, so the text lines up
 * with the logo. The ticket itself stays straight (crisp text); only a blank ticket
 * behind it is turned, for the sense of a stub that fell out of the pile.
 */
export default function NotFound() {
  const signedIn = !!getStudentSession();

  useEffect(() => {
    document.title = "Page not found | PeerFeedback";
    return () => {
      document.title = "PeerFeedback";
    };
  }, []);

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <SkipLink />
      <header className={cn(wrap, "flex h-16 items-center pt-[env(safe-area-inset-top)] sm:h-[72px]")}>
        <TLink to="/" aria-label="PeerFeedback home" className="-ml-1 inline-flex min-h-11 items-center rounded px-1 no-underline">
          <Wordmark />
        </TLink>
      </header>
      <main id="main" tabIndex={-1} className="flex flex-1 items-center focus:outline-none">
        <div className={cn(wrap, "grid items-center gap-14 pb-16 pt-6 lg:grid-cols-12 lg:gap-10 lg:pb-24")}>
          <div className="pf-stagger lg:col-span-7">
            <p style={{ ["--i" as string]: 0 }} className="text-small font-medium text-ink-2">
              Page not found
            </p>
            <h1 style={{ ["--i" as string]: 1 }} className="mt-2 max-w-[16ch] text-[clamp(36px,5vw,60px)] leading-[1.05] tracking-[-0.022em]">
              This page is not on the running order
            </h1>
            <p style={{ ["--i" as string]: 2 }} className="mt-5 max-w-[46ch] text-[17px] leading-[27px] text-ink-2">
              The link may be old or mistyped. Your bookings, ratings and feedback are where you left them.
            </p>
            <div style={{ ["--i" as string]: 3 }} className="mt-8 flex flex-col gap-3 sm:flex-row">
              <TLink to={signedIn ? "/dashboard" : "/"} className={buttonVariants({ variant: "primary", size: "lg" })}>
                {signedIn ? "Go to your dashboard" : "Go to the home page"}
              </TLink>
              <TLink to={signedIn ? "/" : "/signin"} className={buttonVariants({ variant: "secondary", size: "lg" })}>
                {signedIn ? "Home page" : "Student sign in"}
              </TLink>
            </div>
          </div>

          <div aria-hidden="true" className="pf-ticket-in relative mx-auto w-full max-w-[340px] lg:col-span-5 lg:mr-0">
            {/* A blank ticket behind, turned a little; the front one stays square for crisp type. */}
            <div className="absolute inset-0 translate-x-3 translate-y-2 rotate-[5deg] rounded-[10px] border border-border bg-paper-2" />
            <div className="pf-ticket relative rounded-[10px] border border-border bg-card shadow-overlay">
              <div className="px-6 pb-5 pt-5">
                <p className="text-small font-medium text-ink-2">Persuasive speech</p>
                <p className="mt-3 flex items-baseline gap-3">
                  <span className="text-small text-ink-2">Slot</span>
                  <span className="font-display text-[72px] leading-[72px] tracking-[-0.03em]">?</span>
                </p>
                <p className="mt-2 text-small text-ink-2">Not on today’s running order</p>
              </div>
              <div className="pf-ticket-perf" />
              <div className="flex items-center justify-between px-6 py-4">
                <span className="text-label text-ink-2">Confirmation code</span>
                <span className="mono text-[17px] font-semibold text-muted-foreground">None</span>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
