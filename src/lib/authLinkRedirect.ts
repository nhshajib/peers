/**
 * Supabase Auth emails (invite, password recovery) link to the site root with the result
 * in the URL: `#access_token=...&type=invite`, `#...&type=recovery`, `?code=<uuid>` (PKCE)
 * or `#error=...&error_description=...` for an expired link. Before the router runs, send
 * any such URL to the set-password page, keeping the hash and query so supabase-js can
 * read the session there (and the page can explain an expired link).
 */
export const SET_PASSWORD_PATH = "/instructor/reset-password";

/** Pages that already read auth links themselves. */
const HANDLERS = [SET_PASSWORD_PATH, "/instructor/email-verified"];
const LINK_TYPES = new Set(["invite", "recovery"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Loc = { pathname: string; search: string; hash: string };

/** The URL to move to, or null to leave the address alone. Pure, for tests. */
export function authLinkTarget({ pathname, search, hash }: Loc): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (HANDLERS.includes(path)) return null;

  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const q = new URLSearchParams(search.replace(/^\?/, ""));
  const type = h.get("type") ?? q.get("type");

  const isLink =
    (type !== null && LINK_TYPES.has(type)) ||
    h.has("error_description") ||
    q.has("error_description") ||
    // PKCE code exchange lands on the root only; other pages never use a bare uuid `code`.
    (path === "/" && UUID.test(q.get("code") ?? ""));

  return isLink ? `${SET_PASSWORD_PATH}${search}${hash}` : null;
}

/** Run once at startup, before the router reads the address. */
export function redirectAuthLink(w: Pick<Window, "location" | "history"> = window) {
  const to = authLinkTarget(w.location);
  if (to) w.history.replaceState(null, "", to);
}
