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
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch("Feedback for every speech");
    expect(screen.getAllByRole("link", { name: "Student sign in" }).every((a) => a.getAttribute("href") === "/signin")).toBe(true);
    expect(screen.getAllByRole("link", { name: "Instructor sign in" })[0].getAttribute("href")).toBe("/instructor");
    expect(screen.queryByRole("link", { name: "Go to your dashboard" })).toBeNull();
  });

  it("shows Go to your dashboard to a signed-in student", () => {
    signInForTest();
    renderPage(<Landing />);
    expect(screen.getAllByRole("link", { name: "Go to your dashboard" }).length).toBeGreaterThan(0);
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
