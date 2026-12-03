-- 0100: extensions, schemas, roles.
-- `app`   = SECURITY DEFINER RPCs, reachable only by the edge role (never exposed to the API).
-- `authz` = RLS helper functions for instructor reads through PostgREST.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- pg_cron is enabled by the platform on Supabase; only create it when the server offers it
-- and no cron schema exists yet.
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension pg_cron;
  end if;
end $$;

create schema if not exists app;
create schema if not exists authz;

revoke all on schema app from public, anon, authenticated;
revoke all on schema authz from public, anon;
grant usage on schema authz to authenticated;

-- The edge functions connect as app_edge. NOLOGIN here; the owner runs
--   alter role app_edge login password '...'
-- out of band. It has USAGE on schema app only and no table privileges.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_edge') then
    create role app_edge nologin;
  end if;
end $$;
alter role app_edge set statement_timeout = '15s';
alter role app_edge set idle_in_transaction_session_timeout = '30s';

grant usage on schema app to app_edge, supabase_auth_admin;
