import { lazy, Suspense } from "react";
import { cn } from "@/lib/utils";
import type { RouteKey } from "@/lib/routes";
import { TLink } from "@/components/nav/TLink";
import { Icon, type IconName } from "@/components/ui/Icon";
import { mockInstructor, mockSections, type MockSection } from "@/dev/mock";

export type NavItem = { label: string; to: string; icon: IconName; route: RouteKey; count?: string };

// Only routes that exist in App.tsx. Bookings, Messages, Coaching insights and Grades
// join this list when their pages and routes land.
export const mainNav = (held: number): NavItem[] => [
  { label: "Class day", to: "/instructor/dashboard", icon: "home", route: "instructorDashboard" },
  { label: "Students", to: "/instructor/students", icon: "users", route: "students" },
  { label: "Schedule and codes", to: "/instructor/schedule", icon: "list", route: "schedule" },
  { label: "Feedback", to: "/instructor/feedback", icon: "inbox", route: "feedback", count: held ? `${held} held` : undefined },
];
export const settingsNav: NavItem[] = [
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
              {n.count ? (
                <span className="tnum ml-auto whitespace-nowrap text-caption font-semibold text-ink-2">{n.count}</span>
              ) : null}
            </TLink>
          </li>
        );
      })}
    </ul>
  );
}

export const switcherClass = cn(
  "grid w-full grid-cols-[1fr_auto] items-center gap-x-2 gap-y-0.5 rounded border border-input bg-card p-3 text-left",
  "transition-[border-color] duration-1 ease-out hover:border-foreground data-[state=open]:border-foreground",
);

export const switcherLabel = (s: MockSection) =>
  `${s.name}, ${s.meeting}, ${s.room}, ${s.rosterSize} students. Change section`;

/** The card face, shared by the static placeholder and the real dropdown trigger. */
export function SwitcherFace({ section }: { section: MockSection }) {
  return (
    <>
      <span className="col-span-2 text-label font-medium text-ink-2">Section</span>
      <span className="tnum text-[20px] font-semibold leading-7">{section.name}</span>
      <Icon name="up-down" size={20} className="text-ink-2" />
      <span className="col-span-2 text-label text-ink-2">
        {section.meeting}
        <br />
        {section.room}, {section.rosterSize} students
      </span>
    </>
  );
}

// The dropdown (Radix + floating-ui) is not needed to paint, so it loads right after the shell.
export const loadSectionSwitcher = () => import("./SectionSwitcher");
const SectionSwitcher = lazy(loadSectionSwitcher);

export type SidebarProps = {
  pathname: string;
  section: MockSection;
  onSectionChange: (id: string) => void;
};

export function SidebarBody({ pathname, section, onSectionChange }: SidebarProps) {
  const me = mockInstructor;
  return (
    <>
      <Suspense
        fallback={
          <button type="button" aria-label={switcherLabel(section)} aria-haspopup="menu" className={switcherClass}>
            <SwitcherFace section={section} />
          </button>
        }
      >
        <SectionSwitcher sections={mockSections} current={section} onChange={onSectionChange} />
      </Suspense>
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
