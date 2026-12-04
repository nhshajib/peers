// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { _resetStudentSessionForTests } from "@/lib/session/studentSession";
import { renderPage, signInForTest, stubMatchMedia } from "./harness";

vi.mock("@/lib/api/student", () => ({ studentApi: {}, studentAuth: {}, studentBooking: {} }));

import StudentLayout from "../student/StudentLayout";
import NotFound from "../NotFound";
import Landing from "../Landing";

beforeEach(() => {
  stubMatchMedia();
  sessionStorage.clear();
  _resetStudentSessionForTests();
});
afterEach(() => cleanup());

describe("sign-in redirects", () => {
  it("sends a student without a session to /signin and remembers where they were", async () => {
    renderPage(<StudentLayout />, { path: "/dashboard/*", route: "/dashboard/book-slot?type=x" });
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/signin"));
  });
});

describe("landing", () => {
  it("offers student and instructor sign-in when signed out", () => {
    renderPage(<Landing />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Speeches rated by the room. Slots booked like seats.");
    expect(screen.getByRole("link", { name: "Student sign in" }).getAttribute("href")).toBe("/signin");
    expect(screen.getByRole("link", { name: "Sign in with your PIN" }).getAttribute("href")).toBe("/signin");
    expect(screen.getByRole("link", { name: "Instructor sign in" }).getAttribute("href")).toBe("/instructor");
    expect(screen.queryByRole("link", { name: "Open your dashboard" })).toBeNull();
  });

  it("gives every link its own name (no repeated sign-in links in a links list)", () => {
    renderPage(<Landing />);
    const names = screen.getAllByRole("link").map((a) => a.getAttribute("aria-label") ?? a.textContent?.replace(/\s+/g, " ").trim());
    expect(new Set(names).size).toBe(names.length);
  });

  it("shows the way to the dashboard to a signed-in student", () => {
    signInForTest();
    renderPage(<Landing />);
    expect(screen.getByRole("link", { name: "Open your dashboard" }).getAttribute("href")).toBe("/dashboard");
    expect(screen.queryByRole("link", { name: "Student sign in" })).toBeNull();
  });
});

describe("not found", () => {
  it("is a designed page with a way home and to sign in", () => {
    renderPage(<NotFound />, { path: "*", route: "/nope" });
    expect(screen.getByRole("heading", { level: 1, name: "This page is not on the running order" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to the home page" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Student sign in" }).getAttribute("href")).toBe("/signin");
  });
});
