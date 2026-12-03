// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Field } from "../Field";
import { PinInput } from "../PinInput";

afterEach(cleanup);

const cells = () => Array.from(screen.getByTestId("pin-cells").children) as HTMLElement[];
const pin = () => screen.getByLabelText("4-digit PIN") as HTMLInputElement;

function SignIn({ onComplete }: { onComplete?: (v: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError("That PIN didn’t match. 4 tries left before your account locks for 24 hours.");
      }}
    >
      <Field label="4-digit PIN" error={error}>
        <PinInput mode="current" onChange={() => setError(null)} onComplete={onComplete} />
      </Field>
      <button type="submit">Sign in</button>
    </form>
  );
}

describe("PinInput", () => {
  it("fills one cell per typed digit and ignores letters", async () => {
    const onComplete = vi.fn();
    render(<SignIn onComplete={onComplete} />);
    const user = userEvent.setup();
    await user.click(pin());
    await user.keyboard("1a2");
    expect(pin().value).toBe("12");
    expect(cells().filter((c) => c.hasAttribute("data-filled"))).toHaveLength(2);
    await user.keyboard("34");
    expect(cells().every((c) => c.textContent === "•")).toBe(true);
    expect(onComplete).toHaveBeenCalledWith("1234");
  });

  it("shows the digits after Show is pressed", async () => {
    render(<SignIn />);
    const user = userEvent.setup();
    await user.type(pin(), "4821");
    const show = screen.getByRole("button", { name: "Show PIN" });
    await user.click(show);
    expect(screen.getByRole("button", { name: "Hide PIN" }).getAttribute("aria-pressed")).toBe("true");
    expect(pin().type).toBe("text");
    expect(cells().map((c) => c.textContent).join("")).toBe("4821");
  });

  it("accepts a pasted PIN, keeping only the digits", async () => {
    render(<SignIn />);
    const user = userEvent.setup();
    await user.click(pin());
    await user.paste("PIN: 12 34");
    expect(pin().value).toBe("1234");
    expect(cells().filter((c) => c.hasAttribute("data-filled"))).toHaveLength(4);
  });

  it("clears on a wrong PIN and keeps the error until the next keystroke", async () => {
    render(<SignIn />);
    const user = userEvent.setup();
    await user.type(pin(), "9999");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(pin().value).toBe("");
    expect(pin().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toMatch("4 tries left");
    expect(cells().some((c) => c.hasAttribute("data-filled"))).toBe(false);
    await user.type(pin(), "1");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pin().value).toBe("1");
  });

  it("sets autocomplete from the mode", () => {
    render(
      <>
        <PinInput mode="current" id="a" />
        <PinInput mode="new" id="b" />
      </>,
    );
    expect(document.getElementById("a")?.getAttribute("autocomplete")).toBe("current-password");
    expect(document.getElementById("b")?.getAttribute("autocomplete")).toBe("one-time-code");
  });
});
