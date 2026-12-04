import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/http";
import { studentBooking, type Booking, type PickerType, type Slot } from "@/lib/api/student";
import { armBookingCloseTimer } from "@/lib/bookingWindowTimer";
import { isPastCourseDate } from "@/lib/dateOnly";
import { formatSlotDate, formatWhen, plural, speechName } from "@/lib/format";
import { sk, studentQueries, useBookingPicker, useMyWaitlists } from "@/lib/queries/student";
import { serverNow } from "@/lib/serverClock";
import { getStudentToken, useStudentSession } from "@/lib/session/studentSession";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { dismissToast, toast, type ToastOptions } from "@/components/ui/Toast";
import { HoldCard, type Hold } from "./booking/HoldCard";
import { bookingError } from "./booking/errors";

/**
 * `/dashboard/book-slot` (book.html). Pick a speech type, then a date: Hold takes the
 * first open slot of that day for `hold_seconds`, Confirm books it. A booked student can
 * move (reschedule, no hold: the server refuses holds at the maximum) or cancel.
 */

const tok = () => ({ studentToken: getStudentToken() });

export default function BookSlotPage() {
  const [params, setParams] = useSearchParams();
  const picker = useBookingPicker();
  const types = picker.data?.types ?? [];
  const requested = params.get("type");
  const typeId = requested ?? (types.length === 1 ? types[0].speech_type_id : null);
  const type = types.find((t) => t.speech_type_id === typeId) ?? null;

  return (
    <div className="px-5 pt-5 lg:max-w-2xl lg:px-0 lg:pt-8">
      <h1 className="text-h1">Book a slot</h1>
      {picker.isPending ? (
        <div aria-busy="true">
          <span role="status" className="sr-only">
            Loading speech types…
          </span>
          <Skeleton className="mt-4 h-[66px]" />
          <SkeletonRows rows={4} rowHeight={64} />
        </div>
      ) : picker.isError ? (
        <ErrorState onRetry={() => picker.refetch()}>Couldn’t load booking. Check your connection and try again.</ErrorState>
      ) : types.length === 0 ? (
        <p className="mt-3 text-ink-2">Nothing to book yet. Booking opens here when your instructor sets the dates.</p>
      ) : type ? (
        <TypeBooking
          key={type.speech_type_id}
          type={type}
          canChange={types.length > 1}
          onChangeType={() => setParams({}, { replace: false })}
        />
      ) : (
        <TypePicker types={types} onPick={(id) => setParams({ type: id })} unknown={!!requested} />
      )}
    </div>
  );
}

/* ---------- Speech type picker ---------- */

function typeStatus(t: PickerType): { text: string; tone: "primary" | "muted" | "success" | "neutral" } {
  const booking = t.my_bookings.find((b) => b.status === "active");
  switch (t.state) {
    case "booked":
      return booking
        ? { text: `Booked for ${formatSlotDate(booking.slot_date)}, slot ${booking.slot_number}`, tone: "success" }
        : { text: "Booked", tone: "success" };
    case "open":
      return { text: t.closes_at ? `Open until ${formatWhen(t.closes_at)}. ${plural(t.open_slots, "open slot")}.` : "Open", tone: "primary" };
    case "upcoming":
      return { text: t.opens_at ? `Opens ${formatWhen(t.opens_at)}` : "Opens soon", tone: "muted" };
    case "full":
      return { text: "Full. You can join a waitlist.", tone: "neutral" };
    default:
      return { text: "Closed", tone: "muted" };
  }
}

function TypePicker({ types, onPick, unknown }: { types: PickerType[]; onPick: (id: string) => void; unknown: boolean }) {
  return (
    <section aria-labelledby="types-h" className="mt-5">
      {unknown ? <Callout className="mb-4">That speech type is not open for booking. Choose one below.</Callout> : null}
      <h2 id="types-h" className="font-display text-h2">
        Choose a speech
      </h2>
      <ul role="list" className="mt-2 border-t border-border">
        {types.map((t) => {
          const st = typeStatus(t);
          return (
            <li key={t.speech_type_id} className="border-b border-border">
              <button
                type="button"
                onClick={() => onPick(t.speech_type_id)}
                className="flex min-h-16 w-full items-center gap-3 py-2.5 text-left transition-[background-color] duration-1 ease-out hover:bg-paper-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-h3">{speechName(t.name)}</span>
                  <StatusLabel tone={st.tone === "primary" ? "neutral" : st.tone} icon={st.tone === "success" ? "check-circle" : "clock"} className="mt-0.5">
                    {st.text}
                  </StatusLabel>
                </span>
                <Icon name="chevron-right" size={18} className="text-muted-foreground" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- One speech type ---------- */

type Day = {
  date: string;
  slots: Slot[];
  open: Slot[];
  mineHeld?: Slot;
  mineBooked?: Slot;
};

function groupDays(slots: Slot[]): Day[] {
  const now = serverNow();
  const map = new Map<string, Day>();
  for (const s of [...slots].sort((a, b) => a.slot_date.localeCompare(b.slot_date) || a.slot_number - b.slot_number)) {
    if (isPastCourseDate(s.slot_date, now)) continue;
    const d = map.get(s.slot_date) ?? { date: s.slot_date, slots: [], open: [] };
    d.slots.push(s);
    if (s.status === "available") d.open.push(s);
    if (s.held_by_me && s.status === "locked") d.mineHeld = s;
    if (s.booked_by_me) d.mineBooked = s;
    map.set(s.slot_date, d);
  }
  return [...map.values()];
}

function TypeBooking({ type, canChange, onChangeType }: { type: PickerType; canChange: boolean; onChangeType: () => void }) {
  const qc = useQueryClient();
  const session = useStudentSession();
  const sid = session?.student.id ?? "";
  const windowShut = type.state === "closed" || type.state === "upcoming";
  // Other students book all the time: refresh the dates every 20 s while the page is visible.
  const slotsQ = useQuery({
    ...studentQueries.slots(sid, type.speech_type_id),
    enabled: !!session,
    refetchInterval: (q) => (windowShut || isApiError(q.state.error, "booking_closed") ? false : 20_000),
    refetchIntervalInBackground: false,
  });
  const waitlistsQ = useMyWaitlists();
  const name = speechName(type.name);

  const [hold, setHold] = useState<Hold | null>(null);
  const [holdEnded, setHoldEnded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // date being acted on
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [justBooked, setJustBooked] = useState<{ id: string; moved: boolean } | null>(null);
  const [original, setOriginal] = useState<string | null>(null);
  const bookingHeading = useRef<HTMLHeadingElement>(null);
  const datesHeading = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const waitRef = useRef<HTMLDivElement>(null);
  // True once this page asked for a hold, even one still in flight, so leaving always releases it.
  const hadHold = useRef(false);
  const lastToast = useRef<number | null>(null);
  // A new booking toast replaces the last one, so an old "Moved… Undo" never sits above "Cancelled…".
  const say = (o: ToastOptions) => {
    if (lastToast.current !== null) dismissToast(lastToast.current);
    lastToast.current = toast(o);
  };

  const data = slotsQ.data;
  const config = data?.config;
  const holdSeconds = config?.hold_seconds ?? type.hold_seconds;
  const bookings = (data?.my_bookings ?? type.my_bookings).filter((b) => b.status === "active");
  const booking: Booking | undefined = bookings[0];
  const max = config?.max_slots_per_student ?? type.max_slots_per_student;
  const multi = config?.allow_multi_slot ?? type.allow_multi_slot;
  const canHoldMore = !booking || (multi && bookings.length < max);
  const closed = isApiError(slotsQ.error, "booking_closed") || type.state === "closed" || type.state === "upcoming";
  const days = useMemo(() => groupDays(data?.slots ?? []), [data]);
  const perDay = days.length ? Math.max(...days.map((d) => d.slots.length)) : 0;
  const makeup = data?.makeup_remaining ?? type.makeup_remaining;
  const myWaits = (waitlistsQ.data?.waitlists ?? []).filter((w) => w.speech_type_id === type.speech_type_id);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: sk.slots(sid, type.speech_type_id) });
    void qc.invalidateQueries({ queryKey: sk.picker(sid) });
  };

  // Resume a hold that survived a reload (the server still has it).
  useEffect(() => {
    if (hold || !data) return;
    const mine = data.slots.find((s) => s.held_by_me && s.status === "locked" && s.lock_expires_at && Date.parse(s.lock_expires_at) > serverNow());
    if (mine) {
      const inDay = data.slots.filter((s) => s.slot_date === mine.slot_date).length;
      setHold({ slotId: mine.id, date: mine.slot_date, slotNumber: mine.slot_number, slotsInDay: inDay, expiresAt: mine.lock_expires_at });
    }
    // only when fresh data arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Booking window opens or closes while the page is open: refresh at that moment (server time).
  useEffect(() => {
    const at = type.state === "upcoming" ? type.opens_at : type.closes_at;
    if (!at) return;
    return armBookingCloseTimer(Date.parse(at), refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type.state, type.opens_at, type.closes_at]);

  useEffect(() => {
    if (hold) hadHold.current = true;
  }, [hold]);

  // Leaving the page (or the tab) releases any hold, so the slot does not sit locked for
  // nobody. keepalive lets the request finish while the page unloads.
  useEffect(() => {
    const release = () => {
      if (hadHold.current) void studentBooking.unlockAll({ ...tok(), keepalive: true }).catch(() => undefined);
    };
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("pagehide", release);
      release();
    };
  }, []);

  const showError = (e: unknown, where: "page" | "hold" = "page") => {
    const msg = bookingError(e, type.name);
    if (where === "hold") setHoldError(msg);
    else {
      setError(msg);
      requestAnimationFrame(() => errorRef.current?.focus());
    }
    refresh();
  };

  const holdDay = async (day: Day, slot: Slot | undefined = day.open[0]) => {
    if (!slot) return;
    setHoldEnded(false);
    setError(null);
    setHoldError(null);
    setJustBooked(null);
    // Optimistic: the card rises at once; Confirm unlocks when the server answers.
    const previous = hold;
    hadHold.current = true;
    setHold({ slotId: slot.id, date: day.date, slotNumber: slot.slot_number, slotsInDay: day.slots.length, expiresAt: null });
    setBusy(day.date);
    try {
      const r = await studentBooking.lock(tok(), slot.id);
      setHold((h) => (h && h.slotId === slot.id ? { ...h, expiresAt: r.lock_expires_at } : h));
      refresh();
    } catch (e) {
      setHold(previous && previous.slotId !== slot.id ? previous : null);
      showError(e);
    } finally {
      setBusy(null);
    }
  };

  const holdAgain = async () => {
    if (!hold) return;
    const day = days.find((d) => d.date === hold.date);
    const same = data?.slots.find((s) => s.id === hold.slotId && s.status === "available");
    setConfirming(true);
    try {
      if (same && day) await holdDay(day, same);
      else if (day?.open[0]) await holdDay(day, day.open[0]);
      else {
        setHold(null);
        setError(`No open slots are left on ${formatSlotDate(hold.date)}. Pick another date.`);
        refresh();
      }
    } finally {
      setConfirming(false);
    }
  };

  const release = async () => {
    const h = hold;
    setHold(null);
    setHoldError(null);
    requestAnimationFrame(() => datesHeading.current?.focus());
    if (h?.expiresAt) {
      try {
        await studentBooking.unlock(tok(), h.slotId);
      } catch {
        /* the hold expires on its own */
      }
      refresh();
    }
  };

  const confirm = async () => {
    if (!hold?.expiresAt) return;
    if (type.is_makeup && !original) {
      setHoldError("Choose which speech this make-up replaces.");
      return;
    }
    setConfirming(true);
    setHoldError(null);
    try {
      const r = type.is_makeup
        ? await studentBooking.bookMakeup(tok(), hold.slotId, original as string)
        : await studentBooking.book(tok(), hold.slotId);
      setHold(null);
      setJustBooked({ id: r.booking.booking_id, moved: false });
      // Show the booking at once; the refetch confirms it.
      qc.setQueryData(sk.slots(sid, type.speech_type_id), (old: typeof data) =>
        old
          ? {
              ...old,
              my_bookings: [...old.my_bookings.filter((b) => b.booking_id !== r.booking.booking_id), r.booking],
              slots: old.slots.map((s) => (s.id === r.booking.slot_id ? { ...s, status: "booked" as const, booked_by_me: true, held_by_me: false } : s)),
            }
          : old,
      );
      refresh();
      void qc.invalidateQueries({ queryKey: sk.bookings(sid) });
      requestAnimationFrame(() => bookingHeading.current?.focus());
    } catch (e) {
      if (isApiError(e, "slot_taken") || isApiError(e, "booking_closed")) {
        setHold(null);
        showError(e);
      } else showError(e, "hold");
    } finally {
      setConfirming(false);
    }
  };

  const moveTo = async (day: Day) => {
    const slot = day.open[0];
    if (!booking || !slot) return;
    const from = booking;
    setBusy(day.date);
    setError(null);
    setJustBooked(null);
    try {
      // No hold first: the server refuses holds at the maximum, and reschedule is atomic.
      const r = await studentBooking.reschedule(tok(), from.booking_id, slot.id);
      setMoving(false);
      setJustBooked({ id: r.booking.booking_id, moved: true });
      qc.setQueryData(sk.slots(sid, type.speech_type_id), (old: typeof data) =>
        old ? { ...old, my_bookings: old.my_bookings.map((b) => (b.booking_id === r.booking.booking_id ? r.booking : b)) } : old,
      );
      refresh();
      void qc.invalidateQueries({ queryKey: sk.bookings(sid) });
      say({
        message: `Moved your ${name} to ${formatSlotDate(r.booking.slot_date)}, slot ${r.booking.slot_number}.`,
        undo: () => {
          studentBooking
            .reschedule(tok(), from.booking_id, from.slot_id)
            .then(() => say({ message: `Moved your ${name} back to ${formatSlotDate(from.slot_date)}, slot ${from.slot_number}.` }))
            .catch((e) => {
              if (isApiError(e, "slot_taken")) {
                setError(`Your old slot on ${formatSlotDate(from.slot_date)} was taken in the meantime, so your booking stays on the new date.`);
                requestAnimationFrame(() => errorRef.current?.focus());
              } else showError(e);
            })
            .finally(refresh);
        },
      });
      requestAnimationFrame(() => bookingHeading.current?.focus());
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    if (!booking) return;
    try {
      await studentBooking.cancel(tok(), booking.booking_id);
      setJustBooked(null);
      setMoving(false);
      qc.setQueryData(sk.slots(sid, type.speech_type_id), (old: typeof data) =>
        old ? { ...old, my_bookings: old.my_bookings.filter((b) => b.booking_id !== booking.booking_id) } : old,
      );
      say({ message: `Cancelled your ${name} booking for ${formatSlotDate(booking.slot_date)}.` });
      refresh();
      void qc.invalidateQueries({ queryKey: sk.bookings(sid) });
      requestAnimationFrame(() => datesHeading.current?.focus());
    } catch (e) {
      setCancelOpen(false);
      showError(e);
    }
  };

  const joinWaitlist = async (day: Day) => {
    setBusy(day.date);
    setError(null);
    try {
      await studentBooking.joinWaitlist(tok(), type.speech_type_id, day.date);
      // The callout above the dates says where you stand; it reads from my_waitlists.
      await qc.invalidateQueries({ queryKey: sk.waitlists(sid) });
      requestAnimationFrame(() => waitRef.current?.focus());
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
    }
  };

  const leaveWaitlist = async (waitlistId: string, date: string) => {
    setBusy(date);
    try {
      await studentBooking.leaveWaitlist(tok(), waitlistId);
      say({ message: `Left the waitlist for ${formatSlotDate(date)}.` });
      void qc.invalidateQueries({ queryKey: sk.waitlists(sid) });
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
    }
  };

  // Red is for what needs the student. Once a hold or booking exists, the hold card and
  // Confirm carry it, and the window close steps back to ink-2.
  const deadline =
    type.state === "upcoming" && type.opens_at
      ? { text: `Booking opens ${formatWhen(type.opens_at)}`, tone: "muted" as const }
      : closed
        ? { text: "Booking is closed", tone: "muted" as const }
        : type.closes_at
          ? { text: `Booking closes ${formatWhen(type.closes_at)}`, tone: hold || booking ? ("quiet" as const) : ("primary" as const) }
          : null;

  return (
    <>
      <div className="mt-4 flex items-center justify-between gap-3 border-y border-border py-2.5">
        <span className="min-w-0">
          <span className="block text-label text-ink-2">Speech</span>
          <span className="block font-semibold leading-[22px] [overflow-wrap:anywhere]">{name}</span>
        </span>
        {canChange ? (
          <Button variant="link" onClick={onChangeType} className="text-small">
            Change speech type
          </Button>
        ) : null}
      </div>
      {deadline ? (
        <StatusLabel tone={deadline.tone} icon="clock" className="mt-3">
          {deadline.text}
        </StatusLabel>
      ) : null}

      <div ref={errorRef} tabIndex={-1} className="outline-none">
        {error ? (
          <div role="alert" className="mt-4">
            <Callout tone="destructive">{error}</Callout>
          </div>
        ) : null}
      </div>

      {booking ? (
        <BookingSummary
          headingRef={bookingHeading}
          booking={booking}
          name={name}
          perDay={perDay}
          highlight={justBooked?.id === booking.booking_id ? (justBooked.moved ? "moved" : "booked") : null}
          editable={!closed}
          moving={moving}
          onMove={() => {
            const next = !moving;
            setMoving(next);
            setError(null);
            // Into move mode: the dates heading now reads "Move to another date".
            if (next) requestAnimationFrame(() => datesHeading.current?.focus());
          }}
          onCancel={() => setCancelOpen(true)}
        />
      ) : null}

      <div ref={waitRef} tabIndex={-1} className="outline-none">
        {myWaits.map((w) => (
          <Callout
            key={w.waitlist_id}
            icon="check-circle"
            className="mt-5"
            action={
              <Button
                variant="link"
                onClick={() => leaveWaitlist(w.waitlist_id, w.desired_date)}
                loading={busy === w.desired_date}
                loadingLabel="Leaving…"
                aria-label={`Leave the waitlist for ${formatSlotDate(w.desired_date)}`}
                className="h-auto min-h-6 text-small"
              >
                Leave waitlist
              </Button>
            }
          >
            You are on the waitlist for {formatSlotDate(w.desired_date)}, number {w.position}.{" "}
            {booking ? "If a slot opens, your booking moves there." : "If a slot opens, it is booked for you and shows on Home."}
          </Callout>
        ))}
      </div>

      <section aria-labelledby="d-h" className="pt-7" aria-busy={slotsQ.isPending || undefined}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="d-h" ref={datesHeading} tabIndex={-1} className="font-display text-h2 outline-none">
            {moving ? "Move to another date" : "Dates"}
          </h2>
          {perDay ? <span className="tnum text-label text-ink-2">{plural(perDay, "slot")} a day</span> : null}
        </div>
        {moving ? (
          <p className="mt-2.5 text-small text-ink-2">Pick a date with an open slot. Your booking moves there right away.</p>
        ) : booking && !closed && days.some((d) => d.open.length === 0 && !d.mineBooked) ? (
          <p className="mt-2.5 flex items-start gap-2 text-small text-ink-2">
            <Icon name="info" size={16} className="mt-0.5" />
            On a full date, join the waitlist and your booking moves there if a slot opens.
          </p>
        ) : canHoldMore && !closed && !multi ? (
          <p className="mt-2.5 flex items-center gap-2 text-small text-ink-2">
            <Icon name="info" size={16} />
            Holding another date releases this one
          </p>
        ) : null}

        {slotsQ.isPending ? (
          <>
            <span role="status" className="sr-only">
              Loading dates…
            </span>
            <SkeletonRows rows={5} rowHeight={64} />
          </>
        ) : closed ? (
          <p className="mt-3 text-small text-ink-2">
            {type.state === "upcoming"
              ? `Dates appear here when booking opens${type.opens_at ? ` ${formatWhen(type.opens_at)}` : ""}.`
              : booking
                ? "Booking is closed. Your booking above stays as it is."
                : "Booking is closed. Your instructor assigns you one of the open slots."}
          </p>
        ) : slotsQ.isError ? (
          <ErrorState onRetry={() => slotsQ.refetch()}>Couldn’t load the dates. Check your connection and try again.</ErrorState>
        ) : days.length === 0 ? (
          <p className="mt-3 text-small text-ink-2">No dates are set for this speech yet. Check back later.</p>
        ) : (
          <ul role="list" className="mt-1 fade-in">
            {days.map((d) => {
              const heldHere = hold?.date === d.date && !holdEnded;
              const wait = myWaits.find((w) => w.desired_date === d.date);
              const open = d.open.filter((s) => holdEnded || s.id !== hold?.slotId).length;
              let status: ReactNode;
              let action: ReactNode = null;
              if (d.mineBooked) {
                status = (
                  <span className="inline-flex items-center gap-1.5 font-medium text-success">
                    <Icon name="check-circle" size={16} />
                    Your booking, slot {d.mineBooked.slot_number}
                  </span>
                );
              } else if (heldHere && !moving) {
                // Ink, not red: the 2 px marker and the hold card already carry the red.
                status = <span className="font-medium text-foreground">You are holding slot {hold?.slotNumber}</span>;
              } else if (d.open.length > 0) {
                status = `${open} of ${d.slots.length} open`;
                if (moving) {
                  action = (
                    <Button onClick={() => moveTo(d)} loading={busy === d.date} loadingLabel="Moving…" disabled={!!busy && busy !== d.date} aria-label={`Move your booking to ${formatSlotDate(d.date)}`}>
                      Move here
                    </Button>
                  );
                } else if (canHoldMore) {
                  action = (
                    <Button onClick={() => holdDay(d)} disabled={!!busy || confirming} aria-label={`Hold a slot on ${formatSlotDate(d.date)}`}>
                      Hold
                    </Button>
                  );
                }
              } else {
                status = wait ? (
                  <span className="text-foreground">Full. You are number {wait.position} on the waitlist</span>
                ) : (
                  <span className="text-foreground">Full</span>
                );
                // Leaving the waitlist lives in the callout above the dates.
                if (!moving && !wait)
                  action = (
                    <Button
                      onClick={() => joinWaitlist(d)}
                      loading={busy === d.date}
                      loadingLabel="Joining…"
                      disabled={!!busy && busy !== d.date}
                      aria-label={`Join the waitlist for ${formatSlotDate(d.date)}`}
                    >
                      Join waitlist
                    </Button>
                  );
              }
              return (
                <li
                  key={d.date}
                  aria-current={heldHere ? "true" : undefined}
                  className={cn(
                    "grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border py-2.5",
                    heldHere && !moving && "-ml-3 pl-3 shadow-[inset_2px_0_0_hsl(var(--primary))]",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block font-semibold leading-[22px]">{formatSlotDate(d.date)}</span>
                    <span className="tnum block text-small text-ink-2">{status}</span>
                  </span>
                  {action}
                </li>
              );
            })}
          </ul>
        )}
        {!closed && !booking ? (
          <p className="mt-4 text-small text-ink-2">Not booked when booking closes? Your instructor assigns you one of the open slots.</p>
        ) : null}
      </section>

      {hold ? (
        <HoldCard
          key={hold.slotId}
          hold={hold}
          totalSeconds={holdSeconds}
          confirming={confirming}
          onConfirm={confirm}
          onRelease={release}
          onHoldAgain={holdAgain}
          onExpire={() => {
            setHoldEnded(true);
            refresh();
          }}
        >
          {type.is_makeup ? <MakeupPicker options={makeup} value={original} onChange={setOriginal} /> : null}
          {holdError ? <FieldError className="mt-2">{holdError}</FieldError> : null}
        </HoldCard>
      ) : (
        <div className="pb-6" />
      )}

      {booking ? (
        <ConfirmDialog
          open={cancelOpen}
          onOpenChange={setCancelOpen}
          title={`Cancel your ${name} booking on ${formatSlotDate(booking.slot_date)}?`}
          description="Your slot opens to classmates, and the first person on the waitlist gets it. You can book again while booking is open."
          confirmLabel="Cancel booking"
          pendingLabel="Cancelling…"
          cancelLabel="Keep booking"
          onConfirm={cancel}
        />
      ) : null}
    </>
  );
}

function BookingSummary({
  headingRef,
  booking,
  name,
  perDay,
  highlight,
  editable,
  moving,
  onMove,
  onCancel,
}: {
  headingRef: React.RefObject<HTMLHeadingElement>;
  booking: Booking;
  name: string;
  perDay: number;
  highlight: "booked" | "moved" | null;
  editable: boolean;
  moving: boolean;
  onMove: () => void;
  onCancel: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(booking.confirmation_code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const date = formatSlotDate(booking.slot_date);
  return (
    <section aria-labelledby="bk-h" className="pt-7">
      <div className={cn("border-b pb-2", highlight ? "border-foreground" : "border-border")}>
        {highlight ? (
          <p role="status">
            <StatusLabel tone="success">{highlight === "moved" ? "Booking moved" : "Booking confirmed"}</StatusLabel>
          </p>
        ) : null}
        <h2 id="bk-h" ref={headingRef} tabIndex={-1} className={cn("font-display text-h2 outline-none", highlight && "mt-1")}>
          {highlight ? `${name} on ${date}` : "Your booking"}
        </h2>
      </div>
      <p className="tnum pt-3 text-small text-ink-2">
        {highlight ? null : <b className="block text-h3 text-foreground">{date}</b>}
        Slot {booking.slot_number}
        {perDay ? ` of ${perDay}` : ""}
        {booking.missed_speech_types?.length ? `, make-up for ${booking.missed_speech_types.map(speechName).join(", ")}` : ""}
      </p>
      <div className="mt-3 flex items-center justify-between gap-3 rounded bg-paper-2 py-2.5 pl-3.5 pr-1.5">
        <span className="min-w-0">
          <span className="block text-label text-ink-2">Confirmation code</span>
          <span className={cn("mono block font-semibold", highlight ? "text-[28px] leading-9" : "text-h3")}>{booking.confirmation_code}</span>
        </span>
        <Button variant="ghost" onClick={copy} aria-label={copied ? "Confirmation code copied" : `Copy confirmation code ${booking.confirmation_code}`}>
          <Icon name={copied ? "check" : "copy"} size={16} />
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      {editable ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
          <Button onClick={onMove} aria-expanded={moving}>
            {moving ? "Keep this date" : "Move to another date"}
          </Button>
          <Button variant="link" onClick={onCancel}>
            Cancel booking
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-small text-ink-2">Booking has closed, so this date is final. Ask your instructor to change it.</p>
      )}
    </section>
  );
}

function MakeupPicker({
  options,
  value,
  onChange,
}: {
  options: PickerType["makeup_remaining"];
  value: string | null;
  onChange: (v: string) => void;
}) {
  const available = options.filter((o) => o.remaining > 0);
  if (!available.length) return <p className="mt-2.5 text-small text-ink-2">No make-up places are left. Ask your instructor.</p>;
  return (
    <fieldset className="m-0 mt-3 min-w-0 border-0 p-0">
      <legend className="mb-1 text-small font-semibold">This make-up replaces</legend>
      {available.map((o) => (
        <label key={o.original_speech_type_id} className="flex min-h-11 cursor-pointer items-center gap-3">
          <input
            type="radio"
            name="makeup-original"
            checked={value === o.original_speech_type_id}
            onChange={() => onChange(o.original_speech_type_id)}
            className="h-5 w-5 accent-[hsl(var(--foreground))]"
          />
          <span className="min-w-0 text-small">
            <b className="font-semibold">{speechName(o.name)}</b>
            <span className="tnum text-ink-2">, {plural(o.remaining, "place")} left</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
