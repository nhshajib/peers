import { describe, expect, it } from "vitest";
import { feedbackSummary } from "../feedbackSummary";

const rows = (vals: number[]) =>
  ["Preparation", "Nonverbals", "Clarity", "Interest", "Dynamism"].map((label, i) => ({ key: label.toLowerCase(), label, avg: vals[i] }));

describe("feedback summary", () => {
  it("names the two highest strengths and the two lowest focus areas", () => {
    const s = feedbackSummary(rows([4.5, 3.2, 4.1, 3.8, 4.8]), 10);
    expect(s.strengths).toEqual(["Dynamism", "Preparation"]);
    expect(s.focus).toEqual(["Nonverbals", "Interest"]);
    expect(s.line).toBe("Classmates noticed your dynamism and preparation most.");
  });

  it("handles all-high and all-low speeches", () => {
    expect(feedbackSummary(rows([4, 4.2, 4.4, 4.1, 5]), 6).focus).toEqual([]);
    const low = feedbackSummary(rows([3, 2.5, 3.9, 3.1, 2]), 6);
    expect(low.strengths).toEqual([]);
    expect(low.focus).toEqual(["Dynamism", "Nonverbals"]);
  });

  it("says when there are only a few ratings", () => {
    expect(feedbackSummary(rows([4, 4, 4, 4, 4]), 1).line).toContain("Based on one rating");
  });
});
