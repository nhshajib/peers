// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderPage, stubMatchMedia } from "./harness";

const fake = vi.hoisted(() => {
  const state = { session: { access_token: "t", user: { id: "u1", email: "dana@uni.edu" } } as unknown };
  return {
    state,
    auth: {
      getSession: async () => ({ data: { session: state.session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signOut: vi.fn(async () => ({ error: null })),
      updateUser: vi.fn(),
    },
  };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: fake.auth } }));

const api = vi.hoisted(() => ({ instructorApi: vi.fn(), aiInsights: vi.fn(), superAdmin: vi.fn(), generate: vi.fn() }));
vi.mock("@/lib/api/instructor", () => ({
  instructorApi: api.instructorApi,
  aiInsights: api.aiInsights,
  superAdmin: api.superAdmin,
  instructorAuth: { generateBackupCodes: api.generate },
  instructor: { batchInit: vi.fn() },
}));

import { ApiError } from "@/lib/api/http";
import type { Profile } from "@/lib/queries/instructor/account";
import { accountProblem, backupCodesText, deleteConfirmMatches, newPasswordProblem, passwordChangeProblem } from "../instructor/account/errors";
import { AiKeys, hintDigits, moveProvider, providerOrder } from "../instructor/account/AiKeys";
import { DeleteAccount } from "../instructor/account/DeleteAccount";
import { Instructors, instructorState, inviteMessage } from "../instructor/account/Instructors";
import { parseMarkdown, safeHref } from "../instructor/account/Markdown";
import { vaultLabelProblem } from "../instructor/account/Vault";
import { BackupCodes } from "../instructor/account/BackupCodes";

const err = (status: number, code: string, message = code) => new ApiError(status, code, message);

beforeEach(() => {
  stubMatchMedia();
  Object.values(api).forEach((f) => f.mockReset());
  fake.auth.signOut.mockClear();
});
afterEach(() => cleanup());

describe("account error mapping", () => {
  it.each([
    ["invalid_time_zone", 422, "time_zone"],
    ["invalid_email", 422, "email"],
    ["already_active", 409, "email"],
    ["no_key", 404, "key"],
    ["invalid_credentials", 401, "password"],
    ["invalid_body", 422, "body"],
  ])("%s goes under its field", (code, status, field) => {
    expect(accountProblem(err(status, code)).field).toBe(field);
  });

  it.each([
    "last_super_admin",
    "auth_delete_failed",
    "provider_unavailable",
    "invite_email_failed",
    "invite_not_found",
    "mfa_required",
    "vault_entry_not_found",
    "vault_unreadable",
    "forbidden",
    "rate_limited",
    "busy",
    "timeout",
    "internal_error",
    "invalid_provider",
    "invalid_doc_type",
  ])("%s has its own plain sentence", (code) => {
    const m = accountProblem(err(400, code), "FALLBACK").message;
    expect(m).not.toBe("FALLBACK");
    expect(m).not.toContain("_");
  });

  it("explains last_super_admin with a next step", () => {
    expect(accountProblem(err(409, "last_super_admin")).message).toMatch(/only site administrator.*another instructor/);
  });

  it("reads the field out of a Zod invalid_input message", () => {
    expect(accountProblem(err(422, "invalid_input", "key: String must contain at least 8 character(s)")).field).toBe("key");
    expect(accountProblem(err(422, "invalid_input", "label: Invalid")).field).toBe("label");
    expect(accountProblem(err(422, "invalid_input", "email: Invalid email")).field).toBe("email");
  });

  it("says no connection for a network failure and falls back for unknown errors", () => {
    expect(accountProblem(err(0, "network")).message).toMatch(/No connection/);
    expect(accountProblem(new Error("x"), "Try later.").message).toBe("Try later.");
    expect(accountProblem(err(500, "weird_new_code"), "Try later.").message).toBe("Try later.");
  });

  it("checks the new password: 12 characters and the same twice", () => {
    expect(newPasswordProblem("", "")?.field).toBe("password");
    expect(newPasswordProblem("short pass", "short pass")?.message).toMatch(/You have 10/);
    expect(newPasswordProblem("a long enough one", "a long enough two")?.field).toBe("confirm");
    expect(newPasswordProblem("a long enough one", "a long enough one")).toBeNull();
    expect(passwordChangeProblem({ code: "same_password" })).toMatch(/current password/);
    expect(passwordChangeProblem(null)).toBeNull();
  });

  it("matches the typed email loosely and writes the codes file", () => {
    expect(deleteConfirmMatches("  Dana@Uni.edu ", "dana@uni.edu")).toBe(true);
    expect(deleteConfirmMatches("dana@uni", "dana@uni.edu")).toBe(false);
    expect(deleteConfirmMatches("x", null)).toBe(false);
    const t = backupCodesText(["AAAA", "BBBB"], "dana@uni.edu", new Date("2026-12-05T12:00:00Z"));
    expect(t).toContain("for dana@uni.edu");
    expect(t).toContain("Created 2026-12-05");
    expect(t.split("\n")).toEqual(expect.arrayContaining(["AAAA", "BBBB"]));
  });
});

describe("helpers", () => {
  it("keeps every provider in the order and moves within bounds", () => {
    expect(providerOrder(null)).toEqual(["gemini", "openrouter", "groq"]);
    expect(providerOrder(["groq"])).toEqual(["groq", "gemini", "openrouter"]);
    expect(moveProvider(["gemini", "openrouter", "groq"], "groq", -1)).toEqual(["gemini", "groq", "openrouter"]);
    expect(moveProvider(["gemini", "openrouter", "groq"], "gemini", -1)).toEqual(["gemini", "openrouter", "groq"]);
    expect(hintDigits("*abcd")).toBe("abcd");
  });

  it("parses the Markdown subset and refuses unsafe links", () => {
    const b = parseMarkdown("# Title\n\nOne\ntwo\n\n- a\n- b\n\n1. x\n2. y");
    expect(b).toEqual([
      { kind: "h", level: 1, text: "Title" },
      { kind: "p", text: "One two" },
      { kind: "ul", items: ["a", "b"] },
      { kind: "ol", items: ["x", "y"] },
    ]);
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("//evil.example")).toBeNull();
    expect(safeHref("https://ok.example")).toBe("https://ok.example");
    expect(safeHref("/privacy")).toBe("/privacy");
  });

  it("checks vault labels like the server", () => {
    expect(vaultLabelProblem("")).toMatch(/name/);
    expect(vaultLabelProblem("bad<label>")).toMatch(/only/);
    expect(vaultLabelProblem("Supabase service key: prod")).toBeNull();
  });

  it("names instructor states and invite results", () => {
    const base = { email: "a@b.co", is_super_admin: false, invited_at: "2026-12-01T00:00:00Z", accepted_user_id: null, accepted_at: null, section_count: 0 };
    expect(instructorState({ ...base, accepted: false, revoked_at: null })).toBe("invited");
    expect(instructorState({ ...base, accepted: true, revoked_at: null })).toBe("active");
    expect(instructorState({ ...base, accepted: true, revoked_at: "2026-12-02T00:00:00Z" })).toBe("removed");
    expect(inviteMessage("reactivated", "a@b.co")).toMatch(/Restored access.*new password/);
  });
});

describe("delete account", () => {
  it("needs the email typed back, and explains last_super_admin without leaving", async () => {
    api.instructorApi.mockRejectedValue(err(409, "last_super_admin"));
    renderPage(<DeleteAccount email="dana@uni.edu" sectionCount={2} isSuperAdmin />, { path: "/instructor/profile", route: "/instructor/profile" });
    fireEvent.click(screen.getByRole("button", { name: /Delete account/ }));
    await screen.findByLabelText(/to confirm/);
    const dialogButtons = screen.getAllByRole("button", { name: /Delete account/ });
    const submit = dialogButtons[dialogButtons.length - 1];
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: "DANA@uni.edu" } });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(submit);
    expect(await screen.findByText(/only site administrator/)).toBeTruthy();
    expect(api.instructorApi).toHaveBeenCalledWith("delete_account", { confirm: true });
    expect(screen.getByTestId("location").textContent).toBe("/instructor/profile");
    expect(fake.auth.signOut).not.toHaveBeenCalled();
    // the refusal disables the button: nothing to retry
    expect((submit as HTMLButtonElement).disabled).toBe(true);
  });

  it("goes to the account-deleted page and forgets the session after success", async () => {
    api.instructorApi.mockResolvedValue({ ok: true });
    renderPage(<DeleteAccount email="dana@uni.edu" sectionCount={1} isSuperAdmin={false} />, { path: "/instructor/profile", route: "/instructor/profile" });
    fireEvent.click(screen.getByRole("button", { name: /Delete account/ }));
    fireEvent.change(await screen.findByLabelText(/to confirm/), { target: { value: "dana@uni.edu" } });
    const buttons = screen.getAllByRole("button", { name: /Delete account/ });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/instructor/account-deleted"));
    await waitFor(() => expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: "local" }));
  });
});

const PROFILE: Profile = {
  user_id: "u1",
  display_name: "Dana Alvarez",
  time_zone: "America/New_York",
  ai_provider_order: ["groq", "gemini"],
  ai_models: { groq: "llama-3.3-70b" },
  email: "dana@uni.edu",
  is_super_admin: false,
  ai_keys: [{ provider: "groq", key_hint: "*wxyz" }],
};

describe("AI keys", () => {
  it("shows only the last four characters and never echoes a saved key", async () => {
    api.aiInsights.mockResolvedValue({ ok: true, provider: "gemini", key_hint: "*9876" });
    renderPage(<AiKeys profile={PROFILE} />);
    expect(screen.getByText("wxyz")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "first: Groq",
      "second: Google Gemini",
      "third: OpenRouter",
    ]);
    fireEvent.click(screen.getAllByRole("button", { name: "Add key" })[0]);
    const input = await screen.findByLabelText("API key");
    fireEvent.change(input, { target: { value: "AIzaSECRETKEY9876" } });
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));
    await waitFor(() => expect(api.aiInsights).toHaveBeenCalledWith("save_key", { provider: "gemini", key: "AIzaSECRETKEY9876" }));
    expect(await screen.findByText(/Saved your Google Gemini key, ending in 9876/)).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("AIzaSECRETKEY9876");
  });

  it("refuses a key with spaces before calling the server", async () => {
    renderPage(<AiKeys profile={PROFILE} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Add key" })[0]);
    fireEvent.change(await screen.findByLabelText("API key"), { target: { value: "abc def ghi" } });
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));
    expect(await screen.findByText(/Keys have no spaces/)).toBeTruthy();
    expect(api.aiInsights).not.toHaveBeenCalled();
  });
});

describe("backup codes", () => {
  it("asks first, then shows the ten codes once", async () => {
    api.generate.mockResolvedValue({ codes: Array.from({ length: 10 }, (_, i) => `CODE${i}XXXXX`) });
    renderPage(<BackupCodes email="dana@uni.edu" />);
    fireEvent.click(screen.getByRole("button", { name: /Create backup codes/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Create codes" }));
    const list = await screen.findByRole("list", { name: "Backup codes" });
    expect(list.querySelectorAll("li")).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "I saved them" }));
    await waitFor(() => expect(screen.queryByRole("list", { name: "Backup codes" })).toBeNull());
  });
});

describe("instructors (super admin, mocked: no email is sent)", () => {
  const rows = [
    { email: "dana@uni.edu", is_super_admin: true, invited_at: "2026-08-01T00:00:00Z", accepted: true, accepted_user_id: "u1", accepted_at: "2026-08-02T00:00:00Z", revoked_at: null, section_count: 4 },
    { email: "lee@uni.edu", is_super_admin: false, invited_at: "2026-09-01T00:00:00Z", accepted: true, accepted_user_id: "u2", accepted_at: "2026-09-02T00:00:00Z", revoked_at: "2026-11-02T00:00:00Z", section_count: 2 },
    { email: "new@uni.edu", is_super_admin: false, invited_at: "2026-12-01T00:00:00Z", accepted: false, accepted_user_id: null, accepted_at: null, revoked_at: null, section_count: 0 },
  ];

  it("restores a removed instructor through invite (unban and reset link) with their role", async () => {
    api.superAdmin.mockImplementation(async (action: string) =>
      action === "list_instructors" ? { instructors: rows } : { ok: true, email: "lee@uni.edu", status: "reactivated", invited: true },
    );
    renderPage(<Instructors me="dana@uni.edu" />);
    expect(await screen.findByText("lee@uni.edu")).toBeTruthy();
    // no remove button on your own row
    expect(screen.queryAllByRole("button", { name: /Remove access/ })).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Restore access" }));
    const dialogConfirm = await screen.findAllByRole("button", { name: "Restore access" });
    fireEvent.click(dialogConfirm[dialogConfirm.length - 1]);
    await waitFor(() => expect(api.superAdmin).toHaveBeenCalledWith("invite", { email: "lee@uni.edu", is_super_admin: false }));
    expect(await screen.findByText(/Restored access for lee@uni.edu/)).toBeTruthy();
  });

  it("filters by state and search", async () => {
    api.superAdmin.mockResolvedValue({ instructors: rows });
    renderPage(<Instructors me="dana@uni.edu" />);
    await screen.findByText("new@uni.edu");
    fireEvent.click(screen.getByRole("button", { name: /Invited/ }));
    expect(screen.queryByText("lee@uni.edu")).toBeNull();
    expect(screen.getByText("new@uni.edu")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search by email"), { target: { value: "zzz" } });
    expect(screen.getByText(/No instructors match/)).toBeTruthy();
  });

  it("validates the invite address before asking", async () => {
    api.superAdmin.mockResolvedValue({ instructors: rows });
    renderPage(<Instructors me="dana@uni.edu" />);
    fireEvent.change(screen.getByLabelText("Invite an instructor"), { target: { value: "not-an-email" } });
    fireEvent.click(screen.getByRole("button", { name: /Send invitation/ }));
    expect(await screen.findByText(/full email address/)).toBeTruthy();
    expect(api.superAdmin).not.toHaveBeenCalledWith("invite", expect.anything());
  });
});
