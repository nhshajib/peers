// HTTP errors and the mapping from database errors (SQLSTATE PFxxx) and business results to HTTP.

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message ?? code);
    this.name = "HttpError";
  }
}

export const fail = (status: number, code: string, message?: string, extra?: Record<string, unknown>): never => {
  throw new HttpError(status, code, message, extra);
};

/** Problems with our own configuration (missing/invalid secret). Reported as a generic 500, details only in logs. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const PF = /^PF(\d{3})$/;
export const PF_STATUSES = new Set([401, 403, 404, 409, 410, 422, 423, 429]);

/** Map a thrown database error to an HttpError. Never forwards SQL text, details or stack traces. */
export function mapPgError(e: unknown): HttpError {
  if (e instanceof HttpError) return e;
  const err = e as { code?: string; message?: string };
  const code = typeof err?.code === "string" ? err.code : "";
  const m = PF.exec(code);
  if (m) {
    const status = Number(m[1]);
    // the SQL side raises with message = machine code (e.g. 'slot_taken'); keep only a safe token
    const msg = typeof err.message === "string" && /^[a-z0-9_]{1,64}$/.test(err.message) ? err.message : `error_${status}`;
    return new HttpError(PF_STATUSES.has(status) ? status : 400, msg, msg);
  }
  if (code === "57014") return new HttpError(504, "timeout", "The request took too long");
  if (code === "40P01" || code === "40001") return new HttpError(503, "busy", "Please retry");
  if (code === "22P02" || code === "22007" || code === "22008" || code === "22023" || code === "23514") {
    return new HttpError(422, "invalid_input", "Invalid input");
  }
  if (code === "23505") return new HttpError(409, "conflict", "Conflict");
  if (code === "42501") return new HttpError(500, "internal_error", "Internal error"); // privilege problem: operator issue
  return new HttpError(500, "internal_error", "Internal error");
}

/** HTTP status for `{ok:false, code}` results that RPCs RETURN (so that counters commit) instead of raising. */
const BUSINESS_STATUS: Record<string, number> = {
  invalid_credentials: 401,
  locked: 423,
  ip_throttled: 429,
  ip_blocked: 429,
  rate_limited: 429,
  sign_in_disabled: 423,
  already_claimed: 409,
  claim_code_invalid: 403,
  invalid_code: 403,
  checkin_closed: 410,
  not_checked_in: 403,
};
export const businessStatus = (code: string): number => BUSINESS_STATUS[code] ?? 400;

/** If an RPC result is a returned failure `{ok:false, code, ...}`, convert it to an HttpError (extras kept, e.g. locked_until). */
export function businessFailure(r: unknown): HttpError | null {
  if (r && typeof r === "object" && !Array.isArray(r)) {
    const o = r as Record<string, unknown>;
    if (o.ok === false && typeof o.code === "string") {
      const { ok: _ok, code, ...extra } = o;
      return new HttpError(businessStatus(code), code, code, extra);
    }
  }
  return null;
}
