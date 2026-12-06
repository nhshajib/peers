import { ApiError } from "@/lib/api/http";

/**
 * Every error code the sections, terms, speech types and booking actions can return
 * (supabase/functions/README.md, instructor-api; supabase/migrations/*), as one sentence
 * on what happened and what to do next. `field` names the form field it belongs to.
 */
export type Problem = { code: string; text: string; field?: string };

const MESSAGES: Record<string, { text: string; field?: string }> = {
  // sections
  section_exists: { text: "You already have a section with this name this term. Choose another name.", field: "name" },
  invalid_name: { text: "Enter a name between 1 and 120 characters.", field: "name" },
  semester_required: { text: "There is no current term yet. Add a term first, then create the section.", field: "semester" },
  invalid_student_view_fields: { text: "Those visibility settings could not be saved. Reload the page and try again." },
  section_not_found: { text: "This section no longer exists. It may have been deleted in another tab." },
  // terms
  semester_exists: { text: "A term with this name already exists. Choose another name.", field: "name" },
  invalid_semester: { text: "The last day must be on or after the first day.", field: "ends_on" },
  semester_not_found: { text: "This term no longer exists. Reload the page." },
  // speech types
  speech_type_exists: { text: "A speech type with this name already exists. Choose another name.", field: "name" },
  speech_type_not_found: { text: "This speech type is shared by the whole course, so only a site administrator can change it." },
  speech_type_in_use: { text: "This speech type already has bookings, codes or feedback, so it cannot be deleted. Turn it off instead." },
  // booking rules
  invalid_config: { text: "Check the booking rules: the hold must be 30 seconds to 15 minutes and the limit 1 to 10 slots." },
  invalid_makeup_limit: { text: "Make-up limits must be whole numbers of 0 or more.", field: "makeup" },
  makeup_limits_only_for_makeup: { text: "Make-up limits only apply to a make-up speech type." },
  booking_not_configured: { text: "Booking is not set up for this speech type yet. Save the booking rules first." },
  // slots
  invalid_slots: { text: "Choose at least one date and 1 to 50 slots a day.", field: "dates" },
  slot_not_found: { text: "That slot no longer exists. The grid has been refreshed." },
  slot_taken: { text: "Someone booked that slot a moment ago. Choose another slot." },
  slot_in_past: { text: "That slot is in the past. Choose a slot from today on." },
  same_slot: { text: "The booking is already in that slot. Choose a different slot." },
  // bookings
  booking_not_found: { text: "That booking was cancelled or moved a moment ago. The grid has been refreshed." },
  student_not_in_section: { text: "That student is not active in this section. Reactivate them in Students first." },
  max_slots_reached: { text: "This student already has the most slots allowed for this speech. Move their booking instead." },
  has_regular_booking: { text: "This student still has a regular booking for that speech. Cancel it before booking a make-up." },
  original_type_only_for_makeup: { text: "Only a make-up booking can name a missed speech." },
  makeup_requires_one_original_type: { text: "Choose which speech this make-up replaces.", field: "original" },
  makeup_type_not_offered: { text: "Make-ups are not offered for that speech. Set a limit for it in the booking rules first.", field: "original" },
  makeup_capacity_full: { text: "All make-up places for that speech are taken. Raise the limit in the booking rules to add one.", field: "original" },
  makeup_duplicate_original_type: { text: "This student already has a make-up for that speech.", field: "original" },
  invalid_original_type: { text: "Choose a regular speech type as the missed speech.", field: "original" },
  earlier_days_open: { text: "Earlier days still have open slots, and this speech fills days in order." },
  booking_closed: { text: "Booking for this speech is closed." },
  same_booking: { text: "Choose two different bookings to swap." },
  type_mismatch: { text: "Only bookings for the same speech in the same section can be swapped." },
  // auto-assign
  window_still_open: { text: "Booking is still open. Auto-assign runs after the closing time has passed." },
  makeup_not_auto_assignable: { text: "Make-up speeches cannot be auto-assigned. Book make-ups one by one." },
  // waitlist
  waitlist_entry_not_found: { text: "That student already left the waitlist." },
  // copy
  targets_required: { text: "Choose at least one section to copy to.", field: "targets" },
  invalid_parts: { text: "Choose what to copy.", field: "parts" },
  same_section: { text: "A section cannot copy onto itself." },
  // generic
  forbidden: { text: "You can only change your own sections. A site administrator handles terms and shared speech types." },
  invalid_input: { text: "Some of the values are not valid. Check the form and try again." },
  rate_limited: { text: "Too many changes in a short time. Wait a minute and try again." },
  network_error: { text: "You appear to be offline. Check your connection and try again." },
  timeout: { text: "The server took too long to answer. Try again." },
  busy: { text: "The server is busy. Try again in a moment." },
  unauthorized: { text: "Your session ended. Sign in again to keep working." },
};

export function problem(e: unknown): Problem {
  const code = e instanceof ApiError ? e.code : typeof e === "string" ? e : "unknown";
  const m = MESSAGES[code];
  if (m) return { code, ...m };
  return { code, text: "That did not work. Try again, and reload the page if it keeps happening." };
}

/** Field-scoped message, or undefined when the problem belongs elsewhere. */
export const fieldProblem = (p: Problem | null, field: string) => (p && p.field === field ? p.text : undefined);
/** Form-level message when the problem has no field of its own (or the field is not on this form). */
export const formProblem = (p: Problem | null, fields: string[]) => (p && (!p.field || !fields.includes(p.field)) ? p.text : undefined);

