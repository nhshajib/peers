import { useState } from "react";
import { isApiError } from "@/lib/api/http";
import { firstName, formatTime, plural, speechName } from "@/lib/format";
import { useCheckinActions, useCheckins, type CheckinFlag, type CheckinStudent, type CodeRow } from "@/lib/queries/instructor/schedule";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";

const FLAG_TEXT: Record<CheckinFlag, (s: CheckinStudent) => string> = {
  different_network: () => "Different network",
  shared_phone: (s) =>
    s.shared_with?.length ? `Same phone as ${s.shared_with.map(shortName).join(", ")}` : "Same phone as another student",
  late: () => "Late",
};

/** "Maya Okafor" -> "Maya O." */
function shortName(n: string): string {
  const parts = n.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : n;
}

/**
 * Who checked in for today's class with one code. Flags are hints for the instructor and never
 * block a student: a different network from this laptop (cellular data, or not in the room), one
 * phone used for two students, a check-in long after it opened. The instructor can mark a student
 * present, or remove a check-in, which also removes that student's ratings for the class.
 */
export function CheckinRoster({ sid, code }: { sid: string; code: CodeRow }) {
  const q = useCheckins(sid, code.id);
  const actions = useCheckinActions(sid);
  const [removing, setRemoving] = useState<CheckinStudent | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const data = q.data;
  const students = data?.students ?? [];
  const inRoom = students.filter((s) => s.checked_in_at);
  const notYet = students.filter((s) => !s.checked_in_at);
  const flagged = inRoom.filter((s) => s.flags.length).length;

  const markPresent = (s: CheckinStudent) => {
    setBusy(s.student_id);
    actions.add.mutate(
      { code_id: code.id, student_id: s.student_id },
      {
        onSuccess: () => toast({ message: `Marked ${s.display_name} present. They can rate today’s speeches now.` }),
        onError: () => toast({ message: `Couldn’t mark ${s.display_name} present. Try again.` }),
        onSettled: () => setBusy(null),
      },
    );
  };

  return (
    <section aria-labelledby={`checkin-h-${code.id}`} className="mt-10">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
        <h2 id={`checkin-h-${code.id}`} className="font-display text-h2">
          Check-in{code ? <span className="font-sans text-body font-normal text-ink-2"> · {speechName(code.speech_type)}</span> : null}
        </h2>
        {data ? (
          <p className="text-small text-ink-2">
            <span className="tnum font-semibold text-foreground">{inRoom.length}</span> of {students.length} checked in
            {flagged ? ` · ${flagged} to look at` : ""}
          </p>
        ) : null}
      </div>
      <p className="mt-1 max-w-[70ch] text-small text-ink-2">
        Only students who check in with today’s code while check-in is open can rate. Compare the count with the room. Labels are hints, not
        proof: a student on cellular data also shows a different network.
      </p>

      {q.isPending ? (
        <div aria-busy="true" className="mt-4 grid gap-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-2/3" />
        </div>
      ) : q.isError ? (
        <ErrorState className="mt-4" onRetry={() => q.refetch()}>
          Couldn’t load who checked in. Check your connection and try again.
        </ErrorState>
      ) : (
        <ul role="list" className="mt-4 divide-y divide-border border-y border-border">
          {[...inRoom, ...notYet].map((s) => (
            <li key={s.student_id} className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5">
              <div className="min-w-0">
                <p className={cn("truncate", !s.checked_in_at && "text-ink-2")}>{s.display_name}</p>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2">
                  {s.checked_in_at ? (
                    <>
                      <span>
                        {s.source === "instructor" ? "Marked present" : `Checked in ${formatTime(s.checked_in_at)}`}
                        {s.rated ? ` · rated ${s.rated}` : ""}
                      </span>
                      {s.flags.map((f) => (
                        <span key={f} className="rounded-sm bg-paper-2 px-1.5 py-0.5 text-foreground ring-1 ring-inset ring-border">
                          {FLAG_TEXT[f](s)}
                        </span>
                      ))}
                    </>
                  ) : (
                    <span>Not checked in</span>
                  )}
                </p>
              </div>
              {s.checked_in_at ? (
                <Button variant="ghost" size="sm" className="max-lg:h-11" onClick={() => setRemoving(s)}>
                  Remove
                  <span className="sr-only"> {s.display_name}’s check-in</span>
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  className="max-lg:h-11"
                  loading={busy === s.student_id}
                  loadingLabel="Marking…"
                  onClick={() => markPresent(s)}
                >
                  Mark present
                  <span className="sr-only"> {s.display_name}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={removing ? `Remove ${removing.display_name}’s check-in?` : ""}
        description={
          removing
            ? removing.rated
              ? `${firstName(removing.display_name)}’s ${plural(removing.rated, "rating")} for this class will be deleted, and today will not count toward their participation. You can mark them present again if this was a mistake.`
              : `Today will not count toward ${firstName(removing.display_name)}’s participation. You can mark them present again if this was a mistake.`
            : ""
        }
        confirmLabel="Remove check-in"
        pendingLabel="Removing…"
        onConfirm={async () => {
          if (!removing) return true;
          try {
            const r = await actions.remove.mutateAsync({ code_id: code.id, student_id: removing.student_id });
            toast({
              message: `Removed ${removing.display_name}’s check-in${r.ratings_removed ? ` and ${plural(r.ratings_removed, "rating")}` : ""}.`,
            });
            return true;
          } catch (e) {
            toast({
              message: isApiError(e, "checkin_not_found")
                ? "That check-in was already removed."
                : "Couldn’t remove the check-in. Try again.",
            });
            return isApiError(e, "checkin_not_found");
          }
        }}
      />
    </section>
  );
}
