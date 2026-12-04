import { TLink } from "@/components/nav/TLink";
import { Wordmark } from "@/components/brand/Logo";
import { buttonVariants } from "@/components/ui/Button";
import { SkipLink } from "@/components/ui/SkipLink";
import { getStudentSession } from "@/lib/session/studentSession";

/** Any unknown path: a calm page with a ticket stub for a slot that is not on the running order. */
export default function NotFound() {
  const signedIn = !!getStudentSession();
  return (
    <div className="flex min-h-dvh flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <SkipLink />
      <header className="mx-auto flex min-h-16 w-full max-w-[1200px] items-center px-5 pt-[env(safe-area-inset-top)] lg:px-10">
        <TLink to="/" aria-label="PeerFeedback home" className="inline-flex min-h-11 items-center no-underline">
          <Wordmark />
        </TLink>
      </header>
      <main id="main" tabIndex={-1} className="flex flex-1 items-center overflow-x-clip focus:outline-none">
        <div className="mx-auto grid w-full max-w-[1000px] items-center gap-12 px-5 py-12 lg:grid-cols-[minmax(0,1fr)_340px] lg:px-10">
          <div className="pf-stagger">
            <p style={{ ["--i" as string]: 0 }} className="text-small font-medium text-ink-2">
              Page not found
            </p>
            <h1 style={{ ["--i" as string]: 1 }} className="mt-2 font-display text-[36px] leading-[42px] tracking-[-0.02em] lg:text-display-l">
              This page is not on the running order
            </h1>
            <p style={{ ["--i" as string]: 2 }} className="mt-4 max-w-[46ch] text-ink-2">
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
          <div aria-hidden="true" className="pf-ticket-in mx-auto w-full max-w-[340px] rotate-[-3deg]">
            <div className="pf-ticket rounded-lg border border-border bg-card">
              <div className="px-5 pb-5 pt-4">
                <p className="text-small font-medium text-ink-2">Speaking slot</p>
                <p className="tnum mt-1 font-display text-[64px] leading-[64px] tracking-[-0.03em]">404</p>
                <p className="mt-1 text-small text-ink-2">Not on today’s running order</p>
              </div>
              <div className="pf-ticket-perf" />
              <div className="px-5 py-4">
                <p className="text-label text-ink-2">Confirmation code</p>
                <p className="mono text-[24px] font-semibold leading-8 text-muted-foreground line-through decoration-1">NOTFOUND</p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
