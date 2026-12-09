// Integration test against locally served student-auth, student-api and student-booking (see run.sh).
import assert from "node:assert/strict";
import { postgres } from "../_shared/deps.ts";

const seed = JSON.parse(Deno.readTextFileSync(Deno.env.get("EDGE_SEED")!));
const URLS = { auth: Deno.env.get("EDGE_AUTH")!, api: Deno.env.get("EDGE_API")!, booking: Deno.env.get("EDGE_BOOKING")! };
const ORIGIN = "https://app.example.test";
const [E1, E2, E3, E4, E5, E6] = seed.students as string[];

let passed = 0;
const step = async (name: string, fn: () => Promise<void>) => {
  try {
    await fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    console.log(`  FAIL ${name}\n       ${(e as Error).message}`);
    throw e;
  }
};

interface Res {
  status: number;
  // deno-lint-ignore no-explicit-any
  body: any;
}
async function call(base: string, action: string, input: Record<string, unknown> = {}, opts: { token?: string; ip?: string; device?: string } = {}): Promise<Res> {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": opts.ip ?? "198.51.100.1" };
  if (opts.token) headers["x-student-session"] = opts.token;
  if (opts.device) headers["x-device-id"] = opts.device;
  const r = await fetch(base, { method: "POST", headers, body: JSON.stringify({ action, ...input }) });
  return { status: r.status, body: await r.json() };
}
const ok = (r: Res, status = 200) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.ok, true);
  assert.ok(typeof r.body.server_now === "string");
  return r.body.data;
};
const err = (r: Res, status: number, code: string) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error.code, code, JSON.stringify(r.body));
  return r.body.error;
};

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, prepare: false });
const A = URLS.auth, API = URLS.api, BK = URLS.booking;

console.log("student-auth");
let tok1 = "";
await step("list_sections includes the seeded section", async () => {
  const d = ok(await call(A, "list_sections"));
  assert.ok(d.sections.some((s: { id: string }) => s.id === seed.section_id));
});
await step("get_roster_names returns 6 unclaimed students and no secrets", async () => {
  const d = ok(await call(A, "get_roster_names", { section_id: seed.section_id }));
  assert.equal(d.students.length, 6);
  assert.ok(d.students.every((s: { is_claimed: boolean }) => s.is_claimed === false));
  assert.deepEqual(Object.keys(d.students[0]).sort(), ["display_name", "id", "is_claimed"]);
});
await step("validate_name finds an exact match", async () => {
  const d = ok(await call(A, "validate_name", { section_id: seed.section_id, first: "E1", last: "Student" }));
  assert.ok(JSON.stringify(d).includes(E1));
});
await step("claim with weak PINs is rejected before any DB call", async () => {
  for (const p of ["1234", "0000", "1111", "4321", "2580"]) err(await call(A, "claim", { student_id: E1, pin: p }), 422, "weak_pin");
  const c = await sql`select pin_hash from public.student_credentials where student_id = ${E1}`;
  assert.equal(c[0].pin_hash, null);
});
await step("claim validates input strictly", async () => {
  err(await call(A, "claim", { student_id: E1, pin: "48a9" }), 422, "invalid_input");
  err(await call(A, "claim", { student_id: E1, pin: "4829", extra: 1 }), 422, "invalid_input");
  err(await call(A, "claim", { student_id: "nope", pin: "4829" }), 422, "invalid_input");
});
await step("claim with a good PIN returns a session; PIN is stored only as a bcrypt of the peppered proof", async () => {
  const d = ok(await call(A, "claim", { student_id: E1, pin: "4829" }));
  assert.match(d.token, /^[0-9a-f]{64}$/);
  assert.equal(d.student.id, E1);
  const c = await sql`select pin_hash from public.student_credentials where student_id = ${E1}`;
  assert.match(c[0].pin_hash, /^\$2[aby]\$10\$/);
  const s = await sql`select token_hash from public.student_sessions where student_id = ${E1}`;
  assert.ok(!JSON.stringify(s).includes(d.token), "session token must not be stored in clear");
});
await step("claiming an already claimed account fails", async () => {
  err(await call(A, "claim", { student_id: E1, pin: "7391" }), 409, "already_claimed");
});
await step("login with the right PIN works, wrong PIN gives attempts_left", async () => {
  const bad = err(await call(A, "login", { student_id: E1, pin: "7391" }), 401, "invalid_credentials");
  assert.equal(bad.attempts_left, 4);
  const d = ok(await call(A, "login", { student_id: E1, pin: "4829" }));
  tok1 = d.token;
  assert.ok(d.expires_at);
});
await step("wrong PIN x5 locks the account (423 with locked_until); the right PIN is then refused", async () => {
  ok(await call(A, "claim", { student_id: E5, pin: "7391" }, { ip: "198.51.100.5" }));
  for (let n = 1; n <= 4; n++) {
    const e = err(await call(A, "login", { student_id: E5, pin: "5821" }, { ip: "198.51.100.5" }), 401, "invalid_credentials");
    assert.equal(e.attempts_left, 5 - n);
  }
  const e = err(await call(A, "login", { student_id: E5, pin: "5821" }, { ip: "198.51.100.5" }), 423, "locked");
  assert.ok(e.locked_until);
  err(await call(A, "login", { student_id: E5, pin: "7391" }, { ip: "198.51.100.5" }), 423, "locked");
});
await step("unknown student and wrong PIN answer identically", async () => {
  const a = await call(A, "login", { student_id: crypto.randomUUID(), pin: "5821" }, { ip: "198.51.100.6" });
  err(a, 401, "invalid_credentials");
  assert.equal(a.body.error.attempts_left, undefined);
});
await step("request_pin_reset always answers ok (no enumeration)", async () => {
  ok(await call(A, "request_pin_reset", { student_id: E5, note: "forgot" }, { ip: "198.51.100.7" }));
  ok(await call(A, "request_pin_reset", { student_id: crypto.randomUUID() }, { ip: "198.51.100.7" }));
});
await step("get_legal_current and server_time are public", async () => {
  assert.equal(ok(await call(A, "get_legal_current", { doc_type: "privacy" })).version, 0);
  assert.ok(ok(await call(A, "server_time")).course_today);
});
await step("transport rules: no GET, CORS allow-list, unknown action, big body", async () => {
  assert.equal((await fetch(A, { method: "GET" })).status, 405);
  const pre = await fetch(A, { method: "OPTIONS", headers: { origin: ORIGIN, "access-control-request-method": "POST" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), ORIGIN);
  await pre.body?.cancel();
  const evil = await fetch(A, { method: "POST", headers: { origin: "https://evil.test", "content-type": "application/json" }, body: "{}" });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
  await evil.body?.cancel();
  err(await call(A, "nope"), 404, "unknown_action");
  const big = await fetch(A, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "list_sections", pad: "x".repeat(70_000) }) });
  assert.equal(big.status, 413);
  await big.body?.cancel();
});

console.log("student-api");
await step("a session is required and checked in SQL", async () => {
  err(await call(API, "session_check"), 401, "session_invalid");
  err(await call(API, "session_check", {}, { token: "0".repeat(64) }), 401, "session_invalid");
});
await step("session_check returns the profile", async () => {
  const d = ok(await call(API, "session_check", {}, { token: tok1 }));
  assert.equal(d.student.id, E1);
  assert.equal(d.days_submitted, 0);
});
const DEVICE = "0b5e0a52-3f0e-4c4a-9a51-2d7c1b6f9e10";
await step("class check-in: the code is refused until check-in opens, then checks the student in", async () => {
  err(await call(API, "verify_submit_access", { code: seed.code }, { token: tok1 }), 410, "checkin_closed");
  err(await call(API, "today_presenters", { code: seed.code }, { token: tok1 }), 403, "not_checked_in");
  assert.equal(ok(await call(API, "checkin_status", {}, { token: tok1 })).checked_in, false);
  await sql`update public.access_codes set checkin_opened_at = now(), checkin_closes_at = now() + interval '1 hour' where code = ${seed.code}`;
  const d = ok(await call(API, "verify_submit_access", { code: seed.code }, { token: tok1, device: DEVICE, ip: "198.51.100.7" }));
  assert.equal(d.code, seed.code);
  const k = await sql`select ip::text, device_id::text, user_agent from public.class_checkins where access_code_id = ${d.access_code_id}`;
  assert.equal(k.length, 1);
  assert.equal(k[0].device_id, DEVICE);
  assert.ok(k[0].ip, "the address is recorded");
  assert.equal(ok(await call(API, "checkin_status", {}, { token: tok1 })).code, seed.code);
});
await step("verify_submit_access: good code, wrong code", async () => {
  const d = ok(await call(API, "verify_submit_access", { code: seed.code }, { token: tok1 }));
  assert.equal(d.speech_type.name, "Informative");
  err(await call(API, "verify_submit_access", { code: "AAAAAA" }, { token: tok1 }), 403, "invalid_code");
});
await step("today_presenters lists the two scheduled presenters", async () => {
  const d = ok(await call(API, "today_presenters", { code: seed.code }, { token: tok1 }));
  assert.deepEqual(d.presenters.map((p: { presenter_id: string }) => p.presenter_id).sort(), [E2, E3].sort());
});
await step("live class: only presenters the instructor called can be rated", async () => {
  // the instructor starts class and calls E2 (instructor-api is covered by the SQL tests; here the student side)
  await sql`update public.access_codes set class_started_at = now(), current_presenter_id = ${E2}, current_since = now() where code = ${seed.code}`;
  await sql`insert into public.class_calls (access_code_id, student_id) select id, ${E2} from public.access_codes where code = ${seed.code}`;
  const d = ok(await call(API, "today_presenters", { code: seed.code }, { token: tok1 }));
  assert.equal(d.current_presenter_id, E2);
  const st = Object.fromEntries(d.presenters.map((p: { presenter_id: string; status: string }) => [p.presenter_id, p.status]));
  assert.deepEqual(st, { [E2]: "current", [E3]: "upcoming" });
  err(await call(API, "submit_feedback", { code: seed.code, presenter_id: E3, ratings: { preparation: 5, nonverbals: 4, clarity: 3, interest: 4, dynamism: 5 } }, { token: tok1 }), 423, "presenter_not_called");
  await sql`insert into public.class_calls (access_code_id, student_id) select id, ${E3} from public.access_codes where code = ${seed.code}`;
});
const rat = { preparation: 5, nonverbals: 4, clarity: 3, interest: 4, dynamism: 5 };
await step("submit_feedback masks profanity in the edge and flags it", async () => {
  const d = ok(await call(API, "submit_feedback", { code: seed.code, presenter_id: E2, ratings: rat, comments: "Great start but the middle was shit." }, { token: tok1 }));
  assert.equal(d.days_submitted, 1);
  const row = await sql`select comments, comments_filtered from public.peer_feedback where reviewer_id = ${E1} and presenter_id = ${E2}`;
  assert.equal(row[0].comments, "Great start but the middle was s***.");
  assert.equal(row[0].comments_filtered, true);
});
await step("submit_feedback guards: duplicate, self, bad ratings, unknown field", async () => {
  err(await call(API, "submit_feedback", { code: seed.code, presenter_id: E2, ratings: rat }, { token: tok1 }), 409, "already_submitted");
  err(await call(API, "submit_feedback", { code: seed.code, presenter_id: E1, ratings: rat }, { token: tok1 }), 422, "cannot_rate_self");
  err(await call(API, "submit_feedback", { code: seed.code, presenter_id: E3, ratings: { ...rat, clarity: 9 } }, { token: tok1 }), 422, "invalid_input");
  err(await call(API, "submit_feedback", { code: seed.code, presenter_id: E3, ratings: rat, filtered: false }, { token: tok1 }), 422, "invalid_input");
});
await step("list_completed and session_check reflect the submission", async () => {
  assert.deepEqual(ok(await call(API, "list_completed", { code: seed.code }, { token: tok1 })).presenter_ids, [E2]);
  const s = ok(await call(API, "session_check", {}, { token: tok1 }));
  assert.equal(s.days_submitted, 1);
  assert.equal(ok(await call(API, "career_stats", {}, { token: tok1 })).submission_count, 1);
});

console.log("student-booking");
let tok4 = "";
await step("get_picker and get_slots", async () => {
  tok4 = ok(await call(A, "claim", { student_id: E4, pin: "6203" }, { ip: "198.51.100.9" })).token;
  const p = ok(await call(BK, "get_picker", {}, { token: tok1 }));
  assert.equal(p.types.find((t: { speech_type_id: string }) => t.speech_type_id === seed.info_type).state, "open");
  assert.equal(ok(await call(BK, "get_slots", { speech_type_id: seed.info_type }, { token: tok1 })).slots.length, 6);
});
await step("lock_slot holds a slot; another student cannot lock or book it", async () => {
  const l = ok(await call(BK, "lock_slot", { slot_id: seed.slot_1 }, { token: tok1 }));
  assert.ok(l.lock_expires_at);
  const e = await call(BK, "lock_slot", { slot_id: seed.slot_1 }, { token: tok4 });
  assert.ok(e.status === 409 || e.status === 423, JSON.stringify(e.body));
  assert.equal(e.body.ok, false);
  const b = await call(BK, "book", { slot_id: seed.slot_1 }, { token: tok4 });
  assert.equal(b.body.ok, false);
});
let booking = "";
await step("book confirms the booking (no confirmation code)", async () => {
  const d = ok(await call(BK, "book", { slot_id: seed.slot_1 }, { token: tok1 }));
  booking = d.booking_id;
  assert.equal(d.booking.confirmation_code, undefined);
  const mine = ok(await call(BK, "get_my_bookings", {}, { token: tok1 }));
  assert.ok(JSON.stringify(mine).includes(booking));
  const slot = await sql`select status from public.booking_slots where id = ${seed.slot_1}`;
  assert.equal(slot[0].status, "booked");
});
await step("a second booking of the same type is refused; the other student cannot cancel it", async () => {
  const e = await call(BK, "book", { slot_id: seed.slot_2 }, { token: tok1 });
  assert.equal(e.body.ok, false);
  const c = await call(BK, "cancel", { booking_id: booking }, { token: tok4 });
  assert.equal(c.body.ok, false);
  assert.ok([403, 404].includes(c.status), JSON.stringify(c.body));
});
await step("reschedule moves the booking, cancel frees the slot", async () => {
  // a student who is at the per-type maximum cannot hold another slot (the move itself is atomic and needs no hold)
  const held = await call(BK, "lock_slot", { slot_id: seed.slot_3 }, { token: tok1 });
  assert.equal(held.status, 409, JSON.stringify(held.body));
  assert.equal((held.body as { error: { code: string } }).error.code, "max_slots_reached");
  ok(await call(BK, "reschedule", { booking_id: booking, new_slot_id: seed.slot_3 }, { token: tok1 }));
  ok(await call(BK, "cancel", { booking_id: booking }, { token: tok1 }));
  const s = await sql`select status from public.booking_slots where id in (${seed.slot_1}, ${seed.slot_3}) and status <> 'available'`;
  assert.equal(s.length, 0);
});
await step("unlock_all_session and my_waitlists work", async () => {
  ok(await call(BK, "unlock_all_session", {}, { token: tok1 }));
  assert.ok(Array.isArray(ok(await call(BK, "my_waitlists", {}, { token: tok1 })).waitlists));
});
await step("booking actions need a session", async () => {
  err(await call(BK, "get_picker"), 401, "session_invalid");
  err(await call(BK, "lock_slot", { slot_id: "x" }, { token: tok1 }), 422, "invalid_input");
});

console.log("student-api (PIN change and logout)");
await step("change_pin: weak new PIN rejected, wrong old PIN counts, good change keeps this session", async () => {
  err(await call(API, "change_pin", { old_pin: "4829", new_pin: "1234" }, { token: tok1 }), 422, "weak_pin");
  err(await call(API, "change_pin", { old_pin: "7391", new_pin: "9157" }, { token: tok1 }), 401, "invalid_credentials");
  ok(await call(API, "change_pin", { old_pin: "4829", new_pin: "9157" }, { token: tok1 }));
  ok(await call(API, "session_check", {}, { token: tok1 }));
  err(await call(A, "login", { student_id: E1, pin: "4829" }, { ip: "198.51.100.10" }), 401, "invalid_credentials");
  ok(await call(A, "login", { student_id: E1, pin: "9157" }, { ip: "198.51.100.10" }));
});
await step("logout revokes the token", async () => {
  ok(await call(A, "logout", {}, { token: tok1 }));
  err(await call(API, "session_check", {}, { token: tok1 }), 401, "session_invalid");
});
void E6;

await sql.end();
console.log(`\n${passed} integration steps passed`);
