import { lazy, Suspense } from "react";
import { cn } from "@/lib/utils";
import type { RouteKey } from "@/lib/routes";
import type { Section } from "@/lib/api/instructor";
import { initials, plural } from "@/lib/format";
import { TLink } from "@/components/nav/TLink";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";

export type NavItem = { label: string; to: string; icon: IconName; route: RouteKey; count?: string };

/** Counts from batch_init `pending`, said with their noun ("2 reported"), never a bare number. */
export type NavCounts = { requests: number; reported: number };

// Only routes that exist in App.tsx. Bookings, Coaching insights and Grades
// join this list when their pages and routes land.
export const mainNav = (c: NavCounts = { requests: 0, reported: 0 }): NavItem[] => [
  { label: "Class day", to: "/instructor/dashboard", icon: "home", route: "instructorDashboard" },
  {
    label: "Students",
    to: "/instructor/students",
    icon: "users",
    route: "students",
    count: c.requests ? plural(c.requests, "request") : undefined,
  },
  { label: "Schedule and codes", to: "/instructor/schedule", icon: "list", route: "schedule" },
  { label: "Feedback", to: "/instructor/feedback", icon: "inbox", route: "feedback", count: c.reported ? `${c.reported} reported` : undefined },
];
export const settingsNav: NavItem[] = [
  { label: "Sections and settings", to: "/instructor/sections", icon: "settings", route: "sections" },
  { label: "Terms and privacy", to: "/instructor/legal", icon: "info", route: "legal" },
];
/** Only for the site administrator (batch_init `is_super_admin`). */
export const adminNav: NavItem[] = [{ label: "Site administration", to: "/instructor/vault", icon: "key", route: "vault" }];

const isCurrent = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

const rowClass = cn(
  "flex h-11 w-full items-center gap-3 rounded px-2.5 text-left text-small font-medium no-underline lg:h-9",
  "transition-[background-color,color] duration-1 ease-out",
);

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
                rowClass,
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

/** "24 students, 18 signed in" (the parts batch_init knows). */
export function sectionMeta(s: Section): string {
  const n = s.student_count ?? 0;
  const parts = [plural(n, "student")];
  if (typeof s.claimed_count === "number" && n > 0) parts.push(`${s.claimed_count} signed in`);
  return parts.join(", ");
}

export const switcherLabel = (s: Section) => `${s.name}, ${sectionMeta(s)}. Change section`;

/** The card face, shared by the static placeholder and the real dropdown trigger. */
export function SwitcherFace({ section, single }: { section: Section; single?: boolean }) {
  return (
    <>
      <span className="col-span-2 text-label font-medium text-ink-2">Section</span>
      <span className={cn("tnum min-w-0 truncate text-h2 font-semibold", single && "col-span-2")}>{section.name}</span>
      {single ? null : <Icon name="up-down" size={20} className="text-ink-2" />}
      <span className="tnum col-span-2 text-label text-ink-2">{sectionMeta(section)}</span>
    </>
  );
}

// The dropdown (Radix + floating-ui) is not needed to paint, so it loads right after the shell.
export const loadSectionSwitcher = () => import("./SectionSwitcher");
const SectionSwitcher = lazy(loadSectionSwitcher);

export type SidebarProps = {
  pathname: string;
  /** null while batch_init loads, or when the instructor has no sections yet. */
  section: Section | null;
  sections: ReadonlyArray<Section>;
  loading: boolean;
  onSectionChange: (id: string) => void;
  counts: NavCounts;
  me: { name: string; email?: string; courseLabel?: string } | null;
  onSignOut: () => void;
  signingOut?: boolean;
  /** Shows Site administration. */
  superAdmin?: boolean;
};

export function SidebarBody({ pathname, section, sections, loading, onSectionChange, counts, me, onSignOut, signingOut, superAdmin }: SidebarProps) {
  return (
    <>
      {loading ? (
        <div aria-hidden="true" className="rounded border border-border bg-card p-3">
          <Skeleton className="h-4 w-14" />
          <Skeleton className="mt-1.5 h-6 w-32" />
          <Skeleton className="mt-1.5 h-4 w-40" />
        </div>
      ) : section && sections.length > 1 ? (
        <Suspense
          fallback={
            <button type="button" aria-label={switcherLabel(section)} aria-haspopup="menu" className={switcherClass}>
              <SwitcherFace section={section} />
            </button>
          }
        >
          <SectionSwitcher sections={sections} current={section} onChange={onSectionChange} />
        </Suspense>
      ) : section ? (
        <div className={cn(switcherClass, "hover:border-input")}>
          <SwitcherFace section={section} single />
        </div>
      ) : (
        <div className="rounded border border-dashed border-input p-3 text-small text-ink-2">No sections yet</div>
      )}
      <nav aria-label="Main">
        <NavLinks items={mainNav(counts)} pathname={pathname} />
        <p className="mb-1 mt-5 px-2.5 text-label font-medium text-muted-foreground">{me?.courseLabel ?? "Course"}</p>
        <NavLinks items={superAdmin ? [...settingsNav, ...adminNav] : settingsNav} pathname={pathname} />
      </nav>
      <div className="mt-auto border-t border-border pt-3">
        <TLink
          to="/instructor/profile"
          aria-current={isCurrent(pathname, "/instructor/profile") ? "page" : undefined}
          className="flex min-h-11 items-center gap-2.5 rounded px-2 py-1 text-small no-underline transition-[background-color] duration-1 ease-out hover:bg-accent"
        >
          <span
            aria-hidden="true"
            className="grid h-8 w-8 flex-none place-items-center rounded-full border border-border bg-card text-caption font-semibold"
          >
            {me ? initials(me.name) : ""}
          </span>
          <span className="min-w-0">
            {me ? (
              <>
                <span className="block truncate font-medium">{me.name}</span>
                <span className="block truncate text-label text-muted-foreground">Profile and security</span>
              </>
            ) : (
              <Skeleton className="h-4 w-28" />
            )}
          </span>
        </TLink>
        <button
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
          className={cn(rowClass, "mt-1 text-ink-2 hover:bg-accent hover:text-foreground disabled:cursor-progress")}
        >
          <Icon name="logout" size={18} />
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </>
  );
}
