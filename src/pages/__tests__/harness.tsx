import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ToastProvider } from "@/components/ui/Toast";
import { setStudentSession } from "@/lib/session/studentSession";

export const SID = "6d369a50-49f1-4a0c-8080-df24f29782f3";

export function signInForTest() {
  setStudentSession({
    token: "a".repeat(64),
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    server_now: new Date().toISOString(),
    student: {
      id: SID,
      first_name: "Maya",
      last_name: "Okafor",
      display_name: "Maya Okafor",
      section_id: "sec-4",
      section_name: "Section 004",
    },
  });
}

function Where() {
  const l = useLocation();
  return <output data-testid="location">{l.pathname + l.search}</output>;
}

/** Renders a page at `path` with a fresh query client (no retries), the router and the toast viewport. */
export function renderPage(
  ui: ReactElement,
  { path = "/", route = "/", state }: { path?: string; route?: string; state?: unknown } = {},
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const [pathname, search = ""] = route.split("?");
  const utils = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={[{ pathname, search: search ? `?${search}` : "", state }]}>
        <ToastProvider>
          <Routes>
            <Route path={path} element={ui} />
            <Route path="*" element={<p>Elsewhere</p>} />
          </Routes>
          <Where />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...utils, qc };
}

/** jsdom lacks matchMedia (view transitions, motion checks) and scrollIntoView. */
export function stubMatchMedia() {
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => undefined;
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }),
    });
  }
}
