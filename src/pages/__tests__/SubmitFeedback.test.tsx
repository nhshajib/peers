// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { focusManager } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/http";
import { sk } from "@/lib/queries/student";
import { _resetSubmitCodesForTests, rememberSubmitCode } from "@/lib/session/submitCode";
import { _resetStudentSessionForTests } from "@/lib/session/studentSession";
import { clearToasts } from "@/components/ui/Toast";
import { courseDateOnly } from "@/lib/dateOnly";
import { SID, renderPage, signInForTest, stubMatchMedia } from "./harness";

const api = vi.hoisted(() => ({
  verifySubmitAccess: vi.fn(),
  checkinStatus: vi.fn((): Promise<Record<string, unknown>> => Promise.resolve({ checked_in: false })),
  todayPresenters: vi.fn(),
  listCompleted: vi.fn(),
  submitFeedback: vi.fn(),
  careerStats: vi.fn(),
  sectionRoster: vi.fn(),
}));
vi.mock("@/lib/api/student", () => ({ studentApi: api, studentAuth: {}, studentBooking: {} }));

import SubmitFeedback from "../SubmitFeedback";

const PRESENTERS = [
  { presenter_id: "priya", display_name: "Priya Natarajan", presentation_order: 1, status: "called", rated: false },
  { presenter_id: "daniel", display_name: "Daniel Reyes", presentation_order: 2, status: "current", rated: false },
];

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  stubMatchMedia();
  sessionStorage.clear();
  _resetStudentSessionForTests();
  _resetSubmitCodesForTests();
  signInForTest();
  rememberSubmitCode(SID, {
    code: "YHY7G7",
    speechTypeId: "inf",
    speechTypeName: "Informative",
    validOn: courseDateOnly(Date.now()),
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  });
  api.todayPresenters.mockResolvedValue({ ok: true, speech_type_id: "inf", presenters: PRESENTERS });
  api.listCompleted.mockResolvedValue({ ok: true, presenter_ids: [] });
  api.careerStats.mockResolvedValue({ days_submitted: 6, participation_score: 6, submission_count: 6, received_released: 0 });
  api.sectionRoster.mockResolvedValue({ students: [] });
});
afterEach(() => {
  cleanup();
  act(() => clearToasts());
  vi.clearAllMocks();
});

const RATING = ["Preparation", "Nonverbals", "Clarity", "Interest", "Dynamism"];
function rateAll(value = "4, Strong") {
  for (const c of RATING) fireEvent.click(within(screen.getByRole("group", { name: new RegExp(c) })).getByRole("radio", { name: value }));
}
const queueButton = (n: RegExp) => screen.getByRole("button", { name: n });

describe("rating", () => {
  it("submitting with gaps moves focus to the first unrated criterion and sends nothing", async () => {
    renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    fireEvent.click(within(screen.getByRole("group", { name: /Preparation/ })).getByRole("radio", { name: "3, Solid" }));
    expect(screen.getByText(/1 of 5 rated/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));
    expect(api.submitFeedback).not.toHaveBeenCalled();
    const focused = document.activeElement as HTMLInputElement;
    expect(focused.closest("fieldset")?.textContent).toMatch("Nonverbals");
  });

  it("is optimistic: marks the presenter rated and moves on before the server answers, then keeps it on success", async () => {
    const d = deferred<{ ok: true; feedback_id: string; days_submitted: number; server_now: string }>();
    api.submitFeedback.mockReturnValue(d.promise);
    const { qc } = renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    rateAll();
    fireEvent.change(screen.getByLabelText(/Comment for Priya/), { target: { value: "  Great opening story.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));

    // Synchronously after the click: next presenter, Priya rated.
    expect(screen.getByRole("heading", { name: "Daniel Reyes" })).toBeTruthy();
    expect(queueButton(/Priya Natarajan, rated/)).toBeTruthy();
    // Success pattern above the next presenter: past tense and the specifics.
    expect(screen.getByText("Rated Priya Natarajan.")).toBeTruthy();
    expect(api.submitFeedback).toHaveBeenCalledWith(expect.anything(), {
      code: "YHY7G7",
      presenter_id: "priya",
      ratings: { preparation: 4, nonverbals: 4, clarity: 4, interest: 4, dynamism: 4 },
      comments: "Great opening story.",
    });

    await act(async () => d.resolve({ ok: true, feedback_id: "f1", days_submitted: 7, server_now: new Date().toISOString() }));
    expect(queueButton(/Priya Natarajan, rated/)).toBeTruthy();
    // Day count written from the response, no refetch needed.
    await waitFor(() => expect((qc.getQueryData(sk.stats(SID)) as { days_submitted: number }).days_submitted).toBe(7));
  });

  it("rolls back on failure: un-marks the presenter, keeps the ratings, and offers Review in a toast", async () => {
    const d = deferred<never>();
    api.submitFeedback.mockReturnValue(d.promise);
    renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    rateAll("5, Excellent");
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));
    expect(queueButton(/Priya Natarajan, rated/)).toBeTruthy();

    await act(async () => d.reject(new ApiError(0, "network_error", "offline")));
    expect(screen.queryByRole("button", { name: /Priya Natarajan, rated/ })).toBeNull();
    expect(await screen.findByText(/Couldn’t submit your rating for Priya Natarajan/)).toBeTruthy();

    await userEvent.setup().click(screen.getByRole("button", { name: "Review" }));
    expect(await screen.findByRole("heading", { name: "Priya Natarajan" })).toBeTruthy();
    // The draft survived the rollback.
    expect(screen.getByText(/5 of 5 rated/)).toBeTruthy();
  });

  it("treats already_submitted as done and shows the all-done state", async () => {
    api.submitFeedback.mockRejectedValue(new ApiError(409, "already_submitted", ""));
    api.todayPresenters.mockResolvedValue({ ok: true, speech_type_id: "inf", presenters: [PRESENTERS[0]] });
    renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    rateAll();
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));
    const doneHeading = await screen.findByRole("heading", { name: "You rated everyone on today’s list" });
    // Focus goes to the all-done heading, not back to the top of the page.
    expect(document.activeElement).toBe(doneHeading);
    await act(async () => undefined);
    expect(screen.getByRole("heading", { name: "You rated everyone on today’s list" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to home" })).toBeTruthy();
    expect(screen.queryByText(/Couldn’t submit/)).toBeNull();
  });

  it("keeps the optimistic mark when a list_completed refetch lands while the rating is in flight", async () => {
    const d = deferred<{ ok: true; feedback_id: string; days_submitted: number; server_now: string }>();
    api.submitFeedback.mockReturnValue(d.promise);
    const { qc } = renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    rateAll();
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));
    expect(queueButton(/Priya Natarajan, rated/)).toBeTruthy();

    // A window-focus refetch answers before the server has stored the rating.
    api.listCompleted.mockResolvedValueOnce({ ok: true, presenter_ids: [] });
    await act(async () => {
      await qc.refetchQueries({ queryKey: sk.completed(SID, "YHY7G7") });
    });
    expect(api.listCompleted).toHaveBeenCalledTimes(2);
    expect(queueButton(/Priya Natarajan, rated/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Daniel Reyes" })).toBeTruthy();

    // A refetch still in flight when the server confirms is cancelled, and the cache keeps Priya.
    const late = deferred<{ ok: true; presenter_ids: string[] }>();
    api.listCompleted.mockReturnValueOnce(late.promise);
    void act(() => {
      void qc.refetchQueries({ queryKey: sk.completed(SID, "YHY7G7") });
    });
    await act(async () => d.resolve({ ok: true, feedback_id: "f1", days_submitted: 7, server_now: new Date().toISOString() }));
    await act(async () => late.resolve({ ok: true, presenter_ids: [] }));
    await waitFor(() =>
      expect((qc.getQueryData(sk.completed(SID, "YHY7G7")) as { presenter_ids: string[] }).presenter_ids).toEqual(["priya"]),
    );
    expect(queueButton(/Priya Natarajan, rated/)).toBeTruthy();
  });

  it("sends the student back to the code step when submit answers invalid_code", async () => {
    api.submitFeedback.mockRejectedValue(new ApiError(403, "invalid_code", ""));
    renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    rateAll();
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Your rating for Priya Natarajan was not saved because that code no longer works/);
    const input = screen.getByLabelText("Submit code");
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole("heading", { name: "Daniel Reyes" })).toBeNull();
    expect(screen.queryByText(/Couldn’t submit/)).toBeNull();
  });

  it("names every missing criterion in the submit bar once Submit is pressed", async () => {
    renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    for (const c of ["Preparation", "Nonverbals"])
      fireEvent.click(within(screen.getByRole("group", { name: new RegExp(c) })).getByRole("radio", { name: "3, Solid" }));
    expect(screen.getByText(/3 criteria still need a rating/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));
    // Once in the bar, once in the status line that screen readers hear.
    expect(screen.getAllByText("Clarity, Interest and Dynamism still need a rating.")).toHaveLength(2);
  });

  it("asks for the code when none is remembered and explains a wrong one", async () => {
    _resetSubmitCodesForTests();
    sessionStorage.clear();
    api.verifySubmitAccess.mockRejectedValue(new ApiError(403, "invalid_code", ""));
    const user = userEvent.setup();
    renderPage(<SubmitFeedback />);
    await user.type(await screen.findByLabelText("Submit code"), "nope12");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/That code didn’t work/)).toBeTruthy();
    expect(api.verifySubmitAccess).toHaveBeenCalledWith(expect.anything(), "NOPE12");
    // The typed code is selected, so typing replaces it.
    const input = screen.getByLabelText("Submit code") as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 6]);
  });

  it("explains a closed check-in", async () => {
    _resetSubmitCodesForTests();
    sessionStorage.clear();
    api.verifySubmitAccess.mockRejectedValue(new ApiError(410, "checkin_closed", ""));
    const user = userEvent.setup();
    renderPage(<SubmitFeedback />);
    await user.type(await screen.findByLabelText("Submit code"), "ABC234");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/Check-in for today’s class is closed/)).toBeTruthy();
  });

  it("skips the code step when the student is already checked in today", async () => {
    _resetSubmitCodesForTests();
    sessionStorage.clear();
    api.checkinStatus.mockResolvedValueOnce({
      ok: true,
      checked_in: true,
      code: "ABC234",
      speech_type_id: "t1",
      speech_type: { id: "t1", name: "Persuasive" },
      valid_on: courseDateOnly(),
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
      access_code_id: "c1",
    });
    api.todayPresenters.mockResolvedValue({ ok: true, speech_type_id: "t1", presenters: [] });
    api.listCompleted.mockResolvedValue({ ok: true, presenter_ids: [] });
    renderPage(<SubmitFeedback />);
    await waitFor(() => expect(api.todayPresenters).toHaveBeenCalledWith(expect.anything(), "ABC234"));
    expect(screen.queryByLabelText("Submit code")).toBeNull();
  });
});
describe("live class", () => {
  const P = (id: string, name: string, order: number, status: string) => ({
    presenter_id: id,
    display_name: name,
    presentation_order: order,
    status,
    rated: false,
  });
  const lineup = (now: string | null, statuses: string[]) => ({
    ok: true,
    speech_type_id: "inf",
    class: { started: true, ended: false, running: true },
    current_presenter_id: now,
    presenters: [
      P("priya", "Priya Natarajan", 1, statuses[0]),
      P("daniel", "Daniel Reyes", 2, statuses[1]),
      P("mei", "Mei Tanaka", 3, statuses[2]),
    ],
  });

  it("shows who is presenting and locks presenters not called yet", async () => {
    api.todayPresenters.mockResolvedValue(lineup("priya", ["current", "upcoming", "upcoming"]));
    renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    expect(screen.getByText("Now presenting").parentElement?.textContent).toMatch("Priya Natarajan");
    expect((queueButton(/Daniel Reyes, not presented yet/) as HTMLButtonElement).disabled).toBe(true);
    expect((queueButton(/Priya Natarajan, presenting now/) as HTMLButtonElement).disabled).toBe(false);
  });

  it("waits, without celebrating, when everyone called so far is rated", async () => {
    api.todayPresenters.mockResolvedValue({ ...lineup("priya", ["current", "upcoming", "upcoming"]) });
    api.listCompleted.mockResolvedValue({ ok: true, presenter_ids: ["priya"] });
    renderPage(<SubmitFeedback />);
    expect(await screen.findByText(/next presenter appears here when your instructor calls them/)).toBeTruthy();
    expect(screen.queryByText(/You rated everyone/)).toBeNull();
  });

  it("follows a new call when the form is empty, and never takes away a started form", async () => {
    api.todayPresenters.mockResolvedValue(lineup("priya", ["current", "upcoming", "upcoming"]));
    const { qc } = renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    // empty form: the page follows the instructor to Daniel
    api.todayPresenters.mockResolvedValue(lineup("daniel", ["called", "current", "upcoming"]));
    await act(() => qc.refetchQueries());
    await screen.findByRole("heading", { name: "Daniel Reyes" });
    // a started form for Daniel stays when Mei is called; a prompt offers Mei
    fireEvent.click(within(screen.getByRole("group", { name: /Preparation/ })).getByRole("radio", { name: "3, Solid" }));
    api.todayPresenters.mockResolvedValue(lineup("mei", ["called", "called", "current"]));
    await act(() => qc.refetchQueries());
    expect(await screen.findByRole("button", { name: "Rate Mei" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Daniel Reyes" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rate Mei" }));
    expect(await screen.findByRole("heading", { name: "Mei Tanaka" })).toBeTruthy();
  });

  it("keeps a form started on the presenter shown first when the instructor calls the next one", async () => {
    api.todayPresenters.mockResolvedValue(lineup("priya", ["current", "upcoming", "upcoming"]));
    const { qc } = renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    fireEvent.click(within(screen.getByRole("group", { name: /Preparation/ })).getByRole("radio", { name: "3, Solid" }));
    api.todayPresenters.mockResolvedValue(lineup("daniel", ["called", "current", "upcoming"]));
    await act(() => qc.refetchQueries());
    expect(await screen.findByRole("button", { name: "Rate Daniel" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Priya Natarajan" })).toBeTruthy();
    expect(screen.getByText(/1 of 5 rated/)).toBeTruthy();
  });

  it("after a rating, moves on to someone already called, never to a locked presenter", async () => {
    api.todayPresenters.mockResolvedValue(lineup("daniel", ["called", "current", "upcoming"]));
    api.submitFeedback.mockResolvedValue({ ok: true });
    renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Daniel Reyes" });
    rateAll();
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));
    expect(await screen.findByRole("heading", { name: "Priya Natarajan" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Mei Tanaka" })).toBeNull();
  });

  it("keeps the ratings and refreshes the list when the server says the presenter was not called", async () => {
    api.todayPresenters.mockResolvedValue(lineup("priya", ["current", "upcoming", "upcoming"]));
    api.submitFeedback.mockRejectedValue(new ApiError(423, "presenter_not_called", ""));
    renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    const calls = api.todayPresenters.mock.calls.length;
    rateAll();
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));
    await waitFor(() => expect(api.submitFeedback).toHaveBeenCalled());
    await waitFor(() => expect(document.body.textContent).toMatch(/Your instructor hasn’t called Priya yet/));
    await waitFor(() => expect(api.todayPresenters.mock.calls.length).toBeGreaterThan(calls));
    expect(queueButton(/Priya Natarajan/)).toBeTruthy();
    expect(screen.queryByText(/You rated everyone/)).toBeNull();
  });

  it("catches up at once when the phone comes back from the lock screen or another app", async () => {
    api.todayPresenters.mockResolvedValue(lineup("priya", ["current", "upcoming", "upcoming"]));
    renderPage(<SubmitFeedback />);
    await screen.findByRole("heading", { name: "Priya Natarajan" });
    api.todayPresenters.mockResolvedValue(lineup("daniel", ["called", "current", "upcoming"]));
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    // no poll interval has passed: the visibility change alone fetched the new presenter
    expect(await screen.findByRole("heading", { name: "Daniel Reyes" }, { timeout: 1500 })).toBeTruthy();
    focusManager.setFocused(undefined);
  });
});
