import { describe, expect, it } from "vitest";
import { countMakeupUsage, makeupAvailability } from "../makeupCapacity";

describe("makeupCapacity", () => {
  it("shows remaining places per original type", () => {
    const used = countMakeupUsage([
      { missed_speech_types: ["Introductory Speech"] },
      { missed_speech_types: ["Introductory Speech"] },
      { missed_speech_types: ["Introductory Speech"] },
      { missed_speech_types: ["Informative Speech"] },
    ]);
    const a = makeupAvailability({ "Introductory Speech": 3, "Informative Speech": 4 }, used);
    expect(a.find((x) => x.speechType === "Introductory Speech")).toMatchObject({ remaining: 0, full: true });
    expect(a.find((x) => x.speechType === "Informative Speech")).toMatchObject({ remaining: 3, full: false });
  });
  it("hides types with no limit", () => {
    expect(makeupAvailability({ A: 0 }, {})).toEqual([]);
    expect(makeupAvailability(null, {})).toEqual([]);
  });
});
