import { useState } from "react";
import { useParams } from "react-router-dom";
import { isApiError } from "@/lib/api/http";
import { firstName, formatDate, formatTime, plural, speechName, untilTime } from "@/lib/format";
import { courseDateOnly } from "@/lib/dateOnly";
import { splitClass, useClassActions, useClassState, type ClassPresenter, type ClassState } from "@/lib/queries/instructor/live";
import { useScheduleData } from "@/lib/queries/instructor/schedule";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";
import { spell } from "./schedule/parts";
import { checkinFooter, ProjectView } from "./live/ProjectView";

const failText = (e: unknown, fallback: string) =>
  isApiError(e, "presenter_has_ratings")
    ? "Classmates have already rated them, so they stay. Remove those ratings in Feedback first."
    : isApiError(e, "class_ended")
      ? "Class has ended. Resume class to call presenters."
      : isApiError(e, "code_not_today")
        ? "This code is not for today, or it has expired or been turned off."
        : isApiError(e, "student_inactive")
          ? "That student is deactivated."
          : isApiError(e, "code_past")
            ? "This day has passed, so its list stays as it was."
            : fallback;

/**
 * Live class: run one code's class from the front of the room. Start class opens check-in and calls the first
 * presenter; Call next moves down the list; any presenter can be called out of turn. Students see who is presenting
 * and can rate them and anyone called before; presenters not called yet are locked for them.
 */
export default function LiveClassPage() {
  const { codeId = "" } = useParams();
  const q = useClassState(codeId);
  const s = q.data;
  const act = useClassActions(codeId, s?.section_id);
  const [projecting, setProjecting] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [removing, setRemoving] = useState<ClassPresenter | null>(null);
  // null: the default for the state (open before class, closed while it runs); the toggle sets it explicitly
  const [editing, setEditing] = useState<boolean | null>(null);

  if (q.isPending) {
    return (
      <div aria-busy="true">
        <span role="status" className="sr-only">
          Loading the class
        </span>
        <Skeleton className="h-9 w-72" />
        <Skeleton className="mt-6 h-56 w-full rounded-xl" />
        <Skeleton className="mt-8 h-40 w-full" />
      </div>
    );
  }
  if (q.isError || !s) {
    return (
      <>
        <PageHeader title="Live class" />
        <ErrorState onRetry={() => q.refetch()}>
          {isApiError(q.error, "code_not_found")
            ? "This code doesn’t exist or isn’t in one of your sections."
            : "Couldn’t load the class. Check your connection and try again."}
        </ErrorState>
      </>
    );
  }

  const split = splitClass(s);
  const busy =
    act.start.isPending || act.end.isPending || act.next.isPending || act.call.isPending || act.uncall.isPending || act.reorder.isPending;
  const run = <V,>(m: { mutateAsync: (v: V) => Promise<ClassState> }, v: V, fallback: string, done?: (r: ClassState) => void) =>
    m.mutateAsync(v).then(
      (r) => {
        done?.(r);
        return true;
      },
      (e: unknown) => {
        toast({ message: failText(e, fallback) });
        return false;
      },
    );

  // After a call the row or button pressed is gone: put focus on the band so keyboard users stay in place.
  const focusBand = () => requestAnimationFrame(() => document.getElementById("now-h")?.focus({ preventScroll: true }));
  const callNext = () =>
    run(act.next, s.current?.student_id ?? null, "Couldn’t call the next presenter. Try again.", (r) => {
      if (r.stale) toast({ message: "The list changed in another window. It’s up to date now." });
    });
  const callNow = (p: ClassPresenter) => run(act.call, p.student_id, "Couldn’t call them. Try again.", focusBand);
  /** Swap with the neighbour the instructor can see; called and inactive rows stay where they are. */
  const move = (p: ClassPresenter, by: -1 | 1) => {
    const vis = split.upcoming.map((x) => x.student_id);
    const other = vis[vis.indexOf(p.student_id) + by];
    if (!other || busy) return;
    const ids = [...s.presenters].sort((a, b) => a.order - b.order).map((x) => x.student_id);
    const i = ids.indexOf(p.student_id);
    const j = ids.indexOf(other);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    void run(act.reorder, ids, "Couldn’t reorder. Try again.");
  };

  const notStarted = !s.started_at;
  const ended = !!s.ended_at;
  const canRun = s.today && s.active;
  const past = s.valid_on < courseDateOnly();
  // Calling needs a running class on a code that still works (a code turned off mid-class stops here too).
  const live = s.running && canRun;
  const canEdit = !ended && !past;
  const editMode = canEdit && (editing ?? notStarted);
  const allCalled = live && !split.next && !s.current;
  const undoBtn =
    split.current && split.current.ratings === 0 ? (
      <Button
        variant="secondary"
        size="lg"
        disabled={busy}
        onClick={() => run(act.uncall, split.current!.student_id, "Couldn’t undo. Try again.", focusBand)}
      >
        <Icon name="undo" size={18} />
        Undo call
      </Button>
    ) : null;
  const projFooter = checkinFooter(
    s.checkin.open,
    s.checkin.checked_in,
    notStarted ? "Check-in opens when class starts" : ended ? "Class has ended" : "Check-in closed",
  );
  const endBtn = (className?: string) => (
    <Button variant="primary" size="lg" className={className} onClick={() => setConfirmEnd(true)}>
      End class
    </Button>
  );
  const barAction = live && (!!undoBtn || !!split.next || !!s.current || allCalled);

  return (
    <div className={cn(barAction && "max-lg:pb-[calc(88px+var(--pf-bottom-bar,0px)+env(safe-area-inset-bottom))]")}>
      {/* Always mounted, so the first call after Start class is announced too */}
      <p role="status" className="sr-only">
        {live && s.current ? `Now presenting ${s.current.display_name}` : ""}
      </p>
      <PageHeader
        step={
          <TLink
            to="/instructor/schedule"
            back
            className="inline-flex min-h-6 items-center gap-1 text-small font-medium text-ink-2 max-lg:min-h-11"
          >
            Schedule and codes
          </TLink>
        }
        title={s.today ? `${speechName(s.speech_type.name)} today` : `${speechName(s.speech_type.name)}, ${formatDate(s.valid_on)}`}
        lede={
          <>
            Code{" "}
            <span className="mono font-semibold text-foreground" aria-label={spell(s.code)}>
              {s.code}
            </span>
            , {plural(split.total, "presenter")}
          </>
        }
        action={
          canRun ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setProjecting(true)}>
                <Icon name="maximize" size={18} />
                Show full screen
              </Button>
              {s.running && !allCalled ? (
                <Button variant="secondary" onClick={() => setConfirmEnd(true)}>
                  End class
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />

      <div className="mt-6 grid gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {/* The page's one ink band: what is happening in the room now */}
        <section
          aria-labelledby="now-h"
          data-theme="dark"
          className="pf-band-edge -mx-5 self-start bg-band px-5 py-6 text-foreground sm:mx-0 sm:rounded-xl sm:px-7 lg:py-8"
        >
          {!canRun ? (
            <>
              <h2 id="now-h" tabIndex={-1} className="text-small font-semibold text-ink-2 outline-none">
                Class
              </h2>
              <p className="mt-2 font-display text-display-s">{s.today ? "This code is off" : `On ${formatDate(s.valid_on, "long")}`}</p>
              <p className="mt-2 max-w-[60ch] text-small text-ink-2">
                {s.today
                  ? "Turn the code on again on the Schedule page to run class with it."
                  : past
                    ? "This day has passed. The list and ratings stay as they were."
                    : "You can start class on the day. Until then, set who presents under this code."}
              </p>
              {s.today ? (
                <TLink
                  to="/instructor/schedule"
                  className="mt-4 inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-[3px]"
                >
                  Go to Schedule and codes
                </TLink>
              ) : null}
            </>
          ) : notStarted ? (
            <>
              <h2 id="now-h" tabIndex={-1} className="text-small font-semibold text-ink-2 outline-none">
                Ready when you are
              </h2>
              <p className="mt-2 font-display text-display-s sm:text-display-m">
                {split.next ? `First up: ${split.next.display_name}` : "No presenters yet"}
              </p>
              <p className="mt-2 max-w-[60ch] text-small text-ink-2">
                Start class opens check-in for 90 minutes and calls the first presenter. Students check in with the code and rate each
                presenter after you call them.
              </p>
              <Button
                variant="primary"
                size="lg"
                className="mt-5"
                loading={act.start.isPending}
                loadingLabel="Starting…"
                onClick={() => run(act.start, undefined, "Couldn’t start class. Try again.")}
              >
                Start class
              </Button>
            </>
          ) : ended ? (
            <>
              <h2 id="now-h" tabIndex={-1} className="text-small font-semibold text-ink-2 outline-none">
                Class ended {s.ended_at ? `at ${formatTime(s.ended_at)}` : ""}
              </h2>
              <p className="mt-2 font-display text-display-s">
                {split.presented.length === split.total && split.total > 0
                  ? `All ${plural(split.total, "presenter")} are done`
                  : `${split.presented.length} of ${plural(split.total, "presenter")} presented`}
              </p>
              <p className="mt-2 max-w-[60ch] text-small text-ink-2">
                Check-in is closed. Students who checked in can rate the presenters who presented until midnight.
              </p>
              {split.upcoming.length ? (
                <p className="mt-2 max-w-[60ch] text-small text-ink-2">
                  Not called: {split.upcoming.map((p) => p.display_name).join(", ")}
                </p>
              ) : null}
              <Button
                variant="secondary"
                className="mt-5"
                loading={act.start.isPending}
                loadingLabel="Resuming…"
                onClick={() => run(act.start, undefined, "Couldn’t resume class. Try again.")}
              >
                Resume class
              </Button>
            </>
          ) : (
            <>
              <h2 id="now-h" tabIndex={-1} className="text-small font-semibold text-ink-2 outline-none">
                {s.current ? "Now presenting" : split.next ? "Between speakers" : "Everyone has presented"}
              </h2>
              <p className="mt-2 font-display text-display-m [overflow-wrap:anywhere] sm:text-display-l">
                {s.current ? s.current.display_name : split.next ? `Next: ${split.next.display_name}` : "All done"}
              </p>
              <p className="tnum mt-2 text-small text-ink-2">
                {split.current
                  ? `Speaker ${[...s.presenters].sort((a, b) => a.order - b.order).findIndex((p) => p.status === "current") + 1} of ${split.total}, ${plural(split.current.ratings, "rating")}. `
                  : `${split.presented.length} of ${split.total} presented. `}
                {s.checkin.open
                  ? `Check-in open until ${untilTime(s.checkin.closes_at ?? s.expires_at)}, ${plural(s.checkin.checked_in, "student")} in. `
                  : `Check-in closed, ${plural(s.checkin.checked_in, "student")} in. `}
                <TLink to="/instructor/schedule" className="font-medium text-foreground underline underline-offset-[3px]">
                  See who
                </TLink>
              </p>
              <div className="mt-5 flex flex-wrap gap-2 max-lg:hidden">
                {allCalled ? endBtn() : <NextButton s={s} next={split.next} calling={act.next.isPending} busy={busy} onNext={callNext} />}
                {undoBtn}
              </div>
            </>
          )}
        </section>

        <div className="min-w-0">
          {canEdit ? (
            <Queue
              title={notStarted ? "Presenters under this code" : "Up next"}
              empty={
                notStarted ? "No one is presenting with this code yet. Add presenters below." : "Everyone on the list has been called."
              }
              rows={split.upcoming}
              action={
                split.upcoming.length ? (
                  <Button variant="ghost" size="sm" className="max-lg:h-11" aria-pressed={editMode} onClick={() => setEditing(!editMode)}>
                    {editMode ? "Done" : "Edit list"}
                  </Button>
                ) : null
              }
              render={(p, i) => (
                <>
                  <span className="tnum w-6 shrink-0 text-small text-muted-foreground">{i + 1}</span>
                  <p className="min-w-0 flex-1 truncate font-semibold">{p.display_name}</p>
                  <div className="flex shrink-0 items-center gap-1">
                    {editMode ? (
                      <>
                        {split.upcoming.length > 1 ? (
                          <>
                            <IconButton
                              label={`Move ${p.display_name} up`}
                              disabled={i === 0}
                              busy={busy}
                              onClick={() => move(p, -1)}
                              icon="chevron-up"
                            />
                            <IconButton
                              label={`Move ${p.display_name} down`}
                              disabled={i === split.upcoming.length - 1}
                              busy={busy}
                              onClick={() => move(p, 1)}
                              icon="chevron-down"
                            />
                          </>
                        ) : null}
                        <Button variant="ghost" size="sm" className="max-lg:h-11" onClick={() => setRemoving(p)}>
                          Remove
                          <span className="sr-only"> {p.display_name}</span>
                        </Button>
                      </>
                    ) : live && !(i === 0 && !s.current) ? (
                      <Button variant="ghost" size="sm" className="max-lg:h-11" disabled={busy} onClick={() => callNow(p)}>
                        Call now
                        <span className="sr-only"> {p.display_name}</span>
                      </Button>
                    ) : null}
                  </div>
                </>
              )}
            />
          ) : null}
          {split.inactive.length ? (
            <p className="mt-2 text-small text-ink-2">Deactivated, skipped: {split.inactive.map((p) => p.display_name).join(", ")}</p>
          ) : null}

          {canEdit ? (
            <AddPresenter
              sectionId={s.section_id}
              state={s}
              adding={act.add.isPending}
              onAdd={(id, name) =>
                run(act.add, id, "Couldn’t add them. Try again.", () => toast({ message: `${name} added to the end of the list.` }))
              }
            />
          ) : null}

          {split.presented.length ? (
            <Queue
              className={ended ? undefined : "mt-10"}
              title="Presented"
              empty=""
              rows={[...split.presented].sort((a, b) => (b.called_at ?? "").localeCompare(a.called_at ?? ""))}
              render={(p) => (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{p.display_name}</p>
                    <p className="tnum text-small text-ink-2">
                      {p.called_at ? `${formatTime(p.called_at)}, ` : ""}
                      {plural(p.ratings, "rating")}
                    </p>
                  </div>
                  {live ? (
                    <Button variant="ghost" size="sm" className="max-lg:h-11" disabled={busy} onClick={() => callNow(p)}>
                      Call back
                      <span className="sr-only"> {p.display_name}</span>
                    </Button>
                  ) : null}
                </>
              )}
            />
          ) : null}
        </div>
      </div>

      {/* Phone: the one action stays under the thumb */}
      {barAction ? (
        <div className="fixed inset-x-0 bottom-[calc(var(--pf-bottom-bar,0px)+env(safe-area-inset-bottom))] z-20 flex gap-2 bg-card px-5 py-3 shadow-sticky lg:hidden">
          {undoBtn}
          {allCalled ? (
            endBtn("flex-1")
          ) : (
            <NextButton s={s} next={split.next} calling={act.next.isPending} busy={busy} onNext={callNext} className="flex-1" />
          )}
        </div>
      ) : null}

      <ProjectView
        open={projecting}
        onOpenChange={setProjecting}
        code={s.code}
        speechType={s.speech_type.name}
        footer={projFooter}
        now={s.current?.display_name}
        next={split.next?.display_name}
      />

      <ConfirmDialog
        open={confirmEnd}
        onOpenChange={setConfirmEnd}
        title="End class?"
        description="Check-in closes, so nobody new can check in. Students who checked in can still rate the presenters you called until midnight. You can resume class later today."
        confirmLabel="End class"
        pendingLabel="Ending…"
        onConfirm={async () => {
          try {
            await act.end.mutateAsync();
            return true;
          } catch (e) {
            toast({ message: failText(e, "Couldn’t end class. Try again.") });
            return false;
          }
        }}
      />

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={removing ? `Remove ${removing.display_name} from this code?` : ""}
        description={
          removing
            ? `${firstName(removing.display_name)} won’t present under this code today and classmates can’t rate them for it. You can add them back.`
            : ""
        }
        confirmLabel="Remove"
        pendingLabel="Removing…"
        onConfirm={async () => {
          if (!removing) return true;
          try {
            await act.remove.mutateAsync(removing.student_id);
            toast({ message: `${removing.display_name} removed.` });
            return true;
          } catch (e) {
            toast({ message: failText(e, "Couldn’t remove them. Try again.") });
            return isApiError(e, "presenter_not_found");
          }
        }}
      />
    </div>
  );
}

/** The one crimson action while class runs: call the next presenter (or finish the last one). */
function NextButton({
  s,
  next,
  busy,
  calling,
  onNext,
  className,
}: {
  s: ClassState;
  next: ClassPresenter | null;
  busy: boolean;
  /** Only Call next shows "Calling…"; other saves just hold the button. */
  calling: boolean;
  onNext: () => void;
  className?: string;
}) {
  if (!next && !s.current) return null;
  return (
    <Button
      variant="primary"
      size="lg"
      className={className}
      disabled={busy && !calling}
      loading={calling}
      loadingLabel="Calling…"
      onClick={onNext}
    >
      {next ? `Call ${firstName(next.display_name)} next` : `Finish ${firstName(s.current?.display_name ?? "")}’s turn`}
    </Button>
  );
}

/** Busy keeps the button focusable (aria-disabled), so a keyboard user can press it again once the save lands. */
function IconButton({
  label,
  icon,
  disabled,
  busy,
  onClick,
}: {
  label: string;
  icon: "chevron-up" | "chevron-down";
  disabled: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      disabled={disabled}
      aria-disabled={busy || undefined}
      onClick={() => !busy && onClick()}
      className="w-9 px-0 max-lg:size-11"
    >
      <Icon name={icon} size={18} />
    </Button>
  );
}

function Queue({
  title,
  empty,
  rows,
  render,
  className,
  action,
}: {
  title: string;
  empty: string;
  rows: ClassPresenter[];
  render: (p: ClassPresenter, i: number) => React.ReactNode;
  className?: string;
  action?: React.ReactNode;
}) {
  const id = `q-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section aria-labelledby={id} className={className}>
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h2 id={id} className="font-display text-h2">
          {title}
          {rows.length ? <span className="tnum ml-2 font-sans text-small font-normal text-ink-2">{rows.length}</span> : null}
        </h2>
        {action}
      </div>
      {rows.length ? (
        <ol role="list" className="mt-3 divide-y divide-border border-y border-border">
          {rows.map((p, i) => (
            <li key={p.student_id} className="flex min-h-14 items-center gap-3 py-2">
              {render(p, i)}
            </li>
          ))}
        </ol>
      ) : empty ? (
        <p className="mt-3 border-y border-border py-4 text-small text-ink-2">{empty}</p>
      ) : null}
    </section>
  );
}

/** Add a student from the section to the end of this code's list. */
function AddPresenter({
  sectionId,
  state,
  adding,
  onAdd,
}: {
  sectionId: string;
  state: ClassState;
  adding: boolean;
  onAdd: (id: string, name: string) => unknown;
}) {
  const roster = useScheduleData(sectionId).students;
  const [pick, setPick] = useState("");
  const inList = new Set(state.presenters.map((p) => p.student_id));
  const options = (roster.data?.students ?? [])
    .filter((r) => r.is_active && !inList.has(r.id))
    .sort((a, b) => a.display_name.localeCompare(b.display_name));
  if (!roster.data || options.length === 0) return null;
  const chosen = options.find((o) => o.id === pick);
  return (
    <form
      className="mt-5 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!chosen) return;
        void Promise.resolve(onAdd(chosen.id, chosen.display_name)).then((ok) => ok !== false && setPick(""));
      }}
    >
      <Field label="Add a presenter" className="min-w-0 flex-1">
        <Select value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose a student</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.display_name}
            </option>
          ))}
        </Select>
      </Field>
      <Button type="submit" variant="secondary" disabled={!chosen} loading={adding} loadingLabel="Adding…" className="h-11">
        <Icon name="plus" size={18} />
        Add
      </Button>
    </form>
  );
}
