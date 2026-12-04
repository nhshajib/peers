import { AuthClient } from "@supabase/auth-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!url || !anonKey) {
  console.error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY");
}

const base = (url ?? "http://localhost").replace(/\/+$/, "");
const key = anonKey ?? "missing";

/**
 * The app only uses Supabase Auth from the browser (the database is reached through the
 * edge functions), so this is the auth client alone: about a quarter of the full
 * supabase-js bundle, which would also carry realtime, storage and postgrest.
 * Same options and headers as `createClient(url, key, { auth })` would use.
 */
export const supabase = {
  auth: new AuthClient({
    url: `${base}/auth/v1`,
    headers: { Authorization: `Bearer ${key}`, apikey: key },
    storageKey: "pf-instructor-auth",
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  }),
};
