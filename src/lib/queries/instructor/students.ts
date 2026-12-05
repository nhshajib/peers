import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { instructorApi } from "@/lib/api/instructor";
import { ik, sectionQuery, useInstructorAuth } from "@/lib/queries/instructor";

/* ---------- shapes (supabase/migrations/*_rpc_instructor_core.sql, *_moderation.sql) ---------- */

export type RosterStudent = {
  id: string;
  first_name: string;
  last_name: string;
  display_name: string;
  is_active: boolean;
  is_claimed: boolean;
  claimed_at: string | null;
  /** Set only while the lock is in force. */
  locked_until: string | null;
  failed_count: number;
  has_claim_code: boolean;
  has_university_id: boolean;
};

export type GradeRow = { student_id: string; name: string; is_active: boolean; days_submitted: number; score: number };

export type PinResetStatus = "pending" | "completed" | "rejected";
export type PinResetRequest = {
  id: string;
  student_id: string;
  display_name: string;
  status: PinResetStatus;
  note: string | null;
  created_at: string;
  handled_at: string | null;
};

export type NameCorrectionStatus = "pending" | "approved" | "rejected";
export type NameCorrectionRequest = {
  id: string;
  student_id: string | null;
  current_name: string | null;
  typed_name: string;
  requested_first: string;
  requested_last: string;
  reason: string | null;
  status: NameCorrectionStatus;
  created_at: string;
};

export type ClaimCode = { claim_code: string; expires_at: string; student_id?: string };

export type ImportRow = { first_name: string; last_name: string; university_id?: string };
export type ImportResult = {
  inserted: number;
  duplicates: { row: number; code: string }[];
  errors: { row: number; code: string; sqlstate?: string }[];
};

/* ---------- queries ---------- */

function useUid() {
  const a = useInstructorAuth();
  return { uid: a.session?.user.id ?? "none", signedIn: !!a.session };
}

/** Same key as Class day's prefetch, so the roster opens warm. */
export function useRoster(sid: string | undefined) {
  const { uid, signedIn } = useUid();
  return useQuery({ ...sectionQuery<{ students: RosterStudent[] }>(uid, sid ?? "", "students"), enabled: signedIn && !!sid });
}

/** Days counted and score per student (export_grades doubles as the roster's grade column). */
export function useGrades(sid: string | undefined) {
  const { uid, signedIn } = useUid();
  return useQuery({
    queryKey: ik.section(uid, sid ?? "", "grades"),
    queryFn: ({ signal }) => instructorApi<{ rows: GradeRow[] }>("export_grades", { section_id: sid }, signal),
    enabled: signedIn && !!sid,
  });
}

export function usePinResets(sid: string | undefined, status: PinResetStatus, enabled = true) {
  const { uid, signedIn } = useUid();
  return useQuery({
    queryKey: ik.section(uid, sid ?? "", "pin_resets", status),
    queryFn: ({ signal }) => instructorApi<{ requests: PinResetRequest[] }>("pin_resets_list", { section_id: sid, status }, signal),
    enabled: signedIn && !!sid && enabled,
  });
}

export function useNameCorrections(sid: string | undefined, status: NameCorrectionStatus, enabled = true) {
  const { uid, signedIn } = useUid();
  return useQuery({
    queryKey: ik.section(uid, sid ?? "", "name_corrections", status),
    queryFn: ({ signal }) =>
      instructorApi<{ requests: NameCorrectionRequest[] }>("name_corrections_list", { section_id: sid, status }, signal),
    enabled: signedIn && !!sid && enabled,
  });
}

/* ---------- mutations ---------- */

type Touch = "roster" | "grades" | "stats" | "init" | "pin_resets" | "name_corrections";

/** Invalidate exactly what an action changes in this section (and the sidebar counts when requests move). */
function useInvalidate(sid: string | undefined) {
  const qc = useQueryClient();
  const { uid } = useUid();
  return (what: Touch[]) =>
    Promise.all(
      what.map((w) => {
        if (w === "init") return qc.invalidateQueries({ queryKey: ik.init(uid) });
        const key = w === "roster" ? "students" : w;
        return qc.invalidateQueries({ queryKey: ik.section(uid, sid ?? "", key) });
      }),
    );
}

function useAction<V, R>(sid: string | undefined, run: (v: V) => Promise<R>, touches: Touch[]) {
  const invalidate = useInvalidate(sid);
  return useMutation({ mutationFn: run, onSuccess: () => invalidate(touches) });
}

export function useStudentActions(sid: string | undefined) {
  const call = <R,>(action: string, fields: Record<string, unknown>) => instructorApi<R>(action, fields);
  return {
    add: useAction(sid, (v: ImportRow) => call<{ id: string }>("student_add", { section_id: sid, ...v }), ["roster", "grades", "stats", "init"]),
    bulkImport: useAction(
      sid,
      (rows: ImportRow[]) => call<ImportResult>("students_bulk_import", { section_id: sid, rows }),
      ["roster", "grades", "stats", "init"],
    ),
    update: useAction(
      sid,
      (v: { student_id: string; first_name: string; last_name: string }) => call<{ ok: true }>("student_update", v),
      ["roster", "grades"],
    ),
    setUniversityId: useAction(
      sid,
      (v: { student_id: string; university_id: string }) => call<{ ok: true }>("student_set_university_id", v),
      ["roster"],
    ),
    toggleActive: useAction(
      sid,
      (v: { student_id: string; active: boolean }) => call<{ ok: true }>("student_toggle_active", v),
      ["roster", "grades", "stats", "init"],
    ),
    remove: useAction(sid, (student_id: string) => call<{ ok: true }>("student_delete", { student_id }), ["roster", "grades", "stats", "init"]),
    unlock: useAction(sid, (student_id: string) => call<{ ok: true }>("student_unlock", { student_id }), ["roster", "stats"]),
    issueClaimCode: useAction(sid, (student_id: string) => call<ClaimCode>("student_issue_claim_code", { student_id }), ["roster"]),
    resetPin: useAction(
      sid,
      (v: { request_id: string } | { student_id: string }) => call<ClaimCode>("reset_student_pin", v),
      ["roster", "stats", "init", "pin_resets"],
    ),
    rejectPinReset: useAction(sid, (request_id: string) => call<{ ok: true }>("pin_reset_reject", { request_id }), ["stats", "init", "pin_resets"]),
    approveName: useAction(
      sid,
      (request_id: string) => call<{ ok: true }>("name_correction_approve", { request_id }),
      ["roster", "grades", "stats", "init", "name_corrections", "pin_resets"],
    ),
    rejectName: useAction(
      sid,
      (request_id: string) => call<{ ok: true }>("name_correction_reject", { request_id }),
      ["stats", "init", "name_corrections"],
    ),
  };
}

export type StudentActions = ReturnType<typeof useStudentActions>;
