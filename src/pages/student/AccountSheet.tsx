import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { StudentProfile } from "@/lib/api/student";
import { initials } from "@/lib/format";
import { prefetchStudent, signOutStudent } from "@/lib/queries/student";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Button } from "@/components/ui/Button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/Dialog";
import { Icon, type IconName } from "@/components/ui/Icon";

/** The account pages that are not tabs. Shared by the avatar sheet and the desktop sidebar. */
export const accountLinks: { label: string; to: string; icon: IconName; hint: string; prefetch?: () => void }[] = [
  { label: "Your bookings", to: "/dashboard/manage-bookings", icon: "calendar", hint: "Tickets, codes, cancel or change", prefetch: () => prefetchStudent("bookings") },
  { label: "Profile and PIN", to: "/dashboard/profile", icon: "key", hint: "Your name, section and PIN" },
  { label: "Settings", to: "/dashboard/settings", icon: "settings", hint: "Theme and this device" },
];

/** Sign out of this device and land on the PIN step. */
export function useSignOut() {
  const navigate = useNavigate();
  return () => {
    signOutStudent();
    navigate("/signin", { replace: true });
  };
}

/**
 * The avatar in the app bar opens a bottom sheet with the account pages and Sign out.
 * Radix handles the focus trap, Escape and returning focus to the avatar.
 */
export function AccountSheet({ student }: { student: StudentProfile }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const signOut = useSignOut();

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        aria-label={`Account menu for ${student.display_name}`}
        className="grid h-11 w-11 flex-none place-items-center rounded-full"
      >
        <span className="grid h-8 w-8 place-items-center rounded-full border border-border bg-paper-2 text-label font-semibold text-foreground">
          {initials(student.display_name)}
        </span>
      </SheetTrigger>
      <SheetContent className="sm:bottom-6 sm:rounded-lg">
        <div className="flex items-center gap-3 pr-10">
          <span
            aria-hidden="true"
            className="grid h-11 w-11 flex-none place-items-center rounded-full border border-border bg-paper-2 text-small font-semibold"
          >
            {initials(student.display_name)}
          </span>
          <span className="min-w-0">
            <SheetTitle className="pr-0">{student.display_name}</SheetTitle>
            <SheetDescription className="mt-0">{student.section_name}</SheetDescription>
          </span>
        </div>
        <nav aria-label="Account" className="mt-4">
          <ul role="list" className="border-t border-border">
            {accountLinks.map((l) => {
              const current = pathname.startsWith(l.to);
              return (
                <li key={l.to} className="border-b border-border">
                  <TLink
                    to={l.to}
                    prefetchData={l.prefetch}
                    aria-current={current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "-mx-2 grid min-h-[60px] grid-cols-[24px_minmax(0,1fr)_20px] items-center gap-3 rounded px-2 no-underline",
                      "transition-[background-color] duration-1 ease-out hover:bg-accent",
                    )}
                  >
                    <Icon name={l.icon} size={20} className="text-ink-2" />
                    <span className="min-w-0">
                      <span className={cn("block text-body", current ? "font-semibold" : "font-medium")}>{l.label}</span>
                      <span className="block text-small text-ink-2">{l.hint}</span>
                    </span>
                    <Icon name="chevron-right" size={18} className="text-ink-2" />
                  </TLink>
                </li>
              );
            })}
          </ul>
        </nav>
        <Button variant="secondary" block className="mt-5" onClick={signOut}>
          Sign out of this device
        </Button>
      </SheetContent>
    </Sheet>
  );
}
