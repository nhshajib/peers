import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/http";
import { draftsFor, groupLineups, lineupRequest, moveItem, sameOrder, type PresenterRow } from "@/lib/queries/instructor/schedule";
import { average, fallbackInsights, parseFilters, type Criterion } from "@/lib/queries/instructor/feedback";
import { knownCodes, problemText } from "@/pages/instructor/scheduleFeedbackErrors";
import { codeState, codeUntil, spell } from "@/pages/instructor/schedule/parts";

const row = (p: Partial<PresenterRow>): PresenterRow => ({
  id: "r",
  student_id: "s",
  display_name: "A B",
  speech_type_id: "inf",
  speech_type: "Informative",
  scheduled_date: "2026-12-08",
  presentation_order: 1,
  published_at: null,
  ...p,
});

describe("schedule and feedback error mapping", () => {
  it("covers every code the README and SQL list for these actions", () => {
    for (const c of [
      "student_inactive", "invalid_row_reference", "duplicate_schedule_row", "invalid_row", "invalid_rows",
      "speech_type_not_found", "invalid_date", "code_exists", "code_not_found", "feedback_not_found",
      "comments_too_long", "student_not_in_section", "cannot_rate_self", "already_submitted", "invalid_status",
      "invalid_scope", "presenter_required", "invalid_criteria", "no_key", "provider_unavailable",
      "invalid_input", "forbidden", "rate_limited", "timeout", "network_error",
    ]) {
      expect(knownCodes).toContain(c);
    }
  });

  it("turns a code into a plain sentence with a next step, never the raw code", () => {
    const t = problemText(new ApiError(409, "code_exists", "code_exists"));
    expect(t).toMatch(/already has a working code/);
    expect(t).not.toContain("code_exists");
    expect(problemText(new ApiError(422, "student_inactive", ""))).toMatch(/turn them back on in Students/);
  });

  it("falls back for unknown codes and non-API errors", () => {
    expect(problemText(new ApiError(500, "weird_thing", ""), "Nothing was saved.")).toBe("Nothing was saved.");
    expect(problemText(new Error("boom"))).toBe("That did not work. Try again.");
    expect(problemText(new ApiError(429, "ip_throttled", ""))).toMatch(/Wait a minute/);
  });
});

describe("running orders", () => {
  const rows = [
    row({ id: "1", student_id: "a", presentation_order: 2, published_at: "x" }),
    row({ id: "2", student_id: "b", presentation_order: 1, published_at: "x" }),
    row({ id: "3", student_id: "c", scheduled_date: "2026-12-03", published_at: "x" }),
    row({ id: "4", student_id: "d", scheduled_date: "2026-12-10", presentation_order: 1 }),
    row({ id: "5", student_id: "e", scheduled_date: "2026-12-10", speech_type_id: "per", speech_type: "Persuasive" }),
  ];

  it("groups rows into one lineup per day and speech, in running order", () => {
    const g = groupLineups(rows);
    expect(g.map((l) => l.key)).toEqual(["2026-12-03|inf", "2026-12-08|inf", "2026-12-10|inf", "2026-12-10|per"]);
    expect(g[1].rows.map((r) => r.student_id)).toEqual(["b", "a"]);
    expect(g[1].published).toBe(true);
    expect(g[2].published).toBe(false);
  });

  it("a lineup with one unpublished row counts as a draft", () => {
    const g = groupLineups([row({ id: "1", published_at: "x" }), row({ id: "2", student_id: "t", presentation_order: 2 })]);
    expect(g[0].published).toBe(false);
  });

  it("lists the drafts a publish of one speech reaches", () => {
    expect(draftsFor(groupLineups(rows), "inf").map((l) => l.date)).toEqual(["2026-12-10"]);
    expect(draftsFor(groupLineups(rows), "per")).toHaveLength(1);
  });

  it("moves an item and ignores moves out of range", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 1, 5)).toEqual(["a", "b"]);
    expect(sameOrder(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameOrder(["a", "b"], ["b", "a"])).toBe(false);
  });

  it("saves a lineup with orders 1..n, deletes an emptied one, and skips an empty new one", () => {
    const save = lineupRequest("sec", { speech_type_id: "inf", scheduled_date: "2026-12-08", order: ["b", "a"], existingIds: ["1", "2"] });
    expect(save?.action).toBe("presenters_save");
    expect(save?.fields.rows).toEqual([
      { student_id: "b", speech_type_id: "inf", scheduled_date: "2026-12-08", presentation_order: 1 },
      { student_id: "a", speech_type_id: "inf", scheduled_date: "2026-12-08", presentation_order: 2 },
    ]);
    expect(lineupRequest("sec", { speech_type_id: "inf", scheduled_date: "d", order: [], existingIds: ["1"] })).toEqual({
      action: "presenters_delete",
      fields: { section_id: "sec", ids: ["1"] },
    });
    expect(lineupRequest("sec", { speech_type_id: "inf", scheduled_date: "d", order: [], existingIds: [] })).toBeNull();
  });
});

describe("submit codes", () => {
  const now = Date.parse("2026-12-04T20:00:00Z");
  it("tells active, turned off and expired apart", () => {
    expect(codeState({ active: true, expires_at: "2026-12-05T05:00:00Z" }, now)).toBe("active");
    expect(codeState({ active: false, expires_at: "2026-12-05T05:00:00Z" }, now)).toBe("off");
    expect(codeState({ active: false, expires_at: "2026-12-04T05:00:00Z" }, now)).toBe("expired");
  });
  it("says when a code stops working", () => {
    expect(codeUntil({ valid_on: "2026-12-04", expires_at: "2026-12-05T05:00:00Z" }, "2026-12-04")).toBe("Works until midnight tonight");
    expect(codeUntil({ valid_on: "2026-12-08", expires_at: "2026-12-09T05:00:00Z" }, "2026-12-04")).toBe("Works on Tue, Dec 8 until midnight");
    expect(spell("HLQ6")).toBe("H L Q 6");
  });
});

describe("feedback filters and summaries", () => {
  it("reads filters from the URL and ignores unknown values", () => {
    expect(parseFilters(new URLSearchParams("status=reported&page=3&presenter=p1"))).toEqual({
      status: "reported",
      presenter_id: "p1",
      speech_type_id: undefined,
      page: 3,
      page_size: 25,
    });
    expect(parseFilters(new URLSearchParams("status=bogus&page=-2")).status).toBe("all");
    expect(parseFilters(new URLSearchParams("page=abc")).page).toBe(1);
  });

  it("averages ratings to one decimal", () => {
    expect(average({ preparation: 4, nonverbals: 5, clarity: 3, interest: 4, dynamism: 5 })).toBe(4.2);
    expect(average({})).toBeNull();
  });

  it("finds the strongest and weakest criteria without an AI provider", () => {
    const criteria: Criterion[] = [
      { key: "preparation", label: "Preparation" },
      { key: "nonverbals", label: "Nonverbals" },
      { key: "clarity", label: "Clarity" },
      { key: "interest", label: "Interest" },
      { key: "dynamism", label: "Dynamism" },
    ];
    const s = fallbackInsights({
      criteria,
      count: 4,
      averages: { preparation: 4.5, nonverbals: 3.25, clarity: 4, interest: 2.75, dynamism: 3.5 },
      comments: [],
    });
    expect(s?.strongest.label).toBe("Preparation");
    expect(s?.weakest.label).toBe("Interest");
    expect(s?.overall).toBe(3.6);
    expect(fallbackInsights({ criteria, count: 0, averages: null, comments: [] })).toBeNull();
  });
});
