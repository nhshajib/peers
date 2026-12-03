// Edge-side cryptography. Keys are base64 32-byte secrets in env vars; nothing here is stored or logged.
import { ConfigError } from "./errors.ts";
export { isWeakPin } from "./weak_pins.ts";

const enc = new TextEncoder();
const dec = new TextDecoder();

export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export function fromHex(h: string): Uint8Array {
  if (h.length % 2 !== 0 || /[^0-9a-f]/i.test(h)) throw new Error("bad hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}
export function fromBase64(s: string): Uint8Array {
  const bin = atob(s.trim().replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
export const toBase64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));

type Env = (k: string) => string | undefined;
const defaultEnv: Env = (k) => Deno.env.get(k);

// ---- HMAC ------------------------------------------------------------------------------------------------------
export async function hmacSha256(key: Uint8Array | string, message: string): Promise<Uint8Array> {
  const raw = typeof key === "string" ? enc.encode(key) : key;
  const k = await crypto.subtle.importKey("raw", raw as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

/** PIN proof = hex(HMAC-SHA256(PIN_PEPPER, `${student_id}:${pin}`)). The raw PIN never reaches the database. */
export async function pinProof(studentId: string, pin: string, env: Env = defaultEnv): Promise<string> {
  const pepper = env("PIN_PEPPER");
  if (!pepper || pepper.length < 32) throw new ConfigError("PIN_PEPPER missing or shorter than 32 characters");
  return toHex(await hmacSha256(pepper, `${studentId}:${pin}`));
}

// ---- keyring ---------------------------------------------------------------------------------------------------
export type KeyName = "UNIV_ID_KEY" | "AI_KEY_SECRET" | "VAULT_KEY";

/**
 * Key versions: env NAME is the CURRENT key; NAME_VERSION (default 1) is its version number.
 * Retired keys stay readable as NAME_V<n>. Rotating = set NAME_V<old>=old value, NAME=new key, NAME_VERSION=<old+1>,
 * then re-encrypt rows lazily.
 */
export function keyBytes(name: KeyName, version?: number, env: Env = defaultEnv): { key: Uint8Array; version: number } {
  const current = Number(env(`${name}_VERSION`) ?? "1");
  if (!Number.isInteger(current) || current < 1) throw new ConfigError(`${name}_VERSION invalid`);
  const v = version ?? current;
  const raw = v === current ? env(name) : env(`${name}_V${v}`);
  if (!raw) throw new ConfigError(`${v === current ? name : `${name}_V${v}`} is not set`);
  let key: Uint8Array;
  try {
    key = fromBase64(raw);
  } catch {
    throw new ConfigError(`${name} is not valid base64`);
  }
  if (key.length !== 32) throw new ConfigError(`${name} must decode to 32 bytes (openssl rand -base64 32)`);
  return { key, version: v };
}

async function aesKey(name: KeyName, version: number | undefined, env: Env) {
  const { key, version: v } = keyBytes(name, version, env);
  return { k: await crypto.subtle.importKey("raw", key as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]), version: v };
}

export interface Sealed {
  nonce: Uint8Array; // 12 bytes
  ciphertext: Uint8Array; // includes the 16-byte GCM tag
  version: number;
}

/** AES-256-GCM. `aad` binds the ciphertext to its context (user, provider, label) so rows cannot be swapped. */
export async function seal(name: KeyName, plaintext: string, aad: string, env: Env = defaultEnv): Promise<Sealed> {
  const { k, version } = await aesKey(name, undefined, env);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: enc.encode(aad) }, k, enc.encode(plaintext)));
  return { nonce, ciphertext: ct, version };
}

export async function open(
  name: KeyName, version: number, nonce: Uint8Array, ciphertext: Uint8Array, aad: string, env: Env = defaultEnv,
): Promise<string> {
  const { k } = await aesKey(name, version, env);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce as BufferSource, additionalData: enc.encode(aad) }, k, ciphertext as BufferSource);
  return dec.decode(pt);
}

/** Single blob = nonce(12) || ciphertext+tag. Used where the table has one bytea column (university id, AI key). */
export async function sealBlob(name: KeyName, plaintext: string, aad: string, env: Env = defaultEnv) {
  const s = await seal(name, plaintext, aad, env);
  const blob = new Uint8Array(12 + s.ciphertext.length);
  blob.set(s.nonce, 0);
  blob.set(s.ciphertext, 12);
  return { blob, version: s.version };
}
export async function openBlob(name: KeyName, version: number, blob: Uint8Array, aad: string, env: Env = defaultEnv): Promise<string> {
  if (blob.length < 12 + 16) throw new Error("ciphertext too short");
  return await open(name, version, blob.slice(0, 12), blob.slice(12), aad, env);
}

// ---- university id ---------------------------------------------------------------------------------------------
export const UNIV_AAD = "univ-id";
export const normalizeUnivId = (s: string) => s.normalize("NFKC").trim().toLowerCase().replace(/[\s-]+/g, "");

/** Keyed hash for duplicate detection and lookup. Not reversible without UNIV_ID_HMAC_KEY (9-digit ids are brute-forceable unkeyed). */
export async function univIdHmac(univId: string, env: Env = defaultEnv): Promise<Uint8Array> {
  const raw = env("UNIV_ID_HMAC_KEY");
  if (!raw) throw new ConfigError("UNIV_ID_HMAC_KEY is not set");
  const key = fromBase64(raw);
  if (key.length !== 32) throw new ConfigError("UNIV_ID_HMAC_KEY must decode to 32 bytes");
  return await hmacSha256(key, normalizeUnivId(univId));
}

/** What the roster RPCs want: HMAC (bytea), AES-GCM blob (bytea) and key version. */
export async function protectUnivId(univId: string, env: Env = defaultEnv) {
  const clean = normalizeUnivId(univId);
  const [hmac, sealed] = await Promise.all([univIdHmac(clean, env), sealBlob("UNIV_ID_KEY", clean, UNIV_AAD, env)]);
  return { hmac, ct: sealed.blob, keyVersion: sealed.version };
}
