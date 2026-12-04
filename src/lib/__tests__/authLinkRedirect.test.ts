import { describe, expect, it, vi } from "vitest";
import { authLinkTarget, redirectAuthLink } from "../authLinkRedirect";

const at = (pathname: string, search = "", hash = "") => authLinkTarget({ pathname, search, hash });

describe("auth link redirect", () => {
  it("sends an invite link on the root to the set-password page, keeping the hash", () => {
    const hash = "#access_token=a.b.c&expires_in=3600&refresh_token=r&token_type=bearer&type=invite";
    expect(at("/", "", hash)).toBe(`/instructor/reset-password${hash}`);
  });

  it("sends a recovery link too", () => {
    expect(at("/", "", "#access_token=x&type=recovery")).toBe("/instructor/reset-password#access_token=x&type=recovery");
  });

  it("sends an expired-link error with its description", () => {
    const hash = "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
    expect(at("/", "", hash)).toBe(`/instructor/reset-password${hash}`);
    expect(at("/signin", "?error=x&error_description=y")).toBe("/instructor/reset-password?error=x&error_description=y");
  });

  it("sends a PKCE code on the root and keeps the query", () => {
    const q = "?code=0f8fad5b-d9cb-469f-a165-70867728950e";
    expect(at("/", q)).toBe(`/instructor/reset-password${q}`);
  });

  it("leaves ordinary pages alone", () => {
    expect(at("/")).toBeNull();
    expect(at("/dashboard/book-slot", "?type=abc")).toBeNull();
    expect(at("/dashboard", "?code=7Q4M")).toBeNull();
    expect(at("/signin", "", "#main")).toBeNull();
    expect(at("/", "", "#type=signup")).toBeNull();
  });

  it("does not loop on the pages that handle links", () => {
    expect(at("/instructor/reset-password", "", "#type=recovery&access_token=x")).toBeNull();
    expect(at("/instructor/email-verified/", "", "#type=invite")).toBeNull();
  });

  it("replaces the history entry instead of pushing one", () => {
    const replaceState = vi.fn();
    redirectAuthLink({ location: { pathname: "/", search: "", hash: "#type=invite&access_token=x" } as Location, history: { replaceState } as unknown as History });
    expect(replaceState).toHaveBeenCalledWith(null, "", "/instructor/reset-password#type=invite&access_token=x");
    replaceState.mockClear();
    redirectAuthLink({ location: { pathname: "/", search: "", hash: "" } as Location, history: { replaceState } as unknown as History });
    expect(replaceState).not.toHaveBeenCalled();
  });
});
