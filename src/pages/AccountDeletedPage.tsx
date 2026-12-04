import { TLink } from "@/components/nav/TLink";
import { buttonVariants } from "@/components/ui/Button";
import { AuthShell } from "@/pages/instructor/AuthShell";

/** Shown after an instructor deletes their own account (delete_account). Nothing to do but leave. */
export default function AccountDeletedPage() {
  return (
    <AuthShell title="Account deleted">
      <div className="pf-stagger">
        <p style={{ ["--i" as string]: 0 }} className="text-small font-medium text-ink-2">
          Instructors
        </p>
        <h1 style={{ ["--i" as string]: 1 }} className="text-h1 lg:text-title">
          Your instructor account is deleted
        </h1>
        <div style={{ ["--i" as string]: 2 }} className="mt-3 flex flex-col gap-3 text-ink-2">
          <p>You are signed out. Your sections, rosters, schedules, feedback and bookings were deleted with the account.</p>
          <p>To teach with PeerFeedback again, ask the site administrator for a new invitation.</p>
        </div>
        <div style={{ ["--i" as string]: 3 }} className="mt-7">
          <TLink to="/" className={buttonVariants({ variant: "secondary", size: "lg", block: true })}>
            Go to the home page
          </TLink>
        </div>
      </div>
    </AuthShell>
  );
}
