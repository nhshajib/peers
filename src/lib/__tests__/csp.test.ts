import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The CSP in vercel.json allows the inline theme script in index.html by its hash. Editing that script without
// updating the hash would block it in production (theme flash, no error in dev), so the two are checked here.
describe("Content-Security-Policy", () => {
  const html = readFileSync("index.html", "utf8");
  const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as { headers: { headers: { key: string; value: string }[] }[] };
  const csp = vercel.headers.flatMap((h) => h.headers).find((h) => h.key === "Content-Security-Policy")?.value ?? "";

  it("allows every inline script in index.html by hash", () => {
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(inline.length).toBeGreaterThan(0);
    for (const body of inline) {
      const hash = `sha256-${createHash("sha256").update(body).digest("base64")}`;
      expect(csp).toContain(`'${hash}'`);
    }
  });

  it("forbids framing and plugins and allows no inline script by default", () => {
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });
});
