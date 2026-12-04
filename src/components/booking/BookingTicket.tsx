import type { ReactNode, Ref } from "react";
import type { Booking } from "@/lib/api/student";
import { formatDate, speechName } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Ticket } from "./Ticket";

/**
 * The one booking ticket (DESIGN.md "Booking ticket"), used on Book and on Your bookings:
 * speech label, the date (short, serif), "Slot N of M", the tear line, then the deadline
 * line and the two actions with the same verbs everywhere: "Change slot" (secondary) and
 * "Cancel booking" (destructive link with an icon). Booked is ink, never crimson.
 *
 * `raised` makes it the screen's one raised object (Book); lists keep it flat.
 */
export function BookingTicket({
  booking: b,
  perDay,
  note,
  editable,
  fresh = false,
  moving = false,
  raised = false,
  changeControl,
  onChange,
  onCancel,
  extra,
  titleId,
  titleRef,
}: {
  booking: Booking;
  /** Slots that day, for "Slot 3 of 6". */
  perDay?: number;
  /** The deadline line: "You can change or cancel until Fri, Dec 4 at 11:59 PM." */
  note?: ReactNode;
  editable: boolean;
  fresh?: boolean;
  moving?: boolean;
  raised?: boolean;
  /** Replaces the Change slot button (Your bookings passes a link to the booking page). */
  changeControl?: ReactNode;
  onChange?: () => void;
  onCancel?: () => void;
  /** A quiet extra action (Add to calendar). */
  extra?: ReactNode;
  titleId?: string;
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  const name = speechName(b.speech_type);
  const makeupOf = b.missed_speech_types?.length ? `, make-up for ${b.missed_speech_types.map(speechName).join(", ")}` : "";
  const cancelled = b.status === "cancelled";
  return (
    <Ticket
      className={cn(
        "w-full max-w-[480px]",
        raised && !cancelled && "shadow-raised",
        fresh && "pf-ticket-in",
        moving && "shadow-[inset_0_0_0_2px_hsl(var(--foreground))]",
        cancelled && "bg-transparent",
      )}
      eyebrow={`${name}${makeupOf}`}
      titleSlot={
        <h3
          id={titleId}
          ref={titleRef}
          tabIndex={titleRef ? -1 : undefined}
          className={cn(
            "mt-1 font-display text-[24px] leading-8 tracking-[-0.015em] outline-none",
            cancelled && "text-muted-foreground line-through decoration-1",
          )}
        >
          {formatDate(b.slot_date)}
        </h3>
      }
      meta={`Slot ${b.slot_number}${perDay ? ` of ${perDay}` : ""}`}
      stub={
        <div>
          {note ? <p className="text-small text-ink-2">{note}</p> : null}
          {editable && !cancelled ? (
            <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1", note && "mt-2")}>
              {changeControl ?? (
                <Button variant="secondary" onClick={onChange} aria-expanded={moving} aria-label={moving ? `Keep your ${name} slot` : `Change slot for your ${name}`}>
                  {moving ? "Keep this slot" : "Change slot"}
                </Button>
              )}
              <Button
                variant="link"
                onClick={onCancel}
                aria-label={`Cancel your ${name} booking`}
                className="ml-auto gap-1.5 text-destructive"
              >
                <Icon name="close" size={16} />
                Cancel booking
              </Button>
              {extra ? <div className="-ml-3 w-full">{extra}</div> : null}
            </div>
          ) : extra && !cancelled ? (
            <div className={cn("flex flex-wrap items-center gap-x-4", note && "mt-2")}>{extra}</div>
          ) : null}
        </div>
      }
    />
  );
}
