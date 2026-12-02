import { describe, expect, it } from "vitest";
import { countDaysSubmitted, gradeFromSubmissions, participationScore } from "../dayBasedGrade";

describe("dayBasedGrade", () => {
  it("caps at 10 points", () => {
    expect(participationScore(11)).toBe(10);
    expect(participationScore(10)).toBe(10);
    expect(participationScore(9)).toBe(9);
    expect(participationScore(8)).toBe(8);
    expect(participationScore(0)).toBe(0);
  });
  it("counts distinct New York days, not feedbacks", () => {
    const subs = [
      "2026-09-09T13:00:00Z",
      "2026-09-09T15:00:00Z",
      "2026-09-10T02:00:00Z", // still Sept 9 in NY
      "2026-09-10T14:00:00Z",
    ];
    expect(countDaysSubmitted(subs)).toBe(2);
  });
  it("reports progress", () => {
    const g = gradeFromSubmissions(["2026-09-09T13:00:00Z"]);
    expect(g).toMatchObject({ daysSubmitted: 1, score: 1, outOf: 10, daysRemaining: 9, complete: false });
  });
});
