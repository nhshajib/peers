import { ApiError } from "@/lib/api/http";

/**
 * Every error code the schedule, codes, moderation and AI actions can return
 * (supabase/functions/README.md plus the SQL in supabase/migrations), as one plain
 * sentence on what happened and what to do next. Errors do not apologize.
 */
const messages: Record<string, string> = {
  // schedule and codes
  student_inactive: "One of these students is deactivated. Take them off the running order, or turn them back on in Students.",
  invalid_row_reference: "One of these students or speech types no longer exists. Reload the page and build the order again.",
  duplicate_schedule_row: "A student is listed twice for this day. Remove the extra row and save again.",
  invalid_row: "One row is missing a student, a date or a place in the order. Check the list and save again.",
  invalid_rows: "The running order could not be read. Reload the page and try again.",
  speech_type_not_found: "That speech type no longer exists. Pick another one.",
  invalid_date: "Codes can only be made for today or a later day. Pick another date.",
  code_exists: "That day already has a working code for this speech. Use New code on it to change the value.",
  code_not_found: "That code no longer exists. The list has been refreshed.",
  // feedback
  feedback_not_found: "That response no longer exists. The list has been refreshed.",
  comments_too_long: "Comments can be at most 2,000 characters. Shorten the text and save again.",
  student_not_in_section: "That student is not in this section. Pick someone from the list.",
  cannot_rate_self: "A response cannot belong to the student who wrote it. Pick a different presenter.",
  already_submitted: "That presenter already has a response from this student for this day. Pick a different presenter.",
  invalid_status: "That filter is not available. Choose another status.",
  invalid_scope: "Choose who the change applies to: one presenter or the whole section.",
  presenter_required: "Choose a presenter first.",
  invalid_criteria: "Each of the 5 criteria needs a name of up to 60 characters; descriptions can be up to 200.",
  // ai-insights
  no_key: "No AI key is saved for that provider. Add one in Profile.",
  provider_unavailable: "The AI provider did not answer. Try again in a minute.",
  // shared
  invalid_input: "Some of the details are not valid. Check them and try again.",
  forbidden: "This belongs to a section you do not teach. Switch sections and try again.",
  section_not_found: "This section no longer exists. Pick another section in the sidebar.",
  unauthorized: "Your session ended. Sign in again to continue.",
  rate_limited: "Too many requests in a short time. Wait a minute and try again.",
  busy: "The server is busy. Try again in a moment.",
  timeout: "The request took too long. Check your connection and try again.",
  network_error: "You appear to be offline. Check your connection and try again.",
};

/** The code of an API error, or null for anything else. */
export const errorCode = (e: unknown): string | null => (e instanceof ApiError ? e.code : null);

/** One sentence for any failure; unknown codes get a generic next step, never the raw code. */
export function problemText(e: unknown, fallback = "That did not work. Try again."): string {
  const code = errorCode(e);
  if (code && messages[code]) return messages[code];
  if (code === "rate_limited" || (e instanceof ApiError && e.status === 429)) return messages.rate_limited;
  return fallback;
}

/** Codes this area knows, for tests. */
export const knownCodes = Object.keys(messages);
