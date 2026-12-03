// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button } from "../Button";

afterEach(cleanup);

describe("Button", () => {
  it("runs onClick when idle", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Submit rating</Button>);
    await userEvent.setup().click(screen.getByRole("button", { name: "Submit rating" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("while loading: says label plus ellipsis, is busy, keeps focus and blocks clicks and submits", async () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" loading onClick={onClick}>
          Submit rating
        </Button>
      </form>,
    );
    const btn = screen.getByRole("button", { name: "Submit rating…" });
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect(btn.getAttribute("aria-disabled")).toBe("true");
    expect((btn as HTMLButtonElement).disabled).toBe(false);
    await userEvent.setup().click(btn);
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps both labels in the same cell so the width does not change", () => {
    render(
      <Button loading loadingLabel="Submitting…">
        Submit rating
      </Button>,
    );
    const btn = screen.getByRole("button", { name: "Submitting…" });
    // Idle label is still rendered (hidden), reserving its width.
    expect(btn.textContent).toMatch("Submit rating");
    expect(btn.textContent).toMatch("Submitting…");
  });
});
