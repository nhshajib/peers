// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api/http";
import { _resetStudentSessionForTests, getStudentSession } from "@/lib/session/studentSession";
import { renderPage, stubMatchMedia } from "./harness";

const auth = vi.hoisted(() => ({
  listSections: vi.fn(),
  rosterNames: vi.fn(),
  validateName: vi.fn(),
  claim: vi.fn(),
  login: vi.fn(),
  requestPinReset: vi.fn(),
  submitNameCorrection: vi.fn(),
}));
vi.mock("@/lib/api/student", () => ({ studentAuth: auth, studentApi: {}, studentBooking: {} }));

import { SignInCard as SignIn } from "../home/SignInCard";
import { signInError } from "../home/signInErrors";

const SECTION = { id: "sec-4", name: "Section 004" };
const MAYA = { id: "maya", display_name: "Maya Okafor", is_claimed: true };
const SAM = { id: "sam", display_name: "Samuel Adeyemi", is_claimed: false };
const ok = {
  token: "b".repeat(64),
  expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  server_now: new Date().toISOString(),
  student: { id: "maya", first_name: "Maya", last_name: "Okafor", display_name: "Maya Okafor", section_id: "sec-4", section_name: "Section 004" },
};

function startAtPin(student: typeof MAYA) {
  localStorage.setItem("pf-last-student", JSON.stringify({ section: SECTION, student }));
}

beforeEach(() => {
  stubMatchMedia();
  localStorage.clear();
  sessionStorage.clear();
  _resetStudentSessionForTests();
  auth.listSections.mockResolvedValue({ sections: [SECTION] });
  auth.rosterNames.mockResolvedValue({ students: [MAYA, SAM] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const pin = () => screen.getByLabelText("4-digit PIN") as HTMLInputElement;

describe("sign-in wizard", () => {
  it("stays pending through the success tick, so Enter or a second click cannot sign in twice", async () => {
    startAtPin(MAYA);
    auth.login.mockResolvedValue(ok);
    const user = userEvent.setup();
    renderPage(<SignIn />, { path: "/", route: "/" });
    expect(await screen.findByRole("heading", { name: "Enter your PIN" })).toBeTruthy();
    // The step is named for screen readers, not only numbered.
    expect(screen.getByText(/Step 3 of 3/).textContent).toBe("Step 3 of 3, PIN");
    await user.type(pin(), "4827");
    await waitFor(() => expect(auth.login).toHaveBeenCalledTimes(1));
    // During the ~520 ms success tick: the button is busy and Enter does nothing.
    const button = screen.getByRole("button", { name: /Sign in|Signing in/ });
    expect(button.getAttribute("aria-busy")).toBe("true");
    await user.click(button);
    button.closest("form")?.requestSubmit();
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/dashboard"));
    expect(auth.login).toHaveBeenCalledTimes(1);
  });

  it("walks section, name and PIN, then stores the session and goes to the dashboard", async () => {
    auth.login.mockResolvedValue(ok);
    const user = userEvent.setup();
    renderPage(<SignIn />, { path: "/", route: "/" });
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Find your name" })).toBeTruthy();
    const nameField = screen.getByLabelText("Your name") as HTMLInputElement;
    // A plain text field (no native blue search clear button), with our own clear.
    expect(nameField.type).toBe("text");
    await user.type(nameField, "zz");
    await user.click(screen.getByRole("button", { name: "Clear name" }));
    expect(nameField.value).toBe("");
    expect(document.activeElement).toBe(nameField);
    expect(screen.getByRole("button", { name: "Tell your instructor" })).toBeTruthy();
    // One entry point for name fixes: the inline link under the field.
    expect(screen.queryByRole("button", { name: "Request a name fix" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /instructor/i })).toHaveLength(1);
    await user.type(nameField, "may");
    await user.click(await screen.findByRole("button", { name: "Maya Okafor" }));
    expect(await screen.findByRole("heading", { name: "Enter your PIN" })).toBeTruthy();
    await user.type(pin(), "4827");
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/dashboard"));
    expect(auth.login).toHaveBeenCalledWith("maya", "4827");
    expect(getStudentSession()?.student.display_name).toBe("Maya Okafor");
  });

  it("opens the name-fix request from the name step (its code loads on demand) and confirms it was sent", async () => {
    auth.submitNameCorrection.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderPage(<SignIn />, { path: "/", route: "/" });
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    await user.type(await screen.findByLabelText("Your name"), "Mia Okafo");
    await user.click(screen.getByRole("button", { name: "Tell your instructor" }));
    expect(await screen.findByRole("dialog", { name: "Ask for a name fix" })).toBeTruthy();
    expect((screen.getByLabelText("First name") as HTMLInputElement).value).toBe("Mia");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByText(/Request sent/)).toBeTruthy();
    expect(auth.submitNameCorrection).toHaveBeenCalledWith(expect.objectContaining({ section_id: "sec-4", requested_first: "Mia", requested_last: "Okafo" }));
  });

  it("shows tries left on a wrong PIN, clears the PIN, and drops the error on the next keystroke", async () => {
    startAtPin(MAYA);
    auth.login.mockRejectedValue(new ApiError(401, "invalid_credentials", "", { attempts_left: 3 }));
    const user = userEvent.setup();
    renderPage(<SignIn />, { path: "/", route: "/" });
    await user.type(await screen.findByLabelText("4-digit PIN"), "1111");
    const alert = await screen.findByText(/3 tries left before your account locks for 24 hours/);
    expect(alert.closest("[role=alert]")).toBeTruthy();
    expect(pin().value).toBe("");
    expect(pin().getAttribute("aria-invalid")).toBe("true");
    // Back on cell 1, ready to retype (the field was disabled while the request ran).
    await waitFor(() => expect(document.activeElement).toBe(pin()));
    await user.type(pin(), "4");
    expect(screen.queryByText(/tries left/)).toBeNull();
  });

  it("locks: shows the local unlock time, disables the PIN and offers a PIN reset", async () => {
    startAtPin(MAYA);
    const until = new Date(Date.now() + 2 * 3_600_000).toISOString();
    auth.login.mockRejectedValue(new ApiError(423, "locked", "", { locked_until: until }));
    auth.requestPinReset.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderPage(<SignIn />, { path: "/", route: "/" });
    await user.type(await screen.findByLabelText("4-digit PIN"), "1111");
    expect(await screen.findByText(/Your account is locked until .* after 5 wrong PINs/)).toBeTruthy();
    expect(pin().disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Ask for a PIN reset" }));
    expect(auth.requestPinReset).toHaveBeenCalledWith("maya");
    expect(await screen.findByText(/Reset requested/)).toBeTruthy();
  });

  it("says plainly when the network is throttled or sign-in is off, without marking the PIN wrong", async () => {
    startAtPin(MAYA);
    auth.login.mockRejectedValueOnce(new ApiError(429, "ip_throttled", ""));
    auth.login.mockRejectedValueOnce(new ApiError(423, "sign_in_disabled", ""));
    const user = userEvent.setup();
    renderPage(<SignIn />, { path: "/", route: "/" });
    await user.type(await screen.findByLabelText("4-digit PIN"), "4827");
    expect(await screen.findByText(/Too many sign-in attempts from this network/)).toBeTruthy();
    expect(pin().getAttribute("aria-invalid")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/Sign-in is turned off for your section/)).toBeTruthy();
  });

  it("claims: choose twice, mismatch starts over, weak PIN is explained, claim code asked when needed", async () => {
    startAtPin(SAM);
    auth.claim
      .mockRejectedValueOnce(new ApiError(422, "weak_pin", ""))
      .mockRejectedValueOnce(new ApiError(403, "claim_code_invalid", ""))
      .mockResolvedValueOnce(ok);
    const user = userEvent.setup();
    renderPage(<SignIn />, { path: "/", route: "/" });
    expect(await screen.findByRole("heading", { name: "Choose a PIN" })).toBeTruthy();

    await user.type(pin(), "5831");
    expect(await screen.findByRole("heading", { name: "Enter the PIN again" })).toBeTruthy();
    await user.type(pin(), "5832");
    expect(await screen.findByText("The two PINs didn’t match. Choose your PIN again.")).toBeTruthy();
    expect(auth.claim).not.toHaveBeenCalled();

    await user.type(pin(), "1234");
    await screen.findByRole("heading", { name: "Enter the PIN again" });
    await user.type(pin(), "1234");
    expect(await screen.findByText(/too easy to guess/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Choose a PIN" })).toBeTruthy();

    await user.type(pin(), "5831");
    await screen.findByRole("heading", { name: "Enter the PIN again" });
    await user.type(pin(), "5831");
    expect(await screen.findByRole("heading", { name: "Enter your claim code" })).toBeTruthy();
    await user.type(screen.getByLabelText("Claim code"), "K7Q2ZP");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/dashboard"));
    expect(auth.claim).toHaveBeenLastCalledWith("sam", "5831", "K7Q2ZP");
  });

  it("returns to the page the student was on and shows a calm note after a session ended", async () => {
    startAtPin(MAYA);
    auth.login.mockResolvedValue(ok);
    const user = userEvent.setup();
    renderPage(<SignIn />, { path: "/", route: "/", state: { reason: "session_expired", from: "/dashboard/book-slot" } });
    expect(await screen.findByText(/Your session ended/)).toBeTruthy();
    await user.type(await screen.findByLabelText("4-digit PIN"), "4827");
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/dashboard/book-slot"));
  });

  it("maps every documented error code to a sentence", () => {
    expect(signInError(new ApiError(401, "invalid_credentials", "", { attempts_left: 1 })).text).toMatch("1 try left");
    expect(signInError(new ApiError(409, "already_claimed", "")).text).toMatch("already has a PIN");
    expect(signInError(new ApiError(429, "rate_limited", "")).pin).toBe(false);
    expect(signInError(new ApiError(0, "network_error", "")).text).toMatch("offline");
  });
});
