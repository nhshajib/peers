// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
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
  instructor: {
    batchInit: vi.fn(async () => ({ sections: [], semesters: [], speech_types: [] })),
    studentsList: vi.fn(async () => ({ students: [] })),
    presentersList: vi.fn(async () => ({ rows: [] })),
    codesList: vi.fn(async () => ({ codes: [] })),
  },
}));

import { ApiError } from "@/lib/api/http";
import LiveClassPage from "../instructor/LiveClassPage";
import type { ClassPresenter, ClassState } from "@/lib/queries/instructor/live";

const P = (id: string, name: string, order: number, status: ClassPresenter["status"], ratings = 0): ClassPresenter => ({
  student_id: id,
  display_name: name,
  order,
  is_active: true,
  status,
  called_at: status === "upcoming" ? null : new Date().toISOString(),
  ratings,
});

function state(presenters: ClassPresenter[], extra: Partial<ClassState> = {}): ClassState {
  const now = presenters.find((p) => p.status === "current");
  const today = new Date().toISOString().slice(0, 10);
  return {
    ok: true,
    code_id: "c1",
    section_id: "s4",
    code: "ANDNME",
    valid_on: today,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    active: true,
    today: true,
    speech_type: { id: "inf", name: "Informative" },
    started_at: new Date().toISOString(),
    ended_at: null,
    running: true,
    checkin: { opened_at: new Date().toISOString(), closes_at: new Date(Date.now() + 3_600_000).toISOString(), open: true, checked_in: 12 },
    current: now ? { student_id: now.student_id, display_name: now.display_name, since: now.called_at } : null,
    presenters,
    server_now: new Date().toISOString(),
    ...extra,
  } as ClassState;
}

const RUNNING = state([
  P("aisha", "Aisha Bello", 1, "current", 3),
  P("theo", "Theo Laurent", 2, "upcoming"),
  P("lucia", "Lucia Romano", 3, "called"),
  P("omar", "Omar Haddad", 4, "upcoming"),
]);

const mount = () => renderPage(<LiveClassPage />, { path: "/instructor/live/:codeId", route: "/instructor/live/c1" });

beforeEach(() => {
  stubMatchMedia();
  api.call.mockReset();
});
afterEach(() => cleanup());

describe("live class", () => {
  it("shows who is presenting and calls the next presenter after the one on screen", async () => {
    api.call.mockImplementation(async (action: string) => (action === "class_state" ? RUNNING : RUNNING));
    mount();
    await screen.findByText("Aisha Bello");
    const next = screen.getAllByRole("button", { name: "Call Theo next" })[0];
    fireEvent.click(next);
    await waitFor(() => expect(api.call).toHaveBeenCalledWith("class_next", { code_id: "c1", after: "aisha" }));
  });

  it("explains a stale Next instead of moving twice", async () => {
    api.call.mockImplementation(async (action: string) => (action === "class_next" ? { ...RUNNING, stale: true } : RUNNING));
    mount();
    await screen.findByText("Aisha Bello");
    fireEvent.click(screen.getAllByRole("button", { name: "Call Theo next" })[0]);
    expect(await screen.findByText(/The list changed in another window/)).toBeTruthy();
  });

  it("offers Undo call only while nobody has rated the current presenter", async () => {
    api.call.mockResolvedValue(RUNNING);
    mount();
    await screen.findByText("Aisha Bello");
    expect(screen.queryByRole("button", { name: /Undo call/ })).toBeNull();
    cleanup();
    api.call.mockResolvedValue(state([P("aisha", "Aisha Bello", 1, "current"), P("theo", "Theo Laurent", 2, "upcoming")]));
    mount();
    await screen.findByText("Aisha Bello");
    expect(screen.getAllByRole("button", { name: /Undo call/ }).length).toBeGreaterThan(0);
  });

  it("moves a presenter past a called one in a single tap", async () => {
    api.call.mockResolvedValue(RUNNING);
    mount();
    await screen.findByText("Aisha Bello");
    fireEvent.click(screen.getByRole("button", { name: "Edit list" }));
    fireEvent.click(screen.getByRole("button", { name: "Move Omar Haddad up" }));
    // Lucia was called out of turn and sits between Theo and Omar; Omar swaps with Theo, the row the instructor sees.
    await waitFor(() =>
      expect(api.call).toHaveBeenCalledWith("code_presenters_reorder", { code_id: "c1", order: ["aisha", "omar", "lucia", "theo"] }),
    );
  });

  it("says why a presenter with ratings can't be removed", async () => {
    api.call.mockImplementation(async (action: string) => {
      if (action === "code_presenters_remove") throw new ApiError(409, "presenter_has_ratings", "");
      return RUNNING;
    });
    mount();
    await screen.findByText("Aisha Bello");
    fireEvent.click(screen.getByRole("button", { name: "Edit list" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Theo Laurent" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(await screen.findByText(/Classmates have already rated them/)).toBeTruthy();
  });

  it("before class, lists the presenters under the code with one Start class button", async () => {
    api.call.mockResolvedValue(
      state([P("aisha", "Aisha Bello", 1, "upcoming"), P("theo", "Theo Laurent", 2, "upcoming")], {
        started_at: null,
        running: false,
        current: null,
        checkin: { opened_at: null, closes_at: null, open: false, checked_in: 0 },
      }),
    );
    mount();
    expect(await screen.findByRole("heading", { name: /Presenters under this code/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start class" }));
    await waitFor(() => expect(api.call).toHaveBeenCalledWith("class_start", { code_id: "c1" }));
  });

  it("before class the list opens for editing, and Done closes it", async () => {
    api.call.mockResolvedValue(
      state([P("aisha", "Aisha Bello", 1, "upcoming"), P("theo", "Theo Laurent", 2, "upcoming")], {
        started_at: null,
        running: false,
        current: null,
        checkin: { opened_at: null, closes_at: null, open: false, checked_in: 0 },
      }),
    );
    mount();
    await screen.findByRole("heading", { name: /Presenters under this code/ });
    expect(screen.getByRole("button", { name: "Move Theo Laurent up" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("button", { name: "Move Theo Laurent up" })).toBeNull();
    expect(screen.getByRole("button", { name: "Edit list" })).toBeTruthy();
  });

  it("once everyone has been called, End class is the one primary action", async () => {
    api.call.mockResolvedValue(state([P("aisha", "Aisha Bello", 1, "called", 4), P("theo", "Theo Laurent", 2, "called", 3)]));
    mount();
    await screen.findByRole("heading", { name: "Everyone has presented" });
    const ends = screen.getAllByRole("button", { name: "End class" });
    expect(ends.length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /^Call .+ next$/ })).toBeNull();
  });
});
