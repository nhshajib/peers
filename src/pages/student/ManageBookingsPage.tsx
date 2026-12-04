import { useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/http";
import { studentBooking, type Booking, type PickerType } from "@/lib/api/student";
import { isPastCourseDate } from "@/lib/dateOnly";
import { formatFullDate, formatShortDate, formatSlotDate, formatWhen, plural, speechName } from "@/lib/format";
import { prefetchBook, sk, useBookingPicker, useMyBookings } from "@/lib/queries/student";
import { serverNow } from "@/lib/serverClock";
import { getStudentToken, useStudentSession } from "@/lib/session/studentSession";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Ticket } from "@/components/booking/Ticket";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { toast } from "@/components/ui/Toast";

/**
 * `/dashboard/manage-bookings`: every booking as a ticket (full date, slot, speech,
 * confirmation code with Copy), Change slot and Cancel while the booking window is
 * open, cancelled ones below, and a lookup by confirmation code.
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
      return "This booking was already cancelled or moved. The list below is up to date now.";
    case "network_error":
      return "You appear to be offline. Your booking is unchanged. Check your connection and try again.";
    case "timeout":
      return "The server took too long to answer. Check the list below; if the booking is still there, try again.";
    case "rate_limited":
      return "Too many changes in a short time. Wait a minute, then try again.";
    default:
      return `Couldn’t cancel the booking. ${e.message && e.message !== e.code ? e.message : "Try again."}`;
  }
}

export default function ManageBookingsPage() {
  const session = useStudentSession();
  const sid = session?.student.id ?? "none";
  const section = session?.student.section_name ?? "";
  const qc = useQueryClient();
  const bookings = useMyBookings();
  const picker = useBookingPicker();
  const types = picker.data?.types ?? [];
  const [target, setTarget] = useState<Booking | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const active = bookings.data?.active ?? [];
  const cancelled = bookings.data?.cancelled ?? [];
  const typeOf = (b: Booking) => types.find((t) => t.speech_type_id === b.speech_type_id);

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
      toast({ message: `Cancelled your ${speechName(b.speech_type)} booking for ${formatSlotDate(b.slot_date)}.` });
      requestAnimationFrame(() => headingRef.current?.focus());
    } catch (e) {
      setTarget(null);
      setError({ id: b.booking_id, text: cancelError(e, b) });
    } finally {
      refresh(b.speech_type_id);
    }
  };

  return (
    <div className="px-5 pt-5 lg:px-0 lg:pt-8">
      <div className="max-w-[720px]">
        <h1 className="text-h1 lg:text-title">Your bookings</h1>
        <p className="mt-1 text-[15px] leading-[22px] text-ink-2">
          Your speaking slots with their confirmation codes. Bring the code if your instructor asks for it.
        </p>

        {bookings.isPending ? (
          <div aria-busy="true" className="mt-7">
            <span role="status" className="sr-only">
              Loading your bookings…
            </span>
            <div aria-hidden="true">
              <Skeleton className="h-7 w-28" />
              <Skeleton className="mt-4 h-[236px] max-w-[480px] rounded-lg" />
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
                {active.length ? <span className="tnum ml-2 font-sans text-small font-medium text-ink-2">{plural(active.length, "slot")}</span> : null}
              </h2>
              {error && !active.some((b) => b.booking_id === error.id) ? (
                <Callout tone="destructive" className="mt-3">
                  <span role="alert">{error.text}</span>
                </Callout>
              ) : null}
              {active.length === 0 ? (
                <div className="mt-3 border-t border-foreground py-4">
                  <p className="text-small text-ink-2">
                    You have no booked slots. Book one for each speech while booking is open.
                  </p>
                  <TLink
                    to="/dashboard/book-slot"
                    prefetchData={() => prefetchBook()}
                    className={cn(buttonVariants({ variant: "secondary", size: "md" }), "mt-3")}
                  >
                    Book a slot
                  </TLink>
                </div>
              ) : (
                <ul role="list" className="mt-4 flex flex-col gap-5 lg:grid lg:grid-cols-2 lg:items-start">
                  {active.map((b) => (
                    <li key={b.booking_id} className="min-w-0">
                      <BookingTicket
                        booking={b}
                        section={section}
                        type={typeOf(b)}
                        error={error?.id === b.booking_id ? error.text : null}
                        onCancel={() => {
                          setError(null);
                          setTarget(b);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <Lookup style={stagger(1)} />

            {cancelled.length ? (
              <section aria-labelledby="cancelled-h" className="mt-10" style={stagger(2)}>
                <h2 id="cancelled-h" className="border-b border-rule-strong pb-2 font-display text-h2">
                  Cancelled
                </h2>
                <ul role="list">
                  {cancelled.map((b) => (
                    <li key={b.booking_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 border-b border-border py-3">
                      <span className="min-w-0">
                        <span className="block text-small font-semibold text-foreground">
                          {speechName(b.speech_type)}, {formatSlotDate(b.slot_date)}, slot {b.slot_number}
                        </span>
                        <span className="block text-small text-ink-2">
                          {b.cancelled_at ? `Cancelled ${formatShortDate(b.cancelled_at)}.` : "Cancelled."} The code no longer works.
                        </span>
                      </span>
                      <span className="mono text-small text-muted-foreground line-through decoration-1">{b.confirmation_code}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        )}
      </div>

      {target ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={`Cancel your ${speechName(target.speech_type)} booking on ${formatSlotDate(target.slot_date)}?`}
          description="Your slot opens to classmates, and the first person on the waitlist gets it. You can book again while booking is open."
          confirmLabel="Cancel booking"
          pendingLabel="Cancelling…"
          cancelLabel="Keep booking"
          onConfirm={cancel}
        />
      ) : null}
    </div>
  );
}

function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      toast({ message: `Couldn’t copy. The code is ${code}.` });
    }
  };
  return (
    <Button variant="ghost" onClick={copy} aria-label={copied ? "Confirmation code copied" : `Copy confirmation code ${code}`}>
      <Icon name={copied ? "check" : "copy"} size={16} />
      {copied ? "Copied" : "Copy"}
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </Button>
  );
}

function bookedByNote(b: Booking): string {
  if (b.booked_by === "instructor") return "Booked by your instructor";
  if (b.booked_by === "auto_assign" || b.booked_by === "auto") return "Assigned when booking closed";
  if (b.booked_by === "waitlist") return "From the waitlist";
  return "";
}

function BookingTicket({
  booking: b,
  section,
  type,
  error,
  onCancel,
}: {
  booking: Booking;
  section: string;
  type: PickerType | undefined;
  error: string | null;
  onCancel: () => void;
}) {
  const name = speechName(b.speech_type);
  const makeupOf = b.missed_speech_types?.length ? `, make-up for ${b.missed_speech_types.map(speechName).join(", ")}` : "";
  const { editable, note } = windowFor(b, type);
  const by = bookedByNote(b);
  return (
    <Ticket
      className="w-full max-w-[480px]"
      eyebrow={`${name}${makeupOf}`}
      titleSlot={<h3 className="mt-1 font-display text-[24px] leading-8 tracking-[-0.015em] [text-wrap:balance]">{formatFullDate(b.slot_date)}</h3>}
      meta={[`Slot ${b.slot_number}`, section, by].filter(Boolean).join(", ")}
      code={b.confirmation_code}
      codeAction={<CopyCode code={b.confirmation_code} />}
      footer={
        <div>
          {error ? (
            <Callout tone="destructive" className="mb-3">
              <span role="alert">{error}</span>
            </Callout>
          ) : null}
          {note ? <p className="mb-2 text-small text-ink-2">{note}</p> : null}
          {editable ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <TLink
                to={`/dashboard/book-slot?type=${b.speech_type_id}`}
                prefetchData={() => prefetchBook(b.speech_type_id)}
                aria-label={`Change slot for your ${name}`}
                className={buttonVariants({ variant: "secondary", size: "md" })}
              >
                Change slot
              </TLink>
              <Button variant="link" onClick={onCancel} className="ml-auto" aria-label={`Cancel your ${name} booking`}>
                Cancel booking
              </Button>
            </div>
          ) : (
            <StatusLabel tone="quiet" icon="clock">
              Final
            </StatusLabel>
          )}
        </div>
      }
    />
  );
}

function lookupError(e: unknown): string {
  if (isApiError(e, "booking_not_found")) return "None of your bookings has that code. Check the letters and numbers and try again.";
  if (isApiError(e, "invalid_input")) return "Enter the code as it appears on your ticket, letters and numbers only.";
  if (isApiError(e, "network_error")) return "You appear to be offline. Check your connection and try again.";
  return "Couldn’t look up that code. Try again.";
}

/** Find a booking by its confirmation code (own bookings only). */
function Lookup({ style }: { style?: CSSProperties }) {
  const session = useStudentSession();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Booking | null>(null);
  const id = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const c = code.replace(/[\s-]/g, "").toUpperCase();
    if (!c) {
      setError("Enter a confirmation code.");
      return;
    }
    setBusy(true);
    setError(null);
    setFound(null);
    try {
      const r = await studentBooking.lookup(tok(), c);
      setFound(r.booking);
    } catch (err) {
      setError(lookupError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={`${id}-h`} className="mt-10" style={style}>
      <h2 id={`${id}-h`} className="border-b border-rule-strong pb-2 font-display text-h2">
        Look up a code
      </h2>
      <form onSubmit={submit} noValidate className="mt-4 max-w-[480px]">
        <Field label="Confirmation code" hint="The 8 letters and numbers on your ticket, like K7P2QD4M." error={error}>
          <div className="flex gap-2">
            <Input
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                if (error) setError(null);
              }}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={24}
              className="mono h-11 uppercase"
            />
            <Button type="submit" variant="secondary" loading={busy} loadingLabel="Finding…" className="flex-none">
              Find
            </Button>
          </div>
        </Field>
      </form>
      {found ? (
        <div className="fade-in mt-4 max-w-[480px] rounded-lg border border-border bg-card px-4 py-3" role="status">
          <p className="text-small font-semibold">
            {speechName(found.speech_type)}, {formatFullDate(found.slot_date)}, slot {found.slot_number}
          </p>
          <p className="mt-0.5 text-small text-ink-2">
            {found.status === "active"
              ? `Active booking${session ? ` for ${session.student.display_name}` : ""}. Code ${found.confirmation_code}.`
              : `Cancelled${found.cancelled_at ? ` ${formatShortDate(found.cancelled_at)}` : ""}. This code no longer works.`}
          </p>
        </div>
      ) : null}
    </section>
  );
}
