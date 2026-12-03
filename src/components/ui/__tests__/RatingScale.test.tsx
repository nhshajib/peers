// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RatingScale } from "../RatingScale";

afterEach(cleanup);

function Criterion({ initial = null }: { initial?: number | null }) {
  const [v, setV] = useState<number | null>(initial);
  return <RatingScale name="prep" label="Preparation" description="Organized, rehearsed" value={v} onChange={setV} />;
}

describe("RatingScale", () => {
  it("is a fieldset with a legend and five labelled radios", () => {
    render(<Criterion />);
    const group = screen.getByRole("group", { name: /Preparation/ });
    expect(group.tagName).toBe("FIELDSET");
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual([
      "1, Needs work",
      "2, Developing",
      "3, Solid",
      "4, Strong",
      "5, Excellent",
    ]);
  });

  it("shows Needs a rating until a value is picked, then the value and its word", async () => {
    render(<Criterion />);
    expect(screen.getByText("Needs a rating")).not.toBeNull();
    await userEvent.setup().click(screen.getByRole("radio", { name: "4, Strong" }));
    expect(screen.queryByText("Needs a rating")).toBeNull();
    expect(screen.getByText("Strong")).not.toBeNull();
  });

  it("moves and selects with arrow keys, Home and End, wrapping at the ends", async () => {
    render(<Criterion />);
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "1, Needs work" }));
    await user.keyboard("{ArrowRight}");
    expect((screen.getByRole("radio", { name: "2, Developing" }) as HTMLInputElement).checked).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "2, Developing" }));
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect((screen.getByRole("radio", { name: "5, Excellent" }) as HTMLInputElement).checked).toBe(true);
    await user.keyboard("{Home}");
    expect((screen.getByRole("radio", { name: "1, Needs work" }) as HTMLInputElement).checked).toBe(true);
    await user.keyboard("{End}");
    expect((screen.getByRole("radio", { name: "5, Excellent" }) as HTMLInputElement).checked).toBe(true);
  });

  it("keeps a single tab stop on the checked key", () => {
    render(<Criterion initial={3} />);
    const tabbable = screen.getAllByRole("radio").filter((r) => r.tabIndex === 0);
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0].getAttribute("aria-label")).toBe("3, Solid");
  });
});
