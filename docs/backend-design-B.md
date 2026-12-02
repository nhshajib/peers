# PeerFeedback backend design B (senior-backend)

Target: new empty Supabase project (Postgres 17, Auth, Edge Functions on Deno, Realtime). Nothing here is applied; this is a design only.
Theme: put every invariant in Postgres (constraints, composite FKs, triggers, `SECURITY DEFINER` RPCs), keep edge functions thin (validation, secrets, crypto, third-party calls, error mapping), and replace the blueprint's replayable `pin_hash` with server-issued student sessions.

## 0. Assumptions to confirm against the live site

The blueprint is silent or ambiguous on these. Each has a default here, and each is a one-line change.
- Rating scale is 1 to 5 (`smallint check between 1 and 5`). Labels and criteria live in `section_feedback_config`.
- `sequential_day_lock` means a date opens for booking only when no earlier future date for that speech type still has an open slot.
- A missing key in `makeup_capacity_limits` means unlimited. An explicit `0` means closed.
- A waitlist promotion is automatic and notifies the student. Student cancel and reschedule are allowed only while the booking window is open. Instructors can always do both.
- Moderation hiding feedback does not remove the reviewer's participation day.
- Backup codes (blueprint 7.9) are one-time recovery codes for the instructor's TOTP factor. The "admin recovery vault" is a super-admin-only store of AES-GCM encrypted secrets with audited reveal.

## 1. Key decisions and why

| # | Decision | Divergence from blueprint and reason |
|---|---|---|
| 1 | 28 edge functions become 7: `student-auth`, `student-api`, `student-booking`, `instructor-api`, `instructor-auth`, `ai-insights`, `super-admin`. | Each is a thin action router (Zod schema, then one RPC). Business logic lives in `app.*` Postgres functions. Fewer deploys, one place per rule, and transactional atomicity for free. Old-to-new mapping is in section 5. |
| 2 | All authorization is inside the RPCs. Each takes `p_token` (student) or `p_user` (instructor) and re-checks identity and ownership in SQL. | In the blueprint every one of 28 handlers must remember to check ownership. Here a handler that forgets cannot do anything, because the RPC has no unchecked entry point. |
| 3 | Edge functions connect through a least-privilege role `app_edge` (`APP_DB_URL`, postgres-js, `prepare:false`, pooler port 6543). It has `USAGE` on schema `app` only and no table grants. | Keeps the blueprint's direct-Postgres rule (no PostgREST 500s on lock columns) without running as the `postgres` superuser. A compromised function cannot run `select * from students_roster`. |
| 4 | `app` (RPCs, service use only) and `authz` (RLS helpers) are not in the PostgREST exposed-schemas list. | Nothing in `app` is reachable from the browser. Instructor reads go through PostgREST under RLS, and every instructor write goes through `instructor-api` (single choke point, audited). |
| 5 | Secrets are split off roster rows into tables with RLS on and no policies: `student_credentials`, `roster_private`, `instructor_ai_keys`, `admin_vault_credentials`. | RLS is row-level, not column-level. Instructors can read `students_roster` safely because PIN hashes and encrypted university IDs are not in it. |
| 6 | Student sessions are opaque server-issued tokens (section 6). `pin_hash` is removed from the client. | Fixes the biggest weakness of the blueprint. |
| 7 | Foreign keys use IDs, not names. Feedback and schedule point at roster IDs. Make-up limits are keyed by an immutable `speech_types.slug`. | Name corrections and speech-type renames cannot orphan data. Composite FKs `(id, section_id)` make cross-section rows impossible without triggers. |
| 8 | Bookings are soft-cancelled (`status`). A generated `slot_key` with a deferrable unique constraint enforces one active booking per slot. | Keeps history and confirmation codes. The deferrable constraint allows an atomic two-booking swap (`admin_force_swap`). |
| 9 | The four rate-limit tables become one `rate_limits(scope,key)` table with one atomic upsert function, plus `security_events` as the audit log. | Same behaviour (5 PIN misses gives 24h, 7-day instructor IP block) with one code path to test. |
| 10 | `cascade_delete_section_data` becomes declarative `ON DELETE CASCADE` on every child FK, plus an audit-only BEFORE DELETE trigger and a catalog test. | A trigger can be forgotten for a new table. An FK cannot. |
| 11 | Realtime for students uses database broadcast (`realtime.send`) with minimal payloads, not `postgres_changes`. | Students have no JWT, so RLS-based replication would show them nothing. Broadcast carries no PII (slot id and status only), and the client refetches through the API. Polling stays as the fallback, as in the blueprint. |
| 12 | University IDs: AES-256-GCM encryption in the edge function (`UNIV_ID_KEY`, with a `key_version` column) and a keyed HMAC-SHA256 for lookup and dedupe (`UNIV_ID_HMAC_KEY`). | The blueprint says SHA-256 plus pgcrypto. A plain SHA-256 of a 9-digit ID is brute-forceable in seconds. Passing the key as a SQL parameter also risks it appearing in `pg_stat_statements` or logs. |
| 13 | Instructor lockout is enforced in a Supabase Auth password-verification hook, with a login proxy in `instructor-auth`. | The blueprint sequences "check lockout, then call signInWithPassword" in the client, so it is bypassable by calling the Auth endpoint directly. |
| 14 | `speech_types.is_makeup` flag replaces matching the string "Make-up Speech". | Robust to renames. |

Conventions:
- Error contract. RPCs raise with SQLSTATE `PF<http>` (e.g. `PF409`) and a machine code as the message (`slot_taken`). The edge maps this to `{ok:false,error:{code,message}}` with that HTTP status. Auth-failure paths (wrong PIN) do not raise, because a raise would roll back the failure counter. They return `jsonb {ok:false,code,...}`.
- Time. `app.course_today()` is the New York date. Windows (`opens_at`, `closes_at`, `lock_expires_at`) are `timestamptz` compared to `now()` in SQL. Every response that carries holds includes `server_now`.
- Edge functions retry once on SQLSTATE `40P01` or `40001`.
- Extensions: `pgcrypto`, `pg_trgm`, `pg_cron`. They sit in `extensions`, so SQL inside `SECURITY DEFINER` functions (`search_path=''`) schema-qualifies `extensions.crypt` and so on.

## 2. Tables

All PKs are `uuid default gen_random_uuid()` unless noted. All tables have `created_at timestamptz not null default now()`. Tables marked (u) also have `updated_at` maintained by `app.touch_updated_at()`.

| Table | Columns (type, constraints) | Indexes and FKs |
|---|---|---|
| `semesters` (u) | `name text unique not null`, `starts_on date`, `ends_on date`, `is_current bool not null default false` | `unique ((true)) where is_current` (one current). |
| `speech_types` (u) | `slug text unique not null check (slug ~ '^[a-z0-9-]+$')`, `name text not null`, `is_makeup bool not null default false`, `sort_order int default 0`, `is_active bool default true`, `owner_id uuid null` (null means global seed) | FK `owner_id` to `auth.users` on delete cascade. `unique (owner_id, name) nulls not distinct`. |
| `instructor_profiles` (u) | `user_id uuid pk`, `display_name text not null`, `time_zone text default 'America/New_York'`, `ai_provider_order text[] default '{gemini,openrouter,groq}'`, `ai_models jsonb default '{}'` | FK `user_id` to `auth.users` on delete cascade. |
| `instructor_ai_keys` | `user_id uuid`, `provider text check in (gemini,openrouter,groq)`, `ciphertext bytea not null`, `key_hint text` (last 4), `key_version int` | PK `(user_id, provider)`. FK to `auth.users` cascade. RLS on, no policy. |
| `allowed_instructors` | `email text pk check (email = lower(email))`, `is_super_admin bool default false`, `invited_by uuid`, `accepted_user_id uuid unique`, `accepted_at`, `revoked_at` | FK `accepted_user_id` to `auth.users` on delete set null (the row stays, so a revoked email cannot re-register). |
| `instructor_backup_codes` | `user_id uuid`, `code_hash text` (bcrypt), `used_at` | Index `(user_id) where used_at is null`. FK to `auth.users` cascade. No policy. |
| `sections` (u) | `instructor_id uuid not null`, `semester_id uuid not null`, `name text not null`, `student_view_fields jsonb default '{}'`, `require_claim_code bool default false`, `sign_in_enabled bool default true` | FKs: `instructor_id` to `auth.users` cascade, `semester_id` to `semesters` restrict. `unique (instructor_id, semester_id, name)`. Index `(instructor_id)`, `(semester_id)`. |
| `students_roster` (u) | `section_id uuid not null`, `first_name text not null`, `last_name text not null`, `name_key text generated always as (lower(btrim(first_name)||' '||btrim(last_name))) stored`, `is_active bool default true`, `claimed_at timestamptz` | FK `section_id` cascade. `unique (section_id, name_key)`. `unique (id, section_id)` (composite-FK target). GIN trigram index on `name_key`. |
| `student_credentials` | `student_id uuid pk`, `pin_hash text` (bcrypt of HMAC proof; null means unclaimed), `pin_version int not null default 0`, `failed_count smallint default 0`, `last_failed_at`, `locked_until timestamptz`, `claim_code_hash text`, `claim_code_expires_at` | FK `student_id` to `students_roster` cascade. No policy. |
| `roster_private` | `student_id uuid pk`, `univ_id_hmac bytea not null`, `univ_id_ct bytea not null`, `key_version int` | FK cascade. `section_id uuid not null` (denormalised by the import RPC), `unique (section_id, univ_id_hmac)`. No policy. |
| `student_sessions` | `student_id`, `token_hash bytea unique not null` (sha256 of the 256-bit token), `pin_version int not null`, `expires_at timestamptz not null`, `last_seen_at`, `revoked_at`, `ip inet`, `user_agent text` | FK cascade. Index `(student_id)`, `(expires_at)`. No policy. |
| `presenter_schedule` (u) | `section_id`, `student_id`, `speech_type_id`, `scheduled_date date not null`, `presentation_order int not null`, `published_at` | FK `(student_id, section_id)` to roster `(id, section_id)` cascade. `unique (section_id, speech_type_id, scheduled_date, student_id)`. `unique (section_id, speech_type_id, scheduled_date, presentation_order) deferrable initially deferred` (reorder swaps). Index `(section_id, scheduled_date)`. |
| `access_codes` | `section_id`, `code_type text default 'submit' check in ('submit')`, `code text not null check (code ~ '^[A-HJ-NP-Z2-9]{6}$')`, `speech_type_id`, `valid_on date not null`, `expires_at timestamptz not null`, `active bool default true` | FK section cascade. `unique (section_id, code_type, valid_on, speech_type_id)`. `unique (section_id, code)`. Index `(expires_at) where active`. |
| `section_feedback_config` (u) | `section_id uuid pk`, `criteria jsonb not null` (array of 5 `{key,label,description}`), `scale_min smallint default 1`, `scale_max smallint default 5` | FK cascade. |
| `peer_feedback` (u) | `section_id`, `speech_type_id`, `reviewer_id`, `presenter_id`, `feedback_date date not null default app.course_today()`, `preparation, nonverbals, clarity, interest, dynamism smallint not null check between 1 and 5`, `comments text check (length <= 2000)`, `comments_filtered bool`, `feedback_released bool default false`, `released_at`, `hidden bool default false`, `flagged bool`, `flag_reason text`, `reported bool`, `report_reason text`, `reported_by uuid`, `moderated_by uuid`, `moderated_at` | Composite FKs `(reviewer_id, section_id)` and `(presenter_id, section_id)` to roster cascade. `check (reviewer_id <> presenter_id)`. `unique (reviewer_id, presenter_id, speech_type_id)` (duplicate guard). Indexes: `(reviewer_id, feedback_date)` (grade), `(presenter_id) where feedback_released and not hidden`, `(section_id, flagged) where flagged or reported`. |
| `slot_booking_config` (u) | `section_id`, `speech_type_id`, `enabled bool default false`, `opens_at timestamptz`, `closes_at timestamptz`, `max_slots_per_student int default 1 check >= 1`, `hold_seconds int default 120 check between 30 and 900`, `allow_multi_slot bool default false`, `sequential_day_lock bool default false`, `makeup_capacity_limits jsonb not null default '{}' check (app.valid_limits(...))` | `unique (section_id, speech_type_id)`. `check (closes_at > opens_at)`. FK section cascade, type restrict. |
| `booking_slots` (u) | `section_id`, `speech_type_id`, `slot_date date not null`, `slot_number int not null check > 0`, `status text default 'available' check in (available,locked,booked)`, `locked_by_student_id uuid`, `locked_by_session_id uuid`, `locked_at`, `lock_expires_at` | `unique (section_id, speech_type_id, slot_date, slot_number)`. `unique (id, section_id, speech_type_id)` (composite-FK target). `check ((status='locked') = (lock_expires_at is not null))`. Indexes: `(section_id, speech_type_id, slot_date) where status <> 'booked'`, `(lock_expires_at) where status='locked'`, `(locked_by_session_id) where status='locked'`. FK section cascade. FK `locked_by_student_id` to roster on delete set null. |
| `slot_bookings` (u) | `slot_id`, `section_id`, `speech_type_id`, `student_id`, `status text default 'active' check in (active,cancelled)`, `missed_speech_types text[] not null default '{}'` (slugs), `confirmation_code text unique not null`, `booked_by text check in (student,instructor,auto_assign,waitlist)`, `cancelled_at`, `slot_key uuid generated always as (case when status='active' then slot_id end) stored` | `constraint slot_bookings_slot_key_uk unique (slot_key) deferrable initially immediate`. Composite FKs `(slot_id, section_id, speech_type_id)` to slots cascade and `(student_id, section_id)` to roster cascade. `unique (student_id, (missed_speech_types[1])) where status='active' and cardinality(missed_speech_types)=1` (no duplicate original type, backing the trigger). Index `(student_id) where status='active'`, `(section_id, speech_type_id) where status='active'`. |
| `swap_waitlist` | `section_id`, `speech_type_id`, `student_id`, `desired_date date`, `current_booking_id uuid null`, `status text default 'waiting' check in (waiting,promoted,fulfilled,expired,left)`, `promoted_slot_id`, `resolved_at` | `check (current_booking_id is null or desired_date is not null)`. FK student composite cascade, FK `current_booking_id` to bookings on delete set null. `unique (student_id, speech_type_id, desired_date) where status='waiting'`. Mover index `(section_id, speech_type_id, created_at, id) where status='waiting'`. |
| `swap_notifications` | `student_id`, `section_id`, `kind text`, `payload jsonb`, `read_at` | Index `(student_id, created_at desc)`. FK cascade. |
| `student_messages` | `section_id`, `student_id`, `sender_role text check in (student,instructor)`, `parent_id uuid`, `subject text check (length <= 200)`, `body text not null check (length between 1 and 4000)`, `read_at` | Index `(section_id, created_at desc)`, `(student_id, created_at desc)`. FK composite cascade, `parent_id` to self cascade. |
| `pin_reset_requests` | `student_id`, `section_id`, `status text default 'pending' check in (pending,completed,rejected)`, `note text`, `handled_by`, `handled_at` | `unique (student_id) where status='pending'`. Index `(section_id, status)`. |
| `name_correction_requests` | `section_id`, `student_id null`, `typed_name text`, `requested_first`, `requested_last`, `reason`, `status`, `handled_by`, `handled_at` | Index `(section_id, status)`. FK section cascade. |
| `site_legal_versions` | `doc_type text check in (privacy,terms)`, `version int`, `body_md text`, `published_by`, `published_at` | `unique (doc_type, version)`. |
| `site_legal_current` | `doc_type text pk`, `version_id uuid` | FK to versions restrict. |
| `rate_limits` | `scope text`, `key text`, `window_start timestamptz`, `hits int`, `blocked_until timestamptz` | PK `(scope, key)`. Index `(window_start)`. |
| `security_events` | `id bigint identity`, `at`, `actor_kind text`, `actor_id uuid`, `event text`, `ip inet`, `meta jsonb` | Index `(event, at desc)`. |
| `admin_vault_credentials` | `label text unique`, `ciphertext bytea`, `nonce bytea`, `key_version int`, `created_by`, `last_revealed_at` | No policy. |
| `ai_insight_runs` | `section_id`, `requested_by`, `provider`, `model`, `result jsonb`, `scope jsonb` | Index `(section_id, created_at desc)`. |

Cascade graph. Deleting a `sections` row cascades to: roster (then credentials, roster_private, sessions, feedback, bookings, waitlist, notifications, messages, requests), schedule, codes, feedback config, booking config, slots (then bookings), AI runs. Deleting `auth.users` cascades to profiles, AI keys, backup codes and sections.

## 3. RLS approach and helpers

Principles:
- RLS is enabled on every table. `anon` and `authenticated` get no table privileges except the explicit `SELECT` grants below. There are no INSERT, UPDATE or DELETE policies anywhere, so a browser can never write a table. Writes happen through `app.*` RPCs.
- Students have no database identity. Student-facing data is returned only by `app` RPCs through `student-*` functions, with explicit field allow-lists (no `select *`).
- Secrets tables have RLS on and zero policies, with grants revoked.

| Table | Policy for `authenticated` (SELECT only) |
|---|---|
| `sections`, `students_roster`, `presenter_schedule`, `access_codes`, `peer_feedback`, `section_feedback_config`, `slot_booking_config`, `booking_slots`, `slot_bookings`, `swap_waitlist`, `student_messages`, `pin_reset_requests`, `name_correction_requests`, `ai_insight_runs` | `authz.owns_section(section_id)` (for `sections`, `instructor_id = auth.uid()` and active instructor). |
| `instructor_profiles` | `user_id = auth.uid()` |
| `allowed_instructors` | Own row (`accepted_user_id = auth.uid()`), or `authz.is_super_admin()` for all. |
| `speech_types` | Active instructor and (`owner_id is null` or `owner_id = auth.uid()`). |
| `semesters` | Active instructor. |
| `site_legal_current` | `anon` and `authenticated` (public privacy page). |
| `site_legal_versions` | `authz.is_super_admin()` (history). |
| `student_credentials`, `roster_private`, `student_sessions`, `instructor_ai_keys`, `instructor_backup_codes`, `rate_limits`, `security_events`, `admin_vault_credentials`, `swap_notifications` | None (service path only). |

Realtime: instructors subscribe with `postgres_changes` on `slot_bookings`, `booking_slots`, `student_messages` and `pin_reset_requests`. RLS filters rows to their sections. Only those tables are in the `supabase_realtime` publication.

```sql
create schema if not exists app;   create schema if not exists authz;
revoke all on schema app from public, anon, authenticated;
grant usage on schema authz to authenticated;
create role app_edge nologin;      -- migration 0001; ALTER ROLE ... LOGIN PASSWORD set out of band
grant usage on schema app to app_edge, supabase_auth_admin;
alter default privileges in schema app revoke execute on functions from public;
alter default privileges in schema app grant execute on functions to app_edge;

create function authz.is_instructor() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.allowed_instructors a
                 where a.accepted_user_id = (select auth.uid()) and a.revoked_at is null) $$;
create function authz.is_super_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.allowed_instructors a
                 where a.accepted_user_id = (select auth.uid()) and a.revoked_at is null and a.is_super_admin) $$;
create function authz.owns_section(p_section uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select authz.is_instructor() and exists (select 1 from public.sections s
         where s.id = p_section and s.instructor_id = (select auth.uid())) $$;
revoke execute on all functions in schema authz from public, anon;
grant  execute on all functions in schema authz to authenticated;

revoke all on all tables in schema public from anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['students_roster','presenter_schedule','access_codes','peer_feedback',
    'section_feedback_config','slot_booking_config','booking_slots','slot_bookings','swap_waitlist',
    'student_messages','pin_reset_requests','name_correction_requests','ai_insight_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (authz.owns_section(section_id))', t||'_owner_read', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop; end $$;
-- the remaining tables are written out explicitly in 0008 (sections, profiles, whitelist, legal, speech_types, semesters)
-- secrets tables: enable RLS, create no policy, keep grants revoked.
```

## 4. Critical SQL (Postgres 17)

### 4.1 Shared helpers

```sql
create function app.course_today() returns date language sql stable as
  $$ select (now() at time zone 'America/New_York')::date $$;

-- next New York midnight as timestamptz (session expiry cap)
create function app.next_ny_midnight() returns timestamptz language sql stable as
  $$ select (date_trunc('day', now() at time zone 'America/New_York') + interval '1 day') at time zone 'America/New_York' $$;

create function app.valid_limits(j jsonb) returns boolean language sql immutable as $$
  select jsonb_typeof(j) = 'object' and not exists (
    select 1 from jsonb_each(j) e where case when jsonb_typeof(e.value) = 'number'
      then (e.value #>> '{}')::numeric < 0 or (e.value #>> '{}')::numeric <> floor((e.value #>> '{}')::numeric)
      else true end) $$;

-- atomic fixed-window limiter with block. returns true when the caller is allowed
create function app.rl_hit(p_scope text, p_key text, p_limit int, p_window interval, p_block interval)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.rate_limits;
begin
  insert into public.rate_limits as t (scope, key, window_start, hits) values (p_scope, p_key, now(), 1)
  on conflict (scope, key) do update set
    window_start = case when t.window_start < now() - p_window then now() else t.window_start end,
    hits         = case when t.window_start < now() - p_window then 1 else t.hits + 1 end
  returning * into r;
  if r.hits > p_limit and (r.blocked_until is null or r.blocked_until < now()) then
    update public.rate_limits set blocked_until = now() + p_block where scope = p_scope and key = p_key
    returning * into r;
  end if;
  return coalesce(r.blocked_until, '-infinity') < now();
end $$;
create function app.rl_blocked(p_scope text, p_key text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rate_limits where scope = p_scope and key = p_key and blocked_until > now()) $$;

create type app.student_ctx as (student_id uuid, section_id uuid, session_id uuid);
create function app.require_student(p_token text) returns app.student_ctx
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx;
begin
  select s.student_id, r.section_id, s.id into c
  from public.student_sessions s
  join public.students_roster r on r.id = s.student_id and r.is_active
  join public.student_credentials k on k.student_id = s.student_id and k.pin_version = s.pin_version
  where s.token_hash = extensions.digest(convert_to(coalesce(p_token, ''), 'utf8'), 'sha256')
    and s.revoked_at is null and s.expires_at > now();
  if c.student_id is null then raise exception 'session_invalid' using errcode = 'PF401'; end if;
  return c;
end $$;

create function app.assert_owner(p_user uuid, p_section uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.sections s join public.allowed_instructors a on a.accepted_user_id = s.instructor_id
                 where s.id = p_section and s.instructor_id = p_user and a.revoked_at is null) then
    raise exception 'forbidden' using errcode = 'PF403'; end if;
end $$;
```

### 4.2 Makeup capacity trigger (every writer path)

`SECURITY DEFINER` so it sees all rows no matter who writes (student RPC, instructor RPC, move, auto-assign, mover, raw SQL as `postgres` or `service_role`). The `FOR UPDATE` on the config row serializes concurrent writers per (section, type). Lock order everywhere is slot, then student row, then config (the trigger takes config last).

```sql
create function app.enforce_makeup_booking_capacity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_type public.speech_types; v_cfg public.slot_booking_config; v_orig text; v_limit int; v_used int;
begin
  if new.status <> 'active' then return new; end if;
  -- section/type match is guaranteed by the composite FK (slot_id, section_id, speech_type_id)
  select * into v_type from public.speech_types where id = new.speech_type_id;
  if not v_type.is_makeup then
    if cardinality(new.missed_speech_types) <> 0 then
      raise exception 'missed_types_only_for_makeup' using errcode = 'PF422'; end if;
    return new;
  end if;
  if cardinality(new.missed_speech_types) is distinct from 1 or new.missed_speech_types[1] is null then
    raise exception 'makeup_requires_exactly_one_original_type' using errcode = 'PF422'; end if;
  v_orig := new.missed_speech_types[1];
  if not exists (select 1 from public.speech_types t where t.slug = v_orig and not t.is_makeup and t.is_active) then
    raise exception 'unknown_original_type' using errcode = 'PF422'; end if;

  select * into v_cfg from public.slot_booking_config
   where section_id = new.section_id and speech_type_id = new.speech_type_id for update;   -- serialization point
  if not found then raise exception 'booking_not_configured' using errcode = 'PF404'; end if;

  if exists (select 1 from public.slot_bookings b
              where b.student_id = new.student_id and b.status = 'active' and b.id <> new.id
                and b.speech_type_id = new.speech_type_id and b.missed_speech_types[1] = v_orig) then
    raise exception 'makeup_duplicate_original_type' using errcode = 'PF409'; end if;

  v_limit := (v_cfg.makeup_capacity_limits ->> v_orig)::int;                -- CHECK guarantees integer or absent
  if v_limit is not null then
    select count(*) into v_used from public.slot_bookings b
     where b.section_id = new.section_id and b.speech_type_id = new.speech_type_id
       and b.status = 'active' and b.missed_speech_types[1] = v_orig and b.id <> new.id;
    if v_used >= v_limit then raise exception 'makeup_capacity_full' using errcode = 'PF409'; end if;
  end if;
  return new;
end $$;

create trigger trg_enforce_makeup_capacity
  before insert or update of slot_id, status, student_id, missed_speech_types, speech_type_id, section_id
  on public.slot_bookings for each row execute function app.enforce_makeup_booking_capacity();

-- free the slot if an active booking is hard-deleted (student or roster delete)
create function app.free_slot_on_booking_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'active' then
    update public.booking_slots set status = 'available', locked_by_student_id = null, locked_by_session_id = null,
           locked_at = null, lock_expires_at = null where id = old.slot_id and status = 'booked'; end if;
  return old; end $$;
create trigger trg_free_slot after delete on public.slot_bookings for each row execute function app.free_slot_on_booking_delete();
```

### 4.3 Atomic slot lock

The atomicity is one `UPDATE ... WHERE status='available' OR expired OR mine`. In READ COMMITTED, the loser blocks on the winner's row lock, re-evaluates the WHERE on the new row version, matches 0 rows, and gets `slot_taken`.

```sql
create function app.lock_slot(p_token text, p_slot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; s public.booking_slots; g public.slot_booking_config; v_exp timestamptz; v_held int; v_booked int;
begin
  c := app.require_student(p_token);
  select * into s from public.booking_slots where id = p_slot and section_id = c.section_id;
  if not found then raise exception 'slot_not_found' using errcode = 'PF404'; end if;
  select * into g from public.slot_booking_config where section_id = s.section_id and speech_type_id = s.speech_type_id;
  if not found or not g.enabled or now() < g.opens_at or now() >= g.closes_at then
    raise exception 'booking_closed' using errcode = 'PF403'; end if;
  if s.slot_date < app.course_today() then raise exception 'slot_in_past' using errcode = 'PF422'; end if;
  if g.allow_multi_slot then
    select count(*) into v_held from public.booking_slots
     where locked_by_session_id = c.session_id and status = 'locked' and lock_expires_at > now()
       and speech_type_id = s.speech_type_id and id <> p_slot;
    select count(*) into v_booked from public.slot_bookings
     where student_id = c.student_id and status = 'active' and speech_type_id = s.speech_type_id;
    if v_held + v_booked >= g.max_slots_per_student then raise exception 'too_many_holds' using errcode = 'PF409'; end if;
  end if;

  update public.booking_slots x
     set status = 'locked', locked_by_student_id = c.student_id, locked_by_session_id = c.session_id,
         locked_at = now(), lock_expires_at = now() + make_interval(secs => g.hold_seconds)
   where x.id = p_slot
     and (x.status = 'available'
          or (x.status = 'locked' and (x.lock_expires_at <= now() or x.locked_by_session_id = c.session_id)))
  returning x.lock_expires_at into v_exp;
  if v_exp is null then raise exception 'slot_taken' using errcode = 'PF409'; end if;

  if not g.allow_multi_slot then   -- single-slot mode: moving the hold releases the previous one
    update public.booking_slots set status = 'available', locked_by_student_id = null, locked_by_session_id = null,
           locked_at = null, lock_expires_at = null
     where locked_by_session_id = c.session_id and status = 'locked' and id <> p_slot and speech_type_id = s.speech_type_id;
  end if;
  return jsonb_build_object('slot_id', p_slot, 'lock_expires_at', v_exp, 'server_now', now());
end $$;
-- unlock_slot / unlock_all_session: update ... set status='available' where locked_by_session_id = c.session_id and status='locked' [and id = p_slot]; then perform app.promote_waitlist(id) per row.
```

### 4.4 Book transaction (single core for every writer)

`p_source` is `student`, `instructor`, `auto_assign` or `waitlist`. Student calls validate the hold. Instructor and auto-assign skip the window and rule checks but still go through the trigger and constraints. The student row lock serializes concurrent books by one student, so `max_slots` cannot be raced.

```sql
create function app.book_core(p_student uuid, p_slot uuid, p_missed text, p_source text, p_session uuid default null)
returns public.slot_bookings language plpgsql security definer set search_path = '' as $$
declare s public.booking_slots; g public.slot_booking_config; t public.speech_types; b public.slot_bookings;
        v_admin boolean := p_source in ('instructor', 'auto_assign'); v_n int;
begin
  select * into s from public.booking_slots where id = p_slot for update;                       -- 1. slot
  if not found then raise exception 'slot_not_found' using errcode = 'PF404'; end if;
  perform 1 from public.students_roster where id = p_student and section_id = s.section_id and is_active for no key update;  -- 2. student
  if not found then raise exception 'student_not_in_section' using errcode = 'PF403'; end if;
  select * into g from public.slot_booking_config where section_id = s.section_id and speech_type_id = s.speech_type_id;
  select * into t from public.speech_types where id = s.speech_type_id;

  if not (s.status = 'available'
       or (s.status = 'locked' and (s.lock_expires_at <= now() or v_admin
            or (p_session is not null and s.locked_by_session_id = p_session)))) then
    raise exception 'slot_taken' using errcode = 'PF409'; end if;

  if not v_admin then
    if g.id is null or not g.enabled or now() < g.opens_at or now() >= g.closes_at then
      raise exception 'booking_closed' using errcode = 'PF403'; end if;
    if s.slot_date < app.course_today() then raise exception 'slot_in_past' using errcode = 'PF422'; end if;
    if not t.is_makeup then
      select count(*) into v_n from public.slot_bookings
       where student_id = p_student and speech_type_id = s.speech_type_id and status = 'active';
      if v_n >= case when g.allow_multi_slot then g.max_slots_per_student else 1 end then
        raise exception 'max_slots_reached' using errcode = 'PF409'; end if;
    end if;
    if g.sequential_day_lock and exists (select 1 from public.booking_slots e
         where e.section_id = s.section_id and e.speech_type_id = s.speech_type_id
           and e.slot_date < s.slot_date and e.slot_date >= app.course_today()
           and (e.status = 'available' or (e.status = 'locked' and e.lock_expires_at <= now()))) then
      raise exception 'earlier_days_open' using errcode = 'PF409'; end if;
  end if;

  insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, missed_speech_types, confirmation_code, booked_by)
  values (p_slot, s.section_id, s.speech_type_id, p_student,
          case when t.is_makeup then array[p_missed] else '{}'::text[] end, app.new_confirmation_code(), p_source)
  returning * into b;                                                   -- makeup trigger fires here (3. config)
  update public.booking_slots set status = 'booked', locked_by_student_id = null, locked_by_session_id = null,
         locked_at = null, lock_expires_at = null where id = p_slot;
  update public.swap_waitlist set status = 'fulfilled', resolved_at = now()
   where student_id = p_student and speech_type_id = s.speech_type_id and status = 'waiting' and current_booking_id is null;
  return b;
end $$;

create function app.book_slot(p_token text, p_slot uuid, p_missed text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; b public.slot_bookings;
begin
  c := app.require_student(p_token);
  if not exists (select 1 from public.booking_slots where id = p_slot and section_id = c.section_id) then
    raise exception 'slot_not_found' using errcode = 'PF404'; end if;      -- BOLA guard: slot must be in the caller's section
  b := app.book_core(c.student_id, p_slot, p_missed, 'student', c.session_id);
  return jsonb_build_object('booking_id', b.id, 'confirmation_code', b.confirmation_code);
end $$;
-- app.new_confirmation_code(): 8 chars from 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' via extensions.gen_random_bytes; the UNIQUE index is the backstop.
```

`book_makeup` is the same RPC with `p_missed` required (the trigger enforces it). `app.move_booking` (shared by student reschedule and `admin_move_booking`):

```sql
create function app.move_booking(p_booking uuid, p_new_slot uuid, p_source text, p_session uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.slot_bookings; ns public.booking_slots; v_old uuid;
begin
  select * into b from public.slot_bookings where id = p_booking and status = 'active' for update;
  if not found then raise exception 'booking_not_found' using errcode = 'PF404'; end if;
  v_old := b.slot_id;
  perform 1 from public.booking_slots where id in (v_old, p_new_slot) order by id for update;   -- ordered: no deadlock between movers
  select * into ns from public.booking_slots where id = p_new_slot;
  if ns.id is null or ns.section_id <> b.section_id or ns.speech_type_id <> b.speech_type_id then
    raise exception 'slot_not_found' using errcode = 'PF404'; end if;
  if not (ns.status = 'available' or (ns.status = 'locked' and (ns.lock_expires_at <= now() or p_source = 'instructor'
        or ns.locked_by_session_id = p_session))) then raise exception 'slot_taken' using errcode = 'PF409'; end if;
  update public.slot_bookings set slot_id = p_new_slot where id = p_booking;   -- composite FK + makeup trigger re-validate
  update public.booking_slots set status = 'booked', locked_by_student_id = null, locked_by_session_id = null, locked_at = null, lock_expires_at = null where id = p_new_slot;
  update public.booking_slots set status = 'available' where id = v_old;
  perform app.promote_waitlist(v_old);
end $$;
```

`app.release_booking(p_booking, p_actor)` (cancel, shared with `admin_cancel_booking`): lock the booking row, set `status='cancelled', cancelled_at=now()`, set the slot `available`, `perform app.promote_waitlist(slot_id)`. The student wrapper `cancel_booking(p_token, p_booking)` requires `student_id = ctx.student_id` and an open window. `admin_force_swap` runs `set constraints slot_bookings_slot_key_uk deferred`, swaps the two `slot_id`s, then `set constraints ... immediate`, with the pair locked in id order.

### 4.5 Waitlist mover (one transactional routine used by cancel, reschedule, admin cancel and move, lock expiry and the cron sweep)

Entries have a `current_booking_id` (swap wanting `desired_date`) or null (waiting for any date). Promotion is first-come by `created_at`. A swap promotion frees the swapper's old slot, so the loop continues on it (a chain). It stops when nobody is waiting, the window is closed, or the slot is gone.

```sql
create function app.promote_waitlist(p_slot uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_cur uuid := p_slot; v_next uuid; v_retry boolean; v_n int := 0;
        s public.booking_slots; w public.swap_waitlist; o public.slot_bookings;
begin
  loop
    select * into s from public.booking_slots where id = v_cur for update;
    exit when not found or s.status <> 'available' or s.slot_date < app.course_today();
    perform 1 from public.slot_booking_config
     where section_id = s.section_id and speech_type_id = s.speech_type_id and enabled and now() >= opens_at and now() < closes_at;
    exit when not found;                                           -- no automatic moves after the deadline (auto-assign handles it)
    select * into w from public.swap_waitlist x
     where x.section_id = s.section_id and x.speech_type_id = s.speech_type_id and x.status = 'waiting'
       and (x.desired_date is null or x.desired_date = s.slot_date)
     order by x.created_at, x.id for update skip locked limit 1;
    exit when not found;
    v_next := null; v_retry := false;
    begin
      if w.current_booking_id is not null then
        select * into o from public.slot_bookings where id = w.current_booking_id and status = 'active' for update;
        if not found then raise exception 'stale_waiter' using errcode = 'PF410'; end if;
        update public.slot_bookings set slot_id = s.id where id = o.id;          -- FK + makeup trigger re-validate
        update public.booking_slots set status = 'booked', locked_by_student_id = null, locked_by_session_id = null, locked_at = null, lock_expires_at = null where id = s.id;
        update public.booking_slots set status = 'available' where id = o.slot_id;
        v_next := o.slot_id;                                                      -- chain: their old slot is now free
      else
        perform app.book_core(w.student_id, s.id, null, 'waitlist', null);       -- applies the same rules as a normal booking
      end if;
      update public.swap_waitlist set status = 'promoted', resolved_at = now(), promoted_slot_id = s.id where id = w.id;
      insert into public.swap_notifications (student_id, section_id, kind, payload)
      values (w.student_id, s.section_id, 'waitlist_promoted',
              jsonb_build_object('slot_id', s.id, 'date', s.slot_date, 'slot_number', s.slot_number));
      v_n := v_n + 1;
    exception when sqlstate 'PF410' or sqlstate 'PF409' or sqlstate 'PF403' or sqlstate 'PF422' then
      update public.swap_waitlist set status = 'expired', resolved_at = now() where id = w.id;   -- rule failure: drop this waiter, try the next
      v_retry := true;
    end;
    continue when v_retry;
    exit when v_next is null;
    v_cur := v_next;
  end loop;
  return v_n;
end $$;
```
Each iteration either resolves one waiter or exits, so the loop terminates. Entries for make-up types are rejected at `join_waitlist` (capacity is the make-up gate).

### 4.6 Cascade delete and account deletion

```sql
-- FKs above are ON DELETE CASCADE. This trigger only audits and guards.
create function app.audit_section_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.security_events (actor_kind, actor_id, event, meta)
  values ('instructor', old.instructor_id, 'section_deleted', jsonb_build_object('section_id', old.id, 'name', old.name,
    'students', (select count(*) from public.students_roster where section_id = old.id),
    'feedback', (select count(*) from public.peer_feedback where section_id = old.id),
    'bookings', (select count(*) from public.slot_bookings where section_id = old.id)));
  return old; end $$;
create trigger trg_section_before_delete before delete on public.sections for each row execute function app.audit_section_delete();

create function app.delete_section(p_user uuid, p_section uuid) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.assert_owner(p_user, p_section); delete from public.sections where id = p_section; end $$;

-- account deletion: edge calls this, then auth.admin.deleteUser (FK cascades remove sections, profile, keys, codes).
create function app.delete_instructor_account(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.allowed_instructors set revoked_at = now() where accepted_user_id = p_user;   -- keeps the row: the email cannot re-sign-up
  insert into public.security_events (actor_kind, actor_id, event) values ('instructor', p_user, 'account_deleted');
  delete from public.sections where instructor_id = p_user; end $$;
-- Catalog test (must return 0 rows): FKs referencing sections / students_roster / booking_slots / slot_bookings whose confdeltype <> 'c'
--   select conname from pg_constraint where contype='f' and confrelid in ('public.sections'::regclass,'public.students_roster'::regclass,
--     'public.booking_slots'::regclass) and confdeltype not in ('c','n');
```

### 4.7 Cleanup jobs (pg_cron, UTC)

```sql
create function app.release_expired_locks() returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id from public.booking_slots where status = 'locked' and lock_expires_at <= now() order by id for update skip locked loop
    update public.booking_slots set status = 'available', locked_by_student_id = null, locked_by_session_id = null,
           locked_at = null, lock_expires_at = null where id = r.id;
    perform app.promote_waitlist(r.id);
    n := n + 1;
  end loop;
  return n; end $$;

create function app.cleanup_hourly() returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.access_codes set active = false where active and expires_at < now();
  delete from public.access_codes where expires_at < now() - interval '30 days';
  delete from public.student_sessions where expires_at < now() - interval '1 day' or revoked_at < now() - interval '1 day';
  delete from public.rate_limits where window_start < now() - interval '7 days' and coalesce(blocked_until, '-infinity') < now();
  update public.swap_waitlist set status = 'expired', resolved_at = now()
   where status = 'waiting' and exists (select 1 from public.slot_booking_config g where g.section_id = swap_waitlist.section_id
         and g.speech_type_id = swap_waitlist.speech_type_id and g.closes_at < now());
end $$;

create function app.cleanup_nightly() returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.security_events where at < now() - interval '180 days';
  delete from public.swap_notifications where read_at < now() - interval '90 days';
  update public.student_credentials set failed_count = 0, locked_until = null where locked_until < now() - interval '1 day';
  -- drift repair: slot status must match its active booking
  update public.booking_slots s set status = 'booked' where s.status <> 'booked'
     and exists (select 1 from public.slot_bookings b where b.slot_id = s.id and b.status = 'active');
  update public.booking_slots s set status = 'available', locked_by_student_id = null, locked_by_session_id = null,
         locked_at = null, lock_expires_at = null
   where s.status = 'booked' and not exists (select 1 from public.slot_bookings b where b.slot_id = s.id and b.status = 'active');
end $$;

select cron.schedule('release-expired-locks', '* * * * *',  $$select app.release_expired_locks()$$);
select cron.schedule('cleanup-hourly',        '7 * * * *',  $$select app.cleanup_hourly()$$);
select cron.schedule('cleanup-nightly',       '15 7 * * *', $$select app.cleanup_nightly()$$);   -- 02:15/03:15 New York
-- get_slots reports 'available' for locked rows with lock_expires_at <= now(), so the 1-minute sweep is hygiene, not correctness.
```

### 4.8 Whitelist auth hooks

```sql
create function app.hook_instructor_whitelist(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.allowed_instructors
                 where email = lower(event #>> '{user,email}') and revoked_at is null) then
    return jsonb_build_object('error', jsonb_build_object('message', 'Sign-up is by invitation only.', 'http_code', 403));
  end if;
  return '{}'::jsonb;
end $$;
grant execute on function app.hook_instructor_whitelist(jsonb) to supabase_auth_admin;
revoke execute on function app.hook_instructor_whitelist(jsonb) from app_edge, public;

create function app.on_auth_user_created() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.allowed_instructors set accepted_user_id = new.id, accepted_at = now()
   where email = lower(new.email) and revoked_at is null;
  insert into public.instructor_profiles (user_id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1))) on conflict do nothing;
  return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function app.on_auth_user_created();

-- Password verification hook (blocks the Auth endpoint itself, so lockout cannot be bypassed): 5 misses in 15 min lock the account for 30 min.
create function app.hook_password_verification(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text := event ->> 'user_id';
begin
  if app.rl_blocked('instr_login_user', k) then
    return jsonb_build_object('decision', 'reject', 'message', 'Too many attempts. Try again later.'); end if;
  if (event ->> 'valid')::boolean then delete from public.rate_limits where scope = 'instr_login_user' and key = k;
  else perform app.rl_hit('instr_login_user', k, 5, interval '15 minutes', interval '30 minutes'); end if;
  return jsonb_build_object('decision', 'continue');
end $$;
```
Dashboard setup: Auth, then Hooks: Before User Created points at `app.hook_instructor_whitelist`. Password Verification points at `app.hook_password_verification` (confirm plan availability; if it is unavailable, `instructor-auth.login` is the only sign-in path and the instructor client never calls Auth directly). Also turn on: email confirmation required, signups enabled (the hook gates them), min password length 12 with leaked-password protection, MFA TOTP enabled. Because the hook runs for invites, magic-link and OAuth creation, no other route creates users. The IP block (30 failures in 24h gives a 7-day block) lives in `instructor-auth`, using `rl_hit('instr_login_ip', ip, ...)`.

### 4.9 Other RPC bodies (specified, not reproduced)

- `app.check_pin(p_student, p_proof)` and `app.student_login`: see section 6 (full SQL).
- `app.submit_feedback(p_token, p_code, p_presenter, p_ratings jsonb, p_comments text, p_filtered bool)`: one transaction. It rate-limits wrong codes (`rl_hit('submit_code', student_id, 10, 15 min, 15 min)`) and validates the code (`active`, `expires_at > now()`, `section_id = ctx.section_id`, `valid_on = course_today()`). Then it checks that the presenter has a `presenter_schedule` row for today and the code's speech type, and that the presenter is not the caller. The insert uses `feedback_date = course_today()`, and `unique_violation` maps to `already_submitted` (PF409).
- `app.days_submitted(student)` is `count(distinct feedback_date)` from `peer_feedback`. `app.participation_score(days)` is `least(10, days)`. Both are used by the student home, profile, `get_student_feedback` and `export_grades`, so there is one definition.
- `app.get_student_feedback(p_token, p_speech_type)` returns released, non-hidden rows addressed to the caller. It returns only `{speech_type, ratings, comments, released_at}` with no reviewer identity (explicit allow-list). It also returns `submissionCount` and `daysSubmitted`, and a `locked:true` payload when `submissionCount = 0` (results unlock after one submission).
- `app.copy_booking_settings(p_user, p_source, p_targets uuid[], p_types uuid[], p_parts text[])` checks ownership of source and all targets. Per target it upserts config rows (`rules`, `windows`, `makeup`), then `insert ... select ... on conflict (section_id, speech_type_id, slot_date, slot_number) do nothing` for `dates_slots`, so it never deletes or touches booked slots. If the source's schedule is enabled it calls `generate_submit_codes_from_schedule`. It returns `jsonb[]` of `{section_id, ok, copied, error}` and one failing target does not abort the others (per-target `begin ... exception`).
- `app.auto_assign_remaining(p_user, p_section, p_type)`: owner check, `closes_at < now()` required, make-up type refused. It locks the config row. Eligible students are active with no active booking of that type (`order by random()`). Open slots are future, `available` or expired-lock, `order by slot_date, slot_number for update`. It pairs them with `row_number()` and calls `book_core(..., 'auto_assign')` per pair, never replacing a booking. It returns the count assigned and the count unassigned. `get_auto_assign_eligibility` returns the same counts without writing.
- `app.generate_submit_codes_from_schedule(p_user, p_section)` inserts one code per `(valid_on, speech_type_id)` from published schedule rows: `app.random_code(6)` from `[A-HJ-NP-Z2-9]` and `expires_at = (valid_on + 1)::timestamp at time zone 'America/New_York'`. It does `on conflict do nothing`, and `regenerate` rotates the code.
- `app.join_waitlist(token, type, desired_date)` requires: non-make-up type, open window, no live booking on `desired_date`. If the student holds a booking for that type, it sets `current_booking_id`, otherwise it is a waiting list for any date.

Realtime broadcast trigger (migration 0016): `after update of status on booking_slots when (old.status is distinct from new.status)` calls `perform realtime.send(jsonb_build_object('slot_id', new.id, 'status', new.status, 'date', new.slot_date), 'slot', 'section:'||new.section_id||':'||new.speech_type_id, false)`. An insert into `swap_notifications` sends `'{}'` on topic `student:<id>`. Payloads never carry names.

## 5. Edge function and RPC API surface

Envelope: `POST {action, ...}` returns `{ok:true,data}` or `{ok:false,error:{code,message}}`. Zod validates every input. CORS is limited to `ALLOWED_ORIGINS`. Secrets: `APP_DB_URL`, `PIN_PEPPER`, `UNIV_ID_KEY`, `UNIV_ID_HMAC_KEY`, `AI_KEY_SECRET`, `VAULT_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (only for `auth.admin` in `super-admin` and `instructor-api.delete_account`), and `RESEND_API_KEY` or SMTP configured in Auth.

Student functions use `verify_jwt=false` (the anon key is not an identity). Instructor functions use `verify_jwt=true`, and the handler also calls `auth.getClaims()` and passes `sub` as `p_user`. Student identity is the `x-student-session` header, validated by `app.require_student` inside every RPC.

| Function | Caller | Actions: inputs, then RPC and auth check |
|---|---|---|
| `student-auth` | Public (IP limits) | `list_sections` (none): current-semester, sign-in-enabled sections, id and name only. `get_roster_names` (`section_id`): active students, `{id, display_name, is_claimed}`, IP-limited 120/min. `validate_name` (`section_id, first, last`): exact or trigram match, returns up to 3 suggestions. `claim` (`student_id, pin, claim_code?`): edge computes the proof, then `app.student_claim`. `login` (`student_id, pin`): `app.student_login`. `logout` (token): revokes the session. `request_pin_reset` (`student_id, note?`): 3/day per student, 10/h per IP, dedupes the pending row. `submit_name_correction` (`section_id, typed_name, requested_first, requested_last, student_id?`): 10/h per IP. |
| `student-api` | Student session | `session_check` (replaces the 5-min `get_profile` poll): profile, `daysSubmitted`, score, `expires_at`, `server_now`. `change_pin` (`old_pin, new_pin`): `app.student_change_pin`. `verify_submit_access` (`code`): returns speech type and `valid_on`. `submit_feedback` (`code, presenter_id, ratings, comments?`): profanity filter in the edge, then `app.submit_feedback`. `list_completed` (`code`): presenters already rated today. `today_presenters` (`code`): schedule for today minus rated. `career_stats`. `get_student_feedback` (`speech_type?`). `get_section_roster`: names of classmates (presenters only). `list_sections`. `report_feedback` (`feedback_id`): only if addressed to the caller and released. `messages.send` (`subject?, body`, 10/h), `list_mine`, `mark_read`. `get_notifications`, `mark_notifications_read`. |
| `student-booking` | Student session | `get_slots` (`speech_type_id`), `get_picker` (all enabled types with state open, upcoming, closed, full or booked, plus remaining make-up places per original type), `lock_slot`, `unlock_slot`, `unlock_all_session`, `book`, `book_makeup` (`slot_id, missed_slug`), `cancel`, `reschedule` (`booking_id, new_slot_id`, takes a prior lock), `get_my_bookings`, `lookup` (`confirmation_code`, own bookings only), `join_waitlist`, `leave_waitlist`, `my_waitlists`. Each action maps 1:1 to `app.<action>(p_token, ...)`. |
| `instructor-auth` | Public | `login` (`email, password, captcha?`): checks the IP block and the email limit, then server-side `signInWithPassword`, and returns the session. `report_result` is no longer needed. `backup_codes.generate` (JWT), `backup_codes.redeem` (`email, code`, 5/h): removes the TOTP factor through the admin API and audits it. |
| `instructor-api` | Instructor JWT | One registry maps `action` to `{zod, rpc}`. Every RPC takes `p_user` and calls `assert_owner` or `authz`-equivalent SQL on the target section. Groups below. |
| `ai-insights` | Instructor JWT | `generate` (`section_id, scope`): `app.ai_context` returns anonymised aggregates and comments (no names), then keys are decrypted (AES-GCM) and providers are tried in `ai_provider_order` (15 s timeout each). If all fail it returns `{fallback:true, aggregates}` and the client runs `generateFallbackInsights`. `fetch_models` (`provider`): fixed provider URLs, no user-supplied hosts. `save_key`, `delete_key`: only `key_hint` is ever returned. |
| `super-admin` | JWT, `is_super_admin` checked in SQL | `invite` (`email, is_super_admin?`): inserts the whitelist row, then `auth.admin.inviteUserByEmail`. `revoke`, `list_instructors`. `legal.publish` (`doc_type, body_md`): inserts the next version and moves `site_legal_current`. `legal.history`. `vault.list` (labels only), `vault.put`, `vault.reveal` (requires a password re-check within 5 min, AAL2 if MFA is enrolled, and is audited in `security_events`). |

`instructor-api` action groups (about 70; names kept from the blueprint where they exist):
- Init and profile: `batch_init` (one call returning semesters, sections, speech types, profile, pending counts), `get_profile`, `update_profile`, `delete_account`.
- Semesters and speech types: `semester_create`, `semester_update`, `semester_set_current`, `speech_type_create`, `speech_type_update`, `speech_type_delete`, `speech_type_reorder`.
- Sections: `section_create`, `section_update` (including `student_view_fields`, `require_claim_code`, `sign_in_enabled`), `section_delete`, `feedback_config_get`, `feedback_config_set`.
- Roster: `student_add`, `students_bulk_import` (edge encrypts and HMACs university IDs, then `app.import_students(p_rows jsonb)`), `student_update`, `student_toggle_active`, `student_delete`, `student_unlock`, `student_issue_claim_code`.
- Schedule and codes: `presenters_list`, `presenters_save`, `schedule_publish` (then `generate_submit_codes_from_schedule`), `presenters_delete`, `codes_list`, `codes_generate`, `codes_regenerate`, `codes_deactivate`.
- Moderation: `feedback_list` (paginated), `feedback_release` (`scope: presenter|section|all`), `feedback_moderate` (hide or unhide), `feedback_flag`, `feedback_reassign` (`feedback_id, new_presenter_id`, same-section FK), `feedback_clear_report`.
- Booking admin: `booking_config_get`, `booking_config_set`, `slots_generate`, `slots_delete_empty`, `copy_booking_settings`, `bookings_list`, `admin_book_student`, `admin_move_booking`, `admin_cancel_booking`, `admin_force_swap`, `get_auto_assign_eligibility`, `auto_assign_remaining_slots`, `waitlist_list`, `waitlist_remove`.
- Requests and messages: `pin_resets_list`, `reset_student_pin` (`request_id`: clears credentials, bumps `pin_version`, revokes sessions, returns a one-time claim code to show the instructor), `pin_reset_reject`, `name_corrections_list`, `name_correction_approve`, `name_correction_reject`, `messages_list_section`, `message_reply`, `message_mark_read`.
- Reports: `stats`, `export_grades` (`name, daysSubmitted, score` via the shared function), `legal_get_current`.

Old-to-new mapping: `get-roster-names`, `claim-student-account`, `verify-student-pin`, `request-pin-reset`, `validate-student-name`, `submit-name-correction` go to `student-auth`. `verify-student-pin.get_profile/change_pin`, `verify-submit-access`, `submit-peer-feedback`, `student-feedback`, `student-messages` (student side), `report-feedback` go to `student-api`. `student-slot-booking` goes to `student-booking`. `instructor-admin`, `instructor-get/moderate/flag/reassign/clear` feedback, `instructor-manage-codes`, `instructor-manage-presenters`, `instructor-name-corrections`, `student-messages` (instructor side), `reset-student-pin` go to `instructor-api`. `instructor-login-attempt` and `instructor-auth-rate-limit` go to `instructor-auth` plus the DB hook. `generate-ai-insights` and `fetch-ai-models` go to `ai-insights`. `admin-invite` goes to `super-admin`.

## 6. Student authentication

### 6.1 Weaknesses in the blueprint's approach

1. The client sends SHA-256(PIN) and stores it in `students_roster`. A 4-digit PIN has 10,000 values, so unsalted SHA-256 reverses with a 10k-row table in microseconds. Any DB leak, backup, log line or support export reveals every PIN.
2. The hash is a bearer credential. It sits in `sessionStorage` and is sent on every call, so one XSS payload, extension or proxy log gives permanent account access. It is password-equivalent and never rotates.
3. Expiry (12h or New York midnight) is enforced only by the client. A copied hash works forever until the student changes the PIN.
4. Verifying the PIN hash "on every call" makes every endpoint a PIN-guessing oracle, and each one needs its own correct failure counting.
5. First-claim race. `claim-student-account` lets anyone who picks an unclaimed name set the PIN (a classmate can take over an identity). After a PIN reset the same window reopens.
6. Lockout is a denial-of-service lever: names are public, so anyone can lock any classmate for 24h with 5 bad guesses.
7. Instructor lockout sequencing happens in the client, so it is bypassable. The university ID SHA-256 is brute-forceable (9 digits).
8. Edge functions run as service role or `postgres` and bypass RLS, so each of the 28 handlers must remember ownership checks.

### 6.2 Proposed scheme (UX unchanged: name, then 4-digit PIN)

- The browser sends the raw PIN over TLS once, at login, claim and change-PIN. It never stores a PIN or a PIN hash.
- The edge computes `proof = hex(HMAC-SHA256(PIN_PEPPER, student_id || ':' || pin))`. The pepper is only in edge secrets, so a database-only leak cannot brute-force the 10k PIN space. The DB stores `bcrypt(proof)` (cost 10) in `student_credentials.pin_hash`. Rotating the pepper means a forced re-claim.
- Weak PINs (repeating, sequential and the like: `0000`, `1234`, `1111`) are rejected in the edge at claim and change.
- A successful login returns a 256-bit random session token. The DB stores only its SHA-256, bound to `pin_version`, with `expires_at = least(now()+12h, next_ny_midnight())`. The client keeps the token in `sessionStorage` and sends it as `x-student-session`.
- Every RPC calls `app.require_student(token)`. That checks the token hash, expiry, revocation, `is_active` and that `pin_version` matches. This is the "verify on every call" property, but it replays no PIN secret. The session expiry is enforced by the server.
- `change_pin` and `reset_student_pin` bump `pin_version`, which instantly invalidates every other session. Change PIN keeps the caller's session by updating its `pin_version`.
- The PIN lockout (5 consecutive misses, 24h) is counted in `student_credentials` under a row lock, so concurrent guesses cannot exceed the limit. Lockout gates PIN entry only and does not kill a live session. This avoids the DoS lever on active sessions.
- Lock DoS mitigation:
  - Failures are also counted per IP (`login_fail_ip`: 20 per 15 min, then a 15-minute block). One attacker cannot lock a whole class, and a campus NAT is not blocked by successes because only failures count.
  - An instructor can unlock a student at any time (`student_unlock`).
  - The student sees a notification when 3 or more failures occurred.
- Claim hijack mitigation:
  - Reset accounts always require a one-time claim code (`claim_code_hash`, 24h expiry) that the instructor gives the student in person or by message.
  - Optionally, `sections.require_claim_code` makes first claims require one too (default off, which keeps the blueprint's UX).
  - Claims are IP-limited (10 per 15 min) and show `claimed_at` to the instructor.
- Responses for unknown or inactive students and for wrong PINs are identical (`invalid_credentials`), except for the `locked` state that the UI must show.

```sql
-- shared by login and change_pin. Persists the counter, so it RETURNS (never raises) on a bad PIN.
create function app.check_pin(p_student uuid, p_proof text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k public.student_credentials; v_fail smallint;
begin
  if app.rl_blocked('login_fail_ip', host(p_ip)) then return jsonb_build_object('ok', false, 'code', 'ip_throttled'); end if;
  select * into k from public.student_credentials where student_id = p_student for update;       -- serializes concurrent guesses
  if not found or k.pin_hash is null or not exists (select 1 from public.students_roster where id = p_student and is_active) then
    return jsonb_build_object('ok', false, 'code', 'invalid_credentials'); end if;
  if k.locked_until is not null and k.locked_until > now() then
    return jsonb_build_object('ok', false, 'code', 'locked', 'locked_until', k.locked_until); end if;
  if k.locked_until is not null then k.failed_count := 0; end if;                                  -- lock expired: fresh counter
  if extensions.crypt(p_proof, k.pin_hash) = k.pin_hash then
    update public.student_credentials set failed_count = 0, locked_until = null where student_id = p_student;
    return jsonb_build_object('ok', true, 'pin_version', k.pin_version);
  end if;
  v_fail := k.failed_count + 1;
  update public.student_credentials set failed_count = v_fail, last_failed_at = now(),
         locked_until = case when v_fail >= 5 then now() + interval '24 hours' end where student_id = p_student;
  perform app.rl_hit('login_fail_ip', host(p_ip), 20, interval '15 minutes', interval '15 minutes');
  if v_fail >= 5 then
    insert into public.security_events (actor_kind, actor_id, event, ip) values ('student', p_student, 'pin_lockout', p_ip);
    return jsonb_build_object('ok', false, 'code', 'locked', 'locked_until', now() + interval '24 hours'); end if;
  return jsonb_build_object('ok', false, 'code', 'invalid_credentials', 'attempts_left', 5 - v_fail);
end $$;

create function app.student_login(p_student uuid, p_proof text, p_ip inet, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_token text; v_exp timestamptz := least(now() + interval '12 hours', app.next_ny_midnight());
begin
  r := app.check_pin(p_student, p_proof, p_ip);
  if not (r ->> 'ok')::boolean then return r; end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.student_sessions (student_id, token_hash, pin_version, expires_at, ip, user_agent)
  values (p_student, extensions.digest(convert_to(v_token, 'utf8'), 'sha256'), (r ->> 'pin_version')::int, v_exp, p_ip, left(p_ua, 200));
  return jsonb_build_object('ok', true, 'token', v_token, 'expires_at', v_exp, 'server_now', now());
end $$;
```
`app.student_claim` takes the same row lock. It requires `pin_hash is null`, validates the claim code when `claim_code_hash is not null` or `sections.require_claim_code`, sets `pin_hash = extensions.crypt(proof, extensions.gen_salt('bf', 10))`, `pin_version = pin_version + 1`, `claimed_at = now()`, clears the code, and creates a session. `student_change_pin` runs `check_pin(old)`, sets the new hash, bumps the version, revokes all other sessions, and updates the caller's session version.

## 7. Migration files (ordered)

| File | Content |
|---|---|
| `0001_extensions_schemas_roles.sql` | `pgcrypto`, `pg_trgm`, `pg_cron`; schemas `app`, `authz`; role `app_edge` and default privileges; revoke public grants. |
| `0002_core_tables.sql` | `semesters`, `speech_types`, `allowed_instructors`, `instructor_profiles`, `sections`, `students_roster`, `student_credentials`, `roster_private`, `updated_at` trigger function. |
| `0003_feedback_tables.sql` | `presenter_schedule`, `access_codes`, `section_feedback_config`, `peer_feedback`. |
| `0004_booking_tables.sql` | `slot_booking_config` (with `valid_limits`), `booking_slots`, `slot_bookings` (generated `slot_key`, constraints), `swap_waitlist`, `swap_notifications`. |
| `0005_comms_tables.sql` | `student_messages`, `pin_reset_requests`, `name_correction_requests`. |
| `0006_security_tables.sql` | `student_sessions`, `rate_limits`, `security_events`, `instructor_ai_keys`, `instructor_backup_codes`, `admin_vault_credentials`, `site_legal_*`, `ai_insight_runs`. |
| `0007_helpers.sql` | `course_today`, `next_ny_midnight`, `rl_hit`, `rl_blocked`, `require_student`, `assert_owner`, `new_confirmation_code`, `random_code`, `authz.*`. |
| `0008_rls.sql` | Enable RLS on all tables, grants, policies (section 3). |
| `0009_triggers.sql` | Makeup capacity trigger, `free_slot_on_booking_delete`, section delete audit, `updated_at` triggers. |
| `0010_rpc_student_auth.sql` | `check_pin`, `student_login`, `student_claim`, `student_change_pin`, `student_logout`, roster and name RPCs, PIN-reset and name-correction requests. |
| `0011_rpc_student_feedback.sql` | `submit_feedback`, `verify_submit_access`, `days_submitted`, `participation_score`, `get_student_feedback`, `report_feedback`, messages and notifications RPCs. |
| `0012_rpc_booking.sql` | `get_slots`, `get_picker`, `lock_slot`, `unlock_*`, `book_core`, `book_slot`, `move_booking`, `release_booking`, cancel, reschedule, `promote_waitlist`, waitlist RPCs. |
| `0013_rpc_instructor.sql` | Sections, semesters, speech types, roster import, schedule, codes, config, moderation, requests, messages, stats, `export_grades`, legal, `delete_section`, `delete_instructor_account`. |
| `0014_rpc_instructor_booking.sql` | Admin book, move, cancel, force swap, `auto_assign_remaining`, eligibility, `copy_booking_settings`. |
| `0015_auth_hooks.sql` | `hook_instructor_whitelist`, `hook_password_verification`, `on_auth_user_created` trigger, grants to `supabase_auth_admin`. |
| `0016_realtime.sql` | Publication for instructor tables, broadcast triggers. |
| `0017_cron.sql` | Cleanup functions and `cron.schedule` calls. |
| `0018_seed.sql` | Speech types (Introductory, Informative, Persuasive, Make-up with `is_makeup`), current semester, legal v1 placeholders. The super-admin email is supplied at apply time (`psql -v admin_email=...`), never committed. |
| `tests/sql/*.sql`, `tests/edge/*.test.ts` | Section 8. |

## 8. Test plan

Tooling: pgTAP for single-session SQL assertions, and Deno tests using postgres-js with separate connections (`max: N`) for concurrency, run against a local `supabase start` stack and again against the real project's staging branch. Each test creates its own section and cleans up.

### 8.1 Concurrent lock race
1. Seed one section with an enabled config and 1 available slot, plus 50 students with 50 live sessions.
2. In the Deno test, fire `select app.lock_slot($1,$2)` from 50 separate connections with `Promise.all`, repeated 200 rounds (reset the slot between rounds).
3. Assert exactly 1 success per round, and the other 49 fail with `PF409 slot_taken`. Assert `booking_slots.locked_by_session_id` equals the winner, and `lock_expires_at - now()` is about `hold_seconds`.
4. Same-session re-lock refreshes the hold. An expired hold (set `lock_expires_at = now() - 1s`) can be taken by another session. A stolen hold is not bookable: `book_slot` by session B on a slot held live by A returns `slot_taken`.
5. Race 20 concurrent `book_slot` calls on one free slot (distinct students). Exactly 1 booking row, `slot_key` unique, no 500.
6. Hold budget: single-slot mode, lock A then B gives A released. Multi-slot with `max=2`: the third lock returns `too_many_holds`.
7. Window and time: the config closes between lock and book. Book returns `booking_closed` (server clock, not client). Cron sweep releases an expired lock, and `get_slots` shows it as available before the sweep.
8. Deadlock soak: random mix of cancel, move and promote across 30 sessions for 60 s. Assert no `40P01`, or at most one retry succeeds.

### 8.2 Make-up limit via every writer path
Setup: Make-up config with `{"introductory": 3}`. Fill 3 active bookings with `missed=['introductory']`. In every case below, a 4th must fail with `makeup_capacity_full` (or the stated error) and leave counts unchanged:
- `student-booking.book_makeup` (RPC `book_slot` with `p_missed`).
- `admin_book_student` (`book_core` source `instructor`).
- `admin_move_booking` and student `reschedule` into a make-up slot when the booking's original type changes (`update ... set missed_speech_types`).
- `auto_assign_remaining_slots` on the make-up type: refused outright.
- Waitlist: `join_waitlist` on a make-up type is rejected. If a make-up booking is cancelled, no promotion occurs.
- `copy_booking_settings` with lower limits copied onto a section with existing bookings: existing bookings are kept, a new one fails.
- Raw SQL `insert into slot_bookings` as `postgres` and as `service_role`, and `update ... set status='active'` on a cancelled row (reactivation), and `update ... set missed_speech_types='{persuasive}'` when persuasive is full. All must trigger the trigger.
- PostgREST direct `insert` as `authenticated` instructor and as `anon`: denied by missing grants and policies (403).
- Duplicate original: the same student booking `introductory` twice fails with `makeup_duplicate_original_type`. Missing `p_missed`, two types, and an unknown slug each fail with `PF422`.
- Concurrency: 12 students book make-up concurrently with limit 3. Exactly 3 succeed. Repeat with limit 0 (all fail) and with the key absent (all succeed).
- Static check: pgTAP asserts the trigger exists and is enabled on `slot_bookings` (`tgenabled = 'O'`), and `check_constraint` `valid_limits` rejects `{"a":-1}`, `{"a":"x"}` and `[]`.

### 8.3 PIN lockout after 5 failures
1. Claim a student, then call `student_login` with a wrong PIN 5 times. Calls 1 to 4 return `invalid_credentials` with `attempts_left` 4 to 1. Call 5 returns `locked` with `locked_until` about 24h ahead, and `student_credentials.failed_count = 5`, and a `pin_lockout` event exists.
2. A 6th call with the correct PIN returns `locked` (no token issued). Wrong and right attempts do not change `locked_until`.
3. Concurrency: 20 simultaneous wrong guesses on a fresh account produce `failed_count <= 5`. Exactly 5 are counted, the rest see `locked`. A parallel correct PIN either wins before the 5th failure or sees `locked`.
4. Time travel: set `locked_until = now() - 1s`. The correct PIN succeeds, the counter resets. A wrong PIN after expiry starts from 1.
5. Success resets the counter (4 failures, success, 4 failures: no lock).
6. A live session survives a lockout. `change_pin` with a wrong old PIN counts toward the same counter. `reset_student_pin` and `student_unlock` clear the lock, bump `pin_version`, and old session tokens return `PF401`.
7. IP throttle: 20 failures across different students from one IP gives `ip_throttled` for 15 min, and successful logins from that IP before the threshold do not count. A different IP is not affected.
8. Session: token expires at `least(12h, NY midnight)` (test at 23:30 New York with a mocked `now()` via `SET LOCAL`). Revoked, expired, deactivated-student and wrong-version tokens all return `PF401`. Response bodies for unknown student and wrong PIN are identical.
9. Storage hygiene: assert no column in any table contains the raw PIN or a bare SHA-256 of it, and `student_credentials` has no policy and no grants for `anon` or `authenticated` (pgTAP `table_privs_are`).
10. Instructor side: the password verification hook rejects after 5 misses within 15 minutes even via a direct `/auth/v1/token` call. A signup with a non-whitelisted email returns 403, and a revoked email cannot re-register.

Further static tests: the catalog cascade query (4.6) returns 0 rows. Deleting a section with seeded data leaves zero child rows. Every `app` function has `search_path` set (`proconfig`) and no `EXECUTE` for `anon` or `authenticated`. Every public table has RLS enabled.
