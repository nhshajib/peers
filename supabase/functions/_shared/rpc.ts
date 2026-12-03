// Calls to app.<fn>. Named notation (p_x => $n::type) so optional parameters can simply be left out and
// SQL defaults apply. Every call is one transaction as role app_edge; deadlocks/serialization failures retry once.
import { withEdgeTx } from "./db.ts";
import { businessFailure, HttpError, mapPgError } from "./errors.ts";

export { businessFailure, mapPgError };

export type PgType =
  | "text" | "uuid" | "int" | "bool" | "date" | "jsonb" | "bytea" | "inet" | "interval"
  | "uuid[]" | "text[]" | "date[]";
export interface Arg {
  t: PgType;
  v: unknown;
}

/** Typed argument constructors. `undefined` values are omitted from the call (the SQL default applies); `null` is passed as NULL. */
export const A = {
  text: (v: string | null | undefined): Arg => ({ t: "text", v }),
  uuid: (v: string | null | undefined): Arg => ({ t: "uuid", v }),
  int: (v: number | null | undefined): Arg => ({ t: "int", v }),
  bool: (v: boolean | null | undefined): Arg => ({ t: "bool", v }),
  date: (v: string | null | undefined): Arg => ({ t: "date", v }),
  jsonb: (v: unknown): Arg => ({ t: "jsonb", v }),
  bytea: (v: Uint8Array | null | undefined): Arg => ({ t: "bytea", v }),
  inet: (v: string | null | undefined): Arg => ({ t: "inet", v }),
  interval: (v: string | null | undefined): Arg => ({ t: "interval", v }),
  uuids: (v: string[] | null | undefined): Arg => ({ t: "uuid[]", v }),
  texts: (v: string[] | null | undefined): Arg => ({ t: "text[]", v }),
  dates: (v: string[] | null | undefined): Arg => ({ t: "date[]", v }),
};
export type RpcArgs = Record<string, Arg | undefined>;

const FN = /^[a-z][a-z0-9_]*$/;
const PARAM = /^p_[a-z0-9_]+$/;

const arrayLiteral = (items: string[]) => "{" + items.map((s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",") + "}";

export function toPgParam(a: Arg): string | null {
  const v = a.v;
  if (v === null) return null;
  switch (a.t) {
    case "jsonb":
      return JSON.stringify(v);
    case "bytea":
      return "\\x" + Array.from(v as Uint8Array, (b) => b.toString(16).padStart(2, "0")).join("");
    case "uuid[]":
    case "text[]":
    case "date[]":
      return arrayLiteral(v as string[]);
    case "bool":
      return (v as boolean) ? "true" : "false";
    default:
      return String(v);
  }
}

export function buildCall(fn: string, args: RpcArgs): { text: string; params: (string | null)[] } {
  if (!FN.test(fn)) throw new Error(`bad rpc name ${fn}`);
  const parts: string[] = [];
  const params: (string | null)[] = [];
  for (const [name, a] of Object.entries(args)) {
    if (a === undefined || a.v === undefined) continue;
    if (!PARAM.test(name)) throw new Error(`bad rpc param ${name}`);
    params.push(toPgParam(a));
    // via text: postgres-js would otherwise re-encode strings for jsonb/bytea/array typed parameters
    parts.push(`${name} => $${params.length}::text::${a.t}`);
  }
  return { text: `select app.${fn}(${parts.join(", ")}) as r`, params };
}

const RETRYABLE = new Set(["40P01", "40001"]);

/** Call one app.* function. Returns the raw result (RETURNED failures like {ok:false,code} are NOT converted). */
export async function rpcRaw(fn: string, args: RpcArgs = {}): Promise<unknown> {
  const { text, params } = buildCall(fn, args);
  for (let attempt = 0;; attempt++) {
    try {
      return await withEdgeTx(async (tx) => {
        const rows = await tx.unsafe(text, params);
        return rows[0]?.r ?? null;
      });
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (attempt === 0 && code && RETRYABLE.has(code)) {
        await new Promise((r) => setTimeout(r, 25 + Math.random() * 50));
        continue;
      }
      throw mapPgError(e);
    }
  }
}

/** Call one app.* function; raised errors AND returned `{ok:false,code}` failures become HttpErrors. */
export async function rpc(fn: string, args: RpcArgs = {}): Promise<unknown> {
  const r = await rpcRaw(fn, args);
  const bf = businessFailure(r);
  if (bf) throw bf;
  return r;
}

/** Edge-side rate limit through app.rl_hit (one counter per scope+key). Throws 429 when blocked. */
export async function rateLimit(
  scope: string, key: string | null, limit: number, windowSql: string, blockSql: string,
): Promise<void> {
  const ok = await rpcRaw("rl_hit", {
    p_scope: A.text(scope), p_key: A.text(key ?? "unknown"), p_limit: A.int(limit),
    p_window: A.interval(windowSql), p_block: A.interval(blockSql),
  });
  if (ok !== true) {
    throw new HttpError(429, "rate_limited", "Too many requests. Try again later.");
  }
}
