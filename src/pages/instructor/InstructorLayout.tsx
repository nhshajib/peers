import { Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { cn } from "@/lib/utils";
import { prefetchWhenIdle, type RouteKey } from "@/lib/routes";
import { TLink } from "@/components/nav/TLink";
import { PageTransition } from "@/components/nav/PageTransition";
import { PageFallback, RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/Dialog";
import { SkipLink } from "@/components/ui/SkipLink";
import { ToastProvider } from "@/components/ui/Toast";
import { mockInstructor, mockSections, type MockSection } from "@/dev/mock";

type NavItem = { label: string; to: string; icon: IconName; route: RouteKey; count?: string };

// Only routes that exist in App.tsx. Bookings, Messages, Coaching insights and Grades
// join this list when their pages and routes land.
const mainNav = (held: number): NavItem[] => [
  { label: "Class day", to: "/instructor/dashboard", icon: "home", route: "instructorDashboard" },
  { label: "Students", to: "/instructor/students", icon: "users", route: "students" },
  { label: "Schedule and codes", to: "/instructor/schedule", icon: "list", route: "schedule" },
  {
    label: "Feedback",
    to: "/instructor/feedback",
    icon: "inbox",
    route: "feedback",
    count: held ? `${held} held` : undefined,
  },
];
const settingsNav: NavItem[] = [
  { label: "Sections and settings", to: "/instructor/sections", icon: "settings", route: "sections" },
];

const isCurrent = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

function NavLinks({ items, pathname }: { items: NavItem[]; pathname: string }) {
  return (
    <ul role="list" className="flex flex-col gap-0.5">
      {items.map((n) => {
        const on = isCurrent(pathname, n.to);
        return (
          <li key={n.to}>
            <TLink
              to={n.to}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex h-11 items-center gap-3 rounded px-2.5 text-small font-medium no-underline lg:h-9",
                "transition-[background-color,color] duration-1 ease-out",
                on
                  ? "bg-card font-semibold text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]"
                  : "text-ink-2 hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon name={n.icon} size={18} />
              <span className="min-w-0 truncate">{n.label}</span>
              {n.count ? <span className="tnum ml-auto whitespace-nowrap text-caption font-semibold text-ink-2">{n.count}</span> : null}
            </TLink>
          </li>
        );
      })}
    </ul>
  );
}

function SectionSwitcher({
  sections,
  current,
  onChange,
}: {
  sections: ReadonlyArray<MockSection>;
  current: MockSection;
  onChange: (id: string) => void;
}) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label={`${current.name}, ${current.meeting}, ${current.room}, ${current.rosterSize} students. Change section`}
        className={cn(
          "grid w-full grid-cols-[1fr_auto] items-center gap-x-2 gap-y-0.5 rounded border border-input bg-card p-3 text-left",
          "transition-[border-color] duration-1 ease-out hover:border-foreground data-[state=open]:border-foreground",
        )}
      >
        <span className="col-span-2 text-label font-medium text-ink-2">Section</span>
        <span className="tnum text-[20px] font-semibold leading-7">{current.name}</span>
        <Icon name="up-down" size={20} className="text-ink-2" />
        <span className="col-span-2 text-label text-ink-2">
          {current.meeting}
          <br />
          {current.room}, {current.rosterSize} students
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="pf-menu z-50 w-[var(--radix-dropdown-menu-trigger-width)] min-w-[232px] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-overlay"
        >
          <Menu.Label className="px-2.5 pb-1 pt-1.5 text-label font-medium text-ink-2">Switch section</Menu.Label>
          <Menu.RadioGroup value={current.id} onValueChange={onChange}>
            {sections.map((s) => (
              <Menu.RadioItem
                key={s.id}
                value={s.id}
                className="grid min-h-11 cursor-pointer grid-cols-[1fr_20px] items-center gap-x-2 rounded px-2.5 py-2 outline-none data-[highlighted]:bg-accent"
              >
                <span className="min-w-0">
                  <span className="tnum block text-small font-semibold">{s.name}</span>
                  <span className="block text-label text-ink-2">
                    {s.meeting}, {s.room}, {s.rosterSize} students
                  </span>
                </span>
                <Menu.ItemIndicator>
                  <Icon name="check" size={18} />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

type SidebarProps = {
  pathname: string;
  section: MockSection;
  onSectionChange: (id: string) => void;
};

function SidebarBody({ pathname, section, onSectionChange }: SidebarProps) {
  const me = mockInstructor;
  return (
    <>
      <SectionSwitcher sections={mockSections} current={section} onChange={onSectionChange} />
      <nav aria-label="Main">
        <NavLinks items={mainNav(me.feedbackHeld)} pathname={pathname} />
        <p className="mb-1 mt-5 px-2.5 text-label font-medium text-muted-foreground">{me.courseLabel}</p>
        <NavLinks items={settingsNav} pathname={pathname} />
      </nav>
      <TLink
        to="/instructor/profile"
        className="mt-auto flex items-center gap-2.5 border-t border-border px-2 pt-3 text-small no-underline"
      >
        <span
          aria-hidden="true"
          className="grid h-8 w-8 flex-none place-items-center rounded-full border border-border bg-card text-caption font-semibold"
        >
          {me.initials}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{me.name}</span>
          <span className="block text-label text-muted-foreground">{me.role}</span>
        </span>
      </TLink>
    </>
  );
}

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

  // Close the sheet after navigating (adjusting state during render, no effect).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (menuOpen) setMenuOpen(false);
  }

  useEffect(() => {
    prefetchWhenIdle(["instructorDashboard", "students", "schedule", "feedback"]);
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

        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background pl-4 pr-2 lg:hidden">
          <span className="text-body font-semibold tracking-[-0.005em]" translate="no">
            PeerFeedback
          </span>
          <span className="tnum mr-auto truncate text-small text-muted-foreground">{section.name}</span>
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <Button variant="ghost" aria-expanded={menuOpen} aria-haspopup="dialog" onClick={() => setMenuOpen(true)} className="px-3">
              <Icon name="menu" size={20} />
              Menu
            </Button>
            <SheetContent aria-describedby={undefined} className="flex flex-col gap-5 bg-paper-2">
              <SheetTitle>Menu</SheetTitle>
              <SidebarBody {...sidebarProps} />
            </SheetContent>
          </Sheet>
        </header>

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
