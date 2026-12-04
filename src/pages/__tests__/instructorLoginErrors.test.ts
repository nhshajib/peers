import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/http";
import { afterSignIn, backupCodeProblem, loginProblem } from "../instructor/loginErrors";

const err = (status: number, code: string, extras: Record<string, unknown> = {}) => new ApiError(status, code, "", extras);

describe("instructor login error mapping", () => {
  it("wrong password: names the problem, marks the password and offers a reset", () => {
    const p = loginProblem(err(401, "invalid_credentials"));
    expect(p.title).toBe("Email or password is not right");
    expect(p.field).toBe("password");
    expect(p.offerReset).toBe(true);
    expect(p.body).toMatch(/5 misses in 15 minutes/);
  });

  it("locked: says to wait 15 minutes, or names the time when the server gives one", () => {
    expect(loginProblem(err(423, "locked")).body).toMatch(/Wait 15 minutes/);
    const now = Date.parse("2026-12-04T15:00:00Z");
    const p = loginProblem(err(423, "locked", { locked_until: "2026-12-04T15:15:00Z" }), now);
    expect(p.body).toContain("today at 10:15 AM");
    expect(p.offerReset).toBe(true);
  });

  it("ip_blocked: explains the 7-day network block and the way around it", () => {
    const p = loginProblem(err(429, "ip_blocked"));
    expect(p.title).toBe("Sign-in is blocked on this network");
    expect(p.body).toMatch(/7 days/);
    expect(p.body).toMatch(/another network/);
  });

  it("email_not_confirmed: points to the invitation email", () => {
    const p = loginProblem(err(403, "email_not_confirmed"));
    expect(p.field).toBe("email");
    expect(p.body).toMatch(/invitation email/);
  });

  it("auth_unavailable and gateway errors: not counted, try again", () => {
    for (const e of [err(502, "auth_unavailable"), err(503, "busy"), err(502, "http_502")]) {
      const p = loginProblem(e);
      expect(p.title).toBe("Sign-in is not available right now");
      expect(p.body).toMatch(/does not count as a failed attempt/);
    }
  });

  it("network and timeout: check the connection", () => {
    expect(loginProblem(err(0, "network_error")).title).toBe("No connection");
    expect(loginProblem(err(0, "timeout")).title).toBe("No connection");
  });

  it("anything else, including a non-API error, still gives a next step", () => {
    expect(loginProblem(new Error("boom")).title).toBe("Sign-in did not finish");
    expect(loginProblem(err(418, "teapot")).body).toMatch(/Try again/);
  });

  it("backup codes: invalid, rate limited, factor removal failed", () => {
    expect(backupCodeProblem(err(403, "invalid_code")).field).toBe("code");
    expect(backupCodeProblem(err(429, "rate_limited")).body).toMatch(/5 times an hour/);
    expect(backupCodeProblem(err(502, "auth_unavailable")).body).toMatch(/not used up/);
    expect(backupCodeProblem(err(0, "network_error")).title).toBe("No connection");
  });
});

describe("after sign-in", () => {
  it("returns to the instructor page the guard came from, else the dashboard", () => {
    expect(afterSignIn("/instructor/students")).toBe("/instructor/students");
    expect(afterSignIn(undefined)).toBe("/instructor/dashboard");
    expect(afterSignIn("/dashboard")).toBe("/instructor/dashboard");
    expect(afterSignIn("https://evil.example/instructor/x")).toBe("/instructor/dashboard");
    expect(afterSignIn("/instructor/reset-password")).toBe("/instructor/dashboard");
  });
});
