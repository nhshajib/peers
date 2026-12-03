// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button } from "../Button";
import { ConfirmDialog } from "../ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../Dialog";
import { useState } from "react";

afterEach(cleanup);

describe("Dialog", () => {
  it("moves focus to the title, closes on Escape and returns focus to the trigger", async () => {
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Delete student</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Delete Mateo Diaz from Section 004?</DialogTitle>
          <DialogDescription>Their ratings and bookings are deleted too.</DialogDescription>
          <Button>Cancel</Button>
        </DialogContent>
      </Dialog>,
    );
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Delete student" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Delete Mateo Diaz from Section 004?" });
    expect(dialog).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByText("Delete Mateo Diaz from Section 004?"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("ConfirmDialog keeps the action busy until it settles, then closes", async () => {
    let resolve: () => void = () => {};
    const onConfirm = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title="Delete Mateo Diaz from Section 004?"
          description="This cannot be undone."
          confirmLabel="Delete student"
          pendingLabel="Deleting…"
          onConfirm={onConfirm}
        />
      );
    }
    render(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Delete student" }));
    expect(screen.getByRole("button", { name: "Deleting…" }).getAttribute("aria-busy")).toBe("true");
    resolve();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
