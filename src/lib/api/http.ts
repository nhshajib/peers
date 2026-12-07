import { setServerTime } from "@/lib/serverClock";
import { deviceId } from "@/lib/deviceId";

/**
 * One call path for every edge function: POST {action, ...fields}, envelope
 * {ok,data,server_now} / {ok:false,error:{code,message,...}}. Every success
 * re-syncs the server clock, so holds and booking windows never trust the device.
 */

export type EdgeFunction =
  | "student-auth"
  | "student-api"
  | "student-booking"
  | "instructor-auth"
  | "instructor-api"
  | "ai-insights"
  | "super-admin";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly extras: Record<string, unknown>;
  readonly requestId?: string;

  constructor(status: number, code: string, message: string, extras: Record<string, unknown> = {}) {
    super(message || code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.extras = extras;
    this.requestId = typeof extras.request_id === "string" ? extras.request_id : undefined;
  }

  /** True for errors worth retrying automatically (network, timeouts, overload). */
  get transient(): boolean {
    return this.status === 0 || this.status === 503 || this.status === 504 || this.code === "busy";
  }
}

export function isApiError(e: unknown, code?: string): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
}

const BASE = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, "") ?? "";
const ANON = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? "";

export type AuthHeaders = { studentToken?: string | null; accessToken?: string | null };

type Listener = (err: ApiError, fn: EdgeFunction) => void;
const unauthorizedListeners = new Set<Listener>();

/** Called on every 401 so the right context can send the user back to sign-in. */
export function onUnauthorized(listener: Listener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

const DEFAULT_TIMEOUT_MS = 15_000;

export async function callEdge<T>(
  fn: EdgeFunction,
  action: string,
  fields: Record<string, unknown> = {},
  opts: AuthHeaders & { signal?: AbortSignal; timeoutMs?: number; keepalive?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json", apikey: ANON };
  if (opts.studentToken) {
    headers["x-student-session"] = opts.studentToken;
    headers["x-device-id"] = deviceId();
  }
  headers.authorization = `Bearer ${opts.accessToken || ANON}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException("timeout", "TimeoutError")), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const onAbort = () => ctrl.abort(opts.signal?.reason);
  opts.signal?.addEventListener("abort", onAbort, { once: true });

  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${BASE}/functions/v1/${fn}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ action, ...fields }),
      signal: ctrl.signal,
      // Lets a last request (release my holds) finish while the page unloads.
      keepalive: opts.keepalive || undefined,
    });
  } catch (e) {
    if (opts.signal?.aborted) throw e; // caller cancelled: let React Query see an AbortError
    const timedOut = (e as { name?: string })?.name === "TimeoutError" || ctrl.signal.reason?.name === "TimeoutError";
    throw new ApiError(0, timedOut ? "timeout" : "network_error", timedOut ? "The request took too long." : "You appear to be offline.");
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON (gateway error page) */
  }

  const env = body as { ok?: boolean; data?: T; server_now?: string; error?: { code?: string; message?: string } & Record<string, unknown> } | null;
  if (env?.server_now) setServerTime(env.server_now, started);

  if (res.ok && env?.ok === true) return env.data as T;

  const { code = `http_${res.status}`, message = "", ...extras } = env?.error ?? {};
  const err = new ApiError(res.status || 500, String(code), String(message), extras);
  if (res.status === 401) unauthorizedListeners.forEach((l) => l(err, fn));
  throw err;
}
