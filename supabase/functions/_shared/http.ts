// POST-only {action, ...} router. Per-action strict Zod schemas, 64 KB body limit, CORS allow-list, no stack traces in responses.
import { z } from "./deps.ts";
import { checkCors } from "./cors.ts";
import { HttpError, ConfigError } from "./errors.ts";
import { instructorUser, studentToken } from "./auth.ts";
import type { InstructorUser } from "./auth.ts";
import { isIP } from "node:net";

export const MAX_BODY_BYTES = 64 * 1024;

export type AuthKind = "none" | "student" | "instructor";

export interface Ctx {
  req: Request;
  requestId: string;
  /** client IP (first hop of x-forwarded-for) or null */
  ip: string | null;
  ua: string;
  /** set when the action's auth is "student" (format checked; validity is checked in SQL) */
  token?: string;
  /** set when the action's auth is "instructor" (JWT verified with Supabase Auth) */
  user?: InstructorUser;
}

export interface Action {
  schema: z.ZodTypeAny;
  run: (ctx: Ctx, input: unknown) => Promise<unknown>;
  /** app.* functions this action may call (used by the registry tests) */
  rpcs: readonly string[];
  /** overrides the function default */
  auth?: AuthKind;
}
export type Actions = Record<string, Action>;

/** Build an action. The schema is always `.strict()`: unknown keys are rejected (mass-assignment guard). */
export function action<S extends z.ZodRawShape>(
  shape: S,
  rpcs: readonly string[],
  run: (ctx: Ctx, input: z.infer<z.ZodObject<S>>) => Promise<unknown>,
  auth?: AuthKind,
): Action {
  return { schema: z.object(shape).strict(), run: run as Action["run"], rpcs, auth };
}

export const requireToken = (ctx: Ctx): string => ctx.token!;
export const requireUser = (ctx: Ctx): InstructorUser => ctx.user!;

export function clientIp(req: Request): string | null {
  const xff = req.headers.get("x-forwarded-for");
  const first = xff?.split(",")[0]?.trim();
  const candidate = first || req.headers.get("x-real-ip")?.trim() || req.headers.get("cf-connecting-ip")?.trim() || "";
  return candidate && isIP(candidate) ? candidate : null;
}

async function readBody(req: Request): Promise<string> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large", "Request body too large");
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new HttpError(413, "payload_too_large", "Request body too large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.length;
  }
  return new TextDecoder().decode(all);
}

const json = (status: number, body: unknown, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export function zodMessage(e: z.ZodError): string {
  // paths and rule names only: never echo submitted values
  return e.issues.slice(0, 5).map((i) => `${i.path.join(".") || "body"}: ${i.code === "custom" ? i.message : i.code}`).join("; ");
}

export interface HandlerOptions {
  name: string;
  actions: Actions;
  /** default auth for actions that do not set their own */
  auth: AuthKind;
}

export function createHandler(opts: HandlerOptions): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const cors = checkCors(req);
    const h = { ...cors.headers, "x-request-id": requestId };
    const err = (e: HttpError) =>
      json(e.status, { ok: false, error: { code: e.code, message: e.message, ...e.extra, request_id: requestId } }, h);
    try {
      if (!cors.allowed) throw new HttpError(403, "origin_not_allowed", "Origin not allowed");
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
      if (req.method !== "POST") throw new HttpError(405, "method_not_allowed", "Use POST");
      if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
        throw new HttpError(415, "unsupported_media_type", "Content-Type must be application/json");
      }
      const raw = await readBody(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        throw new HttpError(400, "invalid_json", "Body is not valid JSON");
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "invalid_json", "Body must be an object");
      const { action: name, ...rest } = body as Record<string, unknown>;
      if (typeof name !== "string" || !Object.hasOwn(opts.actions, name)) {
        throw new HttpError(404, "unknown_action", "Unknown action");
      }
      const act = opts.actions[name];
      const parsed = act.schema.safeParse(rest);
      if (!parsed.success) throw new HttpError(422, "invalid_input", zodMessage(parsed.error));

      const ctx: Ctx = { req, requestId, ip: clientIp(req), ua: (req.headers.get("user-agent") ?? "").slice(0, 200) };
      const auth = act.auth ?? opts.auth;
      if (auth === "student") ctx.token = studentToken(req);
      else if (auth === "instructor") ctx.user = await instructorUser(req);

      const data = await act.run(ctx, parsed.data);
      const sn = (data as { server_now?: unknown } | null)?.server_now;
      return json(200, { ok: true, data, server_now: typeof sn === "string" ? sn : new Date().toISOString() }, h);
    } catch (e) {
      if (e instanceof HttpError) return err(e);
      // never leak details: log the class/code only (messages can embed data)
      const code = (e as { code?: string })?.code;
      console.error(JSON.stringify({ fn: opts.name, request_id: requestId, error: e instanceof ConfigError ? e.message : (e as Error)?.name, code }));
      return err(new HttpError(500, "internal_error", "Internal error"));
    }
  };
}

export function serve(opts: HandlerOptions): void {
  Deno.serve(createHandler(opts));
}
