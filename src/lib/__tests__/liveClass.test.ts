import { describe, expect, it } from "vitest";
import { splitClass, type ClassPresenter } from "@/lib/queries/instructor/live";

const p = (id: string, order: number, status: ClassPresenter["status"], is_active = true): ClassPresenter => ({
  student_id: id,
  display_name: id,
  order,
  is_active,
  status,
  called_at: status === "upcoming" ? null : `2026-12-09T15:0${order}:00Z`,
  ratings: 0,
});

describe("splitClass", () => {
  it("splits the lineup into now, next, still to come and presented, in speaking order", () => {
    const s = splitClass({ presenters: [p("c", 3, "upcoming"), p("a", 1, "called"), p("b", 2, "current"), p("d", 4, "upcoming")] });
    expect(s.current?.student_id).toBe("b");
    expect(s.next?.student_id).toBe("c");
    expect(s.upcoming.map((x) => x.student_id)).toEqual(["c", "d"]);
    expect(s.presented.map((x) => x.student_id)).toEqual(["a"]);
    expect(s.total).toBe(4);
  });
  it("never offers a deactivated student as next", () => {
    const s = splitClass({ presenters: [p("a", 1, "upcoming", false), p("b", 2, "upcoming")] });
    expect(s.next?.student_id).toBe("b");
    expect(s.inactive.map((x) => x.student_id)).toEqual(["a"]);
  });
  it("is empty before the state loads", () => {
    expect(splitClass(undefined)).toMatchObject({ current: null, next: null, total: 0 });
  });
});
