import { useEffect, useSyncExternalStore } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { instructor, type BatchInit } from "@/lib/api/instructor";
import { queryClient as defaultClient } from "@/lib/queryClient";

/* ---------- auth session (external store fed by supabase-js) ---------- */

type AuthState = { status: "loading" | "signed_in" | "signed_out"; session: Session | null };
let auth: AuthState = { status: "loading", session: null };
const authListeners = new Set<() => void>();
let started = false;

function setAuth(next: AuthState) {
  const prevUser = auth.session?.user.id;
  auth = next;
  // a different instructor (or none) must never see the previous one's cache
  if (prevUser && prevUser !== next.session?.user.id) defaultClient.removeQueries({ queryKey: ik.all });
  authListeners.forEach((l) => l());
}

function startAuth() {
  if (started) return;
  started = true;
  supabase.auth.getSession().then(({ data }) => setAuth({ status: data.session ? "signed_in" : "signed_out", session: data.session }));
  supabase.auth.onAuthStateChange((_event, session) => setAuth({ status: session ? "signed_in" : "signed_out", session }));
}

export function useInstructorAuth(): AuthState {
  startAuth();
  return useSyncExternalStore(
    (l) => {
      authListeners.add(l);
      return () => authListeners.delete(l);
    },
    () => auth,
    () => auth,
  );
}

/* ---------- selected section (persisted per browser) ---------- */

const SECTION_KEY = "pf-instructor-section";
let section: string | null = (() => {
  try {
    return localStorage.getItem(SECTION_KEY);
  } catch {
    return null;
  }
})();
const sectionListeners = new Set<() => void>();

export function setSelectedSection(id: string | null) {
  if (id === section) return;
  section = id;
  try {
    if (id) localStorage.setItem(SECTION_KEY, id);
    else localStorage.removeItem(SECTION_KEY);
  } catch {
    /* ignore */
  }
  sectionListeners.forEach((l) => l());
}

function useStoredSection() {
  return useSyncExternalStore(
    (l) => {
      sectionListeners.add(l);
      return () => sectionListeners.delete(l);
    },
    () => section,
    () => null,
  );
}

/* ---------- queries ---------- */

export const ik = {
  all: ["instructor"] as const,
  init: (uid: string) => ["instructor", uid, "init"] as const,
  section: (uid: string, sid: string, what: string, extra?: unknown) =>
    extra === undefined ? (["instructor", uid, "section", sid, what] as const) : (["instructor", uid, "section", sid, what, extra] as const),
};

export function initQuery(uid: string) {
  return {
    queryKey: ik.init(uid),
    queryFn: ({ signal }: { signal: AbortSignal }) => instructor.batchInit(signal),
    staleTime: 60_000,
  };
}

/** One request loads the instructor's world: profile, sections, types, pending counts. */
export function useInstructorInit() {
  const a = useInstructorAuth();
  const uid = a.session?.user.id;
  return useQuery({ ...initQuery(uid ?? "none"), enabled: !!uid });
}

/** Current section: the stored choice if it still exists, else the first section. */
export function useCurrentSection() {
  const init = useInstructorInit();
  const stored = useStoredSection();
  const sections = init.data?.sections ?? [];
  const current = sections.find((s) => s.id === stored) ?? sections[0] ?? null;

  useEffect(() => {
    if (init.data && current?.id !== stored) setSelectedSection(current?.id ?? null);
  }, [init.data, current?.id, stored]);

  return { section: current, sections, init };
}

type SectionQuery = "students" | "presenters" | "codes" | "stats" | "bookings";

const sectionFetchers: Record<SectionQuery, (sid: string, signal: AbortSignal) => Promise<unknown>> = {
  students: (sid, signal) => instructor.studentsList(sid, signal),
  presenters: (sid, signal) => instructor.presentersList(sid, signal),
  codes: (sid, signal) => instructor.codesList(sid, signal),
  stats: (sid, signal) => instructor.stats(sid, signal),
  bookings: (sid, signal) => instructor.bookingsList(sid, undefined, signal),
};

export function sectionQuery<T>(uid: string, sid: string, what: SectionQuery) {
  return {
    queryKey: ik.section(uid, sid, what),
    queryFn: ({ signal }: { signal: AbortSignal }) => sectionFetchers[what](sid, signal) as Promise<T>,
  };
}

export function useSectionData<T>(what: SectionQuery, sectionId: string | null | undefined) {
  const a = useInstructorAuth();
  const uid = a.session?.user.id ?? "none";
  return useQuery({ ...sectionQuery<T>(uid, sectionId ?? "", what), enabled: !!a.session && !!sectionId });
}

/** For TLink.prefetchData on instructor nav. */
export function prefetchSection(what: SectionQuery, qc: QueryClient = defaultClient) {
  const uid = auth.session?.user.id;
  const init = uid ? qc.getQueryData<BatchInit>(ik.init(uid)) : undefined;
  const sid = init?.sections.find((s) => s.id === section)?.id ?? init?.sections[0]?.id;
  if (!uid || !sid) return;
  void qc.prefetchQuery({ ...sectionQuery(uid, sid, what), staleTime: 15_000 });
}
