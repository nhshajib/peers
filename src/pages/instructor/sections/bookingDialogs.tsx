import { useState, type ReactNode } from "react";
import type { Section, SpeechType } from "@/lib/api/instructor";
import { useCurrentSection } from "@/lib/queries/instructor";
import {
  useBookingMutations,
  useEligibility,
  type AdminBooking,
  type BookingConfig,
  type ConfigInput,
  type CopyPart,
  type CopyResult,
  type RosterStudent,
} from "@/lib/queries/instructor/sections";
import { formatCourseDate } from "@/lib/dateOnly";
import { formatWhen, plural } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field, FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Switch } from "@/components/ui/Switch";
import { Checkbox } from "@/components/ui/Table";
import { toast } from "@/components/ui/Toast";
import { courseLocalToIso, expandDates, holdLabel, HOLD_OPTIONS, isoToCourseLocal, type Cell, type Day } from "./bookingModel";
import { FormDialog } from "./FormDialog";
import { fieldProblem, formProblem, problem, type Problem } from "./problems";

const day = (d: string) => formatCourseDate(d);

/* ---------- rules ---------- */

export function RulesDialog({ section, config, types, onClose }: { section: Section; config: BookingConfig; types: SpeechType[]; onClose: () => void }) {
  const { setConfig } = useBookingMutations(section.id);
  const [enabled, setEnabled] = useState(config.enabled);
  const [opens, setOpens] = useState(isoToCourseLocal(config.opens_at));
  const [closes, setCloses] = useState(isoToCourseLocal(config.closes_at));
  const [hold, setHold] = useState(String(config.hold_seconds));
  const [multi, setMulti] = useState(config.allow_multi_slot);
  const [max, setMax] = useState(String(config.max_slots_per_student));
  const [seq, setSeq] = useState(config.sequential_day_lock);
  const regular = types.filter((t) => !t.is_makeup);
  const [limits, setLimits] = useState<Record<string, string>>(() =>
    Object.fromEntries(regular.map((t) => [t.id, config.makeup_limits[t.id] === undefined ? "" : String(config.makeup_limits[t.id])])),
  );
  const [p, setP] = useState<Problem | null>(null);

  const submit = () => {
    const maxN = Number(max);
    if (multi && (!Number.isInteger(maxN) || maxN < 1 || maxN > 10))
      return setP({ code: "max", text: "Enter 1 to 10 slots per student.", field: "max" });
    if (opens && closes && closes <= opens) return setP({ code: "window", text: "Booking must close after it opens.", field: "closes" });
    const cfg: ConfigInput = {
      enabled,
      opens_at: opens ? courseLocalToIso(opens) : null,
      closes_at: closes ? courseLocalToIso(closes) : null,
      hold_seconds: Number(hold),
      allow_multi_slot: multi,
      max_slots_per_student: multi ? maxN : 1,
      sequential_day_lock: seq,
    };
    if (config.is_makeup) {
      const out: Record<string, number> = {};
      for (const [id, v] of Object.entries(limits)) {
        if (v.trim() === "") continue;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0) return setP({ code: "invalid_makeup_limit", text: "Make-up limits must be whole numbers of 0 or more.", field: "makeup" });
        out[id] = n;
      }
      cfg.makeup_limits = out;
    }
    setP(null);
    setConfig.mutate(
      { section_id: section.id, speech_type_id: config.speech_type_id, config: cfg },
      {
        onSuccess: () => {
          toast({ message: `Saved the ${config.speech_type} booking rules.` });
          onClose();
        },
        onError: (e) => setP(problem(e)),
      },
    );
  };

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${config.speech_type} booking rules`}
      description="Times are course time, New York. Changes apply to new bookings; existing bookings stay."
      submitLabel="Save rules"
      pending={setConfig.isPending}
      error={formProblem(p, ["max", "closes", "makeup"])}
      onSubmit={submit}
      className="sm:max-w-[560px]"
    >
      <SwitchRow label="Booking turned on" body="Students see this speech in booking while the window is open." checked={enabled} onChange={setEnabled} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Opens" hint="Empty opens it now.">
          <Input type="datetime-local" value={opens} onChange={(e) => setOpens(e.target.value)} />
        </Field>
        <Field label="Closes" hint="Empty keeps it open." error={fieldProblem(p, "closes")}>
          <Input type="datetime-local" value={closes} min={opens || undefined} onChange={(e) => setCloses(e.target.value)} />
        </Field>
      </div>
      <Field label="Hold time" hint="How long a student keeps a slot while confirming.">
        <Select value={hold} onChange={(e) => setHold(e.target.value)}>
          {HOLD_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {holdLabel(s)}
            </option>
          ))}
          {HOLD_OPTIONS.includes(config.hold_seconds as (typeof HOLD_OPTIONS)[number]) ? null : (
            <option value={config.hold_seconds}>{config.hold_seconds} seconds</option>
          )}
        </Select>
      </Field>
      {config.is_makeup ? null : (
        <>
          <SwitchRow label="More than one slot per student" body="For speeches given more than once." checked={multi} onChange={setMulti} />
          {multi ? (
            <Field label="Slots per student" error={fieldProblem(p, "max")}>
              <Input type="number" inputMode="numeric" min={1} max={10} value={max} onChange={(e) => setMax(e.target.value)} className="max-w-32" />
            </Field>
          ) : null}
        </>
      )}
      <SwitchRow label="Fill days in order" body="Students can book a day only when earlier days are full." checked={seq} onChange={setSeq} />
      {config.is_makeup ? (
        <fieldset className="min-w-0">
          <legend className="text-small font-semibold">Make-ups allowed per missed speech</legend>
          <p className="mt-1 text-small text-muted-foreground">Empty means not offered; 0 closes it.</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {regular.map((t) => (
              <Field key={t.id} label={t.name}>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={limits[t.id] ?? ""}
                  onChange={(e) => setLimits((l) => ({ ...l, [t.id]: e.target.value }))}
                  invalid={p?.field === "makeup"}
                />
              </Field>
            ))}
          </div>
          {fieldProblem(p, "makeup") ? <FieldError>{fieldProblem(p, "makeup")}</FieldError> : null}
        </fieldset>
      ) : null}
    </FormDialog>
  );
}

function SwitchRow({ label, body, checked, onChange }: { label: string; body: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-small font-semibold">{label}</p>
        <p className="text-small text-muted-foreground">{body}</p>
      </div>
      <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

/* ---------- generate slots ---------- */

const WEEKDAYS = [
  { n: 1, label: "Mon" },
  { n: 2, label: "Tue" },
  { n: 3, label: "Wed" },
  { n: 4, label: "Thu" },
  { n: 5, label: "Fri" },
  { n: 6, label: "Sat" },
  { n: 0, label: "Sun" },
];

export function GenerateDialog({
  section,
  config,
  today,
  defaultPerDay,
  onClose,
}: {
  section: Section;
  config: BookingConfig;
  today: string;
  defaultPerDay: number;
  onClose: () => void;
}) {
  const { generate } = useBookingMutations(section.id);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [wd, setWd] = useState<Set<number>>(new Set([1, 2, 3, 4, 5]));
  const [perDay, setPerDay] = useState(String(Math.min(50, defaultPerDay)));
  const [p, setP] = useState<Problem | null>(null);
  const dates = expandDates(from, to, wd);
  const n = Number(perDay);
  const tooMany = dates.length > 120;

  const submit = () => {
    if (!dates.length) return setP({ code: "dates", text: "No dates match. Check the range and the weekdays.", field: "dates" });
    if (tooMany) return setP({ code: "dates", text: "Choose at most 120 days at a time.", field: "dates" });
    if (!Number.isInteger(n) || n < 1 || n > 50) return setP({ code: "per", text: "Enter 1 to 50 slots a day.", field: "per" });
    setP(null);
    generate.mutate(
      { section_id: section.id, speech_type_id: config.speech_type_id, dates, slots_per_day: n },
      {
        onSuccess: (r) => {
          toast({
            message: r.created
              ? `Added ${plural(r.created, "slot")} on ${plural(dates.length, "day")}.`
              : `Those ${plural(dates.length, "day")} already had ${n} slots, so nothing was added.`,
          });
          onClose();
        },
        onError: (e) => setP(problem(e)),
      },
    );
  };

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Add ${config.speech_type} slots`}
      description="Adds slots 1 to N on each day. Days that already have slots keep them and their bookings."
      submitLabel={dates.length && !tooMany && n >= 1 ? `Add slots on ${plural(dates.length, "day")}` : "Add slots"}
      pending={generate.isPending}
      error={formProblem(p, ["dates", "per"])}
      onSubmit={submit}
      className="sm:max-w-[560px]"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="From">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To">
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <fieldset className="min-w-0">
        <legend className="text-small font-semibold">On these days</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {WEEKDAYS.map((w) => (
            <label key={w.n} className="flex h-11 cursor-pointer items-center gap-2 rounded border border-input bg-card px-3 text-small has-[:checked]:border-foreground">
              <Checkbox
                aria-label={w.label}
                checked={wd.has(w.n)}
                onChange={(e) =>
                  setWd((s) => {
                    const next = new Set(s);
                    if (e.target.checked) next.add(w.n);
                    else next.delete(w.n);
                    return next;
                  })
                }
              />
              <span aria-hidden="true">{w.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Slots a day" error={fieldProblem(p, "per")}>
        <Input type="number" inputMode="numeric" min={1} max={50} value={perDay} onChange={(e) => setPerDay(e.target.value)} className="max-w-32" />
      </Field>
      <p role="status" className="tnum text-small text-ink-2">
        {fieldProblem(p, "dates") ? null : dates.length === 0
          ? "No dates match yet."
          : tooMany
            ? "That is more than 120 days. Shorten the range."
            : `${plural(dates.length, "day")}: ${dates.slice(0, 4).map(day).join(", ")}${dates.length > 4 ? ` and ${dates.length - 4} more` : ""}.`}
      </p>
      {fieldProblem(p, "dates") ? <FieldError>{fieldProblem(p, "dates")}</FieldError> : null}
    </FormDialog>
  );
}

/* ---------- copy to other sections ---------- */

const PARTS: Array<{ key: CopyPart; label: string }> = [
  { key: "rules", label: "Rules (on or off, hold time, limits)" },
  { key: "windows", label: "Opening and closing times" },
  { key: "makeup", label: "Make-up limits" },
  { key: "dates_slots", label: "Dates and slots from today on" },
];

export function CopyDialog({ section, config, onClose }: { section: Section; config: BookingConfig; onClose: () => void }) {
  const { sections } = useCurrentSection();
  const others = sections.filter((s) => s.id !== section.id);
  const { copy } = useBookingMutations(section.id);
  const [targets, setTargets] = useState<Set<string>>(new Set());
  const [scope, setScope] = useState<"one" | "all">("one");
  const [parts, setParts] = useState<Set<CopyPart>>(new Set(["rules", "windows", "makeup", "dates_slots"]));
  const [p, setP] = useState<Problem | null>(null);
  const [result, setResult] = useState<CopyResult | null>(null);
  const name = (id: string) => sections.find((s) => s.id === id)?.name ?? "A section";

  const toggle = <T,>(set: Set<T>, v: T, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(v);
    else next.delete(v);
    return next;
  };

  const submit = () => {
    if (!targets.size) return setP({ code: "targets_required", text: "Choose at least one section to copy to.", field: "targets" });
    if (!parts.size) return setP({ code: "invalid_parts", text: "Choose what to copy.", field: "parts" });
    setP(null);
    copy.mutate(
      {
        source_section_id: section.id,
        target_section_ids: [...targets],
        ...(scope === "one" ? { speech_type_ids: [config.speech_type_id] } : {}),
        parts: [...parts],
      },
      { onSuccess: (r) => setResult(r), onError: (e) => setP(problem(e)) },
    );
  };

  if (result) {
    const ok = result.results.filter((r) => r.ok).length;
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent>
          <DialogTitle>{ok === result.results.length ? `Copied to ${plural(ok, "section")}` : `Copied to ${ok} of ${plural(result.results.length, "section")}`}</DialogTitle>
          <ul role="list" className="mt-4 border-t border-border">
            {result.results.map((r) => (
              <li key={r.section_id} className="flex items-start gap-3 border-b border-border py-2.5 text-small">
                <Icon name={r.ok ? "check-circle" : "alert"} size={20} className={r.ok ? "text-success" : "text-destructive"} />
                <span className="min-w-0">
                  <span className="font-semibold">{name(r.section_id)}</span>
                  <span className="block text-ink-2">
                    {r.ok
                      ? `${plural(r.configs ?? 0, "speech", "speeches")} updated, ${plural(r.created_slots ?? 0, "slot")} added.`
                      : problem(r.error ?? "unknown").text}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Copy booking settings"
      description={`From ${section.name}. Settings are added or replaced; booked slots in the other sections are never removed.`}
      submitLabel={targets.size ? `Copy to ${plural(targets.size, "section")}` : "Copy"}
      pending={copy.isPending}
      error={formProblem(p, ["targets", "parts"])}
      onSubmit={submit}
      className="sm:max-w-[560px]"
    >
      <fieldset className="min-w-0">
        <legend className="text-small font-semibold">To these sections</legend>
        {others.length === 0 ? (
          <p className="mt-1 text-small text-ink-2">You have no other sections to copy to.</p>
        ) : (
          <div className="mt-1 flex flex-col">
            {others.map((s) => (
              <label key={s.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-small">
                <Checkbox aria-label={s.name} checked={targets.has(s.id)} onChange={(e) => setTargets((t) => toggle(t, s.id, e.target.checked))} />
                <span aria-hidden="true">{s.name}</span>
              </label>
            ))}
          </div>
        )}
        {fieldProblem(p, "targets") ? <FieldError>{fieldProblem(p, "targets")}</FieldError> : null}
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="text-small font-semibold">Which speeches</legend>
        <div className="mt-1 flex flex-col">
          {(["one", "all"] as const).map((v) => (
            <label key={v} className="flex min-h-11 cursor-pointer items-center gap-3 text-small">
              <input type="radio" name="copy-scope" value={v} checked={scope === v} onChange={() => setScope(v)} className="h-[18px] w-[18px] accent-foreground" />
              {v === "one" ? `Only ${config.speech_type}` : "Every speech set up here"}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="text-small font-semibold">What to copy</legend>
        <div className="mt-1 flex flex-col">
          {PARTS.map((pt) => (
            <label key={pt.key} className="flex min-h-11 cursor-pointer items-center gap-3 text-small">
              <Checkbox aria-label={pt.label} checked={parts.has(pt.key)} onChange={(e) => setParts((s) => toggle(s, pt.key, e.target.checked))} />
              <span aria-hidden="true">{pt.label}</span>
            </label>
          ))}
        </div>
        {fieldProblem(p, "parts") ? <FieldError>{fieldProblem(p, "parts")}</FieldError> : null}
      </fieldset>
    </FormDialog>
  );
}

/* ---------- auto-assign (preview, then confirm) ---------- */

export function AutoAssignDialog({ section, config, onClose }: { section: Section; config: BookingConfig; onClose: () => void }) {
  const el = useEligibility(section.id, config.speech_type_id, true);
  const { autoAssign } = useBookingMutations(section.id);
  const [p, setP] = useState<Problem | null>(null);
  const e = el.data;
  const canRun = !!e && e.window_closed && !e.is_makeup && e.will_assign > 0;

  const run = () =>
    autoAssign.mutate(
      { section_id: section.id, speech_type_id: config.speech_type_id },
      {
        onSuccess: (r) => {
          toast({
            message: `Assigned ${plural(r.assigned, "student")} to ${config.speech_type} slots.${r.unassigned ? ` ${r.unassigned} still ${r.unassigned === 1 ? "has" : "have"} no slot.` : ""}`,
          });
          onClose();
        },
        onError: (err) => setP(problem(err)),
      },
    );

  return (
    <Dialog open onOpenChange={(o) => !o && !autoAssign.isPending && onClose()}>
      <DialogContent>
        <DialogTitle>Auto-assign {config.speech_type}</DialogTitle>
        <DialogDescription>Students without a slot are placed in open slots from today on, at random. No existing booking moves.</DialogDescription>
        <div className="mt-5" aria-live="polite">
          {el.isPending ? (
            <div aria-busy="true">
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="mt-2 h-5 w-1/2" />
            </div>
          ) : el.isError ? (
            <ErrorState onRetry={() => el.refetch()}>{problem(el.error).text}</ErrorState>
          ) : e ? (
            <>
              <dl className="tnum grid grid-cols-2 gap-x-6 gap-y-3 border-t border-rule-strong pt-3">
                <Num label="Students without a slot" value={e.eligible_students} />
                <Num label="Open slots ahead" value={e.open_slots} />
                <Num label="Will be placed" value={e.will_assign} />
                <Num label={e.unassigned_students ? "Left without a slot" : "Spare slots after"} value={e.unassigned_students || e.spare_slots} />
              </dl>
              <div className="mt-4">
                {e.is_makeup ? (
                  <StatusLabel tone="warning">Make-up speeches cannot be auto-assigned.</StatusLabel>
                ) : !e.window_closed ? (
                  <StatusLabel tone="warning">
                    {config.closes_at ? `Booking is open until ${formatWhen(config.closes_at)}. Auto-assign runs after it closes.` : "Set a closing time in the booking rules first."}
                  </StatusLabel>
                ) : e.will_assign === 0 ? (
                  <p className="text-small text-ink-2">{e.eligible_students ? "There are no open slots ahead. Add slots first." : "Every active student has a slot."}</p>
                ) : e.unassigned_students ? (
                  <StatusLabel tone="warning">{plural(e.unassigned_students, "student")} will still have no slot. Add slots to place everyone.</StatusLabel>
                ) : null}
              </div>
            </>
          ) : null}
          {p ? <FieldError className="mt-3">{p.text}</FieldError> : null}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={autoAssign.isPending}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!canRun} loading={autoAssign.isPending} onClick={run}>
            {e && canRun ? `Assign ${plural(e.will_assign, "student")}` : "Assign students"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Num({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-small text-ink-2">{label}</dt>
      <dd className="font-display text-title">{value}</dd>
    </div>
  );
}

/* ---------- one slot: book, move, swap, cancel ---------- */

type SlotView = "main" | "cancel";

export function SlotDialog({
  section,
  config,
  cell,
  days,
  students,
  bookings,
  types,
  onClose,
}: {
  section: Section;
  config: BookingConfig;
  cell: Cell;
  days: Day[];
  students: RosterStudent[];
  bookings: AdminBooking[];
  types: SpeechType[];
  onClose: () => void;
}) {
  const m = useBookingMutations(section.id);
  const [view, setView] = useState<SlotView>("main");
  const [p, setP] = useState<Problem | null>(null);
  const b = cell.booking;
  const where = `slot ${cell.slot.slot_number} on ${day(cell.slot.slot_date)}`;
  const pending = m.book.isPending || m.move.isPending || m.swap.isPending || m.cancel.isPending;

  // stale-grid codes (slot taken, booking gone) need nothing more: every booking mutation refetches the grid on settle
  const fail = (e: unknown) => setP(problem(e));

  // book
  const bookedIds = new Set(bookings.map((x) => x.student_id));
  const sortedStudents = [...students].sort((x, y) => Number(bookedIds.has(x.id)) - Number(bookedIds.has(y.id)) || x.display_name.localeCompare(y.display_name));
  const [studentId, setStudentId] = useState(sortedStudents[0]?.id ?? "");
  const regular = types.filter((t) => !t.is_makeup);
  const [originalId, setOriginalId] = useState(regular[0]?.id ?? "");
  const book = () => {
    const s = students.find((x) => x.id === studentId);
    if (!s) return setP({ code: "student", text: "Choose a student.", field: "student" });
    setP(null);
    m.book.mutate(
      { student_id: s.id, slot_id: cell.slot.id, ...(config.is_makeup ? { original_speech_type_id: originalId } : {}) },
      {
        onSuccess: (r) => {
          toast({
            message: `Booked ${s.display_name} into ${where}.`,
            undo: () => m.cancel.mutate({ booking_id: r.booking.booking_id }, { onError: (e) => toast({ message: problem(e).text }) }),
          });
          onClose();
        },
        onError: fail,
      },
    );
  };

  // move
  const openCells = days.flatMap((d) => d.cells).filter((c) => c.state === "open");
  const targets = openCells.filter((c) => c.slot.id !== cell.slot.id && !days.find((d) => d.date === c.slot.slot_date)?.past);
  const [moveTo, setMoveTo] = useState(targets[0]?.slot.id ?? "");
  const move = () => {
    if (!b) return;
    const t = targets.find((c) => c.slot.id === moveTo);
    if (!t) return setP({ code: "move", text: "Choose an open slot.", field: "move" });
    setP(null);
    const from = cell.slot.id;
    m.move.mutate(
      { booking_id: b.booking_id, new_slot_id: t.slot.id },
      {
        onSuccess: () => {
          toast({
            message: `Moved ${b.student_name} to slot ${t.slot.slot_number} on ${day(t.slot.slot_date)}.`,
            undo: () => m.move.mutate({ booking_id: b.booking_id, new_slot_id: from }, { onError: (e) => toast({ message: problem(e).text }) }),
          });
          onClose();
        },
        onError: fail,
      },
    );
  };

  // swap
  const others = bookings.filter((x) => b && x.booking_id !== b.booking_id);
  const [swapWith, setSwapWith] = useState(others[0]?.booking_id ?? "");
  const swap = () => {
    if (!b) return;
    const o = others.find((x) => x.booking_id === swapWith);
    if (!o) return setP({ code: "swap", text: "Choose a booking to swap with.", field: "swap" });
    setP(null);
    m.swap.mutate(
      { booking_a_id: b.booking_id, booking_b_id: o.booking_id },
      {
        onSuccess: () => {
          toast({
            message: `Swapped ${b.student_name} and ${o.student_name}.`,
            undo: () => m.swap.mutate({ booking_a_id: b.booking_id, booking_b_id: o.booking_id }, { onError: (e) => toast({ message: problem(e).text }) }),
          });
          onClose();
        },
        onError: fail,
      },
    );
  };

  // cancel
  const cancel = () => {
    if (!b) return;
    setP(null);
    m.cancel.mutate(
      { booking_id: b.booking_id },
      {
        onSuccess: () => {
          toast({
            message: `Cancelled ${b.student_name}’s booking for ${where}.`,
            undo: () =>
              m.book.mutate(
                { student_id: b.student_id, slot_id: b.slot_id, ...(b.original_speech_type_id ? { original_speech_type_id: b.original_speech_type_id } : {}) },
                { onError: (e) => toast({ message: problem(e).text }) },
              ),
          });
          onClose();
        },
        onError: fail,
      },
    );
  };

  const title = b ? `${b.student_name}, ${where}` : cell.state === "held" ? `Held: ${where}` : `Open: ${where}`;

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-[520px]">
        {view === "cancel" && b ? (
          <>
            <DialogTitle>Cancel {b.student_name}’s booking?</DialogTitle>
            <DialogDescription>
              {config.speech_type}, {where}. The slot opens again and goes to the first student on the waitlist, if any.
            </DialogDescription>
            {p ? <FieldError className="mt-4">{p.text}</FieldError> : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setView("main")} disabled={pending}>
                Keep booking
              </Button>
              <Button variant="destructive" onClick={cancel} loading={m.cancel.isPending}>
                <Icon name="close" size={18} />
                Cancel booking
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {b
                ? `${config.speech_type}${b.missed_speech_types[0] ? `, make-up for ${b.missed_speech_types[0]}` : ""}. Booked by ${b.booked_by === "student" ? "the student" : b.booked_by === "auto_assign" ? "auto-assign" : "you"}.`
                : cell.state === "held"
                  ? `A student is holding this slot until ${cell.slot.lock_expires_at ? formatWhen(cell.slot.lock_expires_at) : "the hold runs out"}. Booking someone else here ends that hold.`
                  : `${config.speech_type}. Book a student into this slot; booking rules and the window do not limit you.`}
            </DialogDescription>

            {b ? (
              <div className="mt-5 flex flex-col gap-5">
                <ActionRow
                  label="Move to"
                  empty="No open slot to move to. Add slots first."
                  error={fieldProblem(p, "move")}
                  hasOptions={targets.length > 0}
                  select={
                    <Select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                      {targets.map((c) => (
                        <option key={c.slot.id} value={c.slot.id}>
                          {day(c.slot.slot_date)}, slot {c.slot.slot_number}
                        </option>
                      ))}
                    </Select>
                  }
                  button={
                    <Button variant="secondary" onClick={move} loading={m.move.isPending} disabled={pending && !m.move.isPending}>
                      Move
                    </Button>
                  }
                />
                <ActionRow
                  label="Swap with"
                  empty="Nobody else has booked this speech yet."
                  error={fieldProblem(p, "swap")}
                  hasOptions={others.length > 0}
                  select={
                    <Select value={swapWith} onChange={(e) => setSwapWith(e.target.value)}>
                      {others.map((x) => (
                        <option key={x.booking_id} value={x.booking_id}>
                          {x.student_name}, {day(x.slot_date)} slot {x.slot_number}
                        </option>
                      ))}
                    </Select>
                  }
                  button={
                    <Button variant="secondary" onClick={swap} loading={m.swap.isPending} disabled={pending && !m.swap.isPending}>
                      Swap
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="mt-5 flex flex-col gap-4">
                {students.length === 0 ? (
                  <p className="text-small text-ink-2">This section has no active students. Add the roster in Students first.</p>
                ) : (
                  <Field label="Student" error={fieldProblem(p, "student")}>
                    <Select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                      {sortedStudents.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.display_name}
                          {bookedIds.has(s.id) ? " (already booked)" : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                {config.is_makeup ? (
                  <Field label="Make-up for" error={fieldProblem(p, "original")}>
                    <Select value={originalId} onChange={(e) => setOriginalId(e.target.value)}>
                      {regular.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
              </div>
            )}

            {formProblem(p, ["move", "swap", "student", "original"]) ? <FieldError className="mt-4">{formProblem(p, ["move", "swap", "student", "original"])}</FieldError> : null}

            <DialogFooter className={b ? "sm:justify-between" : undefined}>
              {b ? (
                <Button variant="link" className="justify-start text-destructive" onClick={() => (setP(null), setView("cancel"))} disabled={pending}>
                  Cancel this booking
                </Button>
              ) : null}
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button variant="secondary" onClick={onClose} disabled={pending}>
                  Close
                </Button>
                {b ? null : (
                  <Button variant="primary" onClick={book} loading={m.book.isPending} disabled={students.length === 0}>
                    Book student
                  </Button>
                )}
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ActionRow({
  label,
  empty,
  error,
  hasOptions,
  select,
  button,
}: {
  label: string;
  empty: string;
  error?: string;
  hasOptions: boolean;
  select: ReactNode;
  button: ReactNode;
}) {
  if (!hasOptions)
    return (
      <div>
        <p className="text-small font-semibold">{label}</p>
        <p className="mt-1 text-small text-ink-2">{empty}</p>
      </div>
    );
  return (
    <Field label={label} error={error}>
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">{select}</div>
        {button}
      </div>
    </Field>
  );
}
