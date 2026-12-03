import assert from "node:assert/strict";
import {
  fromHex, isWeakPin, keyBytes, normalizeUnivId, openBlob, pinProof, protectUnivId, seal, sealBlob, open, toBase64, toHex, univIdHmac,
} from "./crypto.ts";

const b64 = (n: number) => toBase64(new Uint8Array(32).fill(n));
const env = (o: Record<string, string>) => (k: string) => o[k];
const E = env({
  PIN_PEPPER: "p".repeat(40), UNIV_ID_KEY: b64(1), AI_KEY_SECRET: b64(2), VAULT_KEY: b64(3), UNIV_ID_HMAC_KEY: b64(4),
});

Deno.test("pinProof is deterministic, hex, 64 chars and bound to student and pin", async () => {
  const a = await pinProof("s1", "4829", E);
  assert.equal(a, await pinProof("s1", "4829", E));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, await pinProof("s2", "4829", E));
  assert.notEqual(a, await pinProof("s1", "4828", E));
  assert.notEqual(a, await pinProof("s1", "4829", env({ PIN_PEPPER: "q".repeat(40) })));
});

Deno.test("pinProof matches an independent HMAC-SHA256 computation (node:crypto)", async () => {
  const { createHmac } = await import("node:crypto");
  const want = createHmac("sha256", "p".repeat(40)).update("abc:4829").digest("hex");
  assert.equal(await pinProof("abc", "4829", E), want);
});

Deno.test("pinProof refuses a missing or short pepper", async () => {
  await assert.rejects(() => pinProof("s", "4829", env({})));
  await assert.rejects(() => pinProof("s", "4829", env({ PIN_PEPPER: "short" })));
});

Deno.test("AES-GCM blob round trip, tamper and wrong AAD fail", async () => {
  const s = await sealBlob("AI_KEY_SECRET", "sk-test-123", "ai-key:u:gemini", E);
  assert.equal(s.version, 1);
  assert.equal(await openBlob("AI_KEY_SECRET", 1, s.blob, "ai-key:u:gemini", E), "sk-test-123");
  await assert.rejects(() => openBlob("AI_KEY_SECRET", 1, s.blob, "ai-key:other:gemini", E));
  const bad = s.blob.slice();
  bad[bad.length - 1] ^= 1;
  await assert.rejects(() => openBlob("AI_KEY_SECRET", 1, bad, "ai-key:u:gemini", E));
  // different keys per purpose
  await assert.rejects(() => openBlob("VAULT_KEY", 1, s.blob, "ai-key:u:gemini", E));
});

Deno.test("nonces are random: same plaintext gives different ciphertext", async () => {
  const a = await sealBlob("VAULT_KEY", "x", "v", E);
  const b = await sealBlob("VAULT_KEY", "x", "v", E);
  assert.notDeepEqual(a.blob, b.blob);
});

Deno.test("separate nonce form (vault) round trips", async () => {
  const s = await seal("VAULT_KEY", "secret value", "vault:a", E);
  assert.equal(s.nonce.length, 12);
  assert.equal(await open("VAULT_KEY", s.version, s.nonce, s.ciphertext, "vault:a", E), "secret value");
});

Deno.test("key versions: old ciphertext stays readable after rotation", async () => {
  const old = await sealBlob("UNIV_ID_KEY", "123456789", "univ-id", E);
  const rotated = env({
    UNIV_ID_KEY: b64(9), UNIV_ID_KEY_VERSION: "2", UNIV_ID_KEY_V1: b64(1),
  });
  assert.equal(await openBlob("UNIV_ID_KEY", 1, old.blob, "univ-id", rotated), "123456789");
  const fresh = await sealBlob("UNIV_ID_KEY", "123456789", "univ-id", rotated);
  assert.equal(fresh.version, 2);
  assert.equal(await openBlob("UNIV_ID_KEY", 2, fresh.blob, "univ-id", rotated), "123456789");
  assert.throws(() => keyBytes("UNIV_ID_KEY", 3, rotated));
});

Deno.test("keys must be base64 of exactly 32 bytes", () => {
  assert.throws(() => keyBytes("VAULT_KEY", undefined, env({ VAULT_KEY: toBase64(new Uint8Array(16)) })));
  assert.throws(() => keyBytes("VAULT_KEY", undefined, env({})));
  assert.equal(keyBytes("VAULT_KEY", undefined, E).key.length, 32);
});

Deno.test("university id HMAC is normalised and keyed; protectUnivId returns hmac + ciphertext + version", async () => {
  const a = await univIdHmac(" 12 34-5678 ", E);
  assert.deepEqual(a, await univIdHmac("12345678", E));
  assert.notDeepEqual(a, await univIdHmac("12345678", env({ UNIV_ID_HMAC_KEY: b64(5) })));
  assert.equal(a.length, 32);
  assert.equal(normalizeUnivId("AB 12"), "ab12");
  const p = await protectUnivId("A12345678", E);
  assert.equal(await openBlob("UNIV_ID_KEY", p.keyVersion, p.ct, "univ-id", E), "a12345678");
});

Deno.test("hex helpers", () => {
  assert.equal(toHex(fromHex("00ff10")), "00ff10");
  assert.throws(() => fromHex("abc"));
  assert.throws(() => fromHex("zz"));
});

Deno.test("weak PIN list rejects repeats, runs and common choices", () => {
  const weak = ["0000", "1111", "9999", "1234", "4321", "0123", "3210", "6789", "9876", "7890", "1212", "2121", "1122", "2211",
    "2580", "1004", "6969", "1010", "2020", "1357", "2468", "5678", "8765", "3434", "7766", "abcd", "123", "12345", ""];
  for (const p of weak) assert.ok(isWeakPin(p), `${p} should be weak`);
});

Deno.test("weak PIN list accepts ordinary PINs", () => {
  for (const p of ["4829", "7391", "0573", "8264", "1946", "3057", "6120"]) assert.ok(!isWeakPin(p), `${p} should be fine`);
});

Deno.test("every ascending and descending run of 4 digits is weak", () => {
  for (let s = 0; s <= 6; s++) assert.ok(isWeakPin([s, s + 1, s + 2, s + 3].join("")));
  for (let s = 9; s >= 3; s--) assert.ok(isWeakPin([s, s - 1, s - 2, s - 3].join("")));
});
