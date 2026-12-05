import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { instructorApi } from "@/lib/api/instructor";
import { callEdge } from "@/lib/api/http";
import { supabase } from "@/integrations/supabase/client";
import { ik, useInstructorAuth } from "@/lib/queries/instructor";

export const CRITERIA_KEYS = ["preparation", "nonverbals", "clarity", "interest", "dynamism"] as const;
export type CriterionKey = (typeof CRITERIA_KEYS)[number];
export type Criterion = { key: CriterionKey; label: string; description?: string | null };

export type FeedbackStatus = "all" | "reported" | "flagged" | "hidden" | "unreleased" | "released";
export const STATUSES: ReadonlyArray<FeedbackStatus> = ["all", "reported", "flagged", "hidden", "unreleased", "released"];

export type FeedbackItem = {
  id: string;
  speech_type_id: string;
  speech_type: string;
  reviewer_id: string;
  reviewer_name: string;
  presenter_id: string;
  presenter_name: string;
  feedback_date: string;
  ratings: Record<CriterionKey, number>;
  comments: string | null;
  comments_original: string | null;
  comments_filtered: boolean;
  feedback_released: boolean;
  released_at: string | null;
  hidden: boolean;
  flagged: boolean;
  flag_reason: string | null;
  reported: boolean;
  report_reason: string | null;
  created_at: string;
};

export type FeedbackPage = { items: FeedbackItem[]; total: number; page: number; page_size: number };

export type FeedbackFilters = {
  status: FeedbackStatus;
  speech_type_id?: string;
  presenter_id?: string;
  page: number;
  page_size: number;
};

export type Aggregates = {
  criteria: Criterion[];
  count: number;
  averages: Partial<Record<CriterionKey, number | null>> | null;
  comments: string[];
};

export type InsightsResult =
  | {
      fallback: false;
      provider: string;
      model: string;
      tried?: unknown;
      insights: { summary: string; strengths: string[]; improvements: string[]; coaching_tips: string[]; five_minute_exercise: string };
    }
  | { fallback: true; reason: "no_feedback" | "no_keys" | "providers_failed"; tried?: unknown; aggregates: Aggregates };

export type Profile = { ai_keys: { provider: string; key_hint: string }[]; ai_provider_order: string[] };

function useUid() {
  return useInstructorAuth().session?.user.id ?? "none";
}

/** One page of responses. The previous page stays on screen while the next one loads. */
export function useFeedbackList(sid: string | undefined, f: FeedbackFilters) {
  const uid = useUid();
  const fields: Record<string, unknown> = { section_id: sid, status: f.status, page: f.page, page_size: f.page_size };
  if (f.speech_type_id) fields.speech_type_id = f.speech_type_id;
  if (f.presenter_id) fields.presenter_id = f.presenter_id;
  return useQuery({
    queryKey: ik.section(uid, sid ?? "", "feedback", fields),
    queryFn: ({ signal }) => instructorApi<FeedbackPage>("feedback_list", fields, signal),
    enabled: uid !== "none" && !!sid,
    placeholderData: keepPreviousData,
  });
}

export function useFeedbackConfig(sid: string | undefined, enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: ik.section(uid, sid ?? "", "feedback-config"),
    queryFn: ({ signal }) => instructorApi<{ criteria: Criterion[] }>("feedback_config_get", { section_id: sid }, signal),
    enabled: enabled && uid !== "none" && !!sid,
    staleTime: 5 * 60_000,
  });
}

/** get_profile: only `ai_keys` matters here (does the instructor have any AI key saved). */
export function useProfile(enabled = true) {
  const uid = useUid();
  return useQuery({
    queryKey: ["instructor", uid, "profile"],
    queryFn: ({ signal }) => instructorApi<Profile>("get_profile", {}, signal),
    enabled: enabled && uid !== "none",
    staleTime: 60_000,
  });
}

export function useFeedbackActions(sid: string | undefined) {
  const qc = useQueryClient();
  const uid = useUid();
  const section = sid ?? "";
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ik.section(uid, section, "feedback") }),
      qc.invalidateQueries({ queryKey: ik.section(uid, section, "stats") }),
      qc.invalidateQueries({ queryKey: ik.init(uid) }),
    ]);

  const moderate = useMutation({
    mutationFn: (v: { feedback_id: string; hidden?: boolean; comments?: string }) => instructorApi<{ ok: true }>("feedback_moderate", v),
    onSettled: refresh,
  });
  const flag = useMutation({
    mutationFn: (v: { feedback_id: string; flagged: boolean; reason?: string }) => instructorApi<{ ok: true }>("feedback_flag", v),
    onSettled: refresh,
  });
  const reassign = useMutation({
    mutationFn: (v: { feedback_id: string; new_presenter_id: string }) => instructorApi<{ ok: true }>("feedback_reassign", v),
    onSettled: refresh,
  });
  const clearReport = useMutation({
    mutationFn: (feedback_id: string) => instructorApi<{ ok: true }>("feedback_clear_report", { feedback_id }),
    onSettled: refresh,
  });
  const release = useMutation({
    mutationFn: (v: { presenter_id?: string; speech_type_id?: string; release: boolean }) =>
      instructorApi<{ updated: number }>("feedback_release", {
        scope: v.presenter_id ? "presenter" : "section",
        section_id: section,
        ...(v.presenter_id ? { presenter_id: v.presenter_id } : {}),
        ...(v.speech_type_id ? { speech_type_id: v.speech_type_id } : {}),
        release: v.release,
      }),
    onSettled: refresh,
  });
  const setConfig = useMutation({
    mutationFn: (criteria: Criterion[]) => instructorApi<{ ok: true }>("feedback_config_set", { section_id: section, criteria }),
    onSettled: () => qc.invalidateQueries({ queryKey: ik.section(uid, section, "feedback-config") }),
  });
  const insights = useMutation({
    // Up to three providers at 15 s each, so this call gets a longer timeout than the default.
    mutationFn: async (v: { presenter_id?: string; speech_type_id?: string }) => {
      const { data } = await supabase.auth.getSession();
      return callEdge<InsightsResult>(
        "ai-insights",
        "generate",
        {
          section_id: section,
          ...(v.presenter_id ? { presenter_id: v.presenter_id } : {}),
          ...(v.speech_type_id ? { speech_type_id: v.speech_type_id } : {}),
        },
        { accessToken: data.session?.access_token ?? null, timeoutMs: 60_000 },
      );
    },
  });

  return { moderate, flag, reassign, clearReport, release, setConfig, insights };
}

/* ---------- pure helpers (unit tested) ---------- */

/** Reads the URL filters, ignoring anything unknown. */
export function parseFilters(params: URLSearchParams, pageSize = 25): FeedbackFilters {
  const s = params.get("status") as FeedbackStatus | null;
  const page = Number.parseInt(params.get("page") ?? "1", 10);
  return {
    status: s && STATUSES.includes(s) ? s : "all",
    speech_type_id: params.get("speech") || undefined,
    presenter_id: params.get("presenter") || undefined,
    page: Number.isFinite(page) && page > 0 ? page : 1,
    page_size: pageSize,
  };
}

export const average = (r: Partial<Record<CriterionKey, number | null>>): number | null => {
  const v = CRITERIA_KEYS.map((k) => r[k]).filter((x): x is number => typeof x === "number");
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
};

/**
 * Written insights without an AI provider: strongest and weakest criteria from the
 * averages, and the most recent comments. Shown when no key is saved or every provider failed.
 */
export function fallbackInsights(a: Aggregates): { strongest: Criterion & { avg: number }; weakest: Criterion & { avg: number }; overall: number } | null {
  if (!a.count || !a.averages) return null;
  const scored = a.criteria
    .map((c) => ({ ...c, avg: Number(a.averages?.[c.key]) }))
    .filter((c) => Number.isFinite(c.avg));
  if (!scored.length) return null;
  const sorted = scored.slice().sort((x, y) => y.avg - x.avg);
  const overall = Math.round((scored.reduce((s, c) => s + c.avg, 0) / scored.length) * 10) / 10;
  return { strongest: sorted[0], weakest: sorted[sorted.length - 1], overall };
}
