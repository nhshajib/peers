import { supabase } from "@/integrations/supabase/client";
import { callEdge, type EdgeFunction } from "./http";

/**
 * Instructor calls carry the Supabase access token. getSession() refreshes an
 * expiring token before the call, so a long class day never hits a stale JWT.
 */
async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function call<T>(fn: EdgeFunction, action: string, fields?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return callEdge<T>(fn, action, fields, { accessToken: await accessToken(), signal });
}

export type InstructorSession = {
  session: { access_token: string; refresh_token: string; expires_at: number; expires_in: number; token_type: string };
  user: { id: string; email: string };
};

export type Section = {
  id: string;
  name: string;
  semester_id: string;
  student_view_fields?: Record<string, boolean>;
  require_claim_code?: boolean;
  sign_in_enabled?: boolean;
  schedule_enabled?: boolean;
  student_count?: number;
  claimed_count?: number;
};

export type SpeechType = { id: string; name: string; is_makeup: boolean; sort_order: number; is_active: boolean; is_global: boolean };
export type Semester = { id: string; name: string; starts_on: string; ends_on: string; is_current: boolean };

export type BatchInit = {
  profile: { user_id: string; display_name: string | null; time_zone: string | null; email?: string };
  is_super_admin: boolean;
  semesters: Semester[];
  sections: Section[];
  speech_types: SpeechType[];
  pending: { pin_resets: number; name_corrections: number; unread_messages: number; reported_feedback: number };
  server_now: string;
  course_today: string;
};

export const instructorAuth = {
  /** Proxy login (rate limits and lockout live server-side); then hand the session to supabase-js. */
  async login(email: string, password: string) {
    const r = await callEdge<InstructorSession>("instructor-auth", "login", { email, password });
    const { error } = await supabase.auth.setSession({ access_token: r.session.access_token, refresh_token: r.session.refresh_token });
    if (error) throw error;
    return r;
  },
  redeemBackupCode: (email: string, code: string) => callEdge<{ ok: true; factors_removed: number }>("instructor-auth", "backup_codes.redeem", { email, code }),
  generateBackupCodes: () => call<{ codes: string[] }>("instructor-auth", "backup_codes.generate"),
  logout: () => supabase.auth.signOut(),
};

/** Generic action call for instructor-api; typed helpers below cover the hot paths. */
export const instructorApi = <T = unknown>(action: string, fields?: Record<string, unknown>, signal?: AbortSignal) =>
  call<T>("instructor-api", action, fields, signal);

export const aiInsights = <T = unknown>(action: string, fields?: Record<string, unknown>, signal?: AbortSignal) =>
  call<T>("ai-insights", action, fields, signal);

export const superAdmin = <T = unknown>(action: string, fields?: Record<string, unknown>, signal?: AbortSignal) =>
  call<T>("super-admin", action, fields, signal);

export const instructor = {
  batchInit: (signal?: AbortSignal) => instructorApi<BatchInit>("batch_init", {}, signal),
  studentsList: (section_id: string, signal?: AbortSignal) =>
    instructorApi<{ students: Record<string, unknown>[] }>("students_list", { section_id }, signal),
  presentersList: (section_id: string, signal?: AbortSignal) => instructorApi("presenters_list", { section_id }, signal),
  codesList: (section_id: string, signal?: AbortSignal) => instructorApi("codes_list", { section_id }, signal),
  stats: (section_id: string, signal?: AbortSignal) => instructorApi("stats", { section_id }, signal),
  feedbackList: (f: { section_id: string; status?: string; speech_type_id?: string; presenter_id?: string; page?: number; page_size?: number }, signal?: AbortSignal) =>
    instructorApi("feedback_list", f, signal),
  bookingsList: (section_id: string, speech_type_id?: string, signal?: AbortSignal) =>
    instructorApi("bookings_list", speech_type_id ? { section_id, speech_type_id } : { section_id }, signal),
};
