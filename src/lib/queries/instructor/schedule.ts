import { classKey } from "./live";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { instructorApi } from "@/lib/api/instructor";
import { ik, useInstructorAuth, useSectionData } from "@/lib/queries/instructor";

/** Rows of presenters_list (one student in one (speech type, date) lineup). */
export type PresenterRow = {
  id: string;
  student_id: string;
  display_name: string;
  speech_type_id: string;
  speech_type: string;
  scheduled_date: string;
  presentation_order: number;
  published_at: string | null;
};

/** Rows of codes_list. `active` is already false once `expires_at` has passed. */
export type CodeRow = {
  id: string;
  code: string;
  speech_type_id: string;
  speech_type: string;
  valid_on: string;
  expires_at: string;
  active: boolean;
  /** Class check-in window: only students who checked in while it was open can rate with this code. */
  checkin_opened_at?: string | null;
  checkin_closes_at?: string | null;
  checkin_open?: boolean;
  checked_in?: number;
  /** Live class: started and ended times, who is presenting, how many presenters are under the code and called. */
  class_started_at?: string | null;
  class_ended_at?: string | null;
  current_presenter?: string | null;
  current_presenter_id?: string | null;
  presenters?: number;
  called?: number;
};

export type CheckinFlag = "different_network" | "shared_phone" | "late";
export type CheckinStudent = {
  student_id: string;
  display_name: string;
  checked_in_at: string | null;
  source: "code" | "instructor" | null;
  rated: number;
  flags: CheckinFlag[];
  shared_with: string[] | null;
};
export type CheckinList = {
  window: { opened_at: string | null; closes_at: string | null; open: boolean };
  checked_in: number;
  students: CheckinStudent[];
  server_now: string;
};

export type RosterStudent = {
  id: string;
  first_name: string;
  last_name: string;
  display_name: string;
  is_active: boolean;
};

export type SaveLineup = {
  speech_type_id: string;
  scheduled_date: string;
  /** Student ids in running order. */
  order: string[];
  /** presenter_schedule ids already saved for this (type, date). */
  existingIds: string[];
};

/** The whole schedule area: the section's lineups, codes and roster, plus every write. */
export function useScheduleData(sid: string | undefined) {
  return {
    presenters: useSectionData<{ rows: PresenterRow[] }>("presenters", sid),
    codes: useSectionData<{ codes: CodeRow[] }>("codes", sid),
    students: useSectionData<{ students: RosterStudent[] }>("students", sid),
  };
}

export function useScheduleActions(sid: string | undefined) {
  const qc = useQueryClient();
  const uid = useInstructorAuth().session?.user.id ?? "none";
  const section = sid ?? "";
  const refresh = (...what: Array<"presenters" | "codes" | "init">) =>
    Promise.all(
      what.map((w) =>
        w === "init" ? qc.invalidateQueries({ queryKey: ik.init(uid) }) : qc.invalidateQueries({ queryKey: ik.section(uid, section, w) }),
      ),
    );

  const saveLineup = useMutation({
    mutationFn: async (l: SaveLineup) => {
      const req = lineupRequest(section, l);
      if (!req) return { saved: 0 };
      const r = await instructorApi<{ saved?: number }>(req.action, req.fields);
      return { saved: r.saved ?? 0 };
    },
    onSettled: () => refresh("presenters"),
  });

  /** The generator's save: every day of one speech in one presenters_save (each named day is replaced). */
  const saveDays = useMutation({
    mutationFn: async (v: { speech_type_id: string; days: Array<{ date: string; order: string[] }> }) => {
      const rows = v.days.flatMap((d) =>
        d.order.map((student_id, i) => ({
          student_id,
          speech_type_id: v.speech_type_id,
          scheduled_date: d.date,
          presentation_order: i + 1,
        })),
      );
      if (!rows.length) return { saved: 0 };
      const r = await instructorApi<{ saved?: number }>("presenters_save", { section_id: section, rows });
      return { saved: r.saved ?? rows.length };
    },
    onSettled: () => refresh("presenters"),
  });

  const deleteRows = useMutation({
    mutationFn: (ids: string[]) => instructorApi<{ deleted: number }>("presenters_delete", { section_id: section, ids }),
    onSettled: () => refresh("presenters"),
  });

  const publish = useMutation({
    mutationFn: (speech_type_id?: string) =>
      instructorApi<{ published: number; codes: { created: number } }>(
        "schedule_publish",
        speech_type_id ? { section_id: section, speech_type_id } : { section_id: section },
      ),
    onSettled: () => refresh("presenters", "codes", "init"),
  });

  const codesFromSchedule = useMutation({
    mutationFn: () => instructorApi<{ created: number }>("generate_submit_codes_from_schedule", { section_id: section }),
    onSettled: () => refresh("codes"),
  });

  const generateCode = useMutation({
    mutationFn: (v: { speech_type_id: string; valid_on: string }) =>
      instructorApi<{ ok: true; code_id: string; presenters: number }>("codes_generate", { section_id: section, ...v }),
    // making a code publishes that day's lineup
    onSettled: () => refresh("codes", "presenters"),
  });

  const regenerateCode = useMutation({
    mutationFn: (code_id: string) => instructorApi<{ ok: true; code: string }>("codes_regenerate", { code_id }),
    onSettled: () => refresh("codes"),
  });

  const deactivateCode = useMutation({
    mutationFn: (code_id: string) => instructorApi<{ ok: true }>("codes_deactivate", { code_id }),
    onSettled: () => refresh("codes"),
  });

  return { saveLineup, saveDays, deleteRows, publish, codesFromSchedule, generateCode, regenerateCode, deactivateCode };
}

/* ---------- pure helpers (unit tested) ---------- */

export type Lineup = {
  key: string;
  speech_type_id: string;
  speech_type: string;
  date: string;
  rows: PresenterRow[];
  published: boolean;
};

export const lineupKey = (date: string, typeId: string) => `${date}|${typeId}`;

/** Group presenters_list rows into one lineup per (date, speech type), rows in running order. */
export function groupLineups(rows: ReadonlyArray<PresenterRow>): Lineup[] {
  const map = new Map<string, Lineup>();
  for (const r of rows) {
    const key = lineupKey(r.scheduled_date, r.speech_type_id);
    let l = map.get(key);
    if (!l) {
      l = { key, speech_type_id: r.speech_type_id, speech_type: r.speech_type, date: r.scheduled_date, rows: [], published: true };
      map.set(key, l);
    }
    l.rows.push(r);
    if (!r.published_at) l.published = false;
  }
  for (const l of map.values()) l.rows.sort((a, b) => a.presentation_order - b.presentation_order);
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date) || a.speech_type.localeCompare(b.speech_type));
}

/**
 * The one call that stores a lineup. presenters_save replaces every (type, date) it
 * names, so a shorter list drops removed students; an emptied lineup names nothing, so
 * its saved rows are deleted instead. Null when there is nothing to do.
 */
export function lineupRequest(
  section_id: string,
  l: SaveLineup,
): { action: "presenters_save" | "presenters_delete"; fields: Record<string, unknown> } | null {
  if (l.order.length === 0) {
    return l.existingIds.length ? { action: "presenters_delete", fields: { section_id, ids: l.existingIds } } : null;
  }
  return {
    action: "presenters_save",
    fields: {
      section_id,
      rows: l.order.map((student_id, i) => ({
        student_id,
        speech_type_id: l.speech_type_id,
        scheduled_date: l.scheduled_date,
        presentation_order: i + 1,
      })),
    },
  };
}

/** Move one item from `from` to `to` (both indexes in the original list). */
export function moveItem<T>(list: ReadonlyArray<T>, from: number, to: number): T[] {
  const next = list.slice();
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Same students in the same order. */
export const sameOrder = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Draft lineups a publish of this speech type would reach (schedule_publish has no date filter). */
export function draftsFor(lineups: ReadonlyArray<Lineup>, typeId: string): Lineup[] {
  return lineups.filter((l) => l.speech_type_id === typeId && !l.published);
}

/** Who checked in with one code (refreshes every 15 s while the page is open). */
export function useCheckins(sid: string | undefined, codeId: string | undefined, enabled = true) {
  const a = useInstructorAuth();
  const uid = a.session?.user.id ?? "none";
  return useQuery({
    queryKey: ik.section(uid, sid ?? "", "checkins", codeId ?? ""),
    queryFn: () => instructorApi<CheckinList>("checkins_list", { code_id: codeId }),
    enabled: enabled && !!a.session && !!sid && !!codeId,
    refetchInterval: 15_000,
    staleTime: 5_000,
  });
}

/** Open or close check-in, mark a student present, remove a check-in. */
export function useCheckinActions(sid: string | undefined) {
  const qc = useQueryClient();
  const uid = useInstructorAuth().session?.user.id ?? "none";
  const section = sid ?? "";
  const refresh = (_d?: unknown, _e?: unknown, v?: string | { code_id: string }) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ik.section(uid, section, "codes") }),
      qc.invalidateQueries({ queryKey: ik.section(uid, section, "checkins") }),
      // the Live class screen and the projector read the class state: refresh it too
      ...(v ? [qc.invalidateQueries({ queryKey: classKey(uid, typeof v === "string" ? v : v.code_id) })] : []),
    ]);
  return {
    open: useMutation({
      // Start class: opens check-in and calls the first presenter (the one button for both)
      mutationFn: (v: { code_id: string; minutes?: number }) => instructorApi<{ ok: true }>("class_start", v),
      onSettled: refresh,
    }),
    close: useMutation({ mutationFn: (code_id: string) => instructorApi<{ ok: true }>("class_end", { code_id }), onSettled: refresh }),
    add: useMutation({
      mutationFn: (v: { code_id: string; student_id: string }) => instructorApi<{ ok: true }>("checkin_add", v),
      onSettled: refresh,
    }),
    remove: useMutation({
      mutationFn: (v: { code_id: string; student_id: string }) => instructorApi<{ ok: true; ratings_removed: number }>("checkin_remove", v),
      onSettled: () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ik.section(uid, section, "feedback") })]),
    }),
  };
}
