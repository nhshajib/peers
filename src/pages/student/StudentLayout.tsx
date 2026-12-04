import { Suspense, useEffect, useRef } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import { prefetchWhenIdle, type RouteKey } from "@/lib/routes";
import { TLink } from "@/components/nav/TLink";
import { PageTransition } from "@/components/nav/PageTransition";
import { PageFallback, RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import { Icon, type IconName } from "@/components/ui/Icon";
import { SkipLink } from "@/components/ui/SkipLink";
import { Wordmark } from "@/components/brand/Logo";
import { ToastProvider } from "@/components/ui/Toast";
import {
  prefetchBook,
  prefetchRatingDay,
  prefetchStudent,
  resetSignedOutOnPurpose,
  useNotifications,
  useStudentSessionKeeper,
  wasSignedOutOnPurpose,
} from "@/lib/queries/student";
import { AccountSheet, accountLinks } from "./AccountSheet";
import { getStudentSession } from "@/lib/session/studentSession";
import { getSubmitCode } from "@/lib/session/submitCode";

type Tab = {
  label: string;
  to: string;
  icon: IconName;
  route: RouteKey;
  match: (path: string) => boolean;
  unread?: number;
  /** Warms the tab's data on hover, focus or touch (TLink.prefetchData). */
  prefetch?: () => void;
};

const prefetchRate = () => prefetchRatingDay(getSubmitCode(getStudentSession()?.student.id)?.code);

const tabs = (unreadActivity: number): Tab[] => [
  { label: "Home", to: "/dashboard", icon: "home", route: "studentHome", match: (p) => p === "/dashboard", unread: unreadActivity, prefetch: () => prefetchStudent("stats") },
  { label: "Rate", to: "/dashboard/submit-feedback", icon: "rate", route: "submitFeedback", match: (p) => p.startsWith("/dashboard/submit-feedback"), prefetch: prefetchRate },
  {
    label: "Book",
    to: "/dashboard/book-slot",
    icon: "calendar",
    route: "bookSlot",
    match: (p) => p.startsWith("/dashboard/book-slot") || p.startsWith("/dashboard/manage-bookings"),
    prefetch: () => prefetchBook(),
  },
  { label: "Feedback", to: "/dashboard/feedback", icon: "inbox", route: "myFeedback", match: (p) => p.startsWith("/dashboard/feedback"), prefetch: () => prefetchStudent("feedback") },
];

/**
 * Student shell. Phone first: app bar, page, four-tab bar (56 px). From 1024 px a
 * centered column with a left nav instead of the tab bar.
 */
export default function StudentLayout() {
  // Session upkeep: expiry tick, 5-minute session_check, any 401 back to the PIN step.
  const session = useStudentSessionKeeper();
  const location = useLocation();
  const { pathname } = location;
  const notifications = useNotifications();
  // Remember that this mount had a session, so losing it reads as "session ended", not "please sign in".
  const hadSession = useRef(false);
  if (session) {
    hadSession.current = true;
    resetSignedOutOnPurpose();
  }

  const items = tabs(notifications.data?.unread_count ?? 0);
  const current = items.findIndex((t) => t.match(pathname.replace(/\/+$/, "") || "/"));
  // The sidebar lists Your bookings itself, so there the Book item steps back on that page.
  const sideCurrent = accountLinks.some((l) => pathname.startsWith(l.to)) ? -1 : current;

  useEffect(() => {
    prefetchWhenIdle(items.map((t) => t.route));
    // Tabs are static; warm them once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!session) {
    return (
      <Navigate
        to="/signin"
        replace
        state={
          wasSignedOutOnPurpose()
            ? undefined
            : { from: pathname + location.search, reason: hadSession.current ? "session_expired" : undefined }
        }
      />
    );
  }

  const student = session.student;

  return (
    // The toast viewport sits outside the page div, so the tab-bar height is set on a wrapper both share.
    <div className="[--pf-bottom-bar:56px] lg:[--pf-bottom-bar:0px]">
    <ToastProvider>
      <div className="min-h-dvh pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <SkipLink />
        <div className="mx-auto max-w-[430px] lg:max-w-[1240px] lg:px-8">
          <header className="box-content flex h-14 items-center gap-3 border-b border-border pl-5 pr-3 pt-[env(safe-area-inset-top)] lg:px-0">
            <TLink to="/dashboard" aria-label="PeerFeedback home" className="inline-flex min-h-11 items-center no-underline">
              <Wordmark />
            </TLink>
            <span className="mr-auto truncate pl-1 text-small text-muted-foreground">{student.section_name}</span>
            <AccountSheet student={student} />
          </header>

          <div className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10">
            <nav aria-label="Main" className="hidden lg:block">
              <div className="sticky top-0 pt-7">
              <ul role="list" className="flex flex-col gap-0.5">
                {items.map((t, i) => (
                  <li key={t.to}>
                    <TLink
                      to={t.to}
                      prefetchData={t.prefetch}
                      aria-current={i === sideCurrent ? "page" : undefined}
                      className={cn(
                        "flex h-9 items-center gap-3 rounded px-2.5 text-small font-medium no-underline",
                        "transition-[background-color,color] duration-1 ease-out",
                        i === sideCurrent
                          ? "bg-card font-semibold text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]"
                          : "text-ink-2 hover:bg-accent hover:text-foreground",
                      )}
                    >
                      <Icon name={t.icon} size={18} />
                      {t.label}
                      {t.unread ? <span className="tnum ml-auto text-caption font-semibold text-ink-2">{t.unread} unread</span> : null}
                    </TLink>
                  </li>
                ))}
              </ul>
              <ul role="list" aria-label="Account" className="mt-6 flex flex-col gap-0.5 border-t border-border pt-4">
                {accountLinks.map((l) => {
                  const here = pathname.startsWith(l.to);
                  return (
                    <li key={l.to}>
                      <TLink
                        to={l.to}
                        prefetchData={l.prefetch}
                        aria-current={here ? "page" : undefined}
                        className={cn(
                          "flex h-9 items-center gap-3 rounded px-2.5 text-small no-underline",
                          "transition-[background-color,color] duration-1 ease-out",
                          here
                            ? "bg-card font-semibold text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]"
                            : "font-medium text-ink-2 hover:bg-accent hover:text-foreground",
                        )}
                      >
                        <Icon name={l.icon} size={18} />
                        {l.label}
                      </TLink>
                    </li>
                  );
                })}
              </ul>
              </div>
            </nav>

            <main
              id="main"
              tabIndex={-1}
              className="min-w-0 pb-[calc(var(--pf-bottom-bar)+env(safe-area-inset-bottom)+32px)] focus:outline-none lg:pb-16"
            >
              <PageTransition>
                <RouteErrorBoundary>
                  <Suspense fallback={<PageFallback />}>
                    <Outlet />
                  </Suspense>
                </RouteErrorBoundary>
              </PageTransition>
            </main>
          </div>
        </div>

        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-[430px] border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <div className="relative">
            {/* One bar that slides between tabs (transform only, 200 ms). */}
            <span
              aria-hidden="true"
              data-testid="tab-indicator"
              className="pointer-events-none absolute -top-px left-0 h-0.5 transition-[transform,opacity] duration-2 ease-out"
              style={{
                width: `${100 / items.length}%`,
                transform: `translate3d(${Math.max(current, 0) * 100}%, 0, 0)`,
                opacity: current < 0 ? 0 : 1,
              }}
            >
              <span className="mx-[22%] block h-full bg-foreground" />
            </span>
            <ul role="list" className="grid grid-cols-4">
            {items.map((t, i) => (
              <li key={t.to}>
                <TLink
                  to={t.to}
                  prefetchData={t.prefetch}
                  aria-current={i === current ? "page" : undefined}
                  className={cn(
                    "relative flex h-14 flex-col items-center justify-center gap-1 text-caption no-underline",
                    "transition-[color] duration-1 ease-out",
                    i === current ? "font-semibold text-foreground" : "font-medium text-muted-foreground",
                  )}
                >
                  <Icon name={t.icon} size={22} />
                  {t.label}
                  {t.unread ? (
                    <span className="tnum absolute left-[calc(50%+6px)] top-1.5 h-[18px] min-w-[18px] rounded-full bg-foreground px-1 text-center text-caption font-semibold leading-[18px] text-background">
                      <span className="sr-only">, </span>
                      {t.unread}
                      <span className="sr-only"> unread</span>
                    </span>
                  ) : null}
                </TLink>
              </li>
            ))}
            </ul>
          </div>
        </nav>
      </div>
    </ToastProvider>
    </div>
  );
}
