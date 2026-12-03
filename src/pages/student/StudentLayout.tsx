import { Suspense, useEffect, useRef } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import { prefetchWhenIdle, type RouteKey } from "@/lib/routes";
import { TLink } from "@/components/nav/TLink";
import { PageTransition } from "@/components/nav/PageTransition";
import { PageFallback, RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import { Icon, type IconName } from "@/components/ui/Icon";
import { SkipLink } from "@/components/ui/SkipLink";
import { ToastProvider } from "@/components/ui/Toast";
import { initials } from "@/lib/format";
import {
  prefetchBook,
  prefetchRatingDay,
  prefetchStudent,
  useMyMessages,
  useNotifications,
  useStudentSessionKeeper,
} from "@/lib/queries/student";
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

const tabs = (unreadMessages: number, unreadActivity: number): Tab[] => [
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
  {
    label: "Messages",
    to: "/dashboard/messages",
    icon: "message",
    route: "studentMessages",
    match: (p) => p.startsWith("/dashboard/messages"),
    unread: unreadMessages,
    prefetch: () => prefetchStudent("messages"),
  },
];

/**
 * Student shell. Phone first: app bar, page, five-tab bar (56 px). From 1024 px a
 * centered column with a left nav instead of the tab bar.
 */
export default function StudentLayout() {
  // Session upkeep: expiry tick, 5-minute session_check, any 401 back to the PIN step.
  const session = useStudentSessionKeeper();
  const location = useLocation();
  const { pathname } = location;
  const messages = useMyMessages();
  const notifications = useNotifications();
  // Remember that this mount had a session, so losing it reads as "session ended", not "please sign in".
  const hadSession = useRef(false);
  if (session) hadSession.current = true;

  const items = tabs(messages.data?.unread_count ?? 0, notifications.data?.unread_count ?? 0);
  const current = items.findIndex((t) => t.match(pathname.replace(/\/+$/, "") || "/"));

  useEffect(() => {
    prefetchWhenIdle(items.map((t) => t.route));
    // Tabs are static; warm them once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!session) {
    return (
      <Navigate
        to="/"
        replace
        state={{ from: pathname + location.search, reason: hadSession.current ? "session_expired" : undefined }}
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
        <div className="mx-auto max-w-[430px] lg:max-w-5xl lg:px-8">
          <header className="box-content flex h-14 items-center gap-3 border-b border-border pl-5 pr-3 pt-[env(safe-area-inset-top)] lg:px-0">
            <TLink to="/dashboard" className="text-body font-semibold tracking-[-0.005em] no-underline" translate="no">
              PeerFeedback
            </TLink>
            <span className="mr-auto truncate text-small text-muted-foreground">{student.section_name}</span>
            <TLink
              to="/dashboard/profile"
              aria-label={`Profile and settings for ${student.display_name}`}
              className="grid h-11 w-11 flex-none place-items-center rounded-full no-underline"
            >
              <span className="grid h-8 w-8 place-items-center rounded-full border border-border bg-paper-2 text-label font-semibold text-foreground">
                {initials(student.display_name)}
              </span>
            </TLink>
          </header>

          <div className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10">
            <nav aria-label="Main" className="hidden lg:block">
              <ul role="list" className="sticky top-0 flex flex-col gap-0.5 pt-7">
                {items.map((t, i) => (
                  <li key={t.to}>
                    <TLink
                      to={t.to}
                      prefetchData={t.prefetch}
                      aria-current={i === current ? "page" : undefined}
                      className={cn(
                        "flex h-9 items-center gap-3 rounded px-2.5 text-small font-medium no-underline",
                        "transition-[background-color,color] duration-1 ease-out",
                        i === current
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
              className="pointer-events-none absolute -top-px left-0 h-0.5 w-1/5 transition-[transform,opacity] duration-2 ease-out"
              style={{ transform: `translate3d(${Math.max(current, 0) * 100}%, 0, 0)`, opacity: current < 0 ? 0 : 1 }}
            >
              <span className="mx-[22%] block h-full bg-foreground" />
            </span>
            <ul role="list" className="grid grid-cols-5">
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
