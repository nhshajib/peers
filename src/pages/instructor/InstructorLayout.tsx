import { pendingFactor } from "@/lib/mfa";
import { IdleTimeout } from "./IdleTimeout";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isApiError, onUnauthorized } from "@/lib/api/http";
import { ik, setSelectedSection, useCurrentSection, useInstructorAuth } from "@/lib/queries/instructor";
import { prefetchWhenIdle } from "@/lib/routes";
import { PageTransition } from "@/components/nav/PageTransition";
import { PageFallback, RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import { Wordmark } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Icon } from "@/components/ui/Icon";
import { SkipLink } from "@/components/ui/SkipLink";
import { ToastProvider } from "@/components/ui/Toast";
import { loadSectionSwitcher, mainNav, SidebarBody, type SidebarProps } from "./sidebar";

const loadMobileMenu = () => import("./MobileMenu");
const MobileMenu = lazy(loadMobileMenu);
const loadPalette = () => import("./CommandPalette");
const CommandPalette = lazy(() => loadPalette().then((m) => ({ default: m.CommandPalette })));

type Leave = "session_expired" | "signed_out" | "idle";

/** Edge functions that carry the instructor JWT: a 401 from any of them means the session is gone. */
const JWT_FUNCTIONS = new Set(["instructor-api", "ai-insights", "super-admin"]);

/**
 * Instructor shell and session guard. No Supabase session: back to /instructor (remembering
 * the page). A 401 from an instructor call: sign out on this browser and go back with
 * "Your session ended". Sections and pending counts come from batch_init (React Query).
 * From 1024 px: a 264 px sidebar; below, a top bar with a Menu sheet.
 */
export default function InstructorLayout() {
  const { pathname, search } = useLocation();
  const auth = useInstructorAuth();
  const { section, sections, init } = useCurrentSection();
  const qc = useQueryClient();
  const [ended, setEnded] = useState<Leave | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  // Set before signing out, so the redirect that follows the SIGNED_OUT event knows why.
  const leaving = useRef<Leave | null>(null);

  const leave = useCallback(
    async (reason: Leave) => {
      if (leaving.current) return;
      leaving.current = reason;
      if (reason === "signed_out") setSigningOut(true);
      try {
        // Global sign-out revokes the refresh token; if that call fails, still forget it here.
        const { error } = reason !== "session_expired" ? await supabase.auth.signOut() : { error: true };
        if (error) await supabase.auth.signOut({ scope: "local" });
      } catch {
        await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      }
      qc.removeQueries({ queryKey: ik.all });
      setEnded(reason);
    },
    [qc],
  );

  // Any instructor call answering 401 ends the session, except a wrong password typed to confirm
  // something (vault.reveal answers 401 invalid_credentials while the session is fine).
  useEffect(
    () =>
      onUnauthorized((err, fn) => {
        if (JWT_FUNCTIONS.has(fn) && err.code !== "invalid_credentials") void leave("session_expired");
      }),
    [leave],
  );
  useEffect(() => {
    if (isApiError(init.error) && init.error.status === 401) void leave("session_expired");
  }, [init.error, leave]);

  // Two-step sign-in not finished on this session (a tab restored after the password step, or the
  // server answered mfa_required): back to the code step.
  const [mfaPending, setMfaPending] = useState(false);
  useEffect(() => {
    if (auth.status !== "signed_in") return;
    let live = true;
    void pendingFactor().then((f) => live && f && setMfaPending(true));
    return () => {
      live = false;
    };
  }, [auth.status]);
  useEffect(() => {
    if (isApiError(init.error) && init.error.code === "mfa_required") setMfaPending(true);
  }, [init.error]);

  const onIdle = useCallback(() => void leave("idle"), [leave]);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMounted, setPaletteMounted] = useState(false);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteMounted(true);
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);

  // Close the sheet after navigating (adjusting state during render, no effect).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (menuOpen) setMenuOpen(false);
  }

  useEffect(() => {
    loadSectionSwitcher().catch(() => {});
    prefetchWhenIdle(mainNav().map((n) => n.route));
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    (w.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500)))(() => {
      loadMobileMenu().catch(() => {});
    });
  }, []);

  if (mfaPending && !ended) {
    return <Navigate to="/instructor" replace state={{ mode: "mfa", from: pathname + search }} />;
  }

  if (ended || auth.status === "signed_out") {
    const why = ended ?? leaving.current;
    const state = why === "signed_out" ? { reason: why } : { from: pathname + search, reason: why ?? undefined };
    return <Navigate to="/instructor" replace state={state} />;
  }

  const data = init.data;
  const paletteKey = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";
  const current = data?.semesters.find((s) => s.is_current);
  const sidebarProps: SidebarProps = {
    pathname,
    section,
    sections,
    loading: auth.status === "loading" || init.isPending,
    onSectionChange: setSelectedSection,
    counts: {
      requests: (data?.pending.pin_resets ?? 0) + (data?.pending.name_corrections ?? 0),
      reported: data?.pending.reported_feedback ?? 0,
    },
    me: data
      ? {
          name: data.profile.display_name?.trim() || data.profile.email || "Instructor",
          email: data.profile.email,
          courseLabel: current?.name,
        }
      : null,
    onSignOut: () => void leave("signed_out"),
    signingOut,
    superAdmin: !!data?.is_super_admin,
  };

  const failed = init.isError && !(isApiError(init.error) && init.error.status === 401);

  return (
    <ToastProvider>
      <SkipLink />
      {auth.status === "signed_in" ? <IdleTimeout onTimeout={onIdle} /> : null}
      <div className="min-h-dvh lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
        <aside
          aria-label="Instructor"
          className="sticky top-0 hidden h-dvh flex-col gap-5 overflow-y-auto border-r border-border bg-paper-2 px-4 py-5 lg:flex"
        >
          <span className="px-2 pt-1.5">
            <Wordmark />
          </span>
          <button
            type="button"
            onPointerEnter={() => loadPalette().catch(() => {})}
            onClick={() => {
              setPaletteMounted(true);
              setPaletteOpen(true);
            }}
            className="flex h-10 items-center gap-2 rounded-md border border-input bg-card px-3 text-small text-ink-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon name="search" size={16} />
            <span className="mr-auto">Search</span>
            <kbd className="font-sans text-small">{paletteKey}</kbd>
          </button>
          <SidebarBody {...sidebarProps} />
        </aside>

        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background pl-4 pr-2 pt-[env(safe-area-inset-top)] lg:hidden">
          <Wordmark />
          <span className="tnum mr-auto min-w-0 truncate text-small text-muted-foreground">{section?.name ?? ""}</span>
          <Button
            variant="ghost"
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            onPointerEnter={() => loadMobileMenu().catch(() => {})}
            onClick={() => {
              setMenuMounted(true);
              setMenuOpen(true);
            }}
            className="px-3"
          >
            <Icon name="menu" size={20} />
            Menu
          </Button>
        </header>
        {paletteMounted ? (
          <Suspense fallback={null}>
            <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} superAdmin={!!data?.is_super_admin} />
          </Suspense>
        ) : null}
        {menuMounted ? (
          <Suspense fallback={null}>
            <MobileMenu open={menuOpen} onOpenChange={setMenuOpen} {...sidebarProps} />
          </Suspense>
        ) : null}

        <main id="main" tabIndex={-1} className="min-w-0 px-5 pb-12 pt-6 focus:outline-none lg:px-10 lg:pb-16 lg:pt-8">
          {auth.status === "loading" ? (
            <PageFallback />
          ) : failed ? (
            <div className="max-w-[560px] py-6">
              <h1 className="text-h1">Your courses did not load</h1>
              <ErrorState onRetry={() => init.refetch()}>
                Couldn’t load your sections. Check your connection and try again.
              </ErrorState>
            </div>
          ) : (
            <PageTransition>
              <RouteErrorBoundary>
                <Suspense fallback={<PageFallback />}>
                  <Outlet />
                </Suspense>
              </RouteErrorBoundary>
            </PageTransition>
          )}
        </main>
      </div>
    </ToastProvider>
  );
}
