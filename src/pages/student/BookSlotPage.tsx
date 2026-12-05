import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/http";
import { studentBooking, type Booking, type PickerType, type Slot, type SlotsResult, type Waitlist } from "@/lib/api/student";
import { armBookingCloseTimer } from "@/lib/bookingWindowTimer";
import { isPastCourseDate } from "@/lib/dateOnly";
import { flipSeat, prefersReducedMotion } from "@/lib/motion";
import { formatDate, formatSlotDate, formatWhen, plural, speechName } from "@/lib/format";
import { downloadIcs } from "@/lib/ics";
import { sk, studentQueries, useBookingPicker, useMyWaitlists } from "@/lib/queries/student";
import { serverNow } from "@/lib/serverClock";
import { getStudentToken, useStudentSession } from "@/lib/session/studentSession";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { PageHeader } from "@/components/ui/PageHeader";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { dismissToast, toast, type ToastOptions } from "@/components/ui/Toast";
import { SeatFace, SeatLegend, seatClasses, type SeatState } from "@/components/booking/Seat";
import { BookingTicket } from "@/components/booking/BookingTicket";
import { applySlotEvent, slotChannel, useSlotRealtime, type LiveStatus } from "./booking/realtime";
import { HoldCard, type Hold } from "./booking/HoldCard";
import { BookingSuccess, type BookingDone } from "./booking/BookingSuccess";
import { bookingError } from "./booking/errors";

/**
 * `/dashboard/book-slot`: booking like a cinema or train seat map. Pick a speech type, then a date in the
 * strip; the day's slots show as seats in speaking order. Tap an open seat to hold it
 * (`lock_slot`, `hold_seconds`), confirm in the hold sheet, and a success sheet prints the
 * ticket. Seats change live from Supabase Realtime (polling only as a fallback). A booked
 * student moves (reschedule, no hold: the server refuses holds at the maximum) or cancels;
 * both ask first. `?move=1` opens straight into choosing a new slot (Change on Your bookings).
 */

const tok = () => ({ studentToken: getStudentToken() });
/** How long after our own request answers its broadcast still counts as our echo. */
const OWN_ECHO_MS = 3000;

export default function BookSlotPage() {
  const [params, setParams] = useSearchParams();
  const picker = useBookingPicker();
  const types = picker.data?.types ?? [];
  const requested = params.get("type");
  const typeId = requested ?? (types.length === 1 ? types[0].speech_type_id : null);
  const type = types.find((t) => t.speech_type_id === typeId) ?? null;

  return (
    <div className="px-5 pt-5 lg:px-0 lg:pt-8">
      <PageHeader title="Book a slot" lede="Pick a date and a slot for each speech. Seats update live as classmates book." />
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
          startMove={params.get("move")}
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

function TypeBooking({
  type,
  canChange,
  startMove = null,
  onChangeType,
}: {
  type: PickerType;
  canChange: boolean;
  /** `?move=<booking id>` (or `1` for the first booking) opens straight into choosing a new slot. */
  startMove?: string | null;
  onChangeType: () => void;
}) {
  const qc = useQueryClient();
  const session = useStudentSession();
  const sid = session?.student.id ?? "";
  const windowShut = type.state === "closed" || type.state === "upcoming";
  const slotsKey = sk.slots(sid, type.speech_type_id);

  // Live seats: Supabase Realtime broadcast for this section and speech type.
  const channel = session && !windowShut ? slotChannel(session.student.section_id, type.speech_type_id) : null;
  const seatEls = useRef(new Map<string, HTMLElement>());
  /** The seat the student is pointing at or focused on: if a classmate takes it, say so. */
  const watched = useRef<string | null>(null);
  /**
   * Slots this student is acting on (hold, release, book, move, cancel): their broadcasts
   * are our own echo. An entry is open-ended while the request runs, then lasts 3 s after
   * it answers, and goes as soon as its echo arrives, so a classmate taking the same seat
   * a moment later still shows.
   */
  const own = useRef(new Map<string, number>());
  const markOwn = (...ids: (string | undefined)[]) => ids.forEach((id) => id && own.current.set(id, Number.POSITIVE_INFINITY));
  const settleOwn = (...ids: (string | undefined)[]) =>
    ids.forEach((id) => id && own.current.get(id) === Number.POSITIVE_INFINITY && own.current.set(id, Date.now()));
  const takeOwn = (id: string) => {
    const at = own.current.get(id);
    if (at === undefined) return false;
    own.current.delete(id);
    return Date.now() - at < OWN_ECHO_MS;
  };
  /**
   * Holds the student released. The server may still report them as held by us for a
   * moment (the unlock is in flight, or the lock had not answered yet), so the resume
   * effect must not bring them back. `done` turns true once the unlock has answered.
   */
  const released = useRef(new Map<string, { done: boolean }>());
  const [spoken, setSpoken] = useState("");
  const tearTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flips = useRef(new Set<string>());
  const burst = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lineTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [liveLine, setLiveLine] = useState("");
  /**
   * The line under the seats shows every classmate change on this date. Screen readers
   * hear only what matters to them (`speak`): the seat they were on was taken, or the
   * date has no open seats left; the seat labels carry the rest.
   */
  const say = (text: string, speak = false) => {
    setLiveLine(text);
    setSpoken(speak ? text : "");
    clearTimeout(lineTimer.current);
    lineTimer.current = setTimeout(clearLine, 8000);
  };
  function clearLine() {
    setLiveLine("");
    setSpoken("");
  }

  const live = useSlotRealtime(
    channel,
    (e) => {
      // Our own echo is spent by the first event for that seat, even one that changes nothing here.
      const echo = takeOwn(e.slot_id);
      const old = qc.getQueryData<SlotsResult>(slotsKey);
      const next = applySlotEvent(old, e);
      if (next === null) refresh();
      else if (next && next !== old) {
        const before = old?.slots.find((x) => x.id === e.slot_id);
        const mine =
          echo || hold?.slotId === e.slot_id || !!before?.held_by_me || !!before?.booked_by_me || busy === e.slot_id;
        qc.setQueryData(slotsKey, next);
        // Our own hold, booking, move or cancel echoing back: no flip, no notice.
        if (!mine) {
          flips.current.add(e.slot_id);
          const s = next.slots.find((x) => x.id === e.slot_id);
          if (s && s.slot_date === selectedDate) {
            const openBefore = old?.slots.filter((x) => x.slot_date === s.slot_date && x.status === "available").length ?? 0;
            const openNow = next.slots.filter((x) => x.slot_date === s.slot_date && x.status === "available").length;
            if (watched.current === e.slot_id && e.status !== "available") {
              say(`Someone just took slot ${s.slot_number}. Pick another open slot.`, true);
            } else if (openBefore > 0 && openNow === 0 && !day?.mineBooked) {
              say("No open slots left on this date.", true);
            } else {
              say(`Slot ${s.slot_number} ${e.status === "available" ? "open again" : e.status === "locked" ? "held just now" : "taken just now"}`);
            }
          }
        }
      }
      // After a burst of events, one full refetch confirms the picture.
      clearTimeout(burst.current);
      burst.current = setTimeout(refresh, 1500);
    },
    // Each time the channel goes live, fetch what was missed. On the first subscribe the
    // page's own first load usually is that fetch: skip when it landed after we started
    // listening, and never cancel a load still in flight.
    ({ first, since }) => {
      if (!first) return refresh();
      if ((qc.getQueryState(slotsKey)?.dataUpdatedAt ?? 0) >= since) return;
      void qc.invalidateQueries({ queryKey: slotsKey }, { cancelRefetch: false });
    },
  );
  useEffect(
    () => () => {
      clearTimeout(burst.current);
      clearTimeout(lineTimer.current);
      clearTimeout(tearTimer.current);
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
  /** The open seat a booked student tapped while moving: asked about before anything changes. */
  const [moveTarget, setMoveTarget] = useState<Slot | null>(null);
  const [leaveTarget, setLeaveTarget] = useState<Waitlist | null>(null);
  /** The success sheet after a booking or a move. */
  const [done, setDone] = useState<BookingDone | null>(null);
  const [justBooked, setJustBooked] = useState<{ id: string; moved: boolean } | null>(null);
  const [tearing, setTearing] = useState<string | null>(null); // slot whose stub tears off on confirm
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
  const notify = (o: ToastOptions) => {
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
    void qc.invalidateQueries({ queryKey: slotsKey });
    void qc.invalidateQueries({ queryKey: sk.picker(sid) });
  };

  // Seats changed by classmates flip once they are on screen in their new state.
  useLayoutEffect(() => {
    if (!flips.current.size) return;
    flips.current.forEach((id) => flipSeat(seatEls.current.get(id) ?? null));
    flips.current.clear();
  }, [data]);

  // Resume a hold that survived a reload (the server still has it), never one the
  // student released (the server may report it for a moment longer).
  useEffect(() => {
    if (!data) return;
    released.current.forEach((r, id) => {
      const s = data.slots.find((x) => x.id === id);
      if (r.done && !(s?.held_by_me && s.status === "locked")) released.current.delete(id);
    });
    if (hold) return;
    const mine = data.slots.find(
      (s) =>
        s.held_by_me &&
        s.status === "locked" &&
        !released.current.has(s.id) &&
        s.lock_expires_at &&
        Date.parse(s.lock_expires_at) > serverNow(),
    );
    if (mine) {
      const inDay = data.slots.filter((s) => s.slot_date === mine.slot_date).length;
      setHold({ slotId: mine.id, date: mine.slot_date, slotNumber: mine.slot_number, slotsInDay: inDay, expiresAt: mine.lock_expires_at });
    }
    // only when fresh data arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // A new hold: keep its seat in view above the checkout sheet (the sheet sets the scroll padding).
  useEffect(() => {
    if (!hold?.slotId) return;
    const id = hold.slotId;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => seatEls.current.get(id)?.scrollIntoView?.({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" }));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [hold?.slotId]);

  // Booking window opens or closes while the page is open: refresh at that moment (server time).
  useEffect(() => {
    const at = type.state === "upcoming" ? type.opens_at : type.closes_at;
    if (!at) return;
    return armBookingCloseTimer(Date.parse(at), refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type.state, type.opens_at, type.closes_at]);

  // The hold as it stands now, for the leave toast (cleanup closures see the first render).
  const liveHold = useRef<Hold | null>(null);
  useEffect(() => {
    if (hold) hadHold.current = true;
    liveHold.current = hold && !holdEnded ? hold : null;
  }, [hold, holdEnded]);

  // Open straight into choosing a new slot (Change on Your bookings), once the booking is known.
  const moveStarted = useRef(false);
  useEffect(() => {
    if (!startMove || moveStarted.current || !booking || closed || !data) return;
    moveStarted.current = true;
    const target = bookings.find((b) => b.booking_id === startMove) ?? booking;
    setMoving(target.booking_id);
    setPicked(days.find((d) => d.open.length > 0 && d.date !== target.slot_date)?.date ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startMove, booking?.booking_id, closed, data]);

  // Leaving the page (or the tab) releases any hold, so the slot does not sit locked for
  // nobody. keepalive lets the request finish while the page unloads. Leaving inside the
  // app says so in a toast, since the student may have meant to come back to it.
  useEffect(() => {
    const release = () => {
      if (hadHold.current) void studentBooking.unlockAll({ ...tok(), keepalive: true }).catch(() => undefined);
    };
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("pagehide", release);
      const h = liveHold.current;
      if (h?.expiresAt) toast({ message: `Released your hold on ${formatSlotDate(h.date)}, slot ${h.slotNumber}, as you left booking.`, duration: 8000 });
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
    clearLine();
    setJustBooked(null);
    setPicked(d.date);
    released.current.delete(slot.id);
    markOwn(slot.id, hold?.slotId);
    // Optimistic: the sheet rises at once; Confirm unlocks when the server answers.
    const previous = hold;
    hadHold.current = true;
    setHold({ slotId: slot.id, date: d.date, slotNumber: slot.slot_number, slotsInDay: d.slots.length, expiresAt: null });
    setBusy(slot.id);
    try {
      const r = await studentBooking.lock(tok(), slot.id);
      if (released.current.has(slot.id)) {
        // Released while the hold was on its way: give it back now.
        await unlockReleased(slot.id);
        return;
      }
      setHold((h) => (h && h.slotId === slot.id ? { ...h, expiresAt: r.lock_expires_at } : h));
      refresh();
    } catch (e) {
      if (released.current.has(slot.id)) {
        released.current.set(slot.id, { done: true });
        return;
      }
      setHold(previous && previous.slotId !== slot.id ? previous : null);
      showError(e);
    } finally {
      setBusy(null);
      settleOwn(slot.id, previous?.slotId);
    }
  };

  const unlockReleased = async (id: string) => {
    markOwn(id);
    try {
      await studentBooking.unlock(tok(), id);
    } catch {
      /* the hold expires on its own */
    } finally {
      settleOwn(id);
      released.current.set(id, { done: true });
      refresh();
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
    if (!h) return;
    if (!holdEnded) notify({ message: `Released slot ${h.slotNumber} on ${formatSlotDate(h.date)}. It is open to classmates again.` });
    released.current.set(h.slotId, { done: false });
    // The seat reads open at once; the server confirms with the unlock and the refetch.
    qc.setQueryData(slotsKey, (old: SlotsResult | undefined) =>
      old
        ? {
            ...old,
            slots: old.slots.map((s) =>
              s.id === h.slotId && s.status === "locked" ? { ...s, status: "available" as const, held_by_me: false, lock_expires_at: null } : s,
            ),
          }
        : old,
    );
    // A hold still on its way is given back by holdSlot as soon as the server answers.
    if (h.expiresAt) await unlockReleased(h.slotId);
  };

  const confirm = async () => {
    if (!hold?.expiresAt) return;
    if (type.is_makeup && !original) {
      setHoldError("Choose which speech this make-up replaces.");
      return;
    }
    setConfirming(true);
    setHoldError(null);
    markOwn(hold.slotId);
    try {
      const r = type.is_makeup
        ? await studentBooking.bookMakeup(tok(), hold.slotId, original as string)
        : await studentBooking.book(tok(), hold.slotId);
      setHold(null);
      setJustBooked({ id: r.booking.booking_id, moved: false });
      setDone({ booking: r.booking });
      // The stub of the held seat tears off as the ticket appears.
      setTearing(r.booking.slot_id);
      clearTimeout(tearTimer.current);
      tearTimer.current = setTimeout(() => setTearing((t) => (t === r.booking.slot_id ? null : t)), 400);
      // Show the booking at once; the refetch confirms it.
      qc.setQueryData(slotsKey, (old: typeof data) =>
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
      // The success sheet takes focus; closing it lands on the booking heading.
    } catch (e) {
      if (isApiError(e, "slot_taken") || isApiError(e, "booking_closed")) {
        setHold(null);
        showError(e);
      } else showError(e, "hold");
    } finally {
      setConfirming(false);
      settleOwn(hold.slotId);
    }
  };

  const moveTo = async (slot: Slot) => {
    const from = movingBooking ?? booking;
    if (!from) return;
    // The student's own move must never read as "someone just took slot N".
    watched.current = null;
    markOwn(slot.id, from.slot_id);
    setBusy(slot.id);
    setError(null);
    clearLine();
    setJustBooked(null);
    try {
      // No hold first: the server refuses holds at the maximum, and reschedule is atomic.
      const r = await studentBooking.reschedule(tok(), from.booking_id, slot.id);
      setMoving(null);
      setPicked(r.booking.slot_date);
      setJustBooked({ id: r.booking.booking_id, moved: true });
      qc.setQueryData(slotsKey, (old: typeof data) =>
        old
          ? {
              ...old,
              my_bookings: old.my_bookings.map((b) => (b.booking_id === r.booking.booking_id ? r.booking : b)),
              slots: old.slots.map((s) =>
                s.id === r.booking.slot_id
                  ? { ...s, status: "booked" as const, booked_by_me: true, held_by_me: false }
                  : s.id === from.slot_id
                    ? { ...s, status: "available" as const, booked_by_me: false, held_by_me: false, lock_expires_at: null }
                    : s,
              ),
            }
          : old,
      );
      refresh();
      void qc.invalidateQueries({ queryKey: sk.bookings(sid) });
      // The success sheet says where it moved from and to; closing it lands on the booking heading.
      setDone({ booking: r.booking, from: { slot_date: from.slot_date, slot_number: from.slot_number } });
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
      settleOwn(slot.id, from.slot_id);
    }
  };

  const cancel = async () => {
    const b = cancelTarget;
    if (!b) return;
    markOwn(b.slot_id);
    try {
      await studentBooking.cancel(tok(), b.booking_id);
      setJustBooked(null);
      setMoving(null);
      qc.setQueryData(slotsKey, (old: typeof data) =>
        old
          ? {
              ...old,
              my_bookings: old.my_bookings.filter((x) => x.booking_id !== b.booking_id),
              slots: old.slots.map((s) => (s.id === b.slot_id ? { ...s, status: "available" as const, booked_by_me: false } : s)),
            }
          : old,
      );
      notify({
        message: `Cancelled your ${name} booking for ${formatSlotDate(b.slot_date)}, slot ${b.slot_number}. The slot goes to the next student.`,
      });
      refresh();
      void qc.invalidateQueries({ queryKey: sk.bookings(sid) });
      requestAnimationFrame(() => datesHeading.current?.focus());
    } catch (e) {
      setCancelTarget(null);
      showError(e);
    } finally {
      settleOwn(b.slot_id);
    }
  };

  const joinWaitlist = async (d: Day) => {
    setBusy(d.date);
    setError(null);
    try {
      const r = await studentBooking.joinWaitlist(tok(), type.speech_type_id, d.date);
      notify({
        message: `You’re on the waitlist for ${formatSlotDate(d.date)}${r.position ? `, number ${r.position}` : ""}. If a slot opens, ${
          booking ? "your booking moves there" : "it is booked for you"
        }.`,
      });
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
      notify({ message: `Left the waitlist for ${formatSlotDate(date)}. Your place went to the next student.` });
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

  const section = session?.student.section_name ?? "";
  const holder = session?.student.display_name ?? "";
  // One home for a booking: when booked, the ticket leads and the seat map waits under Change slot.
  const showMap = !booking || canHoldMore || !!moving;
  const windowNote = closed
    ? "Booking has closed, so this date is final. Ask your instructor to change it."
    : type.closes_at
      ? `You can change or cancel until ${formatWhen(type.closes_at)}.`
      : undefined;

  const toggleMove = (b: Booking) => {
    const next = moving === b.booking_id ? null : b.booking_id;
    setMoving(next);
    setError(null);
    // Show a date that has room to move to, and land on the "Choose a new slot" heading.
    if (next) {
      setPicked(days.find((d) => d.open.length > 0 && d.date !== b.slot_date)?.date ?? null);
      requestAnimationFrame(() => datesHeading.current?.focus());
    }
  };

  const seatEl = (s: Slot, d: Day) => {
    const st = seatState(s);
    const canAct = st === "open" && !closed && (moving ? true : canHoldMore);
    const label = moving ? `Move your booking to slot ${s.slot_number} on ${formatSlotDate(d.date)}` : `Hold slot ${s.slot_number} on ${formatSlotDate(d.date)}`;
    const ref = (el: HTMLElement | null) => {
      if (el) seatEls.current.set(s.id, el);
      else seatEls.current.delete(s.id);
    };
    const shown: SeatState = busy === s.id ? "hold" : st;
    const lifted = shown === "hold" || tearing === s.id;
    return (
      <li key={s.id} className="pf-seat-wrap min-w-0" data-lift={lifted || undefined}>
        {canAct && busy !== s.id ? (
          <button
            ref={ref}
            type="button"
            data-slot-id={s.id}
            aria-label={label}
            disabled={!!busy || confirming}
            onClick={() => (moving ? setMoveTarget(s) : holdSlot(d, s))}
            onFocus={() => (watched.current = s.id)}
            onPointerEnter={() => (watched.current = s.id)}
            className={seatClasses("open", { interactive: true })}
          >
            <SeatFace number={s.slot_number} state="open" />
          </button>
        ) : (
          <div ref={ref} data-slot-id={s.id} aria-busy={busy === s.id || undefined} className={seatClasses(shown)}>
            <SeatFace number={s.slot_number} state={shown} />
            {tearing === s.id ? <TornStub /> : null}
          </div>
        )}
      </li>
    );
  };

  const gridCls = "grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(124px,1fr))] lg:gap-3";
  // Open seats (and yours) lead; seats classmates took or hold fold into a count.
  const isOthers = (s: Slot) => busy !== s.id && (seatState(s) === "taken" || seatState(s) === "held");
  const front = day ? day.slots.filter((s) => !isOthers(s)) : [];
  const folded = day ? day.slots.filter(isOthers) : [];
  const legendStates = [...new Set(front.map((s) => (busy === s.id ? "hold" : seatState(s))))] as SeatState[];

  const moveFrom = movingBooking ?? booking;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-border pb-4">
        <span className="min-w-0">
          <span className="block text-label text-ink-2">Speech</span>
          <span className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-[19px] font-semibold leading-7 [overflow-wrap:anywhere]">{name}</span>
            {canChange ? (
              <Button variant="link" onClick={onChangeType} className="h-9 text-small">
                Change speech type
              </Button>
            ) : null}
          </span>
        </span>
        {deadline ? (
          <StatusLabel tone={deadline.tone} icon="clock">
            {deadline.text}
          </StatusLabel>
        ) : null}
      </div>

      <div ref={errorRef} tabIndex={-1} className="outline-none">
        {error ? (
          <div role="alert" className="mt-4">
            <Callout tone="destructive">{error}</Callout>
          </div>
        ) : null}
      </div>

      {bookings.length ? (
        <section aria-labelledby="bk-h" className="pt-6">
          <h2 id="bk-h" ref={bookingHeading} tabIndex={-1} className="font-display text-h2 outline-none">
            {bookings.length > 1 ? "Your bookings" : "Your booking"}
          </h2>
          <div className="mt-3 flex flex-col gap-4">
            {bookings.map((b) => (
              <BookingTicket
                key={b.booking_id}
                booking={b}
                perDay={days.find((d) => d.date === b.slot_date)?.slots.length ?? perDay}
                raised={bookings.length === 1}
                fresh={b.booking_id === justBooked?.id}
                moving={moving === b.booking_id}
                editable={!closed}
                note={windowNote}
                onChange={() => toggleMove(b)}
                onCancel={() => setCancelTarget(b)}
                extra={
                  <Button variant="ghost" onClick={() => downloadIcs(b, section)} aria-label={`Add your ${name} to your calendar`}>
                    <Icon name="calendar" size={16} />
                    Add to calendar
                  </Button>
                }
              />
            ))}
          </div>
        </section>
      ) : null}

      <div ref={waitRef} tabIndex={-1} className="outline-none">
        {myWaits.map((w) => (
          <Callout
            key={w.waitlist_id}
            icon="clock"
            className="mt-5"
            action={
              <Button
                variant="link"
                onClick={() => setLeaveTarget(w)}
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

      {showMap ? (
        <section aria-labelledby="d-h" className={cn("pt-8", moving && "pf-item-in")} aria-busy={slotsQ.isPending || undefined}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h2 id="d-h" ref={datesHeading} tabIndex={-1} className="font-display text-h2 outline-none">
              {moving ? "Choose a new slot" : "Choose a date and slot"}
            </h2>
            {!closed && channel ? <LiveBadge status={live} /> : null}
          </div>
          {moving ? (
            <p className="mt-1.5 max-w-[68ch] text-small text-ink-2">
              Tap an open slot. You confirm the move before anything changes. On a full date, join the waitlist and your booking moves there if a
              slot opens.
            </p>
          ) : canHoldMore && !closed ? (
            <p className="mt-1.5 max-w-[68ch] text-small text-ink-2">
              Tap an open slot. It is held for you for {Math.round(holdSeconds / 60) || 1} min while you confirm, and no one else can take it.
            </p>
          ) : null}

          {slotsQ.isPending ? (
            <div aria-hidden="true" className="mt-4">
              <div className="flex gap-2">
                {[0, 1, 2].map((k) => (
                  <Skeleton key={k} className="h-[78px] w-[148px] flex-none rounded-lg" />
                ))}
              </div>
              <Skeleton className="mt-5 h-12 rounded-lg" />
              <div className={cn("mt-3", gridCls)}>
                {Array.from({ length: 6 }, (_, k) => (
                  <Skeleton key={k} className="h-[88px] rounded-lg lg:h-[96px]" />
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
                hold={hold && !holdEnded ? hold : null}
                summary={(d) => daySummary(d, hold, holdEnded, myWaits.find((w) => w.desired_date === d.date), waitCounts[d.date] ?? 0)}
              />
              {day ? (
                <div key={day.date} className="mt-5 fade-in">
                  {/* The stage: the day in ink, the slots below in speaking order. */}
                  <div className="flex h-12 items-center justify-between gap-3 rounded-lg bg-foreground px-4 text-background">
                    <p className="min-w-0 truncate text-[17px] font-semibold leading-6">{formatDate(day.date)}</p>
                    <p className="tnum flex-none text-small text-background/80">
                      {day.open.length} of {day.slots.length} open
                    </p>
                  </div>
                  {legendStates.length > 1 ? <SeatLegend className="mt-3" states={legendStates} /> : null}
                  {front.length ? (
                    <ol
                      role="list"
                      aria-label={`Slots on ${formatSlotDate(day.date)}, in speaking order`}
                      aria-describedby={!closed && channel ? "live-state" : undefined}
                      className={cn("mt-3", gridCls)}
                    >
                      {front.map((s) => seatEl(s, day))}
                    </ol>
                  ) : null}
                  {folded.length ? (
                    <details className="group mt-3">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-small text-ink-2 [&::-webkit-details-marker]:hidden">
                        <Icon name="chevron-down" size={18} className="transition-transform duration-2 ease-out group-open:rotate-180" />
                        <span className="tnum">
                          {folded.length} of {day.slots.length} taken
                        </span>
                        <span className="text-ink-2 underline decoration-1 underline-offset-[3px] group-open:hidden">Show</span>
                      </summary>
                      <ol role="list" aria-label={`Taken slots on ${formatSlotDate(day.date)}`} className={cn("mt-2", gridCls)}>
                        {folded.map((s) => seatEl(s, day))}
                      </ol>
                    </details>
                  ) : null}
                  {/* Seen by everyone; heard only when it is about the student's seat or a full date. */}
                  <p aria-hidden="true" data-live-line className={cn("mt-3 min-h-5 text-small", liveLine ? "text-foreground" : "text-transparent")}>
                    {liveLine ? <span key={liveLine} className="pf-note-in inline-block">{liveLine}</span> : null}
                  </p>
                  <p role="status" aria-live="polite" data-live-spoken className="sr-only">
                    {spoken}
                  </p>
                  {day.open.length === 0 && !day.mineBooked && !(hold?.date === day.date && !holdEnded) ? (
                    <FullDay
                      day={day}
                      wait={myWaits.find((w) => w.desired_date === day.date)}
                      waiting={waitCounts[day.date] ?? 0}
                      busy={busy}
                      onJoin={() => joinWaitlist(day)}
                    />
                  ) : null}
                </div>
              ) : null}
            </>
          )}
          {!closed && !booking ? (
            <p className="mt-5 text-small text-ink-2">Not booked when booking closes? Your instructor assigns you one of the open slots.</p>
          ) : null}
        </section>
      ) : null}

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
          open
          onOpenChange={(o) => !o && setCancelTarget(null)}
          title={`Cancel your ${name} on ${formatSlotDate(cancelTarget.slot_date)}, slot ${cancelTarget.slot_number}?`}
          description="The slot goes to the next student on the waitlist, or opens to classmates. You can book again while booking is open."
          confirmLabel="Cancel booking"
          pendingLabel="Cancelling…"
          cancelLabel="Keep booking"
          returnFocus={datesHeading}
          onConfirm={cancel}
        />
      ) : null}

      {moveTarget && moveFrom ? (
        <ConfirmDialog
          open
          tone="primary"
          onOpenChange={(o) => !o && setMoveTarget(null)}
          title={`Move your ${name} from ${formatSlotDate(moveFrom.slot_date)}, slot ${moveFrom.slot_number} to ${formatSlotDate(moveTarget.slot_date)}, slot ${moveTarget.slot_number}?`}
          description="Your current slot goes to the next student on the waitlist, or opens to classmates."
          confirmLabel="Move booking"
          pendingLabel="Moving…"
          cancelLabel="Keep current slot"
          onConfirm={() => moveTo(moveTarget)}
        />
      ) : null}

      {leaveTarget ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setLeaveTarget(null)}
          title={`Leave the waitlist for ${formatSlotDate(leaveTarget.desired_date)}?`}
          description={`You give up your place (number ${leaveTarget.position}). If you join again, you go to the end of the line.`}
          confirmLabel="Leave waitlist"
          pendingLabel="Leaving…"
          cancelLabel="Stay on waitlist"
          returnFocus={waitRef}
          onConfirm={() => leaveWaitlist(leaveTarget.waitlist_id, leaveTarget.desired_date)}
        />
      ) : null}

      <BookingSuccess
        done={done}
        onClose={() => setDone(null)}
        section={section}
        holder={holder}
        perDay={done ? (days.find((d) => d.date === done.booking.slot_date)?.slots.length ?? perDay) : perDay}
        returnFocus={bookingHeading}
      />
    </>
  );
}

/** The "Your hold" stub tearing away from a just-confirmed seat (decorative). */
function TornStub() {
  return (
    <span
      aria-hidden="true"
      className="pf-tear absolute inset-x-0 bottom-0 flex h-[calc(100%-var(--notch-y))] items-center gap-1 bg-primary-soft px-3.5 text-caption font-medium text-primary"
    >
      <Icon name="clock" size={14} />
      Your hold
    </span>
  );
}

/* ---------- Dates, seats, tickets ---------- */

type Summary = { text: string; tone: "mine" | "hold" | "open" | "full" };

function daySummary(d: Day, hold: Hold | null, holdEnded: boolean, wait: Waitlist | undefined, waiting: number): Summary {
  if (d.mineBooked) return { text: `Your slot ${d.mineBooked.slot_number}`, tone: "mine" };
  if (hold?.date === d.date && !holdEnded) return { text: `Holding slot ${hold.slotNumber}`, tone: "hold" };
  const open = d.open.filter((s) => holdEnded || s.id !== hold?.slotId).length;
  if (open > 0) return { text: `${d.slots.length - open} of ${d.slots.length} taken`, tone: "open" };
  if (wait) return { text: `Full, you are number ${wait.position}`, tone: "full" };
  return { text: waiting ? `Full, ${waiting} on the waitlist` : "Full", tone: "full" };
}

/**
 * The dates as tiles, each with a capacity bar: one segment per slot, ink when taken,
 * crimson only for the student's own seat (booked or held). Phone: a sideways strip
 * inset from the screen edge; desktop: tiles wrap.
 */
function DateStrip({
  days,
  selected,
  onPick,
  hold,
  summary,
}: {
  days: Day[];
  selected: string | undefined;
  onPick: (d: string) => void;
  hold: Hold | null;
  summary: (d: Day) => Summary;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the selected date in view on phones (the strip scrolls sideways).
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && ref.current) {
      const strip = ref.current;
      const s = strip.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.left < s.left + 20) strip.scrollLeft += r.left - s.left - 20;
      else if (r.right > s.right - 20) strip.scrollLeft += r.right - s.right + 20;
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
              "flex w-[148px] flex-none flex-col rounded-lg border px-3 pb-2.5 pt-2 text-left",
              "transition-[background-color,border-color,box-shadow] duration-1 ease-out",
              on ? "border-foreground bg-card shadow-[inset_0_0_0_1px_hsl(var(--foreground))]" : "border-border bg-card hover:border-input",
            )}
          >
            <span className="block truncate text-small font-semibold">{formatSlotDate(d.date)}</span>
            <span aria-hidden="true" className="mt-2 flex h-1.5 gap-[2px]">
              {d.slots.map((x) => {
                // Your hold is crimson (it needs you); your booking is ink; classmates’ seats step back to grey.
                const held = hold?.slotId === x.id && hold.date === d.date && !x.booked_by_me;
                return (
                  <span
                    key={x.id}
                    className={cn(
                      "min-w-0 flex-1 transition-[background-color] duration-2 ease-out",
                      held ? "bg-primary" : x.booked_by_me ? "bg-foreground" : x.status === "available" ? "bg-border" : "bg-input",
                    )}
                  />
                );
              })}
            </span>
            <span
              className={cn(
                "tnum mt-1.5 block truncate text-caption font-medium",
                s.tone === "hold" ? "text-primary" : s.tone === "mine" ? "font-semibold text-foreground" : s.tone === "full" ? "text-muted-foreground" : "text-ink-2",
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
  busy,
  onJoin,
}: {
  day: Day;
  wait: Waitlist | undefined;
  waiting: number;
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
      {!wait ? (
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

/** Connection state, said in words next to its dot. The seat list points at it (aria-describedby). */
function LiveBadge({ status }: { status: LiveStatus }) {
  return (
    <p id="live-state" className="inline-flex items-center gap-2 text-small">
      {status === "live" ? (
        <>
          <span aria-hidden="true" className="pf-live-dot h-2.5 w-2.5 rounded-full bg-success" />
          <span className="font-semibold text-foreground">Live</span>
          <span className="text-ink-2">
            <span className="sr-only">: </span>seats update as classmates book
          </span>
        </>
      ) : status === "paused" ? (
        <>
          <Icon name="refresh" size={16} className="text-ink-2" />
          <span className="font-semibold text-foreground">Live updates paused</span>
          <span className="hidden text-ink-2 sm:inline">
            <span className="sr-only">: </span>checking every 20 seconds
          </span>
        </>
      ) : (
        <span className="text-ink-2">Connecting to live seats…</span>
      )}
    </p>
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
