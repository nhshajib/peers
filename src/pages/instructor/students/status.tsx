import { formatTime, formatWhen } from "@/lib/format";
import { StatusLabel } from "@/components/ui/StatusLabel";
import type { RosterStudent } from "@/lib/queries/instructor/students";

export type AccountState = "locked" | "reset" | "code" | "unclaimed" | "claimed";

/** One state per student, most urgent first: what the instructor may need to act on. */
export function accountState(s: RosterStudent, resetRequested: boolean): AccountState {
  if (s.locked_until) return "locked";
  if (resetRequested) return "reset";
  if (!s.is_claimed) return s.has_claim_code ? "code" : "unclaimed";
  return "claimed";
}

/** The sign-in state said in words, icon plus colour (never colour alone). */
export function AccountStatus({ student, resetRequested, short }: { student: RosterStudent; resetRequested: boolean; short?: boolean }) {
  switch (accountState(student, resetRequested)) {
    case "locked":
      return (
        <StatusLabel tone="warning" icon="alert">
          {short ? `Locked until ${formatTime(student.locked_until!)}` : `Locked until ${formatWhen(student.locked_until!)}`}
        </StatusLabel>
      );
    case "reset":
      return (
        <StatusLabel tone="warning" icon="key">
          Reset requested
        </StatusLabel>
      );
    case "code":
      return (
        <StatusLabel tone="quiet" icon="key">
          Claim code issued
        </StatusLabel>
      );
    case "unclaimed":
      return <StatusLabel tone="muted">Not signed in yet</StatusLabel>;
    default:
      return (
        <StatusLabel tone="quiet" icon="check">
          PIN set
        </StatusLabel>
      );
  }
}

/** 44 px on phone, the 36 px desktop-compact size from 1024 px (DESIGN.md section 8). */
export const compact = "lg:h-9 lg:px-3 lg:text-small";
