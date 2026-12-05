// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/lib/api/http";
import { _resetStudentSessionForTests, getStudentSession } from "@/lib/session/studentSession";
import { getFeedbackSeen } from "@/lib/feedbackSeen";
import { clearToasts } from "@/components/ui/Toast";
import { isWeakPin } from "@/lib/weakPin";
import { formatDate, formatFullDate } from "@/lib/format";
import { renderPage, signInForTest, SID, stubMatchMedia } from "./harness";

const api = vi.hoisted(() => ({ myFeedback: vi.fn(), reportFeedback: vi.fn(), changePin: vi.fn() }));
const bk = vi.hoisted(() => ({ picker: vi.fn(), myBookings: vi.fn(), myWaitlists: vi.fn(), cancel: vi.fn() }));
const auth = vi.hoisted(() => ({ logout: vi.fn() }));
vi.mock("@/lib/api/student", () => ({ studentApi: api, studentBooking: bk, studentAuth: auth }));

import MyFeedbackPage from "../student/MyFeedbackPage";
import ManageBookingsPage from "../student/ManageBookingsPage";
import StudentProfilePage from "../student/StudentProfilePage";
import StudentSettingsPage from "../student/StudentSettingsPage";

const item = (id: string, type: string, name: string, comments: string | null, released = "2026-12-03T15:00:00Z") => ({
  id,
  speech_type_id: type,
  speech_type: name,
  ratings: { preparation: 5, nonverbals: 4, clarity: 4, interest: 3, dynamism: 4 },
  comments,
  released_at: released,
  reported: false,
});
const feedback = (over: Record<string, unknown> = {}) => ({
  locked: false,
  submission_count: 6,
  days_submitted: 6,
  participation_score: 6,
  items: [item("f1", "info", "Informative", "Clear structure."), item("f2", "info", "Informative", null), item("f3", "intro", "Introductory", "Nice story.", "2026-09-25T15:00:00Z")],
  ...over,
});
const booking = (over: Record<string, unknown> = {}) => ({
  booking_id: "b1",
  status: "active",
  speech_type_id: "pers",
  speech_type: "Persuasive",
  slot_id: "s1",
  slot_date: "2099-12-10",
  slot_number: 2,
  original_speech_type_id: null,
  missed_speech_types: [],
  booked_by: "student",
  created_at: "2026-12-01T00:00:00Z",
  cancelled_at: null,
  ...over,
});
const pickerType = (state = "open") => ({
  speech_type_id: "pers",
  name: "Persuasive",
  is_makeup: false,
  state,
  opens_at: null,
  closes_at: "2099-12-07T04:59:00Z",
  open_slots: 5,
  my_bookings: [],
  max_slots_per_student: 1,
  allow_multi_slot: false,
  hold_seconds: 120,
  sequential_day_lock: false,
  makeup_remaining: [],
});

beforeEach(() => {
  stubMatchMedia();
  sessionStorage.clear();
  localStorage.clear();
  _resetStudentSessionForTests();
  signInForTest();
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(bk).forEach((f) => f.mockReset());
  auth.logout.mockReset().mockResolvedValue({ ok: true });
  bk.picker.mockResolvedValue({ types: [pickerType()], server_now: new Date().toISOString() });
  bk.myWaitlists.mockResolvedValue({ waitlists: [] });
});
afterEach(() => {
  cleanup();
  clearToasts();
});

describe("my feedback", () => {
  it("explains the locked state with the way to unlock it", async () => {
    api.myFeedback.mockResolvedValue(feedback({ locked: true, items: [], submission_count: 0, days_submitted: 0 }));
    renderPage(<MyFeedbackPage />);
    expect(await screen.findByRole("heading", { name: /Your feedback is locked/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Rate today’s presenters" }).getAttribute("href")).toBe("/dashboard/submit-feedback");
  });

  it("groups by speech, shows averages, marks new and records the visit", async () => {
    api.myFeedback.mockResolvedValue(feedback());
    renderPage(<MyFeedbackPage />);
    expect(await screen.findByRole("heading", { level: 2, name: "Informative speech" })).toBeTruthy();
    expect(screen.getByText(/^6 of 10 days counted\./)).toBeTruthy();
    // The older speech is collapsed; the unreleased one says why it is empty.
    expect(screen.getByText("Introductory speech").closest("details")?.open).toBe(false);
    expect(screen.getByRole("heading", { name: "Persuasive speech" })).toBeTruthy();
    expect(screen.getAllByText("New").length).toBe(2);
    expect(screen.getByText("Ratings only, no comment.")).toBeTruthy();
    expect(getFeedbackSeen(SID).info).toBeTruthy();
    expect(getFeedbackSeen(SID).intro).toBeUndefined();
  });

  it("filters by speech from the segmented control and the URL", async () => {
    api.myFeedback.mockResolvedValue(feedback());
    renderPage(<MyFeedbackPage />, { route: "/?type=intro" });
    expect(await screen.findByRole("heading", { level: 2, name: "Introductory speech" })).toBeTruthy();
    expect(screen.queryByText("Informative speech")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(await screen.findByText("Informative speech")).toBeTruthy();
  });

  it("reports a response with an optional reason", async () => {
    api.myFeedback.mockResolvedValue(feedback());
    api.reportFeedback.mockResolvedValue({ ok: true });
    renderPage(<MyFeedbackPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Report response 1 on your Informative speech" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Rude" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Report response" }));
    await waitFor(() => expect(api.reportFeedback).toHaveBeenCalledWith(expect.anything(), "f1", "Rude"));
    expect(await screen.findByText("Reported")).toBeTruthy();
  });

  it("offers a retry when loading fails", async () => {
    api.myFeedback.mockRejectedValue(new ApiError(0, "network_error", ""));
    renderPage(<MyFeedbackPage />);
    expect(await screen.findByText(/Couldn’t load your feedback/)).toBeTruthy();
  });
});

describe("manage bookings", () => {
  it("shows each booked speech as the shared ticket with Change slot, and folds cancelled ones away", async () => {
    bk.myBookings.mockResolvedValue({ active: [booking()], cancelled: [booking({ booking_id: "b0", status: "cancelled", slot_date: "2099-12-03", cancelled_at: "2026-12-02T00:00:00Z" })] });
    renderPage(<ManageBookingsPage />);
    expect(await screen.findByRole("heading", { name: formatDate("2099-12-10") })).toBeTruthy();
    expect(formatFullDate("2026-12-10")).toBe("Thursday, December 10, 2026");
    expect(formatDate("2026-12-10")).toBe("Thu, Dec 10");
    // Change slot opens the seat map on Book, straight into choosing a new slot.
    expect(screen.getByRole("link", { name: "Change slot for your Persuasive speech" }).getAttribute("href")).toBe("/dashboard/book-slot?type=pers&move=b1");
    expect((screen.getByText(`Persuasive speech, ${formatDate("2099-12-03")}, slot 2`).closest("details") as HTMLDetailsElement).open).toBe(false);
    // No codes anywhere.
    expect(document.body.textContent).not.toMatch(/code/i);
  });

  it("asks before cancelling, then says what happened in a toast", async () => {
    bk.myBookings.mockResolvedValue({ active: [booking()], cancelled: [] });
    bk.cancel.mockResolvedValue({ ok: true });
    renderPage(<ManageBookingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel your Persuasive speech booking" }));
    expect(bk.cancel).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch(`Cancel your Persuasive speech on ${formatDate("2099-12-10")}, slot 2?`);
    expect(dialog.textContent).toMatch(/next student/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel booking" }));
    await waitFor(() => expect(bk.cancel).toHaveBeenCalledWith(expect.anything(), "b1"));
    expect(await screen.findByText(/^Cancelled your Persuasive speech on .*The slot goes to the next student\.$/)).toBeTruthy();
  });

  it("says what to do when the server refuses a cancel", async () => {
    bk.myBookings.mockResolvedValue({ active: [booking()], cancelled: [] });
    bk.cancel.mockRejectedValue(new ApiError(423, "booking_closed", ""));
    renderPage(<ManageBookingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel your Persuasive speech booking" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel booking" }));
    expect(await screen.findByText(/Ask your instructor to cancel or move it/)).toBeTruthy();
  });

  it("hides cancel and change once booking has closed", async () => {
    bk.picker.mockResolvedValue({ types: [pickerType("closed")], server_now: new Date().toISOString() });
    bk.myBookings.mockResolvedValue({ active: [booking()], cancelled: [] });
    renderPage(<ManageBookingsPage />);
    expect(await screen.findByText(/this date is final/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Cancel your/ })).toBeNull();
  });

  it("lists a speech still to book with Book a slot, and has no code lookup", async () => {
    bk.myBookings.mockResolvedValue({ active: [], cancelled: [] });
    renderPage(<ManageBookingsPage />);
    expect((await screen.findByRole("link", { name: "Book a slot for your Persuasive speech" })).getAttribute("href")).toBe("/dashboard/book-slot?type=pers");
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("profile and settings", () => {
  const typePin = (label: string | RegExp, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });

  it("rejects a weak new PIN before calling the server", async () => {
    renderPage(<StudentProfilePage />);
    typePin("Current PIN", "4827");
    typePin("New PIN", "1212");
    typePin("New PIN again", "1212");
    fireEvent.click(screen.getByRole("button", { name: "Change PIN" }));
    expect(await screen.findByText(/too easy to guess/)).toBeTruthy();
    expect(api.changePin).not.toHaveBeenCalled();
  });

  it("confirms a changed PIN in the success sheet, then returns focus to the section", async () => {
    api.changePin.mockResolvedValue({ ok: true });
    renderPage(<StudentProfilePage />);
    typePin("Current PIN", "4827");
    typePin("New PIN", "5831");
    typePin("New PIN again", "5831");
    fireEvent.click(screen.getByRole("button", { name: "Change PIN" }));
    const sheet = await screen.findByRole("dialog", { name: "PIN changed" });
    expect(sheet.textContent).toMatch(/this one stays signed in/);
    fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Change PIN" })));
  });

  it("states tries left for a wrong current PIN and keeps the session", async () => {
    api.changePin.mockRejectedValue(new ApiError(401, "invalid_credentials", "", { attempts_left: 3 }));
    renderPage(<StudentProfilePage />);
    typePin("Current PIN", "4820");
    typePin("New PIN", "3871");
    typePin("New PIN again", "3871");
    fireEvent.click(screen.getByRole("button", { name: "Change PIN" }));
    expect(await screen.findByText(/3 tries left/)).toBeTruthy();
    expect(getStudentSession()).not.toBeNull();
  });

  it("signs out of this device", async () => {
    renderPage(<StudentSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Sign out of this device" }));
    expect(getStudentSession()).toBeNull();
    expect(auth.logout).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/"));
  });

  it("knows the weak-PIN rule", () => {
    expect(["1111", "1234", "9876", "1212", "1122", "1999"].every(isWeakPin)).toBe(true);
    expect(isWeakPin("4827")).toBe(false);
  });
});
