-- 2200: let the edge functions drop to the least-privilege role.
-- Supabase injects SUPABASE_DB_URL into every edge function; it connects as `postgres`. Each request then runs
--   begin; set local role app_edge; set local statement_timeout = '10s'; <one app.* call>; commit;
-- so the function only ever holds EXECUTE on the entry points listed in 2000 (no table access at all).
-- `set role` needs membership. Idempotent: granting an existing membership is a no-op.
grant app_edge to postgres;
