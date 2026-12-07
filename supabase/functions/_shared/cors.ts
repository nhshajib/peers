// CORS allow-list from ALLOWED_ORIGINS (comma separated, exact origins). Empty list = no browser origin is allowed.
export const ALLOW_HEADERS = "authorization, content-type, x-student-session, x-device-id, apikey, x-client-info";

export function allowedOrigins(env: (k: string) => string | undefined = (k) => Deno.env.get(k)): string[] {
  return (env("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter((s) => s.length > 0 && s !== "*");
}

export interface CorsResult {
  /** false when an Origin header is present but not allow-listed */
  allowed: boolean;
  headers: Record<string, string>;
}

export function checkCors(req: Request, origins = allowedOrigins()): CorsResult {
  const origin = req.headers.get("origin");
  const base: Record<string, string> = { vary: "Origin" };
  if (!origin) return { allowed: true, headers: base }; // not a browser (curl, server to server)
  if (!origins.includes(origin)) return { allowed: false, headers: base };
  return {
    allowed: true,
    headers: {
      ...base,
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": ALLOW_HEADERS,
      "access-control-expose-headers": "x-request-id",
      "access-control-max-age": "86400",
    },
  };
}
