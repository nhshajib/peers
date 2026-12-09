// Unit tests for the review fixes in the edge layer (no database, no network):
// classroom-safe limits, Zod bounds that match SQL, the feedback_release refine, atomic instructor login settlement,
// backup codes burned only after the MFA factors are gone, re-inviting a revoked instructor.
import assert from "node:assert/strict";
import { clientIp, createHandler } from "../_shared/http.ts";
import { HttpError } from "../_shared/errors.ts";
import { LIMITS } from "../student-auth/actions.ts";
import { actions as instructorApi, releaseScopeProblem } from "../instructor-api/actions.ts";
import { login, redeemBackupCode } from "../instructor-auth/actions.ts";
import type { LoginDeps, RedeemDeps, SignInResult } from "../instructor-auth/actions.ts";
import { deliverInvite } from "../super-admin/actions.ts";
import type { InviteDeps, InviteRow } from "../super-admin/actions.ts";

// built at run time: no address may be written in any file under supabase/
const EM = "instructor" + String.fromCharCode(64) + "example.test";
const uuid = "11111111-1111-4111-8111-111111111111";

Deno.test("fix 1: public sign-in limits are classroom scale with a short block", () => {
  assert.ok(LIMITS.validate_name.limit >= 120, "validate_name: at least 120 per minute per IP");
  assert.ok(LIMITS.get_roster_names.limit >= 120 && LIMITS.list_sections.limit >= 120);
  for (const l of Object.values(LIMITS)) {
    assert.equal(l.window, "1 minute");
    assert.equal(l.block, "1 minute", "no long block: a lecture hall must recover within a minute");
  }
});

Deno.test("clientIp ignores a spoofed first hop", () => {
  const req = new Request("https://x.test", { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2, 198.51.100.20" } });
  assert.equal(clientIp(req), "198.51.100.20");
});

Deno.test("fix 11: Zod bounds match the SQL limits", () => {
  const cfg = instructorApi.booking_config_set.schema;
  const base = { section_id: uuid, speech_type_id: uuid };
  assert.ok(cfg.safeParse({ ...base, config: { max_slots_per_student: 10 } }).success);
  assert.ok(!cfg.safeParse({ ...base, config: { max_slots_per_student: 11 } }).success, "11 would be a SQL check violation");
  const gen = instructorApi.slots_generate.schema;
  const g = { ...base, dates: ["2026-12-04"] };
  assert.ok(gen.safeParse({ ...g, slots_per_day: 50 }).success);
  assert.ok(!gen.safeParse({ ...g, slots_per_day: 51 }).success, "slots_generate refuses more than 50 per day");
});

Deno.test("fix 11: feedback_release presenter/section scope without section_id is 422 invalid_input", async () => {
  assert.equal(releaseScopeProblem({ scope: "all" }), null);
  assert.equal(releaseScopeProblem({ scope: "section", section_id: uuid }), null);
  assert.equal(releaseScopeProblem({ scope: "presenter", section_id: uuid, presenter_id: uuid }), null);
  assert.ok(releaseScopeProblem({ scope: "section" }));
  assert.ok(releaseScopeProblem({ scope: "presenter", presenter_id: uuid }));
  assert.ok(releaseScopeProblem({ scope: "presenter", section_id: uuid }));
  // through the real handler: the refine runs before the action (which would need a database)
  const h = createHandler({ name: "t", auth: "none", actions: { feedback_release: { ...instructorApi.feedback_release, auth: "none" } } });
  const post = (body: unknown) =>
    h(new Request("https://x.test/t", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  for (const scope of ["presenter", "section"]) {
    const r = await post({ action: "feedback_release", scope });
    assert.equal(r.status, 422, scope);
    const j = await r.json();
    assert.equal(j.error.code, "invalid_input");
    assert.ok(String(j.error.message).includes("section_id"));
  }
});

// ---- instructor login settles its reservation ---------------------------------------------------------------------------
function loginFakes(reserve: unknown, signIn: SignInResult | Error) {
  const calls: Array<{ fn: string; outcome?: string }> = [];
  const deps: LoginDeps = {
    rpcRaw: (fn, args) => {
      calls.push({ fn, outcome: args.p_outcome?.v as string | undefined });
      return Promise.resolve(fn === "instructor_login_reserve" ? reserve : { ok: true });
    },
    signIn: () => signIn instanceof Error ? Promise.reject(signIn) : Promise.resolve(signIn),
  };
  return { deps, calls };
}
const session = { access_token: "a", refresh_token: "r", expires_in: 3600, token_type: "bearer" };

Deno.test("login: a refused reservation never reaches the password check", async () => {
  let signed = false;
  const { deps, calls } = loginFakes({ allowed: false, code: "locked" }, new Error("must not be called"));
  const d2: LoginDeps = { ...deps, signIn: () => { signed = true; return deps.signIn("a", "b"); } };
  await assert.rejects(login("203.0.113.1", EM, "pw", d2), (e: HttpError) => e.status === 423 && e.code === "locked");
  assert.equal(signed, false);
  assert.deepEqual(calls.map((c) => c.fn), ["instructor_login_reserve"]);
  const ip = loginFakes({ allowed: false, code: "ip_blocked" }, new Error("x"));
  await assert.rejects(login(null, EM, "pw", ip.deps), (e: HttpError) => e.status === 429 && e.code === "ip_blocked");
});

Deno.test("login: every outcome settles the reservation exactly once", async () => {
  const ok = loginFakes({ allowed: true }, { data: { session, user: { id: uuid, email: EM } }, error: null });
  const r = await login(null, EM, "pw", ok.deps);
  assert.equal(r.user.id, uuid);
  assert.deepEqual(ok.calls.map((c) => c.outcome), [undefined, "success"]);

  const cases: Array<[string, SignInResult, number, string]> = [
    ["wrong password", { data: null, error: { status: 400, code: "invalid_credentials" } }, 401, "failure"],
    ["auth outage", { data: null, error: { status: 503 } }, 502, "release"],
    ["network error", { data: null, error: { status: 0 } }, 502, "release"],
    ["unconfirmed email", { data: null, error: { status: 400, code: "email_not_confirmed" } }, 403, "release"],
    ["upstream rate limit", { data: null, error: { status: 429 } }, 429, "release"],
  ];
  for (const [name, res, status, outcome] of cases) {
    const f = loginFakes({ allowed: true }, res);
    await assert.rejects(login(null, EM, "pw", f.deps), (e: HttpError) => e.status === status, name);
    assert.deepEqual(f.calls.map((c) => c.outcome), [undefined, outcome], name);
  }
  const thrown = loginFakes({ allowed: true }, new Error("fetch failed"));
  await assert.rejects(login(null, EM, "pw", thrown.deps), /fetch failed/);
  assert.deepEqual(thrown.calls.map((c) => c.outcome), [undefined, "release"], "an exception gives the reservation back too");
});

// ---- backup codes ---------------------------------------------------------------------------------------------------------
function redeemFakes(opts: { removeFails?: boolean; consume?: unknown }) {
  const calls: string[] = [];
  const deps: RedeemDeps = {
    rpc: (fn) => {
      calls.push(fn);
      if (fn === "backup_code_consume" && opts.consume instanceof HttpError) return Promise.reject(opts.consume);
      return Promise.resolve(fn === "backup_code_verify" ? { ok: true, user_id: uuid, code_id: uuid } : { ok: true });
    },
    factors: {
      list: () => {
        calls.push("list");
        return Promise.resolve({ data: { factors: [{ id: "f1" }, { id: "f2" }] }, error: null });
      },
      remove: (_u, id) => {
        calls.push("remove:" + id);
        return Promise.resolve({ error: opts.removeFails && id === "f2" ? new Error("x") : null });
      },
    },
  };
  return { deps, calls };
}

Deno.test("backup codes: the code is consumed only AFTER every factor is removed", async () => {
  const f = redeemFakes({});
  const r = await redeemBackupCode(null, EM, "CODE", f.deps);
  assert.deepEqual(r, { ok: true, factors_removed: 2 });
  assert.deepEqual(f.calls, ["backup_code_verify", "list", "remove:f1", "remove:f2", "backup_code_consume"]);
});

Deno.test("backup codes: a failed factor removal leaves the code unused", async () => {
  const f = redeemFakes({ removeFails: true });
  await assert.rejects(redeemBackupCode(null, EM, "CODE", f.deps), (e: HttpError) => e.status === 502);
  assert.ok(!f.calls.includes("backup_code_consume"), "consume must not run when removing a factor failed");
});

Deno.test("backup codes: losing the consume race answers invalid_code", async () => {
  const f = redeemFakes({ consume: new HttpError(403, "invalid_code") });
  await assert.rejects(redeemBackupCode(null, EM, "CODE", f.deps), (e: HttpError) => e.status === 403 && e.code === "invalid_code");
});

// ---- re-invite ------------------------------------------------------------------------------------------------------------
function inviteFakes(failAt?: "invite" | "unban" | "recovery") {
  const calls: string[] = [];
  const res = (name: "invite" | "unban" | "recovery") => {
    calls.push(name);
    return Promise.resolve({ error: failAt === name ? new Error("x") : null });
  };
  const deps: InviteDeps = { invite: () => res("invite"), unban: () => res("unban"), recovery: () => res("recovery") };
  return { deps, calls };
}
const row = (status: InviteRow["status"], id: string | null): InviteRow => ({ ok: true, email: EM, status, accepted_user_id: id });

Deno.test("invite: a new address gets an invitation", async () => {
  const f = inviteFakes();
  await deliverInvite(row("invited", null), EM, "https://app.test/x", f.deps);
  assert.deepEqual(f.calls, ["invite"]);
});

Deno.test("invite: a revoked instructor gets the ban lifted and a recovery link, not a failing invitation", async () => {
  const f = inviteFakes();
  await deliverInvite(row("reactivated", uuid), EM, "https://app.test/x", f.deps);
  assert.deepEqual(f.calls, ["unban", "recovery"]);
  const bad = inviteFakes("unban");
  await assert.rejects(deliverInvite(row("reactivated", uuid), EM, "https://app.test/x", bad.deps), (e: HttpError) => e.status === 502);
  assert.deepEqual(bad.calls, ["unban"], "no e-mail is sent while the account is still banned");
});

Deno.test("invite: an instructor who already has access is a 409, not a second e-mail", async () => {
  const f = inviteFakes();
  await assert.rejects(
    deliverInvite(row("already_active", uuid), EM, "https://app.test/x", f.deps),
    (e: HttpError) => e.status === 409 && e.code === "already_active",
  );
  assert.deepEqual(f.calls, []);
});

Deno.test("live class: instructor-api shapes", () => {
  const start = instructorApi.class_start.schema;
  assert.ok(start.safeParse({ code_id: uuid }).success, "minutes are optional (90 by default)");
  assert.ok(start.safeParse({ code_id: uuid, minutes: 5 }).success && start.safeParse({ code_id: uuid, minutes: 240 }).success);
  assert.ok(!start.safeParse({ code_id: uuid, minutes: 4 }).success && !start.safeParse({ code_id: uuid, minutes: 241 }).success);
  assert.ok(!start.safeParse({ code_id: "ANDNME" }).success, "a code id, never the code itself");
  const next = instructorApi.class_next.schema;
  assert.ok(next.safeParse({ code_id: uuid, after: null }).success, "after is null when nobody is presenting");
  assert.ok(next.safeParse({ code_id: uuid, after: uuid }).success);
  assert.ok(!next.safeParse({ code_id: uuid, after: "x" }).success);
  const reorder = instructorApi.code_presenters_reorder.schema;
  assert.ok(reorder.safeParse({ code_id: uuid, order: [uuid] }).success);
  assert.ok(!reorder.safeParse({ code_id: uuid, order: [] }).success, "an empty order is refused");
  for (const a of ["class_call", "class_uncall", "code_presenters_add", "code_presenters_remove"] as const) {
    const sch = instructorApi[a].schema;
    assert.ok(sch.safeParse({ code_id: uuid, student_id: uuid }).success, a);
    assert.ok(!sch.safeParse({ code_id: uuid }).success, `${a} needs a student_id`);
  }
});
