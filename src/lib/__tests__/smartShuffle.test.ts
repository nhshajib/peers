import { describe, expect, it } from "vitest";
import {
  STRATEGIES,
  compoundShuffle,
  evenSplit,
  historyPush,
  historyRedo,
  historyStart,
  historyUndo,
  seeded,
  shuffleWith,
  splitIntoDays,
} from "../smartShuffle";

const roster = Array.from({ length: 23 }, (_, i) => `s${i + 1}`);

describe("smart shuffle", () => {
  it.each(STRATEGIES)("%s keeps every student exactly once", (s) => {
    const out = shuffleWith(roster, s, seeded(7));
    expect(out).toHaveLength(roster.length);
    expect([...out].sort()).toEqual([...roster].sort());
  });

  it("is deterministic for a seed and changes the order", () => {
    const a = compoundShuffle(roster, seeded(42));
    const b = compoundShuffle(roster, seeded(42));
    expect(a.result).toEqual(b.result);
    expect(a.result).not.toEqual(roster);
    expect(a.used).toHaveLength(2);
    expect(a.used[0]).not.toBe(a.used[1]);
  });

  it("does not start with the strategy it is told to avoid", () => {
    for (let seed = 1; seed < 40; seed++) {
      expect(compoundShuffle(roster, seeded(seed), "riffle").used[0]).not.toBe("riffle");
    }
  });

  it("handles tiny lists", () => {
    for (const s of STRATEGIES) {
      expect(shuffleWith([], s, seeded(1))).toEqual([]);
      expect(shuffleWith(["a"], s, seeded(1))).toEqual(["a"]);
    }
  });
});

describe("splitting into days", () => {
  it("splits evenly with the extra students on the first days", () => {
    expect(evenSplit(10, 3)).toEqual([4, 3, 3]);
    expect(evenSplit(2, 4)).toEqual([1, 1, 0, 0]);
    expect(evenSplit(5, 0)).toEqual([]);
  });

  it("cuts by counts and reports who is left over", () => {
    expect(splitIntoDays(["a", "b", "c", "d", "e"], [2, 2])).toEqual({ days: [["a", "b"], ["c", "d"]], left: ["e"] });
    expect(splitIntoDays(["a", "b"], [3, 1])).toEqual({ days: [["a", "b"], []], left: [] });
  });
});

describe("history", () => {
  it("undoes, redoes and drops the redo branch on a new step", () => {
    let h = historyStart(1);
    h = historyPush(h, 2);
    h = historyPush(h, 3);
    h = historyUndo(h);
    expect(h.present).toBe(2);
    h = historyRedo(h);
    expect(h.present).toBe(3);
    h = historyUndo(historyUndo(h));
    expect(h.present).toBe(1);
    expect(historyUndo(h)).toBe(h);
    h = historyPush(h, 9);
    expect(h.future).toEqual([]);
  });

  it("keeps at most 20 steps back", () => {
    let h = historyStart(0);
    for (let i = 1; i <= 30; i++) h = historyPush(h, i);
    expect(h.past).toHaveLength(20);
    expect(h.past[0]).toBe(10);
  });
});
