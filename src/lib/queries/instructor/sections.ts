import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ApiError } from "@/lib/api/http";
import { instructorApi } from "@/lib/api/instructor";
import { ik, useInstructorAuth } from "@/lib/queries/instructor";

/* ---------- types (RPC results, supabase/migrations/*_rpc_instructor_booking.sql) ---------- */

export type BookingConfig = {
  id: string;
  speech_type_id: string;
  speech_type: string;
  is_makeup: boolean;
  enabled: boolean;
  opens_at: string | null;
  closes_at: string | null;
  max_slots_per_student: number;
  hold_seconds: number;
  allow_multi_slot: boolean;
  sequential_day_lock: boolean;
  makeup_limits: Record<string, number>;
  makeup_remaining: Array<{ original_speech_type_id: string; name: string; limit: number; used: number; remaining: number }>;
  slot_count: number;
  booked_count: number;
};

export type ConfigInput = Partial<
  Pick<BookingConfig, "enabled" | "opens_at" | "closes_at" | "max_slots_per_student" | "hold_seconds" | "allow_multi_slot" | "sequential_day_lock" | "makeup_limits">
>;

export type AdminBooking = {
  booking_id: string;
  status: "active" | "cancelled";
  speech_type_id: string;
  speech_type: string;
  slot_id: string;
  slot_date: string;
  slot_number: number;
  original_speech_type_id: string | null;
  missed_speech_types: string[];
  booked_by: string;
  created_at: string;
  cancelled_at: string | null;
  student_id: string;
  student_name: string;
};

export type SlotRow = {
  id: string;
  slot_date: string;
  slot_number: number;
  status: "available" | "locked" | "booked";
  lock_expires_at: string | null;
};

export type WaitlistEntry = {
  id: string;
  student_id: string;
  student_name: string;
  speech_type_id: string;
  speech_type: string;
  desired_date: string | null;
  current_booking_id: string | null;
  created_at: string;
};

export type Eligibility = {
  eligible_students: number;
  open_slots: number;
  will_assign: number;
  unassigned_students: number;
  spare_slots: number;
  is_makeup: boolean;
  window_closed: boolean;
};

export type AutoAssignResult = { assigned: number; failed: number; unassigned: number };
export type CopyPart = "rules" | "windows" | "makeup" | "dates_slots";
export type CopyResult = { results: Array<{ section_id: string; ok: boolean; configs?: number; created_slots?: number; error?: string }> };
export type RosterStudent = { id: string; display_name: string; first_name?: string; last_name?: string; is_active: boolean };

/* ---------- slots: read straight from the table (RLS: owner read), the API has no slot list ---------- */

const BASE = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, "") ?? "";
const ANON = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? "";

export async function fetchSlots(sectionId: string, typeId: string, signal?: AbortSignal): Promise<SlotRow[]> {
  const { data } = await supabase.auth.getSession();
  const q = new URLSearchParams({
    select: "id,slot_date,slot_number,status,lock_expires_at",
    section_id: `eq.${sectionId}`,
    speech_type_id: `eq.${typeId}`,
    order: "slot_date.asc,slot_number.asc",
  });
  let res: Response;
  try {
    res = await fetch(`${BASE}/rest/v1/booking_slots?${q}`, {
      headers: { apikey: ANON, authorization: `Bearer ${data.session?.access_token ?? ANON}`, accept: "application/json" },
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError(0, "network_error", "You appear to be offline.");
  }
  if (!res.ok) throw new ApiError(res.status, `http_${res.status}`, "Could not load slots.");
  return (await res.json()) as SlotRow[];
}

/* ---------- query keys (under the shared per-section prefix, so a section switch never leaks) ---------- */

function useUid() {
  const a = useInstructorAuth();
  return { uid: a.session?.user.id ?? "none", ready: !!a.session };
}

const keys = {
  config: (uid: string, sid: string) => ik.section(uid, sid, "booking-config"),
  slots: (uid: string, sid: string, tid?: string) => (tid ? ik.section(uid, sid, "slots", tid) : ik.section(uid, sid, "slots")),
  bookings: (uid: string, sid: string, tid?: string) => (tid ? ik.section(uid, sid, "bookings", tid) : ik.section(uid, sid, "bookings")),
  waitlist: (uid: string, sid: string, tid?: string) => (tid ? ik.section(uid, sid, "waitlist", tid) : ik.section(uid, sid, "waitlist")),
  eligibility: (uid: string, sid: string, tid: string) => ik.section(uid, sid, "eligibility", tid),
};

export function useBookingConfig(sid: string | undefined) {
  const { uid, ready } = useUid();
  return useQuery({
    queryKey: keys.config(uid, sid ?? ""),
    queryFn: ({ signal }) => instructorApi<{ configs: BookingConfig[] }>("booking_config_get", { section_id: sid }, signal),
    enabled: ready && !!sid,
    staleTime: 15_000,
  });
}

export function useSlots(sid: string | undefined, tid: string | undefined) {
  const { uid, ready } = useUid();
  return useQuery({
    queryKey: keys.slots(uid, sid ?? "", tid ?? ""),
    queryFn: ({ signal }) => fetchSlots(sid!, tid!, signal),
    enabled: ready && !!sid && !!tid,
    staleTime: 10_000,
  });
}

export function useTypeBookings(sid: string | undefined, tid: string | undefined) {
  const { uid, ready } = useUid();
  return useQuery({
    queryKey: keys.bookings(uid, sid ?? "", tid ?? ""),
    queryFn: ({ signal }) =>
      instructorApi<{ bookings: AdminBooking[] }>("bookings_list", { section_id: sid, speech_type_id: tid, status: "active" }, signal),
    enabled: ready && !!sid && !!tid,
    staleTime: 10_000,
  });
}

export function useWaitlist(sid: string | undefined, tid: string | undefined) {
  const { uid, ready } = useUid();
  return useQuery({
    queryKey: keys.waitlist(uid, sid ?? "", tid ?? ""),
    queryFn: ({ signal }) => instructorApi<{ waitlist: WaitlistEntry[] }>("waitlist_list", { section_id: sid, speech_type_id: tid }, signal),
    enabled: ready && !!sid && !!tid,
    staleTime: 15_000,
  });
}

export function useEligibility(sid: string | undefined, tid: string | undefined, enabled: boolean) {
  const { uid, ready } = useUid();
  return useQuery({
    queryKey: keys.eligibility(uid, sid ?? "", tid ?? ""),
    queryFn: ({ signal }) => instructorApi<Eligibility>("get_auto_assign_eligibility", { section_id: sid, speech_type_id: tid }, signal),
    enabled: enabled && ready && !!sid && !!tid,
    staleTime: 0,
  });
}

export function useRoster(sid: string | undefined) {
  const { uid, ready } = useUid();
  return useQuery({
    queryKey: ik.section(uid, sid ?? "", "students"),
    queryFn: ({ signal }) => instructorApi<{ students: RosterStudent[] }>("students_list", { section_id: sid }, signal),
    enabled: ready && !!sid,
  });
}

/* ---------- mutations ---------- */

/** Refreshes the instructor's world (sections, terms, speech types). */
function useInvalidateInit() {
  const qc = useQueryClient();
  const { uid } = useUid();
  return () => qc.invalidateQueries({ queryKey: ik.init(uid) });
}

/** Everything a booking change can move: grid, bookings (dashboard too), waitlist, config counts, stats. */
export function useInvalidateBooking() {
  const qc = useQueryClient();
  const { uid } = useUid();
  return (sid: string) =>
    Promise.all(
      (["slots", "bookings", "waitlist", "booking-config", "eligibility", "stats"] as const).map((w) =>
        qc.invalidateQueries({ queryKey: ik.section(uid, sid, w) }),
      ),
    );
}

const act =
  <I extends Record<string, unknown>, O = { ok: true }>(action: string) =>
  (input: I) =>
    instructorApi<O>(action, input);

export function useSectionMutations() {
  const inv = useInvalidateInit();
  const opts = { onSuccess: () => inv() };
  return {
    create: useMutation({ mutationFn: act<{ name: string; semester_id?: string }, { id: string }>("section_create"), ...opts }),
    update: useMutation({
      mutationFn: act<{
        section_id: string;
        name?: string;
        student_view_fields?: Record<string, boolean>;
        require_claim_code?: boolean;
        sign_in_enabled?: boolean;
        schedule_enabled?: boolean;
      }>("section_update"),
      ...opts,
    }),
    remove: useMutation({ mutationFn: act<{ section_id: string }>("section_delete"), ...opts }),
  };
}

export function useSemesterMutations() {
  const inv = useInvalidateInit();
  const opts = { onSuccess: () => inv() };
  return {
    create: useMutation({ mutationFn: act<{ name: string; starts_on: string; ends_on: string }, { id: string }>("semester_create"), ...opts }),
    update: useMutation({
      mutationFn: act<{ semester_id: string; name?: string; starts_on?: string; ends_on?: string }>("semester_update"),
      ...opts,
    }),
    setCurrent: useMutation({ mutationFn: act<{ semester_id: string }>("semester_set_current"), ...opts }),
  };
}

export function useSpeechTypeMutations() {
  const inv = useInvalidateInit();
  const opts = { onSuccess: () => inv() };
  return {
    create: useMutation({
      mutationFn: act<{ name: string; is_makeup?: boolean; sort_order?: number; global?: boolean }, { id: string }>("speech_type_create"),
      ...opts,
    }),
    update: useMutation({
      mutationFn: act<{ speech_type_id: string; name?: string; sort_order?: number; is_active?: boolean }>("speech_type_update"),
      ...opts,
    }),
    remove: useMutation({ mutationFn: act<{ speech_type_id: string }>("speech_type_delete"), ...opts }),
    reorder: useMutation({ mutationFn: act<{ ids: string[] }>("speech_type_reorder"), ...opts }),
  };
}

export function useBookingMutations(sid: string | undefined) {
  const inv = useInvalidateBooking();
  const qc = useQueryClient();
  const { uid } = useUid();
  const opts = { onSettled: () => (sid ? inv(sid) : undefined) };
  return {
    setConfig: useMutation({
      mutationFn: act<{ section_id: string; speech_type_id: string; config: ConfigInput }, { ok: true; config_id: string }>("booking_config_set"),
      ...opts,
    }),
    generate: useMutation({
      mutationFn: act<{ section_id: string; speech_type_id: string; dates: string[]; slots_per_day: number }, { created: number }>("slots_generate"),
      ...opts,
    }),
    deleteEmpty: useMutation({
      mutationFn: act<{ section_id: string; speech_type_id: string; dates?: string[] }, { deleted: number; kept_with_history: number }>(
        "slots_delete_empty",
      ),
      ...opts,
    }),
    copy: useMutation({
      mutationFn: act<
        { source_section_id: string; target_section_ids: string[]; speech_type_ids?: string[]; parts?: CopyPart[] },
        CopyResult
      >("copy_booking_settings"),
      // other sections' caches change too
      onSettled: () => qc.invalidateQueries({ queryKey: ["instructor", uid, "section"] }),
    }),
    book: useMutation({
      mutationFn: act<{ student_id: string; slot_id: string; original_speech_type_id?: string }, { ok: true; booking: AdminBooking }>(
        "admin_book_student",
      ),
      ...opts,
    }),
    move: useMutation({
      mutationFn: act<{ booking_id: string; new_slot_id: string; original_speech_type_id?: string }>("admin_move_booking"),
      ...opts,
    }),
    cancel: useMutation({ mutationFn: act<{ booking_id: string }>("admin_cancel_booking"), ...opts }),
    swap: useMutation({ mutationFn: act<{ booking_a_id: string; booking_b_id: string }>("admin_force_swap"), ...opts }),
    autoAssign: useMutation({
      mutationFn: act<{ section_id: string; speech_type_id: string }, AutoAssignResult>("auto_assign_remaining_slots"),
      ...opts,
    }),
    waitlistRemove: useMutation({ mutationFn: act<{ waitlist_id: string }>("waitlist_remove"), ...opts }),
  };
}
