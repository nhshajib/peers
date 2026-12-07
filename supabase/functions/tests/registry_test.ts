// Registry checks: every action has a strict schema and maps to app functions that exist in the migrations, and every
// edge-callable function in the migrations is reachable through some action. Reads ../../migrations (needs --allow-read).
import assert from "node:assert/strict";
import { z } from "../_shared/deps.ts";
import type { Actions } from "../_shared/http.ts";
import { actions as studentAuth } from "../student-auth/actions.ts";
import { actions as studentApi } from "../student-api/actions.ts";
import { actions as studentBooking } from "../student-booking/actions.ts";
import { actions as instructorAuth } from "../instructor-auth/actions.ts";
import { actions as instructorApi } from "../instructor-api/actions.ts";
import { actions as aiInsights } from "../ai-insights/actions.ts";
import { actions as superAdmin } from "../super-admin/actions.ts";

const registries: Record<string, Actions> = {
  "student-auth": studentAuth, "student-api": studentApi, "student-booking": studentBooking,
  "instructor-auth": instructorAuth, "instructor-api": instructorApi, "ai-insights": aiInsights, "super-admin": superAdmin,
};

const dir = new URL("../../migrations/", import.meta.url);
const sql = [...Deno.readDirSync(dir)].filter((f) => f.name.endsWith(".sql")).sort((a, b) => a.name.localeCompare(b.name))
  .map((f) => Deno.readTextFileSync(new URL(f.name, dir))).join("\n");

// in migration order: a later migration may drop an entry point, or drop and recreate it with a new signature
const allFns = new Set<string>();
for (const m of sql.matchAll(/^drop function (?:if exists )?app\.([a-z0-9_]+)\s*\(|create (?:or replace )?function app\.([a-z0-9_]+)\s*\(/gm)) {
  if (m[1]) allFns.delete(m[1]);
  else allFns.add(m[2]);
}

// the same exclusion rules as 20261203002000_grants_app_edge.sql
const grants = Deno.readTextFileSync(new URL("20261203002000_grants_app_edge.sql", dir));
const internal = new Set([...grants.match(/v_internal text\[\] := array\[([\s\S]*?)\];/)![1].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]));
// migrations after 2000 declare their internal building blocks with a line `-- @internal: name, name`
for (const m of sql.matchAll(/^-- @internal:\s*(.+)$/gm)) for (const n of m[1].split(",")) internal.add(n.trim());
const isInternal = (n: string) => internal.has(n) || n.startsWith("trg_") || n.startsWith("hook_") || n.startsWith("job_") || n.startsWith("on_auth");
const edgeCallable = [...allFns].filter((n) => !isInternal(n));

Deno.test("migrations parse: plenty of app functions and an edge-callable subset", () => {
  assert.ok(allFns.size > 100, `only ${allFns.size} functions parsed`);
  assert.ok(edgeCallable.length > 100 && edgeCallable.length < allFns.size);
  assert.ok(allFns.has("student_login") && !edgeCallable.includes("check_pin"));
});

Deno.test("every action has a strict object schema and declared rpcs", () => {
  let n = 0;
  for (const [fn, acts] of Object.entries(registries)) {
    for (const [name, a] of Object.entries(acts)) {
      n++;
      assert.ok(a.schema instanceof z.ZodObject, `${fn}.${name}: schema must be a ZodObject`);
      // strict: an unknown key must be rejected
      assert.equal(a.schema.safeParse({ __unknown_key__: 1 }).success, false, `${fn}.${name}: schema must be strict`);
      assert.ok(typeof a.run === "function");
      assert.ok(Array.isArray(a.rpcs) && a.rpcs.length > 0 || name === "x", `${fn}.${name}: no rpcs declared`);
    }
  }
  assert.ok(n > 100, `${n} actions`);
});

Deno.test("every rpc named by an action exists in the migrations and is granted to app_edge", () => {
  for (const [fn, acts] of Object.entries(registries)) {
    for (const [name, a] of Object.entries(acts)) {
      for (const r of a.rpcs) {
        assert.ok(allFns.has(r), `${fn}.${name}: app.${r} does not exist`);
        assert.ok(!isInternal(r), `${fn}.${name}: app.${r} is internal (not granted to app_edge)`);
      }
    }
  }
});

Deno.test("every edge-callable function is reachable through an action", () => {
  const used = new Set(Object.values(registries).flatMap((acts) => Object.values(acts).flatMap((a) => [...a.rpcs])));
  // granted but deliberately not exposed: pure helpers; the trigger function is only excluded from the grants by its return type
  const notExposed = new Set(["course_today", "rl_blocked", "enforce_makeup_booking_capacity"]);
  const missing = edgeCallable.filter((n) => !used.has(n) && !notExposed.has(n));
  assert.deepEqual(missing, [], `not exposed by any edge action: ${missing.join(", ")}`);
});

Deno.test("action names are unique within a function and instructor/student functions use the right auth", () => {
  for (const a of Object.values(studentApi)) assert.equal(a.auth, undefined);
  assert.equal(studentAuth.logout.auth, "student");
  assert.equal(instructorAuth["backup_codes.generate"].auth, "instructor");
  assert.equal(instructorAuth.login.auth, undefined);
});

Deno.test("config.toml sets verify_jwt per function", () => {
  const toml = Deno.readTextFileSync(new URL("../../config.toml", import.meta.url));
  const want: Record<string, boolean> = {
    "student-auth": false, "student-api": false, "student-booking": false, "instructor-auth": false,
    "instructor-api": true, "ai-insights": true, "super-admin": true,
  };
  for (const [name, v] of Object.entries(want)) {
    assert.ok(toml.includes(`[functions.${name}]\nverify_jwt = ${v}`), name);
    assert.ok(name in registries);
  }
});
