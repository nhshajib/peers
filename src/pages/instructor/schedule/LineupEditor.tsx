import { useId, useMemo, useState, type DragEvent } from "react";
import { cn } from "@/lib/utils";
import { formatDate, plural, speechName } from "@/lib/format";
import {
  draftsFor,
  lineupKey,
  moveItem,
  sameOrder,
  type Lineup,
  type PresenterRow,
  type RosterStudent,
  type useScheduleActions,
} from "@/lib/queries/instructor/schedule";
import type { SpeechType } from "@/lib/api/instructor";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field, FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { toast } from "@/components/ui/Toast";
import { problemText } from "../scheduleFeedbackErrors";
import { NativeSelect } from "./parts";

type Actions = ReturnType<typeof useScheduleActions>;

type Props = {
  date: string;
  typeId: string;
  onPick: (date: string, typeId: string) => void;
  lineups: Lineup[];
  rows: PresenterRow[];
  students: RosterStudent[];
  speechTypes: SpeechType[];
  today: string | null;
  actions: Actions;
};

/**
 * One running order: pick the day and the speech, then build the order from the roster.
 * Rows move by drag (pointer) or by the up and down buttons (keyboard, phone). Nothing is
 * stored until Save; Publish shows the saved order to students and makes the day's code.
 */
export function LineupEditor({ date, typeId, onPick, lineups, rows, students, speechTypes, today, actions }: Props) {
  const key = lineupKey(date, typeId);
  const lineup = lineups.find((l) => l.key === key);
  const savedOrder = useMemo(() => lineup?.rows.map((r) => r.student_id) ?? [], [lineup]);
  const [draft, setDraft] = useState<{ key: string; order: string[] } | null>(null);
  const order = draft?.key === key ? draft.order : savedOrder;
  const dirty = !sameOrder(order, savedOrder);
  const setOrder = (next: string[]) => setDraft({ key, order: next });

  const [query, setQuery] = useState("");
  const [announce, setAnnounce] = useState("");
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingPick, setPendingPick] = useState<{ date: string; typeId: string } | null>(null);
  const [confirm, setConfirm] = useState<"publish" | "clear" | null>(null);
  const ids = useId();

  const byId = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const nameOf = (id: string) => byId.get(id)?.display_name ?? rows.find((r) => r.student_id === id)?.display_name ?? "Unknown student";
  const type = speechTypes.find((t) => t.id === typeId);
  const typeLabel = type ? speechName(type.name) : "this speech";
  const dayLabel = formatDate(date);

  /** Other days this student gives the same speech, so nobody is booked twice by mistake. */
  const elsewhere = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const r of rows) {
      if (r.speech_type_id !== typeId || r.scheduled_date === date) continue;
      m.set(r.student_id, [...(m.get(r.student_id) ?? []), formatDate(r.scheduled_date)]);
    }
    return m;
  }, [rows, typeId, date]);

  const inOrder = new Set(order);
  const q = query.trim().toLowerCase();
  const available = students
    .filter((s) => s.is_active && !inOrder.has(s.id))
    .filter((s) => !q || s.display_name.toLowerCase().includes(q));
  const inactiveInOrder = order.filter((id) => byId.get(id)?.is_active === false);

  const pick = (d: string, t: string) => {
    if (d === date && t === typeId) return;
    if (dirty) setPendingPick({ date: d, typeId: t });
    else go(d, t);
  };
  const go = (d: string, t: string) => {
    setDraft(null);
    setError(null);
    setQuery("");
    onPick(d, t);
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length) return;
    setOrder(moveItem(order, from, to));
    setAnnounce(`${nameOf(order[from])} moved to place ${to + 1} of ${order.length}.`);
  };
  const add = (id: string) => {
    setOrder([...order, id]);
    setAnnounce(`${nameOf(id)} added in place ${order.length + 1}.`);
  };
  const remove = (i: number) => {
    setOrder(order.filter((_, j) => j !== i));
    setAnnounce(`${nameOf(order[i])} taken off this day.`);
  };
  const shuffle = () => {
    const next = order.slice();
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setOrder(next);
    setAnnounce("Order shuffled. Save to keep it, or discard the changes.");
  };

  const save = () => {
    setError(null);
    actions.saveLineup.mutate(
      { speech_type_id: typeId, scheduled_date: date, order, existingIds: lineup?.rows.map((r) => r.id) ?? [] },
      {
        onSuccess: () => {
          setDraft(null);
          toast({
            message:
              order.length === 0
                ? `Cleared the ${typeLabel} order for ${dayLabel}.`
                : `Saved the ${typeLabel} order for ${dayLabel}: ${plural(order.length, "presenter")}.${lineup?.published ? " Students see it now." : ""}`,
          });
        },
        onError: (e) => setError(problemText(e, "The order was not saved. Try again.")),
      },
    );
  };

  const drafts = draftsFor(lineups, typeId);
  const canPublish = !dirty && drafts.length > 0;

  const onDragStart = (i: number) => (e: DragEvent) => {
    setDragFrom(i);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(i));
  };
  const onDragOver = (i: number) => (e: DragEvent) => {
    if (dragFrom === null) return;
    e.preventDefault();
    if (dragOver !== i) setDragOver(i);
  };
  const onDrop = (i: number) => (e: DragEvent) => {
    e.preventDefault();
    if (dragFrom !== null) move(dragFrom, i);
    setDragFrom(null);
    setDragOver(null);
  };

  return (
    <section aria-labelledby="order-h" className="mt-12">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
        <h2 id="order-h" tabIndex={-1} className="font-display text-h2 focus:outline-none">
          Running order
        </h2>
        {order.length > 0 || lineup ? (
          lineup?.published ? (
            <StatusLabel tone="success">Published. Students see this order.</StatusLabel>
          ) : lineup ? (
            <StatusLabel tone="warning">Draft. Students cannot see it yet.</StatusLabel>
          ) : (
            <StatusLabel tone="quiet" icon="info">
              Not saved yet
            </StatusLabel>
          )
        ) : null}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-[200px_minmax(0,280px)]">
        <Field label="Day">
          <Input type="date" value={date} required onChange={(e) => e.target.value && pick(e.target.value, typeId)} />
        </Field>
        <Field label="Speech">
          <NativeSelect value={typeId} onChange={(e) => pick(date, e.target.value)}>
            {speechTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {speechName(t.name)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <h3 id={`${ids}-list`} className="text-h3">
            {dayLabel}
            {date === today ? ", today" : ""}
            <span className="ml-2 font-normal text-ink-2">{plural(order.length, "presenter")}</span>
          </h3>
          {order.length === 0 ? (
            <p className="mt-3 border-t border-rule-strong pt-3 text-small text-ink-2">
              Nobody is on this day yet. Add presenters from the roster
              <span className="lg:hidden"> below</span>
              <span className="max-lg:hidden"> on the right</span>, in the order they will speak.
            </p>
          ) : (
            <ol aria-labelledby={`${ids}-list`} className="mt-3 border-t border-rule-strong">
              {order.map((id, i) => {
                const name = nameOf(id);
                const inactive = byId.get(id)?.is_active === false;
                return (
                  <li
                    key={id}
                    draggable
                    onDragStart={onDragStart(i)}
                    onDragOver={onDragOver(i)}
                    onDrop={onDrop(i)}
                    onDragEnd={() => {
                      setDragFrom(null);
                      setDragOver(null);
                    }}
                    className={cn(
                      "flex min-h-14 items-center gap-2 border-b border-border py-1.5 pl-1 transition-[background-color,opacity] duration-1",
                      dragFrom === i && "opacity-50",
                      dragOver === i && dragFrom !== i && "bg-paper-2",
                    )}
                  >
                    <span aria-hidden="true" className="hidden cursor-grab text-muted-foreground lg:block" title="Drag to reorder">
                      <Icon name="up-down" size={18} />
                    </span>
                    <span className="tnum w-6 flex-none text-right font-semibold text-ink-2">{i + 1}</span>
                    <span className="min-w-0 flex-1 pl-2">
                      <span className="block truncate font-medium">{name}</span>
                      {inactive ? (
                        <span className="flex items-center gap-1.5 text-label text-destructive">
                          <Icon name="alert" size={16} />
                          Deactivated. Take them off before saving.
                        </span>
                      ) : elsewhere.has(id) ? (
                        <span className="block truncate text-label text-ink-2">Also on {elsewhere.get(id)!.join(", ")}</span>
                      ) : null}
                    </span>
                    <span className="flex flex-none items-center">
                      <IconButton
                        icon="chevron-down"
                        className="rotate-180 max-lg:h-11 max-lg:w-11"
                        size="sm"
                        aria-label={`Move ${name} up`}
                        disabled={i === 0}
                        onClick={() => move(i, i - 1)}
                      />
                      <IconButton
                        icon="chevron-down"
                        size="sm"
                        className="max-lg:h-11 max-lg:w-11"
                        aria-label={`Move ${name} down`}
                        disabled={i === order.length - 1}
                        onClick={() => move(i, i + 1)}
                      />
                      <IconButton
                        icon="close"
                        size="sm"
                        className="max-lg:h-11 max-lg:w-11"
                        aria-label={`Take ${name} off ${dayLabel}`}
                        onClick={() => remove(i)}
                      />
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          <p role="status" aria-live="polite" className="sr-only">
            {announce}
          </p>

          {inactiveInOrder.length > 0 ? (
            <Callout tone="warning" className="mt-3">
              {plural(inactiveInOrder.length, "student")} on this day {inactiveInOrder.length === 1 ? "is" : "are"} deactivated. Take them off, or turn them back on in Students, before you save.
            </Callout>
          ) : null}
          {error ? <FieldError>{error}</FieldError> : null}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {dirty ? (
              <>
                <Button variant="primary" loading={actions.saveLineup.isPending} loadingLabel="Saving…" onClick={save}>
                  Save order
                </Button>
                <Button variant="ghost" disabled={actions.saveLineup.isPending} onClick={() => setDraft(null)}>
                  Discard changes
                </Button>
              </>
            ) : (
              <Button
                variant={canPublish ? "primary" : "secondary"}
                disabled={!canPublish}
                onClick={() => setConfirm("publish")}
              >
                {lineup?.published && drafts.length === 0 ? "Published" : `Publish ${typeLabel} days`}
              </Button>
            )}
            {order.length > 1 ? (
              <Button variant="ghost" onClick={shuffle}>
                <Icon name="refresh" size={18} />
                Shuffle
              </Button>
            ) : null}
            {lineup && !dirty ? (
              <Button variant="link" className="ml-auto text-destructive" onClick={() => setConfirm("clear")}>
                Clear this day
              </Button>
            ) : null}
          </div>
          {dirty ? (
            <p className="mt-2 text-small text-ink-2">Save the order before you publish it.</p>
          ) : drafts.length > 0 ? (
            <p className="mt-2 text-small text-ink-2">
              Publishing shows {drafts.length === 1 ? "this day" : `all ${drafts.length} draft days`} of {typeLabel} to students
              and makes a submit code for each day from today on.
            </p>
          ) : null}
        </div>

        <div className="min-w-0">
          <h3 className="text-h3">Add from the roster</h3>
          <Field label="Find a student" className="mt-3">
            <Input type="search" value={query} placeholder="Name" autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
          </Field>
          {available.length === 0 ? (
            <p className="mt-3 text-small text-ink-2">
              {q ? `Nobody matches “${query.trim()}”. Clear the search to see everyone.` : students.length === 0 ? "This section has no students yet. Add them in Students." : "Everyone on the roster is on this day."}
            </p>
          ) : (
            <ul role="list" className="mt-3 max-h-[420px] overflow-y-auto border-t border-border">
              {available.map((s) => (
                <li key={s.id} className="border-b border-border">
                  <button
                    type="button"
                    onClick={() => add(s.id)}
                    className="flex min-h-12 w-full items-center gap-3 px-1 py-1.5 text-left transition-[background-color] duration-1 hover:bg-paper-2"
                  >
                    <Icon name="plus" size={18} className="flex-none text-ink-2" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-small font-medium">{s.display_name}</span>
                      {elsewhere.has(s.id) ? (
                        <span className="block truncate text-label text-ink-2">Already on {elsewhere.get(s.id)!.join(", ")}</span>
                      ) : null}
                    </span>
                    <span className="sr-only">Add to {dayLabel}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={!!pendingPick}
        onOpenChange={(o) => !o && setPendingPick(null)}
        title="Discard your changes?"
        description={`The new order for ${typeLabel} on ${dayLabel} is not saved. Leaving it puts back the saved order.`}
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onConfirm={() => {
          if (pendingPick) go(pendingPick.date, pendingPick.typeId);
        }}
      />

      <ConfirmDialog
        open={confirm === "publish"}
        onOpenChange={(o) => !o && setConfirm(null)}
        tone="primary"
        title={`Publish ${typeLabel} days?`}
        description="Students see these running orders, and each day from today on gets a submit code."
        confirmLabel="Publish"
        pendingLabel="Publishing…"
        onConfirm={async () => {
          try {
            const r = await actions.publish.mutateAsync(typeId);
            toast({
              message: `Published ${plural(r.published, "presenter")} on ${plural(drafts.length, "day")}.${r.codes.created ? ` Made ${plural(r.codes.created, "submit code")}.` : ""}`,
            });
          } catch (e) {
            toast({ message: problemText(e, "Nothing was published. Try again.") });
            return false;
          }
        }}
      >
        <ul role="list" className="mt-3 border-t border-border text-small">
          {drafts.map((l) => (
            <li key={l.key} className="flex justify-between gap-3 border-b border-border py-2">
              <span>{formatDate(l.date)}</span>
              <span className="tnum text-ink-2">{plural(l.rows.length, "presenter")}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm === "clear"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Clear ${typeLabel} on ${dayLabel}?`}
        description={`${plural(lineup?.rows.length ?? 0, "presenter")} come off this day${lineup?.published ? " and students stop seeing it" : ""}. Ratings already written stay.`}
        confirmLabel="Clear this day"
        pendingLabel="Clearing…"
        onConfirm={async () => {
          try {
            await actions.deleteRows.mutateAsync(lineup?.rows.map((r) => r.id) ?? []);
            setDraft(null);
            toast({ message: `Cleared ${typeLabel} on ${dayLabel}.` });
          } catch (e) {
            toast({ message: problemText(e, "The day was not cleared. Try again.") });
            return false;
          }
        }}
      />
    </section>
  );
}
