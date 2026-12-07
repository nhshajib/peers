-- Minimal Supabase stand-ins so the migrations run on plain Postgres 16/17.
-- TEST ONLY. Never apply this to a real Supabase project.

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role', 'supabase_auth_admin'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
  end loop;
  alter role service_role bypassrls;
end $$;

-- extensions live in their own schema, as on Supabase
create schema if not exists extensions;
grant usage on schema extensions to public;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- auth
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role, supabase_auth_admin;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
-- as on Supabase: the whole claim set of the request's JWT
create function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant execute on function auth.jwt() to anon, authenticated, service_role;
create table auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  factor_type text not null default 'totp',
  status text not null default 'unverified'
);

-- realtime: records calls so tests can assert on broadcasts
create schema if not exists realtime;
create table realtime.sent_log (
  id bigint generated always as identity primary key,
  payload jsonb, event text, topic text, is_private boolean, at timestamptz default now()
);
create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
returns void language sql as
$$ insert into realtime.sent_log (payload, event, topic, is_private) values (payload, event, topic, private) $$;

-- pg_cron
create schema if not exists cron;
create table cron.job (
  jobid bigint generated always as identity primary key,
  jobname text unique,
  schedule text not null,
  command text not null
);
create table cron.job_run_details (
  runid bigint generated always as identity primary key,
  jobid bigint, command text, status text,
  start_time timestamptz, end_time timestamptz
);
create function cron.schedule(job_name text, schedule text, command text)
returns bigint language plpgsql as $$
declare v bigint;
begin
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning jobid into v;
  return v;
end $$;

-- Supabase hands new public objects to the API roles by default; mimic it so the
-- migrations must revoke explicitly.
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
