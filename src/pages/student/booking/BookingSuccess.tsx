import { useRef, type RefObject } from "react";
import type { Booking } from "@/lib/api/student";
import { formatFullDate, formatSlotDate, speechName } from "@/lib/format";
import { downloadIcs } from "@/lib/ics";
import { Ticket } from "@/components/booking/Ticket";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SuccessSheet } from "@/components/ui/SuccessSheet";

export type BookingDone = { booking: Booking; from?: Pick<Booking, "slot_date" | "slot_number"> };

/**
 * After Confirm booking or a confirmed move: the check, one sentence with the speech, the
 * full date and the slot, and the ticket printing out of an ink slot (decorative, the
 * sentence carries the words). Done, or Add to calendar (.ics).
 */
export function BookingSuccess({
  done,
  onClose,
  section,
  holder,
  perDay,
  returnFocus,
}: {
  done: BookingDone | null;
  onClose: () => void;
  section: string;
  /** The student's name, printed on the stub. */
  holder: string;
  perDay: number;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  // Keep the last booking while the sheet plays its exit, so it closes (and returns focus) properly.
  const last = useRef<BookingDone | null>(null);
  if (done) last.current = done;
  const shown = last.current;
  const b = shown?.booking;
  if (!shown || !b) return null;
  const name = speechName(b.speech_type);
  const moved = !!shown.from;
  return (
    <SuccessSheet
      open={!!done}
      onOpenChange={(o) => !o && onClose()}
      returnFocus={returnFocus}
      title={moved ? "Booking moved" : "You’re booked"}
      description={
        moved && shown.from ? (
          <>
            {name}, now {formatFullDate(b.slot_date)}, slot {b.slot_number}.{" "}
            <span className="text-ink-2">
              Your old slot on {formatSlotDate(shown.from.slot_date)}, slot {shown.from.slot_number}, is open to classmates.
            </span>
          </>
        ) : (
          <>
            {name}, {formatFullDate(b.slot_date)}, slot {b.slot_number}.
          </>
        )
      }
      actions={
        <Button variant="secondary" onClick={() => downloadIcs(b, section)}>
          <Icon name="calendar" size={18} />
          Add to calendar
        </Button>
      }
    >
      <div aria-hidden="true">
        {/* The printer: an ink slot the ticket feeds out from. */}
        <div className="relative z-[1] mx-1 h-2 rounded-full border border-input bg-band" />
        <div className="pf-printer -mt-1 px-3">
          <div className="pf-print">
            <Ticket
              className="rounded-t-none border-t-0 shadow-none"
              eyebrow={name}
              title={formatFullDate(b.slot_date)}
              meta={`Slot ${b.slot_number}${perDay ? ` of ${perDay}` : ""}${section ? `, ${section}` : ""}`}
              stub={
                holder ? (
                  <p className="text-small text-ink-2">
                    Speaker: <span className="font-semibold text-foreground">{holder}</span>
                  </p>
                ) : undefined
              }
            />
          </div>
        </div>
      </div>
    </SuccessSheet>
  );
}
