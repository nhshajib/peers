import { callEdge } from "./http";

/** Types mirror supabase/functions/README.md (student-auth, student-api, student-booking). */

export type StudentProfile = {
  id: string;
  first_name: string;
  last_name: string;
  display_name: string;
  section_id: string;
  section_name: string;
};

export type StudentAuthResult = {
  token: string;
  expires_at: string;
  server_now: string;
  student: StudentProfile;
};

export type RosterName = { id: string; display_name: string; is_claimed: boolean };

export type Ratings = { preparation: number; nonverbals: number; clarity: number; interest: number; dynamism: number };

export type SessionCheck = {
  ok: boolean;
  student: StudentProfile;
  expires_at: string;
  days_submitted: number;
  participation_score: number;
  server_now: string;
};

export type FeedbackItem = {
  id: string;
  speech_type_id: string;
  speech_type: string;
  /** Null when the instructor hides rating scores from students (section setting). */
  ratings: Ratings | null;
  comments: string | null;
  released_at: string;
  reported: boolean;
};

/** The instructor's "what students see" switches; a missing key means shown. */
export type StudentView = { ratings?: boolean; comments?: boolean; participation?: boolean };

export type BookingState = "open" | "upcoming" | "closed" | "full" | "booked";

export type MakeupRemaining = { original_speech_type_id: string; name: string; limit: number; used: number; remaining: number };

export type PickerType = {
  speech_type_id: string;
  name: string;
  is_makeup: boolean;
  state: BookingState;
  opens_at: string | null;
  closes_at: string | null;
  open_slots: number;
  my_bookings: Booking[];
  max_slots_per_student: number;
  allow_multi_slot: boolean;
  hold_seconds: number;
  sequential_day_lock: boolean;
  makeup_remaining: MakeupRemaining[];
};

export type Slot = {
  id: string;
  slot_date: string;
  slot_number: number;
  status: "available" | "locked" | "booked";
  held_by_me: boolean;
  lock_expires_at: string | null;
  booked_by_me: boolean;
};

export type Booking = {
  booking_id: string;
  status: "active" | "cancelled";
  speech_type_id: string;
  speech_type: string;
  slot_id: string;
  slot_date: string;
  slot_number: number;
  original_speech_type_id: string | null;
  missed_speech_types: string[];
  booked_by: "student" | "instructor" | "auto" | string;
  created_at: string;
  cancelled_at: string | null;
};

/** career_stats. The live response also carries `by_speech_type` (ratings given per type). */
export type CareerStats = {
  days_submitted: number;
  participation_score: number;
  /** True once the student rated anyone today (course day, New York). */
  counted_today?: boolean;
  rated_today?: number;
  submission_count: number;
  received_released: number;
  by_speech_type?: { speech_type_id: string; name: string; count: number }[];
  view?: StudentView;
};

export type SlotsConfig = {
  opens_at: string | null;
  closes_at: string | null;
  hold_seconds: number;
  allow_multi_slot: boolean;
  sequential_day_lock: boolean;
  max_slots_per_student: number;
};

export type SlotsResult = {
  speech_type_id: string;
  speech_type: string;
  is_makeup: boolean;
  config: SlotsConfig;
  slots: Slot[];
  my_bookings: Booking[];
  makeup_remaining: MakeupRemaining[];
  /** People waiting per date ("YYYY-MM-DD" -> count). Older servers leave it out. */
  waitlist_counts?: Record<string, number>;
};

/** book / book_makeup. Bookings have no confirmation code; a booking is its speech, date and slot. */
export type BookResult = { ok: true; booking: Booking; booking_id: string; server_now?: string };

export type Waitlist = {
  waitlist_id: string;
  speech_type_id: string;
  speech_type: string;
  desired_date: string;
  current_booking_id: string | null;
  created_at: string;
  position: number;
};

/** current: presenting now; called: presented earlier (both can be rated); upcoming: not called yet, locked. */
export type PresenterStatus = "current" | "called" | "upcoming";
export type Presenter = { presenter_id: string; display_name: string; presentation_order: number; status: PresenterStatus; rated: boolean };
export type TodayPresenters = {
  ok: true;
  speech_type_id: string;
  presenters: Presenter[];
  current_presenter_id: string | null;
  class: { started: boolean; ended: boolean; running?: boolean };
};

export type Notification = { id: string; kind: string; payload: Record<string, unknown>; read_at: string | null; created_at: string };

type Tok = { studentToken: string | null; signal?: AbortSignal };

/** A class check-in: the day's code and speech (answer of verify_submit_access and checkin_status). */
export type CheckinPayload = {
  ok: true;
  code: string;
  speech_type: { id: string; name: string };
  speech_type_id: string;
  valid_on: string;
  expires_at: string;
  access_code_id: string;
};

const auth = <T>(action: string, fields?: Record<string, unknown>, signal?: AbortSignal) =>
  callEdge<T>("student-auth", action, fields, { signal });

export const studentAuth = {
  listSections: (signal?: AbortSignal) => auth<{ sections: { id: string; name: string }[] }>("list_sections", {}, signal),
  rosterNames: (section_id: string, signal?: AbortSignal) => auth<{ students: RosterName[] }>("get_roster_names", { section_id }, signal),
  validateName: (section_id: string, first: string, last: string) =>
    auth<{ match: RosterName | null; suggestions: RosterName[] }>("validate_name", { section_id, first, last }),
  claim: (student_id: string, pin: string, claim_code?: string) =>
    auth<StudentAuthResult>("claim", claim_code ? { student_id, pin, claim_code } : { student_id, pin }),
  login: (student_id: string, pin: string) => auth<StudentAuthResult>("login", { student_id, pin }),
  logout: (studentToken: string) => callEdge<{ ok: true }>("student-auth", "logout", {}, { studentToken }),
  requestPinReset: (student_id: string, note?: string) =>
    auth<{ ok: true; already_pending?: boolean }>("request_pin_reset", note ? { student_id, note } : { student_id }),
  submitNameCorrection: (f: {
    section_id: string;
    typed_name: string;
    requested_first: string;
    requested_last: string;
    student_id?: string;
    reason?: string;
  }) => auth<{ ok: true }>("submit_name_correction", f),
  legal: (doc_type: "privacy" | "terms" | "cookies", signal?: AbortSignal) =>
    auth<{ doc_type: string; version: number; body_md: string; published_at?: string }>("get_legal_current", { doc_type }, signal),
  serverTime: () => auth<{ server_now: string; course_today: string }>("server_time"),
};

const api = <T>(action: string, t: Tok, fields?: Record<string, unknown>) =>
  callEdge<T>("student-api", action, fields, { studentToken: t.studentToken, signal: t.signal });

export const studentApi = {
  sessionCheck: (t: Tok) => api<SessionCheck>("session_check", t),
  changePin: (t: Tok, old_pin: string, new_pin: string) => api<{ ok: true }>("change_pin", t, { old_pin, new_pin }),
  verifySubmitAccess: (t: Tok, code: string) => api<CheckinPayload>("verify_submit_access", t, { code }),
  /** Today's class check-in, if any: a revisit or another device skips the code step. */
  checkinStatus: (t: Tok) => api<{ checked_in: false } | ({ checked_in: true } & CheckinPayload)>("checkin_status", t),
  todayPresenters: (t: Tok, code: string) => api<TodayPresenters>("today_presenters", t, { code }),
  listCompleted: (t: Tok, code: string) => api<{ ok: true; presenter_ids: string[] }>("list_completed", t, { code }),
  submitFeedback: (t: Tok, f: { code: string; presenter_id: string; ratings: Ratings; comments?: string }) =>
    api<{ ok: true; feedback_id: string; days_submitted: number; server_now: string }>("submit_feedback", t, f),
  careerStats: (t: Tok) => api<CareerStats>("career_stats", t),
  myFeedback: (t: Tok, speech_type_id?: string) =>
    api<{
      locked: boolean;
      submission_count: number;
      days_submitted: number;
      participation_score: number;
      items: FeedbackItem[];
      view?: StudentView;
    }>("get_student_feedback", t, speech_type_id ? { speech_type_id } : {}),
  sectionRoster: (t: Tok) => api<{ students: { id: string; display_name: string }[] }>("get_section_roster", t),
  reportFeedback: (t: Tok, feedback_id: string, reason?: string) =>
    api<{ ok: true }>("report_feedback", t, reason ? { feedback_id, reason } : { feedback_id }),
  notifications: (t: Tok, limit = 30) => api<{ notifications: Notification[]; unread_count: number }>("get_notifications", t, { limit }),
  markNotificationsRead: (t: Tok, ids?: string[]) => api<{ ok: true; updated: number }>("mark_notifications_read", t, ids ? { ids } : {}),
};

const bk = <T>(action: string, t: Tok, fields?: Record<string, unknown>) =>
  callEdge<T>("student-booking", action, fields, { studentToken: t.studentToken, signal: t.signal });

export const studentBooking = {
  picker: (t: Tok) => bk<{ types: PickerType[]; server_now: string }>("get_picker", t),
  slots: (t: Tok, speech_type_id: string) => bk<SlotsResult>("get_slots", t, { speech_type_id }),
  lock: (t: Tok, slot_id: string) =>
    bk<{ ok: true; slot_id: string; lock_expires_at: string; server_now: string }>("lock_slot", t, { slot_id }),
  /** `released` is a boolean here; unlock_all_session answers a count. */
  unlock: (t: Tok, slot_id: string) => bk<{ ok: true; released: boolean }>("unlock_slot", t, { slot_id }),
  /** `keepalive` lets the request outlive the page (sent on leave and pagehide). */
  unlockAll: (t: Tok & { keepalive?: boolean }) =>
    callEdge<{ ok: true; released: number }>(
      "student-booking",
      "unlock_all_session",
      {},
      {
        studentToken: t.studentToken,
        signal: t.signal,
        keepalive: t.keepalive,
      },
    ),
  book: (t: Tok, slot_id: string) => bk<BookResult>("book", t, { slot_id }),
  bookMakeup: (t: Tok, slot_id: string, original_speech_type_id: string) =>
    bk<BookResult>("book_makeup", t, { slot_id, original_speech_type_id }),
  cancel: (t: Tok, booking_id: string) => bk<{ ok: true }>("cancel", t, { booking_id }),
  reschedule: (t: Tok, booking_id: string, new_slot_id: string) =>
    bk<{ ok: true; booking: Booking }>("reschedule", t, { booking_id, new_slot_id }),
  myBookings: (t: Tok) => bk<{ active: Booking[]; cancelled: Booking[] }>("get_my_bookings", t),
  joinWaitlist: (t: Tok, speech_type_id: string, desired_date: string) =>
    bk<{ ok: true; waitlist_id: string; position?: number }>("join_waitlist", t, { speech_type_id, desired_date }),
  leaveWaitlist: (t: Tok, waitlist_id: string) => bk<{ ok: true }>("leave_waitlist", t, { waitlist_id }),
  myWaitlists: (t: Tok) => bk<{ waitlists: Waitlist[] }>("my_waitlists", t),
};
