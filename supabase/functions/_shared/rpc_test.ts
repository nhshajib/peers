import assert from "node:assert/strict";
import { businessFailure, businessStatus, HttpError, mapPgError } from "./errors.ts";
import { A, buildCall, toPgParam } from "./rpc.ts";
import { checkCors, allowedOrigins } from "./cors.ts";
import { clientIp, createHandler, action } from "./http.ts";
import { newPassword, pin } from "./validate.ts";
import { z } from "./deps.ts";

Deno.test("PFxxx SQLSTATE maps to the HTTP status and keeps the machine code", () => {
  for (const s of [401, 403, 404, 409, 410, 422, 423, 429]) {
    const e = mapPgError({ code: `PF${s}`, message: "slot_taken" });
    assert.equal(e.status, s);
    assert.equal(e.code, "slot_taken");
  }
});

Deno.test("unexpected PF code falls back to 400; unsafe message is replaced", () => {
  assert.equal(mapPgError({ code: "PF418", message: "x" }).status, 400);
  const e = mapPgError({ code: "PF404", message: 'relation "secret" does not exist at char 5' });
  assert.equal(e.code, "error_404");
});

Deno.test("other database errors never leak details", () => {
  const e = mapPgError({ code: "XX000", message: "password authentication failed for user postgres at 10.0.0.5" });
  assert.equal(e.status, 500);
  assert.equal(e.code, "internal_error");
  assert.ok(!e.message.includes("10.0.0.5"));
  assert.equal(mapPgError(new Error("boom")).status, 500);
  assert.equal(mapPgError({ code: "57014" }).status, 504);
  assert.equal(mapPgError({ code: "40P01" }).status, 503);
  assert.equal(mapPgError({ code: "22P02" }).status, 422);
  assert.equal(mapPgError({ code: "23505" }).status, 409);
  const h = new HttpError(418, "teapot");
  assert.equal(mapPgError(h), h);
});

Deno.test("returned {ok:false} results become HttpErrors with extras", () => {
  const e = businessFailure({ ok: false, code: "locked", locked_until: "2026-01-01T00:00:00Z" })!;
  assert.equal(e.status, 423);
  assert.equal(e.code, "locked");
  assert.deepEqual(e.extra, { locked_until: "2026-01-01T00:00:00Z" });
  assert.equal(businessFailure({ ok: false, code: "invalid_credentials", attempts_left: 3 })!.status, 401);
  assert.equal(businessStatus("ip_throttled"), 429);
  assert.equal(businessFailure({ ok: true }), null);
  assert.equal(businessFailure([1]), null);
  assert.equal(businessFailure(null), null);
});

Deno.test("buildCall uses named notation, casts, and omits undefined (SQL defaults apply)", () => {
  const c = buildCall("feedback_list", {
    p_user: A.uuid("u"), p_section: A.uuid("s"), p_status: A.text(undefined), p_page: A.int(2), p_speech_type: A.uuid(null),
  });
  assert.equal(c.text, "select app.feedback_list(p_user => $1::text::uuid, p_section => $2::text::uuid, p_page => $3::text::int, p_speech_type => $4::text::uuid) as r");
  assert.deepEqual(c.params, ["u", "s", "2", null]);
  assert.throws(() => buildCall("x; drop table y", {}));
  assert.throws(() => buildCall("ok", { "p_a; --": A.text("x") }));
});

Deno.test("parameter serialisation: arrays, jsonb, bytea, bool", () => {
  assert.equal(toPgParam(A.uuids(["a", "b"])), '{"a","b"}');
  assert.equal(toPgParam(A.texts(['q"x', "b\\c"])), '{"q\\"x","b\\\\c"}');
  assert.equal(toPgParam(A.jsonb({ a: 1 })), '{"a":1}');
  assert.equal(toPgParam(A.bytea(new Uint8Array([0, 255, 16]))), "\\x00ff10");
  assert.equal(toPgParam(A.bool(false)), "false");
});

Deno.test("CORS: allow-list only, empty list denies browsers, no Origin passes", () => {
  const o = ["https://app.example.test"];
  const mk = (origin?: string) => new Request("https://x.test/f", { method: "POST", headers: origin ? { origin } : {} });
  assert.equal(checkCors(mk("https://app.example.test"), o).headers["access-control-allow-origin"], "https://app.example.test");
  assert.equal(checkCors(mk("https://evil.test"), o).allowed, false);
  assert.equal(checkCors(mk("https://evil.test"), []).allowed, false);
  assert.equal(checkCors(mk(), o).allowed, true);
  assert.deepEqual(allowedOrigins((k) => k === "ALLOWED_ORIGINS" ? " https://a.test/ , * ,https://b.test" : undefined), ["https://a.test", "https://b.test"]);
});

Deno.test("client IP: platform headers first, then the LAST x-forwarded-for hop; never the client-writable first hop", () => {
  const r = (h: Record<string, string>) => new Request("https://x.test", { headers: h });
  // a client that sends its own x-forwarded-for gets the address the proxy APPENDED (last hop), not the one it wrote
  assert.equal(clientIp(r({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(r({ "x-forwarded-for": "203.0.113.9" })), "203.0.113.9");
  // headers set by the platform win over anything in x-forwarded-for
  assert.equal(clientIp(r({ "x-real-ip": "198.51.100.7", "x-forwarded-for": "6.6.6.6, 203.0.113.9" })), "198.51.100.7");
  assert.equal(clientIp(r({ "cf-connecting-ip": "198.51.100.8", "x-real-ip": "198.51.100.7", "x-forwarded-for": "6.6.6.6" })), "198.51.100.8");
  assert.equal(clientIp(r({ "cf-connecting-ip": "not an ip", "x-forwarded-for": "203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(r({ "x-forwarded-for": "2001:db8::1" })), "2001:db8::1");
  assert.equal(clientIp(r({ "x-forwarded-for": "garbage'; drop" })), null);
  assert.equal(clientIp(r({})), null);
});

const handler = createHandler({
  name: "t", auth: "none",
  actions: {
    ok: action({ n: z.number().int() }, [], (_c, i) => Promise.resolve({ n: i.n })),
    boom: action({}, [], () => Promise.reject(new Error("secret stack detail"))),
    http: action({}, [], () => Promise.reject(new HttpError(409, "conflict_x"))),
  },
});
const post = (body: unknown, init: RequestInit = {}) =>
  handler(new Request("https://x.test/t", {
    method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body), ...init,
  }));

Deno.test("handler: success envelope", async () => {
  const r = await post({ action: "ok", n: 3 });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.deepEqual(j.data, { n: 3 });
  assert.ok(typeof j.server_now === "string");
});

Deno.test("handler: strict schema, unknown action, bad json, method, media type", async () => {
  assert.equal((await post({ action: "ok", n: 1, extra: 1 })).status, 422);
  assert.equal((await post({ action: "ok", n: "1" })).status, 422);
  assert.equal((await post({ action: "nope" })).status, 404);
  assert.equal((await post({ action: "toString" })).status, 404);
  assert.equal((await post({ action: "__proto__" })).status, 404);
  assert.equal((await post("{not json")).status, 400);
  assert.equal((await post([1])).status, 400);
  assert.equal((await handler(new Request("https://x.test", { method: "GET" }))).status, 405);
  assert.equal((await post("{}", { headers: { "content-type": "text/plain" } })).status, 415);
  const opts = await handler(new Request("https://x.test", { method: "OPTIONS" }));
  assert.equal(opts.status, 204);
});

Deno.test("handler: body over 64 KB is refused", async () => {
  const r = await post({ action: "ok", n: 1, pad: "x".repeat(70_000) });
  assert.equal(r.status, 413);
});

Deno.test("handler: errors never leak stack traces", async () => {
  const r = await post({ action: "boom" });
  assert.equal(r.status, 500);
  const t = await r.text();
  assert.ok(!t.includes("secret stack detail"));
  assert.ok(!t.includes(" at "));
  assert.equal(JSON.parse(t).error.code, "internal_error");
  const h = await post({ action: "http" });
  assert.equal(h.status, 409);
  assert.equal((await h.json()).error.code, "conflict_x");
});

Deno.test("handler: disallowed origin gets 403 without CORS headers", async () => {
  const r = await handler(new Request("https://x.test", { method: "POST", headers: { origin: "https://evil.test", "content-type": "application/json" }, body: "{}" }));
  assert.equal(r.status, 403);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
});

Deno.test("validate: PIN is 4 digits, new passwords need 12 characters", () => {
  assert.ok(pin.safeParse("0123").success);
  for (const p of ["123", "12345", "12a4", " 123"]) assert.ok(!pin.safeParse(p).success);
  assert.ok(!newPassword.safeParse("elevenchars").success);
  assert.ok(newPassword.safeParse("twelve chars").success);
});
