import { describe, expect, it } from "vitest";
import { formatDate } from "../format";

describe("formatDate", () => {
  it("writes course dates one way, short and long, in US order", () => {
    expect(formatDate("2026-12-09")).toBe("Wed, Dec 9");
    expect(formatDate("2026-12-09", "long")).toBe("Wednesday, December 9, 2026");
  });

  it("formats instants in course time, whatever the device zone", () => {
    // 03:00 UTC on Dec 10 is still Dec 9 in New York.
    expect(formatDate("2026-12-10T03:00:00Z")).toBe("Wed, Dec 9");
    expect(formatDate(Date.parse("2026-12-10T03:00:00Z"), "long")).toBe("Wednesday, December 9, 2026");
  });
});
