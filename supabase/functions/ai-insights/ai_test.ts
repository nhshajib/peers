import assert from "node:assert/strict";
import { callProvider, fetchModels, pseudonymise, runChain, safeModel } from "./ai.ts";

const good = { summary: "s", strengths: ["a"], improvements: ["b"], coaching_tips: ["c"], five_minute_exercise: "d" };
const gemini = (j: unknown) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(j) }] } }] });
const chat = (j: unknown) => ({ choices: [{ message: { content: "```json\n" + JSON.stringify(j) + "\n```" } }] });
const resp = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const input = { criteria: [], count: 2, averages: {}, comments: ["x"] };

Deno.test("pseudonymise masks roster names, emails and long numbers but not other words", () => {
  const mail = "kim" + "@" + "school.test";
  const out = pseudonymise(`Alexandra spoke well, Lee was shy. Mail ${mail} id 123456789 Leeds`, ["Alexandra", "Lee", "Jo"]);
  assert.equal(out, "[student] spoke well, [student] was shy. Mail [email] id [number] Leeds");
});

Deno.test("safeModel only accepts plain model ids", () => {
  assert.equal(safeModel("gemini", "models/gemini-x"), "gemini-x");
  assert.equal(safeModel("groq", "../../evil"), "llama-3.3-70b-versatile");
  assert.equal(safeModel("groq", undefined), "llama-3.3-70b-versatile");
});

Deno.test("chain: fixed hosts, key in header not URL, falls through to the next provider", async () => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const f = (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> });
    if (url.includes("generativelanguage")) return Promise.resolve(resp({}, 500));
    if (url.includes("openrouter")) return Promise.reject(new Error("timeout"));
    return Promise.resolve(resp(chat(good)));
  };
  const out = await runChain([
    { provider: "gemini", apiKey: "K1", model: "m1" },
    { provider: "openrouter", apiKey: "K2", model: "m2" },
    { provider: "groq", apiKey: "K3", model: "m3" },
  ], input, f);
  assert.ok(out.ok);
  assert.deepEqual(out.tried, ["gemini", "openrouter", "groq"]);
  assert.ok(calls[0].url.startsWith("https://generativelanguage.googleapis.com/"));
  assert.ok(!calls[0].url.includes("K1"));
  assert.equal(calls[0].headers["x-goog-api-key"], "K1");
  assert.ok(calls[1].url.startsWith("https://openrouter.ai/"));
  assert.ok(calls[2].url.startsWith("https://api.groq.com/"));
  assert.equal(calls[2].headers.authorization, "Bearer K3");
});

Deno.test("chain: total failure and invalid output report failure", async () => {
  const bad = (url: string) => Promise.resolve(url.includes("groq") ? resp(chat({ nope: 1 })) : resp({}, 429));
  const out = await runChain([{ provider: "gemini", apiKey: "a", model: "m" }, { provider: "groq", apiKey: "b", model: "m" }], input, bad);
  assert.equal(out.ok, false);
  assert.deepEqual(out.tried, ["gemini", "groq"]);
});

Deno.test("gemini output parses; model listing is filtered", async () => {
  const r = await callProvider("gemini", "k", "gemini-x", input, () => Promise.resolve(resp(gemini(good))));
  assert.equal(r.summary, "s");
  const list = await fetchModels("gemini", "k", () => Promise.resolve(resp({ models: [{ name: "models/g1", displayName: "G1" }, { name: "models/emb", supportedGenerationMethods: ["embed"] }] })));
  assert.deepEqual(list, [{ id: "g1", name: "G1" }]);
  const l2 = await fetchModels("groq", "k", () => Promise.resolve(resp({ data: [{ id: "a/b" }, { id: "bad id" }] })));
  assert.deepEqual(l2, [{ id: "a/b", name: "a/b" }]);
});
