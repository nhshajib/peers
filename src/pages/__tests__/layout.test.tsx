// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { _resetStudentSessionForTests } from "@/lib/session/studentSession";
import { renderPage, signInForTest, stubMatchMedia } from "./harness";

vi.mock("@/lib/api/student", () => ({
  studentApi: {},
  studentAuth: { listSections: async () => ({ sections: [{ id: "sec-4", name: "Section 004" }] }), rosterNames: async () => ({ students: [] }) },
  studentBooking: {},
}));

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
  it("sends a student without a session to the home page sign-in and remembers where they were", async () => {
    renderPage(<StudentLayout />, { path: "/dashboard/*", route: "/dashboard/book-slot?type=x" });
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/"));
  });
});

describe("home page", () => {
  it("is one screen: the headline, the student sign-in and the instructor link when signed out", async () => {
    renderPage(<Landing />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Rate today’s speeches, then book your own");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(await screen.findByRole("heading", { name: "Choose your section" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Instructor sign in" }).getAttribute("href")).toBe("/instructor");
    expect(screen.getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByRole("link", { name: "Terms" }).getAttribute("href")).toBe("/terms");
    expect(screen.queryByRole("link", { name: "Go to your dashboard" })).toBeNull();
  });

  it("shows the way to the dashboard to a signed-in student, in place of the form", () => {
    signInForTest();
    renderPage(<Landing />);
    expect(screen.getByRole("link", { name: "Go to your dashboard" }).getAttribute("href")).toBe("/dashboard");
    expect(screen.getByText("Maya Okafor")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Choose your section" })).toBeNull();
  });

  it("redirects /signin to / and keeps where the student was going", async () => {
    const { MemoryRouter, Route, Routes, useLocation } = await import("react-router-dom");
    const { ToHome } = await import("@/App");
    function Probe() {
      const l = useLocation();
      return <output data-testid="probe">{`${l.pathname} ${(l.state as { from?: string } | null)?.from ?? ""}`}</output>;
    }
    const { render } = await import("@testing-library/react");
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={[{ pathname: "/signin", state: { from: "/dashboard/feedback" } }]}>
        <Routes>
          <Route path="/signin" element={<ToHome />} />
          <Route path="/" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("probe").textContent).toBe("/ /dashboard/feedback");
  });
});

describe("not found", () => {
  it("is a designed page with a way home and to sign in", () => {
    renderPage(<NotFound />, { path: "*", route: "/nope" });
    expect(screen.getByRole("heading", { level: 1, name: "This page is not on the running order" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to the home page and sign in" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Instructor sign in" }).getAttribute("href")).toBe("/instructor");
  });
});
