import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/http";
import { studentBooking, type Booking, type PickerType, type Slot, type SlotsResult, type Waitlist } from "@/lib/api/student";
import { armBookingCloseTimer } from "@/lib/bookingWindowTimer";
import { formatCourseDate, isPastCourseDate } from "@/lib/dateOnly";
import { animate } from "@/lib/motion";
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
import { Podium, SeatFace, SeatLegend, seatClasses, type SeatState } from "@/components/booking/Seat";
import { Ticket } from "@/components/booking/Ticket";
import { applySlotEvent, slotChannel, useSlotRealtime, type LiveStatus } from "./booking/realtime";
import { HoldCard, type Hold } from "./booking/HoldCard";
import { bookingError } from "./booking/errors";

/**
 * `/dashboard/book-slot`: booking like a seat map. Pick a speech type, then a date in the
 * strip; the day's slots show as seats in speaking order. Tap an open seat to hold it
 * (`lock_slot`, `hold_seconds`), confirm in the hold sheet, and get a ticket. Seats change
 * live from Supabase Realtime (polling only as a fallback). A booked student moves
 * (reschedule, no hold: the server refuses holds at the maximum) or cancels.
 */

const tok = () => ({ studentToken: getStudentToken() });
const formatLongCourseDate = (d: string) => formatCourseDate(d, { weekday: "long", month: "long", day: "numeric" });

export default function BookSlotPage() {
  const [params, setParams] = useSearchParams();
  const picker = useBookingPicker();
  const types = picker.data?.types ?? [];
  const requested = params.get("type");
  const typeId = requested ?? (types.length === 1 ? types[0].speech_type_id : null);
  const type = types.find((t) => t.speech_type_id === typeId) ?? null;

  return (
    <div className="px-5 pt-5 lg:max-w-3xl lg:px-0 lg:pt-8">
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

  // Live seats: Supabase Realtime broadcast for this section and speech type.
  const channel = session && !windowShut ? slotChannel(session.student.section_id, type.speech_type_id) : null;
  const seatEls = useRef(new Map<string, HTMLElement>());
  const watched = useRef<string | null>(null);
  const burst = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const live = useSlotRealtime(channel, (e) => {
    const key = sk.slots(sid, type.speech_type_id);
    const old = qc.getQueryData<SlotsResult>(key);
    const next = applySlotEvent(old, e);
    if (next === null) refresh();
    else if (next && next !== old) {
      qc.setQueryData(key, next);
      // A short flip on the seat that changed (transform and opacity only).
      animate(seatEls.current.get(e.slot_id) ?? null, [{ transform: "scale(0.9)", opacity: 0.4 }, { transform: "scale(1)", opacity: 1 }], 280);
      const s = next.slots.find((x) => x.id === e.slot_id);
      if (s && watched.current === e.slot_id && e.status !== "available" && hold?.slotId !== e.slot_id) {
        setNotice(`Someone just took slot ${s.slot_number} on ${formatSlotDate(s.slot_date)}. Pick another open slot.`);
        clearTimeout(noticeTimer.current);
        noticeTimer.current = setTimeout(() => setNotice(""), 8000);
      }
    }
    // After a burst of events, one full refetch confirms the picture.
    clearTimeout(burst.current);
    burst.current = setTimeout(refresh, 1500);
  });
  useEffect(
    () => () => {
      clearTimeout(burst.current);
      clearTimeout(noticeTimer.current);
    },
    [],
  );

  // Polling is only the fallback when the live connection is not up (every 20 s while visible).
  const slotsQ = useQuery({
    ...studentQueries.slots(sid, type.speech_type_id),
    enabled: !!session,
    refetchInterval: (q) => (windowShut || isApiError(q.state.error, "booking_closed") || live === "live" ? false : 20_000),
    refetchIntervalInBackground: false,
  });
  const waitlistsQ = useMyWaitlists();
  const name = speechName(type.name);

  const [hold, setHold] = useState<Hold | null>(null);
  const [holdEnded, setHoldEnded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // date or slot id being acted on
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null); // booking id being moved
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [justBooked, setJustBooked] = useState<{ id: string; moved: boolean } | null>(null);
  const [original, setOriginal] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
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
  const movingBooking = bookings.find((b) => b.booking_id === moving) ?? null;
  const max = config?.max_slots_per_student ?? type.max_slots_per_student;
  const multi = config?.allow_multi_slot ?? type.allow_multi_slot;
  const canHoldMore = !booking || (multi && bookings.length < max);
  const closed = isApiError(slotsQ.error, "booking_closed") || type.state === "closed" || type.state === "upcoming";
  const days = useMemo(() => groupDays(data?.slots ?? []), [data]);
  const perDay = days.length ? Math.max(...days.map((d) => d.slots.length)) : 0;
  const makeup = data?.makeup_remaining ?? type.makeup_remaining;
  const myWaits = (waitlistsQ.data?.waitlists ?? []).filter((w) => w.speech_type_id === type.speech_type_id);
  const waitCounts = data?.waitlist_counts ?? {};

  // The date shown in the seat map: the one picked, else your hold, your booking, or the first with a free seat.
  const fallbackDate =
    (moving ? days.find((d) => d.open.length > 0 && !d.mineBooked)?.date : undefined) ??
    (hold && !holdEnded ? hold.date : undefined) ??
    days.find((d) => d.mineBooked)?.date ??
    days.find((d) => d.open.length > 0)?.date ??
    days[0]?.date;
  const selectedDate = picked && days.some((d) => d.date === picked) ? picked : fallbackDate;
  const day = days.find((d) => d.date === selectedDate) ?? null;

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

  const holdSlot = async (d: Day, slot: Slot | undefined = d.open[0]) => {
    if (!slot) return;
    setHoldEnded(false);
    setError(null);
    setHoldError(null);
    setNotice("");
    setJustBooked(null);
    setPicked(d.date);
    // Optimistic: the sheet rises at once; Confirm unlocks when the server answers.
    const previous = hold;
    hadHold.current = true;
    setHold({ slotId: slot.id, date: d.date, slotNumber: slot.slot_number, slotsInDay: d.slots.length, expiresAt: null });
    setBusy(slot.id);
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
    const d = days.find((x) => x.date === hold.date);
    const same = data?.slots.find((s) => s.id === hold.slotId && s.status === "available");
    setConfirming(true);
    try {
      if (same && d) await holdSlot(d, same);
      else if (d?.open[0]) await holdSlot(d, d.open[0]);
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

  const moveTo = async (slot: Slot) => {
    const from = movingBooking ?? booking;
    if (!from) return;
    setBusy(slot.id);
    setError(null);
    setJustBooked(null);
    try {
      // No hold first: the server refuses holds at the maximum, and reschedule is atomic.
      const r = await studentBooking.reschedule(tok(), from.booking_id, slot.id);
      setMoving(null);
      setPicked(r.booking.slot_date);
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
    const b = cancelTarget;
    if (!b) return;
    try {
      await studentBooking.cancel(tok(), b.booking_id);
      setJustBooked(null);
      setMoving(null);
      qc.setQueryData(sk.slots(sid, type.speech_type_id), (old: typeof data) =>
        old ? { ...old, my_bookings: old.my_bookings.filter((x) => x.booking_id !== b.booking_id) } : old,
      );
      say({ message: `Cancelled your ${name} booking for ${formatSlotDate(b.slot_date)}.` });
      refresh();
      void qc.invalidateQueries({ queryKey: sk.bookings(sid) });
      requestAnimationFrame(() => datesHeading.current?.focus());
    } catch (e) {
      setCancelTarget(null);
      showError(e);
    }
  };

  const joinWaitlist = async (d: Day) => {
    setBusy(d.date);
    setError(null);
    try {
      await studentBooking.joinWaitlist(tok(), type.speech_type_id, d.date);
      // The callout above the dates says where you stand; it reads from my_waitlists.
      await qc.invalidateQueries({ queryKey: sk.waitlists(sid) });
      refresh();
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
      refresh();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
    }
  };

  // Red is for what needs the student. Once a hold or booking exists, the hold sheet and
  // Confirm carry it, and the window close steps back to ink-2.
  const deadline =
    type.state === "upcoming" && type.opens_at
      ? { text: `Booking opens ${formatWhen(type.opens_at)}`, tone: "muted" as const }
      : closed
        ? { text: "Booking is closed", tone: "muted" as const }
        : type.closes_at
          ? { text: `Booking closes ${formatWhen(type.closes_at)}`, tone: hold || booking ? ("quiet" as const) : ("primary" as const) }
          : null;

  const seatState = (s: Slot): SeatState =>
    s.booked_by_me ? "mine" : hold?.slotId === s.id && !holdEnded ? "hold" : s.status === "available" ? "open" : s.status === "locked" ? "held" : "taken";

  const highlighted = bookings.find((b) => b.booking_id === justBooked?.id);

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

      {bookings.length ? (
        <section aria-labelledby="bk-h" className="pt-7">
          {highlighted ? (
            <p role="status">
              <StatusLabel tone="success">{justBooked?.moved ? "Booking moved" : "Booking confirmed"}</StatusLabel>
            </p>
          ) : null}
          <h2 id="bk-h" ref={bookingHeading} tabIndex={-1} className={cn("font-display text-h2 outline-none", highlighted && "mt-1")}>
            {highlighted ? `${name} on ${formatSlotDate(highlighted.slot_date)}` : bookings.length > 1 ? "Your bookings" : "Your booking"}
          </h2>
          <div className="mt-3 flex flex-col gap-4">
            {bookings.map((b) => (
              <BookingTicket
                key={b.booking_id}
                booking={b}
                name={name}
                section={session?.student.section_name ?? ""}
                perDay={perDay}
                fresh={b.booking_id === justBooked?.id}
                editable={!closed}
                moving={moving === b.booking_id}
                onMove={() => {
                  const next = moving === b.booking_id ? null : b.booking_id;
                  setMoving(next);
                  setError(null);
                  // Show a date that has room to move to.
                  if (next) setPicked(days.find((d) => d.open.length > 0 && d.date !== b.slot_date)?.date ?? null);
                  // Into move mode: the dates heading now reads "Move to another date".
                  if (next) requestAnimationFrame(() => datesHeading.current?.focus());
                }}
                onCancel={() => setCancelTarget(b)}
              />
            ))}
          </div>
        </section>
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

      <section aria-labelledby="d-h" className="pt-8" aria-busy={slotsQ.isPending || undefined}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 id="d-h" ref={datesHeading} tabIndex={-1} className="font-display text-h2 outline-none">
            {moving ? "Move to another date" : "Choose a date and slot"}
          </h2>
          {!closed && channel ? <LiveBadge status={live} /> : null}
        </div>
        {moving ? (
          <p className="mt-2 text-small text-ink-2">Tap an open slot. Your booking moves there right away.</p>
        ) : booking && !closed && !canHoldMore ? (
          <p className="mt-2 flex items-start gap-2 text-small text-ink-2">
            <Icon name="info" size={16} className="mt-0.5" />
            To change your slot, use Move to another date. On a full date, join the waitlist and your booking moves there if a slot opens.
          </p>
        ) : canHoldMore && !closed && !multi ? (
          <p className="mt-2 flex items-center gap-2 text-small text-ink-2">
            <Icon name="info" size={16} />
            Tap an open slot to hold it. Holding another slot releases this one.
          </p>
        ) : null}

        {slotsQ.isPending ? (
          <div aria-hidden="true" className="mt-4">
            <span role="status" className="sr-only">
              Loading dates…
            </span>
            <div className="flex gap-2">
              {[0, 1, 2].map((k) => (
                <Skeleton key={k} className="h-[60px] w-[120px] rounded-lg" />
              ))}
            </div>
            <div className="mt-6 grid grid-cols-4 gap-2">
              {Array.from({ length: 8 }, (_, k) => (
                <Skeleton key={k} className="h-[68px] rounded-lg" />
              ))}
            </div>
          </div>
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
          <>
            <DateStrip
              days={days}
              selected={selectedDate}
              onPick={setPicked}
              summary={(d) => daySummary(d, hold, holdEnded, myWaits.find((w) => w.desired_date === d.date), waitCounts[d.date] ?? 0)}
            />
            {day ? (
              <div key={day.date} className="mt-5 fade-in">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-semibold">{formatLongCourseDate(day.date)}</p>
                  <p className="tnum text-small text-ink-2">
                    {day.open.length} of {day.slots.length} open
                  </p>
                </div>
                <div className="mt-4 rounded-[14px] border border-border bg-card px-3 pb-4 pt-4 sm:px-5">
                  <Podium label="Speaking order, first to last" />
                  <ol role="list" aria-label={`Slots on ${formatSlotDate(day.date)}, in speaking order`} className="grid grid-cols-4 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(80px,1fr))]">
                    {day.slots.map((s) => {
                      const st = seatState(s);
                      const canAct = st === "open" && !closed && (moving ? true : canHoldMore);
                      const label = moving
                        ? `Move your booking to slot ${s.slot_number} on ${formatSlotDate(day.date)}`
                        : `Hold slot ${s.slot_number} on ${formatSlotDate(day.date)}`;
                      const ref = (el: HTMLElement | null) => {
                        if (el) seatEls.current.set(s.id, el);
                        else seatEls.current.delete(s.id);
                      };
                      const watch = {
                        onFocus: () => (watched.current = s.id),
                        onPointerEnter: () => (watched.current = s.id),
                      };
                      return (
                        <li key={s.id} className="min-w-0">
                          {canAct ? (
                            <button
                              ref={ref}
                              type="button"
                              data-slot-id={s.id}
                              aria-label={label}
                              disabled={!!busy || confirming}
                              aria-busy={busy === s.id || undefined}
                              onClick={() => (moving ? moveTo(s) : holdSlot(day, s))}
                              className={cn(seatClasses("open", true), "disabled:cursor-not-allowed")}
                              {...watch}
                            >
                              <SeatFace number={s.slot_number} state="open" />
                            </button>
                          ) : (
                            <div ref={ref} data-slot-id={s.id} className={seatClasses(busy === s.id ? "hold" : st)}>
                              <SeatFace number={s.slot_number} state={busy === s.id && moving ? "hold" : st} />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                  <p aria-live="polite" className={cn("mt-3 min-h-5 text-small", notice ? "text-foreground" : "text-transparent")}>
                    {notice}
                  </p>
                  {day.open.length === 0 && !day.mineBooked && !(hold?.date === day.date && !holdEnded) ? (
                    <FullDay
                      day={day}
                      wait={myWaits.find((w) => w.desired_date === day.date)}
                      waiting={waitCounts[day.date] ?? 0}
                      moving={!!moving}
                      busy={busy}
                      onJoin={() => joinWaitlist(day)}
                    />
                  ) : null}
                </div>
                <SeatLegend className="mt-4" states={["open", "held", "taken", "mine", "hold"]} />
              </div>
            ) : null}
          </>
        )}
        {!closed && !booking ? (
          <p className="mt-5 text-small text-ink-2">Not booked when booking closes? Your instructor assigns you one of the open slots.</p>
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

      {cancelTarget ? (
        <ConfirmDialog
          open={!!cancelTarget}
          onOpenChange={(o) => !o && setCancelTarget(null)}
          title={`Cancel your ${name} booking on ${formatSlotDate(cancelTarget.slot_date)}?`}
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

/* ---------- Dates, seats, tickets ---------- */

function daySummary(d: Day, hold: Hold | null, holdEnded: boolean, wait: Waitlist | undefined, waiting: number): { text: string; tone: "mine" | "hold" | "open" | "full" } {
  if (d.mineBooked) return { text: `Your slot ${d.mineBooked.slot_number}`, tone: "mine" };
  if (hold?.date === d.date && !holdEnded) return { text: `Holding slot ${hold.slotNumber}`, tone: "hold" };
  const open = d.open.filter((s) => holdEnded || s.id !== hold?.slotId).length;
  if (open > 0) return { text: `${open} left`, tone: "open" };
  if (wait) return { text: `Full, you are number ${wait.position}`, tone: "full" };
  return { text: waiting ? `Full, ${waiting} on the waitlist` : "Full", tone: "full" };
}

function DateStrip({
  days,
  selected,
  onPick,
  summary,
}: {
  days: Day[];
  selected: string | undefined;
  onPick: (d: string) => void;
  summary: (d: Day) => { text: string; tone: "mine" | "hold" | "open" | "full" };
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the selected date in view on phones (the strip scrolls sideways).
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && ref.current) {
      const strip = ref.current;
      const s = strip.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.left < s.left) strip.scrollLeft += r.left - s.left - 20;
      else if (r.right > s.right) strip.scrollLeft += r.right - s.right + 20;
    }
  }, [selected]);
  return (
    <div ref={ref} role="group" aria-label="Dates" className="pf-strip -mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-1 pt-0.5 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0.5">
      {days.map((d) => {
        const on = d.date === selected;
        const s = summary(d);
        return (
          <button
            key={d.date}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(d.date)}
            className={cn(
              "flex min-h-[60px] w-[124px] flex-none flex-col justify-center rounded-lg border px-3 py-2 text-left",
              "transition-[background-color,border-color,box-shadow] duration-1 ease-out",
              on ? "border-foreground bg-card shadow-[inset_0_0_0_1px_hsl(var(--foreground))]" : "border-border bg-card hover:border-input",
            )}
          >
            <span className="block truncate text-small font-semibold">{formatSlotDate(d.date)}</span>
            <span
              className={cn(
                "tnum block text-caption font-medium",
                s.tone === "mine" ? "text-success" : s.tone === "hold" ? "text-primary" : s.tone === "full" ? "text-muted-foreground" : "text-ink-2",
              )}
            >
              {s.text}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function FullDay({
  day,
  wait,
  waiting,
  moving,
  busy,
  onJoin,
}: {
  day: Day;
  wait: Waitlist | undefined;
  waiting: number;
  moving: boolean;
  busy: string | null;
  onJoin: () => void;
}) {
  return (
    <div className="mt-1 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-paper-2 px-4 py-3">
      <p className="min-w-0 text-small">
        <b className="font-semibold">Every slot on {formatSlotDate(day.date)} is taken.</b>{" "}
        <span className="text-ink-2">
          {wait ? `You are number ${wait.position} on the waitlist.` : waiting ? `${plural(waiting, "person", "people")} on the waitlist.` : "No one is waiting yet."}
        </span>
      </p>
      {!moving && !wait ? (
        <Button
          onClick={onJoin}
          loading={busy === day.date}
          loadingLabel="Joining…"
          disabled={!!busy && busy !== day.date}
          aria-label={`Join the waitlist for ${formatSlotDate(day.date)}`}
        >
          Join waitlist
        </Button>
      ) : null}
    </div>
  );
}

function LiveBadge({ status }: { status: LiveStatus }) {
  if (status === "live")
    return (
      <span className="inline-flex items-center gap-1.5 text-small font-medium text-ink-2">
        <span aria-hidden="true" className="pf-live-dot h-2 w-2 rounded-full bg-success" />
        Live
        <span className="sr-only">: seats update as classmates book</span>
      </span>
    );
  if (status === "paused")
    return (
      <span className="inline-flex items-center gap-1.5 text-small font-medium text-ink-2">
        <Icon name="refresh" size={16} />
        Live updates paused
      </span>
    );
  return <span className="text-small text-muted-foreground">Connecting…</span>;
}

function icsFile(b: Booking, name: string, section: string) {
  const d = b.slot_date.replace(/-/g, "");
  const next = new Date(`${b.slot_date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const end = next.toISOString().slice(0, 10).replace(/-/g, "");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const esc = (s: string) => s.replace(/[\\,;]/g, (m) => `\\${m}`);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PeerFeedback//Booking//EN",
    "BEGIN:VEVENT",
    `UID:${b.booking_id}@peerfeedback`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d}`,
    `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${esc(`${name}, slot ${b.slot_number}`)}`,
    `DESCRIPTION:${esc(`${section ? `${section}. ` : ""}Confirmation code ${b.confirmation_code}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

function downloadIcs(b: Booking, name: string, section: string) {
  const url = URL.createObjectURL(new Blob([icsFile(b, name, section)], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/\s+/g, "-").toLowerCase()}-${b.slot_date}.ics`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function BookingTicket({
  booking,
  name,
  section,
  perDay,
  fresh,
  editable,
  moving,
  onMove,
  onCancel,
}: {
  booking: Booking;
  name: string;
  section: string;
  perDay: number;
  fresh: boolean;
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
  const makeupOf = booking.missed_speech_types?.length ? `, make-up for ${booking.missed_speech_types.map(speechName).join(", ")}` : "";
  return (
    <Ticket
      className={cn(fresh && "pf-ticket-in", moving && "border-foreground")}
      eyebrow={`${name}${makeupOf}`}
      title={formatSlotDate(booking.slot_date)}
      meta={`Slot ${booking.slot_number}${perDay ? ` of ${perDay}` : ""}${section ? `, ${section}` : ""}`}
      code={booking.confirmation_code}
      codeAction={
        <Button variant="ghost" onClick={copy} aria-label={copied ? "Confirmation code copied" : `Copy confirmation code ${booking.confirmation_code}`}>
          <Icon name={copied ? "check" : "copy"} size={16} />
          {copied ? "Copied" : "Copy"}
        </Button>
      }
      footer={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {editable ? (
            <Button onClick={onMove} aria-expanded={moving}>
              {moving ? "Keep this date" : "Move to another date"}
            </Button>
          ) : (
            <p className="w-full text-small text-ink-2">Booking has closed, so this date is final. Ask your instructor to change it.</p>
          )}
          <Button variant="ghost" onClick={() => downloadIcs(booking, name, section)}>
            <Icon name="calendar" size={16} />
            Add to calendar
          </Button>
          {editable ? (
            <Button variant="link" onClick={onCancel} className="sm:ml-auto">
              Cancel booking
            </Button>
          ) : null}
        </div>
      }
    />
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
