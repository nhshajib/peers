// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderPage, stubMatchMedia } from "./harness";

const fake = vi.hoisted(() => ({
  session: { access_token: "t", user: { id: "u1", email: "dana@uni.edu" } },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: fake.session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  },
}));

const api = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/lib/api/instructor", () => ({
  instructorApi: (action: string, fields: unknown) => api.call(action, fields),
  instructor: { batchInit: vi.fn(async () => ({ sections: [], semesters: [], speech_types: [] })) },
}));

import { ApiError } from "@/lib/api/http";
import SettingsTab from "../instructor/sections/SettingsTab";
import type { Section } from "@/lib/api/instructor";

const SECTION: Section = {
  id: "s4",
  name: "Section 004",
  semester_id: "t1",
  student_count: 24,
  claimed_count: 18,
  sign_in_enabled: true,
  schedule_enabled: true,
  require_claim_code: false,
  student_view_fields: {},
};

const mount = () => renderPage(<SettingsTab section={SECTION} />, { path: "/instructor/sections/:id", route: "/instructor/sections/s4?tab=settings" });

beforeEach(() => {
  stubMatchMedia();
  api.call.mockReset();
});
afterEach(() => cleanup());

describe("section settings", () => {
  it("deletes a section only after its name is typed, then leaves for the list", async () => {
    api.call.mockResolvedValue({ ok: true });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Delete section" }));
    const dialog = await screen.findByRole("dialog");
    const confirm = () => screen.getAllByRole("button", { name: "Delete section" }).at(-1)!;
    expect(dialog.textContent).toContain("24 students lose access");
    expect((confirm() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Type Section 004 to confirm"), { target: { value: "Section 00" } });
    expect((confirm() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Type Section 004 to confirm"), { target: { value: "Section 004" } });
    expect((confirm() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(confirm());
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/instructor/sections"));
    expect(api.call).toHaveBeenCalledWith("section_delete", { section_id: "s4" });
    expect(await screen.findByText("Deleted Section 004.")).toBeTruthy();
  });

  it("keeps the dialog open with the reason when the delete is refused", async () => {
    api.call.mockRejectedValue(new ApiError(403, "forbidden", "forbidden"));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Delete section" }));
    fireEvent.change(await screen.findByLabelText("Type Section 004 to confirm"), { target: { value: "Section 004" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Delete section" }).at(-1)!);
    expect(await screen.findByText(/only change your own sections/)).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/instructor/sections/s4?tab=settings");
  });

  it("maps a duplicate name to the name field", async () => {
    api.call.mockRejectedValue(new ApiError(409, "section_exists", "section_exists"));
    mount();
    fireEvent.change(screen.getByLabelText("Section name"), { target: { value: "Section 005" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByText(/already have a section with this name/)).toBeTruthy();
    expect(screen.getByLabelText("Section name").getAttribute("aria-invalid")).toBe("true");
  });

  it("turns sign-in off at once and offers Undo", async () => {
    api.call.mockResolvedValue({ ok: true });
    mount();
    fireEvent.click(screen.getByRole("switch", { name: "Student sign-in" }));
    expect(await screen.findByText("Turned off student sign-in for Section 004.")).toBeTruthy();
    expect(api.call).toHaveBeenCalledWith("section_update", { section_id: "s4", sign_in_enabled: false });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.call).toHaveBeenLastCalledWith("section_update", { section_id: "s4", sign_in_enabled: true }));
  });
});
