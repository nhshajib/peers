import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { instructorApi } from "@/lib/api/instructor";
import { ik, useInstructorAuth } from "@/lib/queries/instructor";

/** current: presenting now; called: presented earlier (students can rate both); upcoming: not called yet (locked). */
export type ClassPresenterStatus = "current" | "called" | "upcoming";
export type ClassPresenter = {
  student_id: string;
  display_name: string;
  order: number;
  is_active: boolean;
  status: ClassPresenterStatus;
  called_at: string | null;
  /** Ratings this presenter has received today. */
  ratings: number;
};
/** One code's class: the presenters under it, who is presenting, the check-in window. */
export type ClassState = {
  ok: true;
  code_id: string;
  section_id: string;
  code: string;
  valid_on: string;
  expires_at: string;
  active: boolean;
  today: boolean;
  speech_type: { id: string; name: string };
  started_at: string | null;
  ended_at: string | null;
  running: boolean;
  checkin: { opened_at: string | null; closes_at: string | null; open: boolean; checked_in: number };
  current: { student_id: string; display_name: string; since: string | null } | null;
  presenters: ClassPresenter[];
  server_now: string;
  /** class_next: the presenter shown was no longer current (a second tab or a double tap); nothing moved. */
  stale?: boolean;
  /** class_next: everyone has been called. */
  done?: boolean;
};

export const classKey = (uid: string, codeId: string) => ["instructor", uid, "class", codeId] as const;

/** The Live class screen's state. Every 5 s while class runs and the tab is visible, otherwise every 30 s. */
export function useClassState(codeId: string | undefined) {
  const a = useInstructorAuth();
  const uid = a.session?.user.id ?? "none";
  return useQuery({
    queryKey: classKey(uid, codeId ?? ""),
    queryFn: () => instructorApi<ClassState>("class_state", { code_id: codeId }),
    enabled: !!a.session && !!codeId,
    refetchInterval: (q) => (q.state.data?.running ? 5_000 : 30_000),
    staleTime: 2_000,
  });
}

function useClassMutation<V>(codeId: string, sectionId: string | undefined, action: string, fields: (v: V) => Record<string, unknown>) {
  const qc = useQueryClient();
  const uid = useInstructorAuth().session?.user.id ?? "none";
  return useMutation({
    mutationFn: (v: V) => instructorApi<ClassState>(action, { code_id: codeId, ...fields(v) }),
    // A poll already in flight must not land after this answer and put the old presenter back.
    onMutate: () => qc.cancelQueries({ queryKey: classKey(uid, codeId) }),
    onSuccess: async (s) => {
      // A poll that started while this was saving read the old state; drop it before writing the answer.
      await qc.cancelQueries({ queryKey: classKey(uid, codeId) });
      qc.setQueryData(classKey(uid, codeId), s);
      const sid = s.section_id ?? sectionId;
      if (sid) for (const what of ["codes", "presenters", "checkins"]) void qc.invalidateQueries({ queryKey: ik.section(uid, sid, what) });
    },
  });
}

/**
 * Start or end class, call presenters, and edit the presenters under the code. Every answer is the fresh class
 * state, so it goes straight into the cache; the Schedule page's codes and lineups refresh behind it.
 */
export function useClassActions(codeId: string, sectionId?: string) {
  return {
    start: useClassMutation<void>(codeId, sectionId, "class_start", () => ({})),
    end: useClassMutation<void>(codeId, sectionId, "class_end", () => ({})),
    call: useClassMutation<string>(codeId, sectionId, "class_call", (student_id) => ({ student_id })),
    next: useClassMutation<string | null>(codeId, sectionId, "class_next", (after) => ({ after })),
    uncall: useClassMutation<string>(codeId, sectionId, "class_uncall", (student_id) => ({ student_id })),
    add: useClassMutation<string>(codeId, sectionId, "code_presenters_add", (student_id) => ({ student_id })),
    remove: useClassMutation<string>(codeId, sectionId, "code_presenters_remove", (student_id) => ({ student_id })),
    reorder: useClassMutation<string[]>(codeId, sectionId, "code_presenters_reorder", (order) => ({ order })),
  };
}

/** The queue split for the screen: who is on now, who is next, who is still to come, who presented. */
export function splitClass(s: Pick<ClassState, "presenters"> | undefined) {
  const list = [...(s?.presenters ?? [])].sort((a, b) => a.order - b.order);
  const upcoming = list.filter((p) => p.status === "upcoming" && p.is_active);
  return {
    current: list.find((p) => p.status === "current") ?? null,
    next: upcoming[0] ?? null,
    upcoming,
    presented: list.filter((p) => p.status === "called"),
    inactive: list.filter((p) => p.status === "upcoming" && !p.is_active),
    total: list.length,
  };
}
