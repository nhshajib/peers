import { useEffect } from "react";
import { useQuery, type FetchQueryOptions, type QueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { isApiError, onUnauthorized } from "@/lib/api/http";
import { studentApi, studentAuth, studentBooking } from "@/lib/api/student";
import { queryClient as defaultClient } from "@/lib/queryClient";
import { participationScore } from "@/lib/dayBasedGrade";
import {
  clearStudentSession,
  getStudentSession,
  getStudentToken,
  updateStudentProfile,
  useStudentSession,
} from "@/lib/session/studentSession";

/**
 * Query keys start with "student" and the student's id, so signing out (or a
 * different student signing in on a shared computer) can never show cached data
 * from someone else.
 */
export const sk = {
  all: ["student"] as const,
  scope: (sid: string) => ["student", sid] as const,
  session: (sid: string) => ["student", sid, "session"] as const,
  stats: (sid: string) => ["student", sid, "stats"] as const,
  feedback: (sid: string, type?: string) => ["student", sid, "feedback", type ?? "all"] as const,
  picker: (sid: string) => ["student", sid, "picker"] as const,
  slots: (sid: string, type: string) => ["student", sid, "slots", type] as const,
  bookings: (sid: string) => ["student", sid, "bookings"] as const,
  waitlists: (sid: string) => ["student", sid, "waitlists"] as const,
  notifications: (sid: string) => ["student", sid, "notifications"] as const,
  roster: (sid: string) => ["student", sid, "roster"] as const,
  /** Rating day, keyed by the submit code (one code per class day). */
  presenters: (sid: string, code: string) => ["student", sid, "presenters", code.toUpperCase()] as const,
  completed: (sid: string, code: string) => ["student", sid, "completed", code.toUpperCase()] as const,
  // public (no session)
  sections: ["public", "sections"] as const,
  rosterNames: (section: string) => ["public", "roster-names", section] as const,
  legal: (doc: string) => ["public", "legal", doc] as const,
};

const tok = (signal?: AbortSignal) => ({ studentToken: getStudentToken(), signal });

/** Query option factories: one definition used by hooks and by hover prefetch. */
export const studentQueries = {
  stats: (sid: string) => ({
    queryKey: sk.stats(sid),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentApi.careerStats(tok(signal)),
  }),
  feedback: (sid: string, type?: string) => ({
    queryKey: sk.feedback(sid, type),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentApi.myFeedback(tok(signal), type),
  }),
  picker: (sid: string) => ({
    queryKey: sk.picker(sid),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentBooking.picker(tok(signal)),
    staleTime: 10_000,
  }),
  slots: (sid: string, type: string) => ({
    queryKey: sk.slots(sid, type),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentBooking.slots(tok(signal), type),
    staleTime: 5_000,
  }),
  bookings: (sid: string) => ({
    queryKey: sk.bookings(sid),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentBooking.myBookings(tok(signal)),
  }),
  waitlists: (sid: string) => ({
    queryKey: sk.waitlists(sid),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentBooking.myWaitlists(tok(signal)),
  }),
  notifications: (sid: string) => ({
    queryKey: sk.notifications(sid),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentApi.notifications(tok(signal)),
  }),
  presenters: (sid: string, code: string) => ({
    queryKey: sk.presenters(sid, code),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentApi.todayPresenters(tok(signal), code),
    staleTime: 60_000,
  }),
  completed: (sid: string, code: string) => ({
    queryKey: sk.completed(sid, code),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentApi.listCompleted(tok(signal), code),
    staleTime: 30_000,
  }),
  roster: (sid: string) => ({
    queryKey: sk.roster(sid),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentApi.sectionRoster(tok(signal)),
    staleTime: 10 * 60_000,
  }),
  sections: () => ({
    queryKey: sk.sections,
    queryFn: ({ signal }: { signal: AbortSignal }) => studentAuth.listSections(signal),
    staleTime: 5 * 60_000,
  }),
  rosterNames: (section: string) => ({
    queryKey: sk.rosterNames(section),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentAuth.rosterNames(section, signal),
    staleTime: 60_000,
  }),
  legal: (doc: "privacy" | "terms" | "cookies") => ({
    queryKey: sk.legal(doc),
    queryFn: ({ signal }: { signal: AbortSignal }) => studentAuth.legal(doc, signal),
    staleTime: 10 * 60_000,
  }),
};

type StudentQueryName = "stats" | "feedback" | "picker" | "bookings" | "waitlists" | "notifications";

/** For TLink.prefetchData: warm the next screen's data on hover, focus or touch. */
export function prefetchStudent(name: StudentQueryName, qc: QueryClient = defaultClient) {
  const s = getStudentSession();
  if (!s) return;
  // the factories differ in result type; prefetch does not care about it
  const opts = studentQueries[name](s.student.id) as unknown as FetchQueryOptions;
  void qc.prefetchQuery({ ...opts, staleTime: 15_000 });
}

/** For Book links: warm the picker and, when the speech type is known, its dates too. */
export function prefetchBook(typeId?: string | null, qc: QueryClient = defaultClient) {
  prefetchStudent("picker", qc);
  const s = getStudentSession();
  if (!s) return;
  if (!typeId) {
    // One speech type open: the Book page goes straight to its dates, so warm them as well.
    const types = qc.getQueryData<{ types: { speech_type_id: string }[] }>(sk.picker(s.student.id))?.types;
    if (types?.length === 1) typeId = types[0].speech_type_id;
  }
  if (!typeId) return;
  void qc.prefetchQuery({ ...(studentQueries.slots(s.student.id, typeId) as unknown as FetchQueryOptions), staleTime: 15_000 });
}

/** Warm the rating day (presenters and who is already rated) for a remembered code. */
export function prefetchRatingDay(code: string | null | undefined, qc: QueryClient = defaultClient) {
  const s = getStudentSession();
  if (!s || !code) return;
  void qc.prefetchQuery({ ...(studentQueries.presenters(s.student.id, code) as unknown as FetchQueryOptions), staleTime: 15_000 });
  void qc.prefetchQuery({ ...(studentQueries.completed(s.student.id, code) as unknown as FetchQueryOptions), staleTime: 15_000 });
}

/**
 * The day count lives in two caches (career_stats and session_check). After a
 * submission the server returns the new count; write it to both, no refetch.
 */
export function setDaysSubmitted(sid: string, days: number, qc: QueryClient = defaultClient) {
  const patch = (old: Record<string, unknown> | undefined) =>
    old ? { ...old, days_submitted: days, participation_score: participationScore(days) } : old;
  qc.setQueryData(sk.stats(sid), patch);
  qc.setQueryData(sk.session(sid), patch);
}

/** Clears the session and every student-scoped cache entry. */
export function signOutStudentLocal(qc: QueryClient = defaultClient) {
  clearStudentSession();
  qc.removeQueries({ queryKey: sk.all });
}

let signedOutOnPurpose = false;

/** True after the student pressed Sign out, so the layout does not say "session ended". */
export function wasSignedOutOnPurpose() {
  return signedOutOnPurpose;
}
/** Called by the layout while a session exists. */
export function resetSignedOutOnPurpose() {
  signedOutOnPurpose = false;
}

/**
 * Sign out of this device: revoke the token on the server (best effort; the local
 * session is cleared at once either way) and drop every student cache entry.
 */
export function signOutStudent(qc: QueryClient = defaultClient) {
  const token = getStudentToken();
  signedOutOnPurpose = true;
  signOutStudentLocal(qc);
  if (token) void studentAuth.logout(token).catch(() => undefined);
}

const EXPIRY_TICK_MS = 60_000;
const SESSION_CHECK_MS = 5 * 60_000;

/**
 * Mounted once inside the student layout. Keeps the session honest:
 * 1-minute local expiry check, 5-minute server session_check (also refreshes
 * the day count and profile), and any 401 from a student function sends the
 * student back to the PIN step with a note of where they were.
 */
export function useStudentSessionKeeper() {
  const session = useStudentSession();
  const navigate = useNavigate();
  const location = useLocation();
  const sid = session?.student.id;

  useEffect(() => {
    const toSignIn = () =>
      navigate("/", { replace: true, state: { reason: "session_expired", from: location.pathname + location.search } });
    const off = onUnauthorized((err, fn) => {
      // A wrong current PIN on change_pin is a 401 too, but the session is still fine.
      if (err.code === "invalid_credentials") return;
      if (fn === "student-api" || fn === "student-booking") {
        signOutStudentLocal();
        toSignIn();
      }
    });
    const tick = window.setInterval(() => {
      if (!getStudentSession()) {
        defaultClient.removeQueries({ queryKey: sk.all });
        toSignIn();
      }
    }, EXPIRY_TICK_MS);
    return () => {
      off();
      window.clearInterval(tick);
    };
  }, [navigate, location.pathname, location.search]);

  const check = useQuery({
    queryKey: sk.session(sid ?? "none"),
    queryFn: ({ signal }) => studentApi.sessionCheck(tok(signal)),
    enabled: !!sid,
    refetchInterval: SESSION_CHECK_MS,
    refetchIntervalInBackground: false,
    staleTime: SESSION_CHECK_MS,
    retry: (n, e) => !isApiError(e) || (e.transient && n < 2),
  });

  useEffect(() => {
    if (!check.data || !sid) return;
    updateStudentProfile(check.data.student, check.data.expires_at);
    // the day count also lives in stats; keep them in step without another request
    defaultClient.setQueryData(sk.stats(sid), (old: Record<string, unknown> | undefined) =>
      old ? { ...old, days_submitted: check.data.days_submitted, participation_score: check.data.participation_score } : old,
    );
  }, [check.data, sid]);

  return session;
}

/** Read hooks for pages. Each returns the usual React Query result. */
export function useStudentStats() {
  const s = useStudentSession();
  return useQuery({ ...studentQueries.stats(s?.student.id ?? "none"), enabled: !!s });
}
export function useStudentFeedback(type?: string) {
  const s = useStudentSession();
  return useQuery({ ...studentQueries.feedback(s?.student.id ?? "none", type), enabled: !!s });
}
export function useBookingPicker() {
  const s = useStudentSession();
  return useQuery({ ...studentQueries.picker(s?.student.id ?? "none"), enabled: !!s });
}
export function useSlots(type: string | null) {
  const s = useStudentSession();
  return useQuery({ ...studentQueries.slots(s?.student.id ?? "none", type ?? ""), enabled: !!s && !!type });
}
export function useMyBookings() {
  const s = useStudentSession();
  return useQuery({ ...studentQueries.bookings(s?.student.id ?? "none"), enabled: !!s });
}
export function useMyWaitlists() {
  const s = useStudentSession();
  return useQuery({ ...studentQueries.waitlists(s?.student.id ?? "none"), enabled: !!s });
}
export function useNotifications() {
  const s = useStudentSession();
  return useQuery({ ...studentQueries.notifications(s?.student.id ?? "none"), enabled: !!s, refetchInterval: 60_000 });
}
export function usePresenters(code: string | null, live = false) {
  const s = useStudentSession();
  return useQuery({
    ...studentQueries.presenters(s?.student.id ?? "none", code ?? ""),
    enabled: !!s && !!code,
    // On the rating page the data is always due for a check: a phone coming back from the lock screen or another
    // app, or getting its connection back, fetches at once instead of waiting for the next poll.
    ...(live ? { staleTime: 0, refetchOnWindowFocus: "always" as const, refetchOnReconnect: "always" as const } : {}),
    // Follow who the instructor calls: every 5 s while class runs, every 30 s before it starts or after it ends
    // (so a resumed class is picked up). Only while this tab is visible.
    refetchInterval: live
      ? (q) => ((q.state.data?.class?.running ?? (q.state.data?.class?.started && !q.state.data.class.ended)) ? 5_000 : 30_000)
      : false,
  });
}
export function useCompleted(code: string | null) {
  const s = useStudentSession();
  return useQuery({ ...studentQueries.completed(s?.student.id ?? "none", code ?? ""), enabled: !!s && !!code });
}
export function useSectionRoster(enabled = true) {
  const s = useStudentSession();
  return useQuery({ ...studentQueries.roster(s?.student.id ?? "none"), enabled: !!s && enabled });
}
export function usePublicSections() {
  return useQuery(studentQueries.sections());
}
export function useRosterNames(section: string | null) {
  return useQuery({ ...studentQueries.rosterNames(section ?? ""), enabled: !!section });
}
