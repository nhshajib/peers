import { isApiError } from "@/lib/api/http";
import { speechName } from "@/lib/format";

/** Every booking failure in plain words with the next step. */
export function bookingError(e: unknown, typeName: string): string {
  const name = speechName(typeName);
  if (!isApiError(e)) return "Something went wrong. Try again.";
  switch (e.code) {
    case "slot_taken":
      return "Someone else just took that slot. The dates below are up to date; pick another.";
    case "booking_closed":
      return `Booking for your ${name} is closed. Your instructor assigns the open slots.`;
    case "max_slots_reached":
      return `You already have the most ${name} bookings allowed. Move or cancel your booking to change dates.`;
    case "has_regular_booking":
      return "You still have a regular booking for that speech. Cancel it first if you need a make-up slot instead.";
    case "too_many_holds":
      return "You are already holding a slot. Confirm or release it first.";
    case "earlier_days_open":
      return "Earlier dates still have open slots. Book the earliest open date first.";
    case "hold_limit_reached":
      return "This hold reached its time limit. Release it, then hold a slot again.";
    case "hold_expired":
    case "lock_expired":
    case "not_locked":
      return "Your hold ended before the booking went through. Hold the slot again.";
    case "network_error":
      return "You appear to be offline. Check your connection and try again.";
    case "timeout":
      return "The server took too long to answer. Check the dates below, then try again.";
    default:
      return `Couldn’t complete that. ${e.message && e.message !== e.code ? e.message : "Try again."}`;
  }
}
