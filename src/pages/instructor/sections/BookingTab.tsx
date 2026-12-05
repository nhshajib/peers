import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { Section, SpeechType } from "@/lib/api/instructor";
import { useInstructorInit } from "@/lib/queries/instructor";
import {
  useBookingConfig,
  useBookingMutations,
  useRoster,
  useSlots,
  useTypeBookings,
  useWaitlist,
  type BookingConfig,
} from "@/lib/queries/instructor/sections";
import { formatCourseDate } from "@/lib/dateOnly";
import { formatWhen, plural } from "@/lib/format";
import { serverNow } from "@/lib/serverClock";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Table, TableFrame, TableScroll, TBody, Td, Th, THead, Tr } from "@/components/ui/Table";
import { FilterTabs } from "@/components/ui/Tabs";
import { toast } from "@/components/ui/Toast";
import { AutoAssignDialog, CopyDialog, GenerateDialog, RulesDialog, SlotDialog } from "./bookingDialogs";
import { buildDays, daySummary, windowState, type Cell, type Day } from "./bookingModel";
import { FormDialog } from "./FormDialog";
import { problem, type Problem } from "./problems";

const day = (d: string) => formatCourseDate(d);

/**
 * Booking administration for one section: pick a speech, then its rules, the day-by-day grid of
 * slots with who booked each one, the waitlist and auto-assign. Every change refetches the grid.
 */
export default function BookingTab({ section }: { section: Section }) {
  const [params, setParams] = useSearchParams();
  const init = useInstructorInit();
  const cfg = useBookingConfig(section.id);
  const [setup, setSetup] = useState(false);
  const types = init.data?.speech_types ?? [];
  const configs = cfg.data?.configs ?? [];
  const wanted = params.get("type");
  const current = configs.find((c) => c.speech_type_id === wanted) ?? configs[0] ?? null;
  const unconfigured = types.filter((t) => t.is_active && !configs.some((c) => c.speech_type_id === t.id));

  const pick = (typeId: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set("type", typeId);
        return n;
      },
      { replace: true },
    );

  if (cfg.isPending) return <BookingSkeleton />;
  if (cfg.isError)
    return (
      <ErrorState onRetry={() => cfg.refetch()}>Couldn’t load booking for {section.name}. Check your connection and try again.</ErrorState>
    );

  return (
    <div>
      {configs.length === 0 ? (
        <EmptyState
          title="No speech is set up for booking"
          action={
            <Button variant="primary" onClick={() => setSetup(true)} disabled={unconfigured.length === 0}>
              Set up booking
            </Button>
          }
        >
          Choose a speech, then add dates and slots. Students book from the slots you create, inside the window you set.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <FilterTabs
              label="Speech"
              current={current?.speech_type_id ?? ""}
              onSelect={pick}
              items={configs.map((c) => ({ key: c.speech_type_id, label: c.speech_type, count: c.booked_count }))}
            />
            {unconfigured.length ? (
              <Button variant="ghost" size="sm" onClick={() => setSetup(true)} className="self-start">
                <Icon name="plus" size={18} />
                Set up another speech
              </Button>
            ) : null}
          </div>
          {current ? <TypePanel key={current.speech_type_id} section={section} config={current} types={types} /> : null}
        </>
      )}
      {setup ? <SetupDialog section={section} types={unconfigured} onClose={() => setSetup(false)} onDone={pick} /> : null}
    </div>
  );
}

function SetupDialog({ section, types, onClose, onDone }: { section: Section; types: SpeechType[]; onClose: () => void; onDone: (id: string) => void }) {
  const { setConfig } = useBookingMutations(section.id);
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const [p, setP] = useState<Problem | null>(null);
  const name = types.find((t) => t.id === typeId)?.name ?? "";
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Set up booking"
      description="Booking starts turned off, so you can add dates and slots before students see them."
      submitLabel="Set up booking"
      pending={setConfig.isPending}
      error={p?.text}
      onSubmit={() =>
        setConfig.mutate(
          { section_id: section.id, speech_type_id: typeId, config: { enabled: false } },
          {
            onSuccess: () => {
              toast({ message: `Set up booking for ${name}. Add dates and slots next.` });
              onDone(typeId);
              onClose();
            },
            onError: (e) => setP(problem(e)),
          },
        )
      }
    >
      <Field label="Speech">
        <Select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      </Field>
    </FormDialog>
  );
}

type Dlg = "rules" | "generate" | "copy" | "auto" | null;

function TypePanel({ section, config, types }: { section: Section; config: BookingConfig; types: SpeechType[] }) {
  const init = useInstructorInit();
  const today = init.data?.course_today ?? "";
  const slots = useSlots(section.id, config.speech_type_id);
  const bookings = useTypeBookings(section.id, config.speech_type_id);
  const roster = useRoster(section.id);
  const now = serverNow();
  const [dlg, setDlg] = useState<Dlg>(null);
  const [cell, setCell] = useState<Cell | null>(null);
  const [clearDays, setClearDays] = useState<string[] | "all" | null>(null);
  const m = useBookingMutations(section.id);
  const gridRef = useRef<HTMLHeadingElement>(null);

  const days = useMemo(
    () => (slots.data && bookings.data ? buildDays(slots.data, bookings.data.bookings, today, now) : []),
    [slots.data, bookings.data, today, now],
  );
  const [showPast, setShowPast] = useState(false);
  const pastCount = days.filter((d) => d.past).length;
  const visible = showPast ? days : days.filter((d) => !d.past);
  // one row per day on wide screens when it fits (up to 4 slots), else 3 or 4 columns
  const most = Math.max(1, ...days.map((d) => d.cells.length));
  const cols = most <= 4 ? most : most % 4 === 0 || most > 9 ? 4 : 3;

  const active = (roster.data?.students ?? []).filter((s) => s.is_active);
  const bookedStudents = new Set((bookings.data?.bookings ?? []).map((b) => b.student_id));
  const notBooked = active.filter((s) => !bookedStudents.has(s.id)).length;
  const held = days.reduce((n, d) => n + d.held, 0);
  const openCount = days.filter((d) => !d.past).reduce((n, d) => n + d.open, 0);

  const removeOpen = () => {
    const dates = clearDays === "all" ? undefined : clearDays ?? undefined;
    return m.deleteEmpty
      .mutateAsync({ section_id: section.id, speech_type_id: config.speech_type_id, ...(dates ? { dates } : {}) })
      .then(
        (r) =>
          toast({
            message: `Removed ${plural(r.deleted, "open slot")}${r.kept_with_history ? `; kept ${r.kept_with_history} with booking history` : ""}.`,
          }),
        (e) => {
          toast({ message: problem(e).text });
          throw e;
        },
      );
  };

  return (
    <div className="mt-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-h2">{config.speech_type} booking</h2>
          <p className="mt-1 text-small">
            <WindowLine config={config} now={now} />
          </p>
          <p className="tnum mt-1 text-small text-ink-2">
            {config.booked_count} of {plural(config.slot_count, "slot")} booked.
            {held ? ` ${plural(held, "student")} ${held === 1 ? "is" : "are"} holding a slot now.` : ""}
            {roster.data && !config.is_makeup ? ` ${notBooked} ${notBooked === 1 ? "has" : "have"} not booked.` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setDlg("rules")} className="max-lg:h-11 max-lg:px-4 max-lg:text-body">
            <Icon name="settings" size={18} />
            Booking rules
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setDlg("generate")} className="max-lg:h-11 max-lg:px-4 max-lg:text-body">
            <Icon name="plus" size={18} />
            Add slots
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDlg("copy")} className="max-lg:h-11 max-lg:px-4 max-lg:text-body">
            <Icon name="copy" size={18} />
            Copy to other sections
          </Button>
        </div>
      </div>

      {config.is_makeup && config.makeup_remaining.length ? (
        <p className="tnum mt-3 text-small text-ink-2">
          Make-up places left:{" "}
          {config.makeup_remaining.map((r, i) => (
            <span key={r.original_speech_type_id}>
              {i ? ", " : ""}
              {r.name} {r.remaining} of {r.limit}
            </span>
          ))}
          .
        </p>
      ) : null}

      <section aria-labelledby="grid-h" className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-rule-strong pb-2">
          <h3 ref={gridRef} id="grid-h" tabIndex={-1} className="font-display text-h2 outline-none">
            Slots by day
          </h3>
          <div className="flex flex-wrap gap-2">
            {pastCount ? (
              <Button size="sm" variant="ghost" onClick={() => setShowPast((v) => !v)} aria-pressed={showPast}>
                {showPast ? "Hide past days" : `Show ${plural(pastCount, "past day")}`}
              </Button>
            ) : null}
            {openCount ? (
              <Button size="sm" variant="ghost" onClick={() => setClearDays("all")}>
                Remove all open slots
              </Button>
            ) : null}
          </div>
        </div>
        <Legend />
        {slots.isPending || bookings.isPending ? (
          <GridSkeleton />
        ) : slots.isError || bookings.isError ? (
          <ErrorState className="mt-4" onRetry={() => (slots.refetch(), bookings.refetch())}>
            Couldn’t load the slots. Check your connection and try again.
          </ErrorState>
        ) : visible.length === 0 ? (
          <EmptyState
            variant="row"
            className="px-0"
            action={
              <Button variant="secondary" onClick={() => setDlg("generate")}>
                Add dates and slots
              </Button>
            }
          >
            {days.length ? "No days ahead. Past days are hidden." : `No slots yet for ${config.speech_type}. Add the dates students can speak on and how many slots each day has.`}
          </EmptyState>
        ) : (
          <ol aria-label={`${config.speech_type} slots by day`} className="mt-1">
            {visible.map((d) => (
              <DayRow key={d.date} d={d} cols={cols} onCell={setCell} onClear={() => setClearDays([d.date])} />
            ))}
          </ol>
        )}
      </section>

      <WaitlistSection section={section} config={config} />

      {config.is_makeup ? null : (
        <section aria-labelledby="auto-h" className="mt-10">
          <h3 id="auto-h" className="font-display text-h2">
            Students without a slot
          </h3>
          <p className="mt-1 max-w-[65ch] text-small text-ink-2">
            After booking closes, auto-assign places every active student without a {config.speech_type} slot into the open slots from today on, at
            random. No existing booking is moved.
          </p>
          <Button variant="secondary" className="mt-3" onClick={() => setDlg("auto")}>
            Preview auto-assign
          </Button>
        </section>
      )}

      {dlg === "rules" ? <RulesDialog section={section} config={config} types={types} onClose={() => setDlg(null)} /> : null}
      {dlg === "generate" ? (
        <GenerateDialog
          section={section}
          config={config}
          today={today}
          defaultPerDay={Math.max(0, ...(slots.data ?? []).map((s) => s.slot_number)) || 6}
          onClose={() => setDlg(null)}
        />
      ) : null}
      {dlg === "copy" ? <CopyDialog section={section} config={config} onClose={() => setDlg(null)} /> : null}
      {dlg === "auto" ? <AutoAssignDialog section={section} config={config} onClose={() => setDlg(null)} /> : null}
      {cell ? (
        <SlotDialog
          section={section}
          config={config}
          cell={cell}
          days={days}
          students={active}
          bookings={bookings.data?.bookings ?? []}
          types={types}
          onClose={() => setCell(null)}
        />
      ) : null}
      <ConfirmDialog
        open={!!clearDays}
        onOpenChange={(o) => !o && setClearDays(null)}
        title={clearDays === "all" || !clearDays ? `Remove all open ${config.speech_type} slots?` : `Remove open slots on ${day(clearDays[0])}?`}
        description="Slots nobody has booked are deleted. Booked slots and slots with booking history stay."
        confirmLabel="Remove open slots"
        returnFocus={gridRef}
        onConfirm={removeOpen}
      />
    </div>
  );
}

function WindowLine({ config, now }: { config: BookingConfig; now: number }) {
  const w = windowState(config, now);
  if (w === "off") return <StatusLabel tone="muted">Off. Students cannot see this speech in booking.</StatusLabel>;
  if (w === "upcoming") return <span>Opens {formatWhen(config.opens_at!, now)}{config.closes_at ? `, closes ${formatWhen(config.closes_at, now)}` : ""}.</span>;
  if (w === "closed") return <span className="text-ink-2">Closed {formatWhen(config.closes_at!, now)}.</span>;
  if (config.closes_at) return <StatusLabel tone="primary">Open, closes {formatWhen(config.closes_at, now)}</StatusLabel>;
  return <span>Open, with no closing time.</span>;
}

function Legend() {
  return (
    <ul aria-label="Key" className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-label text-ink-2">
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className="h-3 w-5 rounded-sm bg-foreground" />
        Booked
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className="h-3 w-5 rounded-sm border border-dashed border-ink-2" />
        Held now
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className="h-3 w-5 rounded-sm border border-border bg-card" />
        Open
      </li>
    </ul>
  );
}

function DayRow({ d, cols, onCell, onClear }: { d: Day; cols: number; onCell: (c: Cell) => void; onClear: () => void }) {
  const label = formatCourseDate(d.date);
  return (
    <li className={cn("grid gap-3 border-b border-border py-4 lg:grid-cols-[168px_minmax(0,1fr)] lg:gap-6", d.past && "opacity-70")}>
      <div className="flex items-baseline justify-between gap-3 lg:block">
        <h4 className="tnum font-display text-h3 font-semibold">{label}</h4>
        <p className={cn("tnum text-small text-ink-2 lg:mt-0.5", d.open === 0 && d.held === 0 && "font-semibold text-foreground")}>
          {daySummary(d)}
          {d.past ? ", past" : ""}
        </p>
        {d.open > 0 ? (
          <Button size="sm" variant="link" className="hidden h-auto px-0 text-label text-ink-2 lg:mt-1 lg:inline-flex" onClick={onClear}>
            Remove open slots
          </Button>
        ) : null}
      </div>
      <ul
        role="list"
        style={{ ["--cols" as string]: cols }}
        className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-[repeat(var(--cols),minmax(0,1fr))]"
      >
        {d.cells.map((c) => (
          <li key={c.slot.id}>
            <SlotButton c={c} date={label} onClick={() => onCell(c)} />
          </li>
        ))}
      </ul>
    </li>
  );
}

function SlotButton({ c, date, onClick }: { c: Cell; date: string; onClick: () => void }) {
  const who = c.booking?.student_name;
  const label =
    c.state === "booked"
      ? `Slot ${c.slot.slot_number}, ${date}, booked by ${who ?? "a student"}. Manage`
      : c.state === "held"
        ? `Slot ${c.slot.slot_number}, ${date}, held by a student now. Manage`
        : `Slot ${c.slot.slot_number}, ${date}, open. Book a student`;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded border px-3 py-2 text-left text-small",
        "transition-[background-color,border-color] duration-1 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        c.state === "booked" && "border-foreground bg-foreground text-background hover:bg-foreground/90",
        c.state === "held" && "border-dashed border-ink-2 bg-transparent hover:bg-accent",
        c.state === "open" && "border-border bg-card hover:border-input",
      )}
    >
      <span className={cn("tnum w-5 flex-none text-right font-semibold", c.state === "booked" ? "text-background/75" : "text-ink-2")}>
        {c.slot.slot_number}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">
        {c.state === "booked" ? (who ?? "Booked") : c.state === "held" ? "Held now" : <span className="text-ink-2">Open</span>}
      </span>
      {c.booking?.original_speech_type_id ? (
        <span className="flex-none text-label text-background/75">for {c.booking.missed_speech_types[0] ?? "missed"}</span>
      ) : null}
    </button>
  );
}

function WaitlistSection({ section, config }: { section: Section; config: BookingConfig }) {
  const wl = useWaitlist(section.id, config.speech_type_id);
  const m = useBookingMutations(section.id);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const rows = wl.data?.waitlist ?? [];

  return (
    <section aria-labelledby="wait-h" className="mt-10">
      <h3 ref={headRef} id="wait-h" tabIndex={-1} className="font-display text-h2 outline-none">
        Waitlist
      </h3>
      <p className="mt-1 text-small text-ink-2">Students waiting for a slot on a full day. The first in line gets a slot as soon as one opens.</p>
      {wl.isPending ? (
        <Skeleton className="mt-3 h-20 w-full" />
      ) : wl.isError ? (
        <ErrorState className="mt-3" onRetry={() => wl.refetch()}>
          Couldn’t load the waitlist. Check your connection and try again.
        </ErrorState>
      ) : rows.length === 0 ? (
        <p className="mt-3 border-t border-border pt-3 text-small text-ink-2">Nobody is waiting for {config.speech_type}.</p>
      ) : (
        <TableFrame className="mt-3">
          <TableScroll>
            <Table caption={`${config.speech_type} waitlist`} className="min-w-[520px]">
              <THead>
                <tr>
                  <Th numeric className="w-12">
                    Place
                  </Th>
                  <Th>Student</Th>
                  <Th>Wants</Th>
                  <Th>Joined</Th>
                  <Th align="right">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {rows.map((r, i) => (
                  <Tr key={r.id}>
                    <Td numeric>{i + 1}</Td>
                    <Td className="font-semibold">{r.student_name}</Td>
                    <Td>
                      {r.desired_date ? day(r.desired_date) : "Any day"}
                      {r.current_booking_id ? <span className="block text-label text-ink-2">Swap from their booking</span> : null}
                    </Td>
                    <Td className="tnum text-ink-2">{formatWhen(r.created_at)}</Td>
                    <Td align="right">
                      <Button size="sm" variant="ghost" onClick={() => setRemoving({ id: r.id, name: r.student_name })} aria-label={`Remove ${r.student_name} from the waitlist`}>
                        Remove
                      </Button>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        </TableFrame>
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name ?? ""} from the waitlist?`}
        description="They stop waiting for a slot and keep any booking they already have. They can join again from their booking page."
        confirmLabel="Remove from waitlist"
        returnFocus={headRef}
        onConfirm={() =>
          removing
            ? m.waitlistRemove.mutateAsync({ waitlist_id: removing.id }).then(
                () => toast({ message: `Removed ${removing.name} from the waitlist.` }),
                (e) => {
                  toast({ message: problem(e).text });
                  throw e;
                },
              )
            : undefined
        }
      />
    </section>
  );
}

function GridSkeleton() {
  return (
    <div aria-busy="true" className="mt-1">
      <span role="status" className="sr-only">
        Loading slots
      </span>
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="grid gap-3 border-b border-border py-4 lg:grid-cols-[168px_minmax(0,1fr)] lg:gap-6">
          <div>
            <Skeleton className="h-5 w-24" />
            <Skeleton className="mt-1.5 h-4 w-20" />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, j) => (
              <Skeleton key={j} className="h-11 w-full" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function BookingSkeleton() {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        Loading booking
      </span>
      <Skeleton className="h-9 w-72" />
      <Skeleton className="mt-6 h-7 w-56" />
      <Skeleton className="mt-2 h-4 w-80" />
      <GridSkeleton />
    </div>
  );
}
