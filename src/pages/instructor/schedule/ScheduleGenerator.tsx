import { useEffect, useMemo, useState } from "react";
import { courseDateOnly } from "@/lib/dateOnly";
import type { SpeechType } from "@/lib/api/instructor";
import { formatDate, plural, speechName } from "@/lib/format";
import type { Lineup, PresenterRow, RosterStudent, useScheduleActions } from "@/lib/queries/instructor/schedule";
import {
  STRATEGY_LABEL,
  compoundShuffle,
  evenSplit,
  historyPush,
  historyRedo,
  historyStart,
  historyUndo,
  moveInList,
  splitIntoDays,
  type History,
  type ShuffleStrategy,
} from "@/lib/smartShuffle";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { toast } from "@/components/ui/Toast";
import { problemText } from "../scheduleFeedbackErrors";
import { NativeSelect } from "./parts";

type Actions = ReturnType<typeof useScheduleActions>;

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (date: string, typeId: string) => void;
  speechTypes: SpeechType[];
  students: RosterStudent[];
  rows: PresenterRow[];
  lineups: Lineup[];
  today: string | null;
  actions: Actions;
};

/**
 * Schedule generator (BLUEPRINT 7.x, the old site's ScheduleGenerator): split the roster of one
 * speech across several days, shuffle with the smart shuffle (two strategies chained, 20 undo
 * steps), fine-tune the order, then save every day in one call. Saved days stay drafts until
 * the instructor publishes them on the page.
 */
export function ScheduleGenerator(props: Props) {
  // Shuffles and moves are lost on close, so closing with changes asks first.
  const [dirty, setDirty] = useState(false);
  const [askClose, setAskClose] = useState(false);
  const close = () => {
    setDirty(false);
    setAskClose(false);
    props.onClose();
  };
  const requestClose = () => (dirty ? setAskClose(true) : close());
  return (
    <>
      <Dialog open={props.open} onOpenChange={(o) => !o && requestClose()}>
        {props.open ? (
          <DialogContent className="sm:max-w-[760px]" showClose>
            <GeneratorForm
              {...props}
              onClose={requestClose}
              onSaved={(d, t) => {
                setDirty(false);
                props.onSaved(d, t);
              }}
              onDirty={setDirty}
            />
          </DialogContent>
        ) : null}
      </Dialog>
      <ConfirmDialog
        open={askClose}
        onOpenChange={setAskClose}
        title="Close without saving?"
        description="The shuffled order and any moves you made will be lost."
        confirmLabel="Close without saving"
        cancelLabel="Keep editing"
        onConfirm={() => {
          close();
          return true;
        }}
      />
    </>
  );
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function GeneratorForm({
  onClose,
  onSaved,
  onDirty,
  speechTypes,
  students,
  rows,
  lineups,
  today,
  actions,
}: Props & { onDirty: (d: boolean) => void }) {
  const regular = speechTypes.filter((t) => !t.is_makeup);
  const [typeId, setTypeId] = useState(regular[0]?.id ?? speechTypes[0]?.id ?? "");
  const [includeScheduled, setIncludeScheduled] = useState(false);
  const start = today ?? courseDateOnly();
  const [dates, setDates] = useState<string[]>([start, addDays(start, 2)]);

  const active = useMemo(
    () => students.filter((s) => s.is_active).sort((a, b) => a.display_name.localeCompare(b.display_name)),
    [students],
  );
  const scheduled = useMemo(() => new Set(rows.filter((r) => r.speech_type_id === typeId).map((r) => r.student_id)), [rows, typeId]);
  const pool = useMemo(
    () => active.filter((s) => includeScheduled || !scheduled.has(s.id)).map((s) => s.id),
    [active, includeScheduled, scheduled],
  );
  const poolKey = pool.join(",");
  const names = useMemo(() => new Map(students.map((s) => [s.id, s.display_name])), [students]);

  const [hist, setHist] = useState<{ key: string; h: History<{ order: string[]; used: ShuffleStrategy[] }> }>({
    key: poolKey,
    h: historyStart({ order: pool, used: [] }),
  });
  // A new speech or roster filter starts a fresh, alphabetical order.
  const h = hist.key === poolKey ? hist.h : historyStart({ order: pool, used: [] });
  const order = h.present.order;
  const changed = h.past.length > 0;
  useEffect(() => onDirty(changed), [changed, onDirty]);

  const [countsFor, setCountsFor] = useState<{ key: string; counts: number[] } | null>(null);
  const countsKey = `${pool.length}|${dates.length}`;
  const counts = countsFor && countsFor.key === countsKey ? countsFor.counts : evenSplit(pool.length, dates.length);
  const { days, left } = splitIntoDays(order, counts);

  const [error, setError] = useState<string | null>(null);
  const cleanDates = dates.filter(Boolean);
  const dup = new Set(cleanDates).size !== cleanDates.length;
  const past = today ? cleanDates.some((d) => d < today) : false;
  const replaced = lineups.filter((l) => l.speech_type_id === typeId && cleanDates.includes(l.date));
  const typeLabel = speechName(speechTypes.find((t) => t.id === typeId)?.name ?? "speech");

  const push = (next: { order: string[]; used: ShuffleStrategy[] }) => setHist({ key: poolKey, h: historyPush(h, next) });
  const shuffle = () => {
    const r = compoundShuffle(order, Math.random, h.present.used[0]);
    push({ order: r.result, used: r.used });
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length) return;
    push({ order: moveInList(order, from, to), used: h.present.used });
  };
  const setCount = (i: number, v: number) => {
    const next = [...counts];
    next[i] = Math.max(0, Math.min(200, Number.isFinite(v) ? Math.floor(v) : 0));
    setCountsFor({ key: countsKey, counts: next });
  };

  const save = () => {
    setError(null);
    if (!typeId) return setError("Pick a speech first.");
    if (cleanDates.length !== dates.length) return setError("Every day needs a date. Remove the empty ones.");
    if (dup) return setError("The same date is listed twice. Each day can appear once.");
    if (past) return setError("Running orders can only be made for today or later.");
    const payload = days.map((d, i) => ({ date: dates[i], order: d })).filter((d) => d.order.length);
    if (!payload.length) return setError("No students are placed on any day yet.");
    actions.saveDays.mutate(
      { speech_type_id: typeId, days: payload },
      {
        onSuccess: () => {
          const n = payload.reduce((a, d) => a + d.order.length, 0);
          toast({
            message: `Saved ${plural(payload.length, "running order")} for the ${typeLabel} speech, ${plural(n, "presenter")}. Publish them when you are ready.`,
          });
          onSaved(payload[0].date, typeId);
          onClose();
        },
        onError: (e) => setError(problemText(e, "Nothing was saved. Try again.")),
      },
    );
  };

  let index = 0;
  return (
    <div>
      <DialogTitle>Generate a schedule</DialogTitle>
      <DialogDescription>
        Split the class across the days of one speech, shuffle the order, then save. Nothing is shown to students until you publish.
      </DialogDescription>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Speech">
          <NativeSelect value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            {speechTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {speechName(t.name)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <label className="flex min-h-11 items-center gap-3 self-end text-small">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={includeScheduled}
            onChange={(e) => setIncludeScheduled(e.target.checked)}
          />
          Include students already scheduled for this speech ({scheduled.size})
        </label>
      </div>

      <p className="mt-4 text-small text-ink-2">
        {plural(pool.length, "student")} to place
        {left.length ? `, ${left.length} not placed yet: raise a day's count to fit them` : ""}.
      </p>

      <fieldset className="mt-4">
        <legend className="text-small font-semibold">Days and how many present on each</legend>
        <ul className="mt-2 grid gap-2">
          {dates.map((d, i) => (
            <li key={i} className="grid grid-cols-[1fr_96px_44px] items-center gap-2">
              <Input
                type="date"
                aria-label={`Day ${i + 1} date`}
                value={d}
                min={today ?? undefined}
                onChange={(e) => setDates(dates.map((x, j) => (j === i ? e.target.value : x)))}
              />
              <Input
                type="number"
                inputMode="numeric"
                aria-label={`Presenters on day ${i + 1}`}
                min={0}
                value={counts[i] ?? 0}
                onChange={(e) => setCount(i, Number(e.target.value))}
              />
              <IconButton
                icon="close"
                aria-label={`Remove day ${i + 1}`}
                disabled={dates.length <= 1}
                onClick={() => setDates(dates.filter((_, j) => j !== i))}
              />
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={dates.length >= 20}
            onClick={() => setDates([...dates, addDays(dates[dates.length - 1] || start, 1)])}
          >
            <Icon name="plus" size={18} />
            Add a day
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setCountsFor(null)}>
            Split evenly
          </Button>
        </div>
      </fieldset>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" onClick={shuffle} disabled={order.length < 2}>
          <Icon name="refresh" size={18} />
          Shuffle
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setHist({ key: poolKey, h: historyUndo(h) })} disabled={!h.past.length}>
          <Icon name="undo" size={18} />
          Undo
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setHist({ key: poolKey, h: historyRedo(h) })} disabled={!h.future.length}>
          Redo
        </Button>
        <p className="text-small text-ink-2" aria-live="polite">
          {h.present.used.length
            ? `Shuffled: ${h.present.used.map((s) => STRATEGY_LABEL[s]).join(", then ")}.`
            : "Alphabetical until you shuffle."}
        </p>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {days.map((d, i) => (
          <section
            key={i}
            aria-label={dates[i] ? formatDate(dates[i], "long") : `Day ${i + 1}`}
            className="rounded-lg border border-border"
          >
            <h3 className="border-b border-border px-3 py-2 text-small font-semibold">
              {dates[i] ? formatDate(dates[i], "long") : `Day ${i + 1}`}
              <span className="font-normal text-ink-2"> · {plural(d.length, "presenter")}</span>
            </h3>
            {d.length ? (
              <ol className="divide-y divide-border">
                {d.map((id, j) => {
                  const at = index++;
                  const name = names.get(id) ?? "Student";
                  return (
                    <li key={id} className="flex items-center gap-2 px-3 py-1.5 text-small">
                      <span className="w-6 tabular-nums text-ink-2">{j + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{name}</span>
                      <IconButton
                        icon="chevron-left"
                        className="rotate-90"
                        size="sm"
                        aria-label={`Move ${name} earlier`}
                        disabled={at === 0}
                        onClick={() => move(at, at - 1)}
                      />
                      <IconButton
                        icon="chevron-right"
                        className="rotate-90"
                        size="sm"
                        aria-label={`Move ${name} later`}
                        disabled={at === order.length - 1}
                        onClick={() => move(at, at + 1)}
                      />
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="px-3 py-3 text-small text-ink-2">Nobody on this day.</p>
            )}
          </section>
        ))}
      </div>

      {replaced.length ? (
        <Callout className="mt-4" tone="warning">
          {replaced.map((l) => formatDate(l.date)).join(", ")} already{" "}
          {replaced.length === 1 ? "has a running order" : "have running orders"} for this speech. Saving replaces{" "}
          {replaced.length === 1 ? "it" : "them"}.
        </Callout>
      ) : null}

      {error ? (
        <p role="alert" className="mt-4 flex items-start gap-2 text-small text-destructive">
          <Icon name="alert" size={20} />
          {error}
        </p>
      ) : null}

      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={save} loading={actions.saveDays.isPending} loadingLabel="Saving…" disabled={!pool.length}>
          Save {plural(days.filter((d) => d.length).length, "day")}
        </Button>
      </DialogFooter>
    </div>
  );
}
