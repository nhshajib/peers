import { lazy, Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { prefetchWhenIdle } from "@/lib/routes";
import { PageTransition } from "@/components/nav/PageTransition";
import { PageFallback, RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SkipLink } from "@/components/ui/SkipLink";
import { ToastProvider } from "@/components/ui/Toast";
import { mockSections } from "@/dev/mock";
import { loadSectionSwitcher, mainNav, SidebarBody, type SidebarProps } from "./sidebar";

const loadMobileMenu = () => import("./MobileMenu");
const MobileMenu = lazy(loadMobileMenu);

/**
 * Instructor shell. From 1024 px: a 264 px sidebar (wordmark, section switcher, nav with
 * counts that carry their noun, course label, user). Below: a top bar with a Menu sheet.
 */
export default function InstructorLayout() {
  // TODO(InstructorContext): guard with the instructor session (redirect to /instructor) and
  // take sections and counts from React Query. Mock data until then.
  const { pathname } = useLocation();
  const [sectionId, setSectionId] = useState(mockSections[0].id);
  const section = mockSections.find((s) => s.id === sectionId) ?? mockSections[0];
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
    prefetchWhenIdle(mainNav(0).map((n) => n.route));
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    (w.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500)))(() => {
      loadMobileMenu().catch(() => {});
    });
  }, []);

  const sidebarProps: SidebarProps = { pathname, section, onSectionChange: setSectionId };

  return (
    <ToastProvider>
      <SkipLink />
      <div className="min-h-dvh lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
        <aside
          aria-label="Instructor"
          className="sticky top-0 hidden h-dvh flex-col gap-5 overflow-y-auto border-r border-border bg-paper-2 px-4 py-5 lg:flex"
        >
          <span className="px-2 pt-1.5 text-body font-semibold tracking-[-0.005em]" translate="no">
            PeerFeedback
          </span>
          <SidebarBody {...sidebarProps} />
        </aside>

        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background pl-4 pr-2 pt-[env(safe-area-inset-top)] lg:hidden">
          <span className="text-body font-semibold tracking-[-0.005em]" translate="no">
            PeerFeedback
          </span>
          <span className="tnum mr-auto truncate text-small text-muted-foreground">{section.name}</span>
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
        {menuMounted ? (
          <Suspense fallback={null}>
            <MobileMenu open={menuOpen} onOpenChange={setMenuOpen} {...sidebarProps} />
          </Suspense>
        ) : null}

        <main id="main" tabIndex={-1} className="min-w-0 px-4 pb-12 pt-5 focus:outline-none lg:px-10 lg:pb-16 lg:pt-7">
          <PageTransition>
            <RouteErrorBoundary>
              <Suspense fallback={<PageFallback />}>
                <Outlet />
              </Suspense>
            </RouteErrorBoundary>
          </PageTransition>
        </main>
      </div>
    </ToastProvider>
  );
}
