import { useRef, useState, type CSSProperties } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/http";
import { studentBooking, type Booking, type PickerType, type Waitlist } from "@/lib/api/student";
import { isPastCourseDate } from "@/lib/dateOnly";
import { formatDate, formatShortDate, formatWhen, plural, speechName } from "@/lib/format";
import { prefetchBook, sk, useBookingPicker, useMyBookings, useMyWaitlists } from "@/lib/queries/student";
import { serverNow } from "@/lib/serverClock";
import { getStudentToken, useStudentSession } from "@/lib/session/studentSession";
import { TLink } from "@/components/nav/TLink";
import { BookingTicket } from "@/components/booking/BookingTicket";
import { SpeechRow } from "@/components/booking/SpeechRow";
import { buttonVariants } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";

/**
 * `/dashboard/manage-bookings`: a simple overview, one entry per speech. Booked speeches
 * show the shared booking ticket (Change slot opens the seat map on Book, Cancel booking
 * asks first, then a toast says what happened); speeches still to book are rows with
 * Book a slot; waitlist places are said under them; cancelled bookings fold away below.
 */

const tok = () => ({ studentToken: getStudentToken() });
const stagger = (n: number) => ({ ["--i" as string]: n }) as CSSProperties;

/** Why a booking can or cannot be changed, from the picker's window state. */
function windowFor(b: Booking, type: PickerType | undefined): { editable: boolean; note: string } {
  if (isPastCourseDate(b.slot_date, serverNow())) return { editable: false, note: "This date has passed." };
  if (!type) return { editable: true, note: "" };
  if (type.state === "closed" || (type.closes_at && Date.parse(type.closes_at) <= serverNow()))
    return { editable: false, note: "Booking has closed, so this date is final. Ask your instructor if you need to change it." };
  if (type.state === "upcoming") return { editable: false, note: `Changes open ${type.opens_at ? formatWhen(type.opens_at) : "soon"}.` };
  return { editable: true, note: type.closes_at ? `You can change or cancel until ${formatWhen(type.closes_at)}.` : "" };
}

function cancelError(e: unknown, b: Booking): string {
  const name = speechName(b.speech_type);
  if (!isApiError(e)) return "Couldn’t cancel the booking. Try again.";
  switch (e.code) {
    case "booking_closed":
      return `Booking for your ${name} has closed, so it can’t be cancelled here. Ask your instructor to cancel or move it.`;
    case "booking_not_found":
      return "This booking was already cancelled or moved. The list is up to date now.";
    case "network_error":
      return "You appear to be offline. Your booking is unchanged. Check your connection and try again.";
    case "timeout":
      return "The server took too long to answer. If the booking is still here, try again.";
    case "rate_limited":
      return "Too many changes in a short time. Wait a minute, then try again.";
    default:
      return `Couldn’t cancel the booking. ${e.message && e.message !== e.code ? e.message : "Try again."}`;
  }
}

function bookedByNote(b: Booking): string {
  if (b.booked_by === "instructor") return "Booked by your instructor.";
  if (b.booked_by === "auto_assign" || b.booked_by === "auto") return "Assigned when booking closed.";
  if (b.booked_by === "waitlist") return "Booked from the waitlist.";
  return "";
}

function notBookedMeta(t: PickerType): string {
  switch (t.state) {
    case "open":
      return `Not booked yet. ${plural(t.open_slots, "open slot")}${t.closes_at ? `, booking closes ${formatWhen(t.closes_at)}` : ""}.`;
    case "full":
      return "Not booked yet. Every slot is taken; join the waitlist for a full date.";
    case "upcoming":
      return t.opens_at ? `Booking opens ${formatWhen(t.opens_at)}.` : "Booking opens soon.";
    default:
      return "Booking closed. Your instructor assigns you one of the open slots.";
  }
}

export default function ManageBookingsPage() {
  const session = useStudentSession();
  const sid = session?.student.id ?? "none";
  const qc = useQueryClient();
  const bookings = useMyBookings();
  const picker = useBookingPicker();
  const waitlists = useMyWaitlists();
  const types = picker.data?.types ?? [];
  const [target, setTarget] = useState<Booking | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [justCancelled, setJustCancelled] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const active = bookings.data?.active ?? [];
  const cancelled = bookings.data?.cancelled ?? [];
  const typeOf = (b: Booking) => types.find((t) => t.speech_type_id === b.speech_type_id);
  const waits = waitlists.data?.waitlists ?? [];
  // Speeches still to book (make-ups only appear once booked).
  const toBook = types.filter((t) => !t.is_makeup && !active.some((b) => b.speech_type_id === t.speech_type_id));

  const refresh = (typeId: string) => {
    void qc.invalidateQueries({ queryKey: sk.bookings(sid) });
    void qc.invalidateQueries({ queryKey: sk.picker(sid) });
    void qc.invalidateQueries({ queryKey: sk.slots(sid, typeId) });
  };

  const cancel = async () => {
    const b = target;
    if (!b) return;
    setError(null);
    try {
      await studentBooking.cancel(tok(), b.booking_id);
      qc.setQueryData(sk.bookings(sid), (old: { active: Booking[]; cancelled: Booking[] } | undefined) =>
        old
          ? {
              active: old.active.filter((x) => x.booking_id !== b.booking_id),
              cancelled: [{ ...b, status: "cancelled" as const, cancelled_at: new Date(serverNow()).toISOString() }, ...old.cancelled],
            }
          : old,
      );
      setJustCancelled(b.booking_id);
      toast({
        message: `Cancelled your ${speechName(b.speech_type)} on ${formatDate(b.slot_date)}, slot ${b.slot_number}. The slot goes to the next student.`,
      });
    } catch (e) {
      setError({ id: b.booking_id, text: cancelError(e, b) });
    } finally {
      refresh(b.speech_type_id);
    }
  };

  const waitNote = (typeId: string) =>
    waits
      .filter((w) => w.speech_type_id === typeId)
      .map((w: Waitlist) => (
        <Callout key={w.waitlist_id} icon="clock" className="mt-3 max-w-[480px]">
          On the waitlist for {formatDate(w.desired_date)}, number {w.position}. If a slot opens,{" "}
          {active.some((b) => b.speech_type_id === typeId) ? "your booking moves there." : "it is booked for you."}
        </Callout>
      ));

  return (
    <div className="px-5 pt-5 lg:px-0 lg:pt-8">
      <div className="max-w-[936px]">
        <PageHeader title="Your bookings" lede="When you speak for each speech, and what you can still change." />

        {bookings.isPending || picker.isPending ? (
          <div aria-busy="true" className="mt-7">
            <span role="status" className="sr-only">
              Loading your bookings…
            </span>
            <div aria-hidden="true">
              <Skeleton className="h-6 w-24" />
              <div className="mt-3 grid gap-5 lg:grid-cols-2">
                <Skeleton className="h-[196px] max-w-[480px] rounded-lg" />
              </div>
              <Skeleton className="mt-10 h-6 w-32" />
              <Skeleton className="mt-3 h-[68px] max-w-[640px]" />
            </div>
          </div>
        ) : bookings.isError ? (
          <ErrorState className="mt-4" onRetry={() => bookings.refetch()}>
            Couldn’t load your bookings. Check your connection and try again.
          </ErrorState>
        ) : (
          <div className="pf-stagger">
            <section aria-labelledby="active-h" className="mt-7" style={stagger(0)}>
              <h2 id="active-h" ref={headingRef} tabIndex={-1} className="font-display text-h2 outline-none">
                Booked
              </h2>
              {error && !active.some((b) => b.booking_id === error.id) ? (
                <Callout tone="destructive" className="mt-3 max-w-[640px]">
                  <span role="alert">{error.text}</span>
                </Callout>
              ) : null}
              {active.length === 0 ? (
                <p className="mt-2 text-small text-ink-2">No speech is booked yet. Book one below while booking is open.</p>
              ) : (
                <ul role="list" className="mt-3 grid gap-5 lg:grid-cols-2 lg:items-start">
                  {active.map((b) => {
                    const t = typeOf(b);
                    const { editable, note } = windowFor(b, t);
                    const by = bookedByNote(b);
                    const name = speechName(b.speech_type);
                    return (
                      <li key={b.booking_id} className="min-w-0">
                        <BookingTicket
                          booking={b}
                          editable={editable}
                          note={[by, note].filter(Boolean).join(" ")}
                          onCancel={() => {
                            setError(null);
                            setTarget(b);
                          }}
                          changeControl={
                            <TLink
                              to={`/dashboard/book-slot?type=${b.speech_type_id}&move=${b.booking_id}`}
                              prefetchData={() => prefetchBook(b.speech_type_id)}
                              aria-label={`Change slot for your ${name}`}
                              className={buttonVariants({ variant: "secondary", size: "md" })}
                            >
                              Change slot
                            </TLink>
                          }
                        />
                        {error?.id === b.booking_id ? (
                          <Callout tone="destructive" className="mt-3 max-w-[480px]">
                            <span role="alert">{error.text}</span>
                          </Callout>
                        ) : null}
                        {waitNote(b.speech_type_id)}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {toBook.length ? (
              <section aria-labelledby="tobook-h" className="mt-10 max-w-[640px]" style={stagger(1)}>
                <h2 id="tobook-h" className="border-b border-rule-strong pb-2 font-display text-h2">
                  Still to book
                </h2>
                <ul role="list">
                  {toBook.map((t) => {
                    const name = speechName(t.name);
                    const canBook = t.state === "open" || t.state === "full";
                    return (
                      <SpeechRow
                        key={t.speech_type_id}
                        mark={canBook ? "open" : "idle"}
                        title={name}
                        meta={notBookedMeta(t)}
                        control={
                          canBook ? (
                            <TLink
                              to={`/dashboard/book-slot?type=${t.speech_type_id}`}
                              prefetchData={() => prefetchBook(t.speech_type_id)}
                              aria-label={`Book a slot for your ${name}`}
                              className={buttonVariants({ variant: "secondary", size: "md" })}
                            >
                              Book a slot
                            </TLink>
                          ) : undefined
                        }
                      />
                    );
                  })}
                </ul>
                {toBook.map((t) => waitNote(t.speech_type_id))}
              </section>
            ) : null}

            {cancelled.length ? (
              <details className="group mt-10 max-w-[640px]" style={stagger(2)} open={justCancelled ? true : undefined}>
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 border-b border-rule-strong pb-2 [&::-webkit-details-marker]:hidden">
                  <h2 className="font-display text-h2">Cancelled</h2>
                  <span className="flex items-center gap-1.5 text-small text-ink-2">
                    <span className="tnum">{plural(cancelled.length, "booking")}</span>
                    <Icon name="chevron-down" size={18} className="transition-transform duration-2 ease-out group-open:rotate-180" />
                  </span>
                </summary>
                <ul role="list">
                  {cancelled.map((b) => (
                    <li key={b.booking_id} className={b.booking_id === justCancelled ? "pf-item-in border-b border-border py-3" : "border-b border-border py-3"}>
                      <span className="block text-small font-semibold text-muted-foreground line-through decoration-1">
                        {speechName(b.speech_type)}, {formatDate(b.slot_date)}, slot {b.slot_number}
                      </span>
                      <span className="block text-small text-ink-2">{b.cancelled_at ? `Cancelled ${formatShortDate(b.cancelled_at)}.` : "Cancelled."}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        )}
      </div>

      {target ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={`Cancel your ${speechName(target.speech_type)} on ${formatDate(target.slot_date)}, slot ${target.slot_number}?`}
          description="The slot goes to the next student on the waitlist, or opens to classmates. You can book again while booking is open."
          confirmLabel="Cancel booking"
          pendingLabel="Cancelling…"
          cancelLabel="Keep booking"
          returnFocus={headingRef}
          onConfirm={cancel}
        />
      ) : null}
    </div>
  );
}
