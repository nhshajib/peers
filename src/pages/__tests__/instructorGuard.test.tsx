// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderPage, stubMatchMedia } from "./harness";

/* A fake supabase-js auth: a stored session, listeners, signOut. */
const fake = vi.hoisted(() => {
  type L = (event: string, s: unknown) => void;
  const state = { session: null as null | { access_token: string; user: { id: string; email: string } }, listeners: new Set<L>() };
  const emit = (event: string) => state.listeners.forEach((l) => l(event, state.session));
  const auth = {
    getSession: async () => ({ data: { session: state.session }, error: null }),
    mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }) },
    onAuthStateChange: (l: L) => {
      state.listeners.add(l);
      return { data: { subscription: { unsubscribe: () => state.listeners.delete(l) } } };
    },
    signOut: vi.fn(async () => {
      state.session = null;
      emit("SIGNED_OUT");
      return { error: null };
    }),
  };
  return { state, auth, emit };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: fake.auth } }));

const api = vi.hoisted(() => ({ batchInit: vi.fn(), stats: vi.fn(), codesList: vi.fn(), presentersList: vi.fn() }));
vi.mock("@/lib/api/instructor", () => ({
  instructor: {
    batchInit: api.batchInit,
    stats: api.stats,
    codesList: api.codesList,
    presentersList: api.presentersList,
    studentsList: vi.fn(),
    bookingsList: vi.fn(),
  },
  instructorAuth: { logout: () => fake.auth.signOut() },
}));

import { ApiError } from "@/lib/api/http";
import InstructorLayout from "../instructor/InstructorLayout";

const INIT = {
  profile: { user_id: "u1", display_name: "Dana Alvarez", time_zone: null, email: "dana@uni.edu" },
  is_super_admin: false,
  semesters: [{ id: "t1", name: "Fall 2026", starts_on: "2026-08-24", ends_on: "2026-12-11", is_current: true }],
  sections: [{ id: "s4", name: "Section 004", semester_id: "t1", student_count: 24, claimed_count: 18 }],
  speech_types: [],
  pending: { pin_resets: 2, name_corrections: 1, reported_feedback: 3 },
  server_now: "2026-12-04T15:00:00Z",
  course_today: "2026-12-04",
};

async function mount(route = "/instructor/dashboard") {
  // The auth store is module state fed by supabase events: tell it about this test's session.
  fake.emit(fake.state.session ? "SIGNED_IN" : "SIGNED_OUT");
  return renderPage(<InstructorLayout />, { path: route, route });
}

beforeEach(() => {
  stubMatchMedia();
  localStorage.clear();
  fake.state.session = null;
  fake.auth.signOut.mockClear();
  Object.values(api).forEach((f) => f.mockReset());
});
afterEach(() => cleanup());

describe("instructor session guard", () => {
  it("sends a visitor without a session to /instructor", async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/instructor"));
    expect(api.batchInit).not.toHaveBeenCalled();
  });

  it("loads batch_init and shows the real section, counts and name in the sidebar", async () => {
    fake.state.session = { access_token: "t", user: { id: "u1", email: "dana@uni.edu" } };
    api.batchInit.mockResolvedValue(INIT);
    await mount();
    expect(await screen.findAllByText("Section 004")).not.toHaveLength(0);
    expect(screen.getAllByText("3 requests").length).toBeGreaterThan(0);
    expect(screen.getAllByText("3 reported").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Dana Alvarez").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Fall 2026").length).toBeGreaterThan(0);
    expect(screen.getByTestId("location").textContent).toBe("/instructor/dashboard");
  });

  it("on a 401 from batch_init, signs out and returns to sign-in", async () => {
    fake.state.session = { access_token: "stale", user: { id: "u1", email: "dana@uni.edu" } };
    api.batchInit.mockRejectedValue(new ApiError(401, "unauthorized", "JWT expired"));
    await mount("/instructor/students");
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/instructor"));
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("keeps the session when a password check answers 401 invalid_credentials (vault reveal)", async () => {
    fake.state.session = { access_token: "t", user: { id: "u1", email: "dana@uni.edu" } };
    api.batchInit.mockResolvedValue(INIT);
    await mount();
    await screen.findAllByText("Section 004");
    const body = { ok: false, error: { code: "invalid_credentials", message: "Password is not correct" } };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 401, headers: { "content-type": "application/json" } })));
    const { callEdge } = await import("@/lib/api/http");
    await expect(callEdge("super-admin", "vault.reveal", { label: "x", password: "wrong" })).rejects.toMatchObject({ code: "invalid_credentials" });
    vi.unstubAllGlobals();
    expect(fake.auth.signOut).not.toHaveBeenCalled();
    expect(screen.getByTestId("location").textContent).toBe("/instructor/dashboard");
  });

  it("shows a retry, not a redirect, when batch_init fails for another reason", async () => {
    fake.state.session = { access_token: "t", user: { id: "u1", email: "dana@uni.edu" } };
    api.batchInit.mockRejectedValue(new ApiError(0, "network_error", "offline"));
    await mount();
    expect(await screen.findByText(/Couldn’t load your sections/)).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/instructor/dashboard");
  });

  it("Sign out ends the session and goes to /instructor", async () => {
    fake.state.session = { access_token: "t", user: { id: "u1", email: "dana@uni.edu" } };
    api.batchInit.mockResolvedValue(INIT);
    await mount();
    await screen.findAllByText("Dana Alvarez");
    fireEvent.click(screen.getAllByRole("button", { name: "Sign out" })[0]);
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/instructor"));
    expect(fake.auth.signOut).toHaveBeenCalled();
  });
});
