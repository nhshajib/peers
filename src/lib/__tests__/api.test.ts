import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, callEdge, onUnauthorized } from "@/lib/api/http";
import { shouldRetry } from "@/lib/queryClient";
import { _resetServerClock, getServerOffsetMs } from "@/lib/serverClock";

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

const fail = (p: Promise<unknown>): Promise<ApiError> =>
  p.then(
    () => {
      throw new Error("expected a failure");
    },
    (e: ApiError) => e,
  );

describe("callEdge", () => {
  beforeEach(() => _resetServerClock());
  afterEach(() => vi.restoreAllMocks());

  it("returns data, sends the action and session header, and syncs the server clock", async () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(() => json(200, { ok: true, data: { a: 1 }, server_now: future }));
    const data = await callEdge<{ a: number }>("student-api", "career_stats", {}, { studentToken: "t".repeat(64) });
    expect(data).toEqual({ a: 1 });
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/functions\/v1\/student-api$/);
    expect(JSON.parse(String(init.body))).toEqual({ action: "career_stats" });
    expect((init.headers as Record<string, string>)["x-student-session"]).toBe("t".repeat(64));
    expect(getServerOffsetMs()).toBeGreaterThan(55_000);
  });

  it("throws ApiError with code and extras, and notifies on 401", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      json(401, { ok: false, error: { code: "invalid_credentials", message: "Wrong PIN", attempts_left: 3 } }),
    );
    const seen: string[] = [];
    const off = onUnauthorized((e, fn) => seen.push(`${fn}:${e.code}`));
    const err = await fail(callEdge("student-auth", "login", {}));
    off();
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("invalid_credentials");
    expect(err.status).toBe(401);
    expect(err.extras.attempts_left).toBe(3);
    expect(seen).toEqual(["student-auth:invalid_credentials"]);
  });

  it("maps a network failure to a transient network_error", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
    const err = await fail(callEdge("student-auth", "list_sections"));
    expect(err.code).toBe("network_error");
    expect(err.transient).toBe(true);
  });

  it("handles a non-JSON gateway error", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(new Response("<html>bad gateway</html>", { status: 502 })));
    const err = await fail(callEdge("student-auth", "list_sections"));
    expect(err.status).toBe(502);
    expect(err.code).toBe("http_502");
  });
});

describe("shouldRetry", () => {
  it("never retries client errors, retries transient ones twice", () => {
    expect(shouldRetry(0, new ApiError(423, "locked", ""))).toBe(false);
    expect(shouldRetry(0, new ApiError(0, "network_error", ""))).toBe(true);
    expect(shouldRetry(1, new ApiError(503, "busy", ""))).toBe(true);
    expect(shouldRetry(2, new ApiError(503, "busy", ""))).toBe(false);
  });
});
