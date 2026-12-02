# PeerFeedback backend design A

Status: proposal (competing with design B). Nothing here has been applied to any database.
Target: new empty Supabase project, Postgres 17, Auth, Edge Functions (Deno), Realtime.
Scope: every feature and rule in `docs/BLUEPRINT.md`. Behaviour is unchanged unless a row in section 1 says otherwise.

---

## 1. Key decisions

| # | Decision | Why / divergence from the blueprint |
|---|---|---|
| D1 | **Business logic lives in Postgres functions in a private `app` schema.** Edge functions only do auth, Zod validation, profanity filtering, crypto with edge secrets, email and AI calls, then call exactly one `app.*` function inside one transaction. | Every rule (window, max slots, makeup, waitlist, lockouts) runs in one place under row locks, so no writer path can skip it. `app` is not in PostgREST's exposed schemas, so nobody can call these functions over REST. |
| D2 | **28 edge functions become 7**: `public-api`, `student-auth`, `student-api`, `instructor-auth`, `instructor-api`, `ai`, `super-admin`. Each is `POST {action, ...}` as before. | Fewer cold starts, one shared auth/validation/db module, one place to audit. Action names stay the same as the blueprint's, so the frontend contract maps one to one. |
| D3 | **All DB access from edge goes through `postgres-js` (`prepare:false`, Supavisor transaction pool), connecting as a dedicated `edge_api` login role** that may only `EXECUTE` on `app.*`. | Stability rule 4 is kept and widened from slot locks to every call. Least privilege: a leaked edge DB URL cannot run arbitrary SQL or read tables directly. |
| D4 | **Student auth: the raw PIN is sent over TLS once to `student-auth`.** The server peppers it with HMAC-SHA256 (secret `PIN_PEPPER`), stores it with bcrypt, and returns an **opaque session token** (32 random bytes, only its SHA-256 is stored). Later calls send the token, not a pin hash. | Fixes the blueprint's main weakness (section 6). The UX stays the same: name plus a 4-digit PIN. |
| D5 | **Roster ids, not names, are the keys.** `peer_feedback.rater_id/presenter_id` and `presenter_schedule.presenter_id` are FKs to `students_roster`, with name snapshots kept for display. | Name corrections and reassignments can no longer orphan feedback or grades, and duplicate-name students stay separate. Grades and views come out the same. |
| D6 | **Makeup limits move into a table**, `makeup_capacity_limits(config_id, original_speech_type_id, max_bookings)`, instead of jsonb keyed by type name. The API still accepts and returns the `{ "Introductory Speech": 3 }` shape. | A type rename no longer silently drops a limit, FKs are checked, and the trigger can read the limit without parsing JSON. |
| D7 | **Slot status is derived by trigger** from `slot_bookings` (`app.sync_slot_status`), and `unique(slot_id)` is a DEFERRABLE constraint. | Every writer path (student, admin, move, swap, auto-assign, waitlist) leaves `booking_slots.status` correct. Double booking is impossible at the constraint level, and force-swap works inside one transaction. |
| D8 | **Cascade delete uses `ON DELETE CASCADE` FKs** plus a small audit trigger, replacing the procedural `cascade_delete_section_data`. | Postgres enforces it, so nothing can be forgotten when a table is added later. |
| D9 | **University IDs and AI keys are encrypted in the edge function (AES-256-GCM, WebCrypto)**, not with pgcrypto. University IDs also get a peppered HMAC for lookups. | The key never travels into SQL text, statement logs or `pg_stat_statements`. Same guarantee as the blueprint (the key lives only in edge secrets), with a smaller leak surface. |
| D10 | **Four rate-limit tables become two**: `auth_events` (an append-only log) and `auth_lockouts` (current state per bucket and subject). | One generic mechanism for PIN, submit code, instructor email and instructor IP limits. |
| D11 | **Realtime for students uses Broadcast from DB triggers** on the public topic `slots:{section}:{type}`. The payload is slot id, status and date only, with no PII. Instructors use `postgres_changes` under RLS. | Students have no JWT, so `postgres_changes` under RLS cannot serve them. Slot availability is not sensitive. Notifications stay on polling, as today. |
| D12 | **The submit code is re-checked on submit**, not only on page entry. Received feedback never includes rater identity. | Closes a bypass in which someone calls submit directly without a code. |

Out of scope (removed on purpose in the blueprint): device locks, fingerprints, PIN skip, the old feedback table and the legacy dashboard.

---

## 2. Tables

Conventions: `id uuid pk default gen_random_uuid()`. `created_at`/`updated_at timestamptz not null default now()`, with `updated_at` kept by `app.touch_updated_at()`. All tables are in `public` with RLS enabled. `citext` is used for emails. pgcrypto is in `extensions`.

### 2.1 Course structure
| Table | Columns | Constraints / indexes |
|---|---|---|
| `semesters` | id, name text, starts_on date, ends_on date, is_current bool default false | unique(name); `unique index one_current on semesters((true)) where is_current`; check ends_on >= starts_on |
| `speech_types` | id, name text, is_makeup bool default false, sort_order int, owner_id uuid null → auth.users on delete cascade (null = seeded system type), active bool | unique index on (coalesce(owner_id,'00000000-0000-0000-0000-000000000000'), lower(name)); a partial unique on (owner_id) where is_makeup allows one makeup type per owner |
| `sections` | id, instructor_id uuid not null → auth.users **on delete cascade**, semester_id → semesters on delete restrict, name text, is_active bool, schedule_enabled bool default false | unique(instructor_id, semester_id, name); idx(instructor_id); idx(semester_id) |
| `students_roster` | id, section_id → sections cascade, semester_id → semesters, first_name, last_name text (1–80 chars), display_name text generated `first_name||' '||last_name` stored, name_key text generated `lower(regexp_replace(first_name||' '||last_name,'\s+',' ','g'))` stored, pin_hash text null (bcrypt of HMAC), pin_set_at, is_claimed bool generated `(pin_hash is not null)` stored, is_active bool default true, failed_pin_attempts smallint default 0, locked_until timestamptz, session_version int default 1, university_id_hmac bytea, university_id_enc bytea, university_id_key_ver smallint | unique(section_id, name_key); unique(section_id, university_id_hmac) where not null; idx(section_id) where is_active |
| `section_feedback_config` | section_id pk → sections cascade, rating_labels jsonb not null (5 keys: preparation, nonverbals, clarity, interest, dynamism), criteria jsonb | check jsonb_typeof(rating_labels)='object' |

### 2.2 Schedule, codes, feedback
| Table | Columns | Constraints / indexes |
|---|---|---|
| `presenter_schedule` | id, section_id cascade, speech_type_id → speech_types, presenter_id → students_roster cascade, presenter_name text (snapshot), scheduled_date date, presentation_order int, published bool default false | unique(section_id, scheduled_date, presenter_id); unique(section_id, scheduled_date, presentation_order) **deferrable initially deferred** (so drag and drop can reorder in one statement); idx(section_id, scheduled_date) |
| `access_codes` | id, code text (6 to 10 chars, from an unambiguous alphabet), code_type text check `= 'submit'`, section_id cascade, speech_type_id, valid_on date, expires_at timestamptz, active bool, created_by uuid | unique(section_id, code); idx(code) where active |
| `peer_feedback` | id, section_id cascade, semester_id, speech_type_id, rater_id → roster **on delete set null**, rater_name text, presenter_id → roster cascade, presenter_name text, feedback_date date not null default `app.ny_today()`, preparation/nonverbals/clarity/interest/dynamism smallint check 1..5, comments text check length ≤ 2000, comments_original text (kept before moderation), hidden bool default false, feedback_released bool default false, released_at, flagged bool, flag_reason text, reported bool, report_reason text, reported_at, access_code_id → access_codes on delete set null | **unique(rater_id, presenter_id, speech_type_id, feedback_date)** (duplicate guard); check rater_id <> presenter_id; idx(presenter_id, feedback_released); idx(rater_id, feedback_date); idx(section_id, created_at desc); idx(section_id) where reported or flagged |

### 2.3 Booking
| Table | Columns | Constraints / indexes |
|---|---|---|
| `slot_booking_config` | id, section_id cascade, speech_type_id, enabled bool, opens_at, closes_at timestamptz, max_slots_per_student smallint default 1 check 1..10, hold_seconds int default 300 check 30..1800, allow_multi_slot bool, sequential_day_lock bool | unique(section_id, speech_type_id); check closes_at > opens_at |
| `makeup_capacity_limits` | config_id → slot_booking_config cascade, original_speech_type_id → speech_types, max_bookings int check ≥ 0 | pk(config_id, original_speech_type_id) |
| `booking_slots` | id, section_id cascade, speech_type_id, slot_date date, slot_number smallint, start_time time null, status text check in ('available','locked','booked'), locked_by_session_id uuid, locked_by_student_id uuid, lock_expires_at timestamptz | unique(section_id, speech_type_id, slot_date, slot_number); check `(status='locked') = (locked_by_session_id is not null and lock_expires_at is not null)`; idx(section_id, speech_type_id, slot_date); idx(lock_expires_at) where status='locked'. There is no FK on the lock columns, because cleanup owns them. |
| `slot_bookings` | id, slot_id → booking_slots cascade, section_id cascade, speech_type_id, student_id → roster cascade, original_speech_type_id uuid null → speech_types (the blueprint's `missed_speech_types[]`, which must hold exactly one value, stored as a scalar), confirmation_code text, source text check in ('student','instructor','auto_assign','waitlist','swap'), created_by uuid null | **constraint slot_bookings_slot_key unique(slot_id) deferrable initially immediate**; unique(confirmation_code); **unique(student_id, speech_type_id, original_speech_type_id) where original_speech_type_id is not null** (no duplicate makeup); idx(student_id); idx(section_id, speech_type_id) |
| `swap_waitlist` | id, section_id cascade, speech_type_id, student_id → roster cascade, original_speech_type_id null, desired_date date, status text check in ('waiting','promoted','cancelled','failed'), fail_reason text, resolved_at | unique(student_id, speech_type_id, desired_date) where status='waiting'; idx(section_id, speech_type_id, desired_date, created_at) where status='waiting' |
| `swap_notifications` | id, student_id → roster cascade, section_id cascade, kind text, payload jsonb, read_at | idx(student_id, created_at desc) where read_at is null |

### 2.4 Communication and requests
| Table | Columns | Constraints / indexes |
|---|---|---|
| `student_messages` | id, section_id cascade, student_id → roster cascade, parent_id → student_messages cascade, sender_role text check in ('student','instructor'), sender_user_id uuid null, body text check 1..4000 chars, read_by_student_at, read_by_instructor_at | idx(section_id, created_at desc); idx(student_id, created_at desc) |
| `pin_reset_requests` | id, student_id cascade, section_id cascade, reason text, status text check in ('pending','completed','denied'), resolved_by uuid, resolved_at | unique(student_id) where status='pending' |
| `name_correction_requests` | id, student_id cascade, section_id cascade, requested_first, requested_last text, note text, status as above, resolved_by, resolved_at | unique(student_id) where status='pending' |

### 2.5 Instructors, legal, security
| Table | Columns | Constraints / indexes |
|---|---|---|
| `allowed_instructors` | email citext pk, is_super_admin bool default false, invited_by uuid, invited_at, revoked_at | partial idx where revoked_at is null |
| `instructor_profiles` | user_id pk → auth.users cascade, display_name, time_zone text default 'America/New_York', ai_provider_order text[] default '{gemini,openrouter,groq}', ai_models jsonb | check every array element is in the three providers |
| `instructor_secrets` | user_id → auth.users cascade, provider text, ciphertext bytea, iv bytea, key_ver smallint | pk(user_id, provider). **No RLS policies and no grants**: only edge, through `app` functions, can reach it. |
| `instructor_backup_codes` | id, user_id cascade, code_hash text (bcrypt), used_at | idx(user_id) where used_at is null |
| `site_legal_versions` | id, doc_type text check in ('privacy','terms','cookies'), version int, title, body_md, published_by uuid, published_at | unique(doc_type, version) |
| `site_legal_current` | doc_type pk, version_id → site_legal_versions | |
| `student_sessions` | id, student_id → roster cascade, token_hash bytea unique, session_version int, expires_at, last_seen_at, revoked_at, ip inet, user_agent text | idx(student_id); idx(expires_at) |
| `auth_events` | id bigint identity, bucket text (`pin`,`pin_ip`,`submit_code`,`instr_email`,`instr_ip`,`backup_code`,`roster_ip`), subject text, ip inet, success bool, created_at | idx(bucket, subject, created_at desc); BRIN(created_at) |
| `auth_lockouts` | bucket, subject, fail_count int, window_start, locked_until | pk(bucket, subject) |
| `admin_vault_credentials` | id, label, ciphertext bytea, iv bytea, key_ver, created_by, created_at, last_revealed_at | no grants; super admin only, through `super-admin` |
| `audit_log` | id bigint identity, actor_id uuid, actor_kind text, action text, target_table, target_id uuid, details jsonb, created_at | idx(actor_id, created_at desc) |

Seeds: speech types (Introductory, Informative, Persuasive, Special Occasion, and `Make-up Speech` with is_makeup) and the current semester. The super-admin email is inserted by `supabase/seed.local.sql`, which is never committed (the owner supplies it).

Sharding is not needed. Data volume is in the low thousands of rows per semester. The indexes above cover every hot query, and read replicas are unnecessary.

---

## 3. RLS approach

Base rule: RLS is on for every table, and `anon` has no table privileges at all (`revoke all on all tables in schema public from anon`, including default privileges). `authenticated` (instructors) gets **SELECT only**. All writes go through `instructor-api` → `app.*`. There is no INSERT, UPDATE or DELETE grant, so a buggy policy cannot open a write path.

```sql
create schema app;  -- not exposed by PostgREST
grant usage on schema app to authenticated, edge_api, supabase_auth_admin;

create function app.is_instructor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u
                 join public.allowed_instructors a on a.email = u.email::extensions.citext
                 where u.id = (select auth.uid()) and a.revoked_at is null
                   and u.email_confirmed_at is not null) $$;

create function app.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u
                 join public.allowed_instructors a on a.email = u.email::extensions.citext
                 where u.id = (select auth.uid()) and a.revoked_at is null and a.is_super_admin) $$;

create function app.is_section_owner(p_section uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sections s
                 where s.id = p_section and s.instructor_id = (select auth.uid())) $$;

create function app.owned_section_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.sections where instructor_id = (select auth.uid()) $$;

revoke execute on all functions in schema app from public;
grant execute on function app.is_instructor(), app.is_super_admin(),
  app.is_section_owner(uuid), app.owned_section_ids() to authenticated;
```

| Table(s) | SELECT policy (authenticated) | Notes |
|---|---|---|
| sections | `instructor_id = (select auth.uid())` | |
| students_roster, presenter_schedule, access_codes, peer_feedback, section_feedback_config, slot_booking_config, booking_slots, slot_bookings, swap_waitlist, student_messages, pin_reset_requests, name_correction_requests | `section_id in (select app.owned_section_ids())` | Uses the set form so the planner evaluates it once per statement. `students_roster` is exposed through the view `instructor_roster` (security_invoker), which leaves out `pin_hash`, `university_id_enc` and the lock fields. The base table grant is column-level, without those columns. |
| makeup_capacity_limits | `config_id in (select id from slot_booking_config where section_id in (select app.owned_section_ids()))` | |
| semesters, speech_types | `true` for authenticated | Writes go through RPC (system types are super admin only). |
| instructor_profiles | `user_id = (select auth.uid())` | |
| allowed_instructors, site_legal_versions, audit_log | `app.is_super_admin()` | |
| site_legal_current | `true` for anon and authenticated (public legal text) | the only anon grant |
| instructor_secrets, instructor_backup_codes, student_sessions, auth_events, auth_lockouts, admin_vault_credentials, swap_notifications | **no policy, no grant** | edge only |

Inside `app.*` functions, instructor calls run with `auth.uid()` set. The edge function verifies the JWT first, then runs `select set_config('request.jwt.claims', $claims, true)` in the same transaction, so the same `app.is_section_owner()` helper protects both RLS reads and RPC writes. Each instructor RPC begins with `perform app.assert_section_owner(p_section);`, which raises `PF403` on failure.

---

## 4. Critical SQL

### 4.1 Utilities
```sql
create function app.ny_today() returns date language sql stable as
$$ select (now() at time zone 'America/New_York')::date $$;

create function app.ny_next_midnight() returns timestamptz language sql stable as
$$ select ((app.ny_today() + 1)::timestamp at time zone 'America/New_York') $$;   -- DST-safe

create function app.gen_code(p_len int) returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(x.b, i) % 32) + 1, 1), '' order by i)
  from (select extensions.gen_random_bytes(p_len) as b) x, generate_series(0, p_len - 1) i $$;  -- 256 % 32 = 0, so no bias

create function app.err(p_code text, p_msg text) returns void language plpgsql as $$
begin raise exception using errcode = p_code, message = p_msg; end $$;
-- PF401 session, PF403 forbidden, PF404 not found, PF409 conflict, PF422 invalid, PF423 closed, PF429 locked out
```
The edge layer maps a `PFxxx` SQLSTATE to the HTTP status `xxx` and passes on the message as `{error: {code: message}}`.

### 4.2 Student session and PIN lockout
The edge computes `p_pin_mac = hex(HMAC-SHA256(PIN_PEPPER, student_id || ':' || pin))`. Only this MAC reaches the DB.
```sql
create function app.student_sign_in(p_student uuid, p_pin_mac text, p_ip inet, p_ua text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.students_roster; v_token text; v_exp timestamptz;
begin
  -- per-IP spray guard: 30 misses per IP per hour, then a 1 h block
  if exists (select 1 from public.auth_lockouts where bucket = 'pin_ip' and subject = host(p_ip)
             and locked_until > now()) then
    return jsonb_build_object('ok', false, 'code', 'ip_locked');
  end if;
  select * into r from public.students_roster where id = p_student and is_active for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'invalid'); end if;
  if r.locked_until > now() then
    return jsonb_build_object('ok', false, 'code', 'locked', 'locked_until', r.locked_until);
  end if;
  if r.pin_hash is null then return jsonb_build_object('ok', false, 'code', 'unclaimed'); end if;

  if extensions.crypt(p_pin_mac, r.pin_hash) = r.pin_hash then
    update public.students_roster set failed_pin_attempts = 0, locked_until = null where id = r.id;
    insert into public.auth_events(bucket, subject, ip, success) values ('pin', r.id::text, p_ip, true);
    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_exp := least(now() + interval '12 hours', app.ny_next_midnight());
    insert into public.student_sessions(student_id, token_hash, session_version, expires_at, ip, user_agent)
    values (r.id, extensions.digest(v_token, 'sha256'), r.session_version, v_exp, p_ip, left(p_ua, 300));
    return jsonb_build_object('ok', true, 'token', v_token, 'expires_at', v_exp,
             'student', jsonb_build_object('id', r.id, 'name', r.display_name, 'section_id', r.section_id));
  end if;

  -- failure path: RETURN (never RAISE) so the counter update commits
  update public.students_roster
     set failed_pin_attempts = case when failed_pin_attempts + 1 >= 5 then 0 else failed_pin_attempts + 1 end,
         locked_until        = case when failed_pin_attempts + 1 >= 5 then now() + interval '24 hours' end
   where id = r.id
   returning locked_until into v_exp;
  insert into public.auth_events(bucket, subject, ip, success) values ('pin', r.id::text, p_ip, false);
  perform app.bump_ip_failures('pin_ip', host(p_ip), 30, interval '1 hour', interval '1 hour');
  return jsonb_build_object('ok', false, 'code', case when v_exp is not null then 'locked' else 'wrong_pin' end,
           'locked_until', v_exp, 'attempts_left', 5 - (select failed_pin_attempts from public.students_roster where id = r.id));
end $$;

create function app.require_student(p_token text,
  out session_id uuid, out student_id uuid, out section_id uuid, out display_name text)
language plpgsql security definer set search_path = '' as $$
begin
  select s.id, r.id, r.section_id, r.display_name into session_id, student_id, section_id, display_name
  from public.student_sessions s join public.students_roster r on r.id = s.student_id
  where s.token_hash = extensions.digest(p_token, 'sha256')
    and s.revoked_at is null and s.expires_at > now()
    and s.session_version = r.session_version and r.is_active
    and (r.locked_until is null or r.locked_until <= now());
  if not found then perform app.err('PF401', 'session_invalid'); end if;
  update public.student_sessions set last_seen_at = now()
   where id = session_id and last_seen_at < now() - interval '1 minute';
end $$;
```
`claim` sets `pin_hash = crypt(p_pin_mac, gen_salt('bf', 10))` only `where pin_hash is null` (row locked), then signs in. `change_pin` needs the current PIN MAC. It sets the new hash, does `session_version += 1` (which kills other sessions) and returns a fresh token. An instructor PIN reset sets `pin_hash = null`, `session_version += 1`, clears the lockout, and completes the pending request.

### 4.3 Slot status sync and realtime broadcast (every writer path)
```sql
create function app.sync_slot_status(p_slot uuid) returns void
language sql security definer set search_path = '' as $$
  update public.booking_slots s
     set status = x.st,
         locked_by_session_id = case when x.st = 'locked' then s.locked_by_session_id end,
         locked_by_student_id = case when x.st = 'locked' then s.locked_by_student_id end,
         lock_expires_at      = case when x.st = 'locked' then s.lock_expires_at end
    from (select case when exists (select 1 from public.slot_bookings b where b.slot_id = p_slot) then 'booked'
                      when s2.status = 'locked' and s2.lock_expires_at > now() then 'locked'
                      else 'available' end as st
            from public.booking_slots s2 where s2.id = p_slot) x
   where s.id = p_slot
     and (s.status is distinct from x.st or (x.st <> 'locked' and s.locked_by_session_id is not null)) $$;
-- clears lock columns in the same statement as status='booked', so the lock check constraint holds

create function app.trg_booking_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE','DELETE') then perform app.sync_slot_status(old.slot_id); end if;
  if tg_op in ('INSERT','UPDATE') then perform app.sync_slot_status(new.slot_id); end if;
  return null;
end $$;
create trigger slot_bookings_sync after insert or delete or update of slot_id on public.slot_bookings
  for each row execute function app.trg_booking_sync();

create function app.trg_slot_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(jsonb_build_object('slot_id', new.id, 'status', new.status, 'slot_date', new.slot_date),
                        'slot_changed', format('slots:%s:%s', new.section_id, new.speech_type_id), false);
  return null;
end $$;
create trigger booking_slots_broadcast_ins after insert on public.booking_slots
  for each row execute function app.trg_slot_broadcast();
create trigger booking_slots_broadcast_upd after update of status on public.booking_slots
  for each row when (old.status is distinct from new.status) execute function app.trg_slot_broadcast();
```

### 4.4 Makeup capacity trigger
```sql
create function app.enforce_makeup_booking_capacity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_slot record; v_is_makeup boolean; v_orig_makeup boolean; v_cfg uuid; v_limit int; v_used int;
begin
  select s.section_id, s.speech_type_id into v_slot from public.booking_slots s where s.id = new.slot_id;
  if not found then perform app.err('PF404', 'slot_not_found'); end if;
  if v_slot.section_id <> new.section_id or v_slot.speech_type_id <> new.speech_type_id then
    perform app.err('PF422', 'booking_slot_mismatch'); end if;
  if not exists (select 1 from public.students_roster r where r.id = new.student_id and r.section_id = new.section_id) then
    perform app.err('PF422', 'student_not_in_section'); end if;

  select is_makeup into v_is_makeup from public.speech_types where id = new.speech_type_id;
  if not v_is_makeup then
    if new.original_speech_type_id is not null then perform app.err('PF422', 'original_type_only_for_makeup'); end if;
    return new;
  end if;
  if new.original_speech_type_id is null then perform app.err('PF422', 'makeup_requires_one_original_type'); end if;
  select is_makeup into v_orig_makeup from public.speech_types where id = new.original_speech_type_id;
  if v_orig_makeup is distinct from false then perform app.err('PF422', 'invalid_original_type'); end if;

  -- serialize all makeup writers for this section: lock the config row
  select id into v_cfg from public.slot_booking_config
   where section_id = new.section_id and speech_type_id = new.speech_type_id for update;
  if not found then perform app.err('PF409', 'makeup_not_configured'); end if;

  if exists (select 1 from public.slot_bookings b
              where b.student_id = new.student_id and b.speech_type_id = new.speech_type_id
                and b.original_speech_type_id = new.original_speech_type_id and b.id <> new.id) then
    perform app.err('PF409', 'makeup_duplicate_original'); end if;

  select max_bookings into v_limit from public.makeup_capacity_limits
   where config_id = v_cfg and original_speech_type_id = new.original_speech_type_id;
  if v_limit is null then perform app.err('PF409', 'makeup_type_not_offered'); end if;

  select count(*) into v_used from public.slot_bookings b
   where b.section_id = new.section_id and b.speech_type_id = new.speech_type_id
     and b.original_speech_type_id = new.original_speech_type_id and b.id <> new.id;
  if v_used >= v_limit then perform app.err('PF409', 'makeup_capacity_full'); end if;
  return new;
end $$;

create trigger slot_bookings_makeup before insert or update of slot_id, student_id, section_id,
  speech_type_id, original_speech_type_id on public.slot_bookings
  for each row execute function app.enforce_makeup_booking_capacity();
```
Correctness note: the function is VOLATILE and runs under READ COMMITTED, so the `count(*)` after `FOR UPDATE` takes a fresh snapshot and sees rows committed by the writer that held the lock before us. Every `app` transaction runs at READ COMMITTED; the edge never sets a higher isolation level. Assumption to confirm against the live code: a missing limit means "not offered" (the blueprint says students see remaining places per configured type).

### 4.5 Atomic slot lock
```sql
create function app.lock_slot(p_token text, p_slot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; v_slot public.booking_slots; v_cfg public.slot_booking_config; v_exp timestamptz;
begin
  select * into me from app.require_student(p_token);
  select * into v_slot from public.booking_slots where id = p_slot and section_id = me.section_id;
  if not found then perform app.err('PF404', 'slot_not_found'); end if;
  select * into v_cfg from public.slot_booking_config
   where section_id = v_slot.section_id and speech_type_id = v_slot.speech_type_id;
  if not coalesce(v_cfg.enabled, false) or now() < v_cfg.opens_at or now() >= v_cfg.closes_at then
    perform app.err('PF423', 'booking_window_closed'); end if;
  if v_slot.slot_date < app.ny_today() then perform app.err('PF422', 'slot_in_past'); end if;

  -- release this session's other holds for the same type (one hold at a time)
  update public.booking_slots set status = 'available', locked_by_session_id = null,
         locked_by_student_id = null, lock_expires_at = null
   where locked_by_session_id = me.session_id and speech_type_id = v_slot.speech_type_id
     and id <> p_slot and status = 'locked';

  -- atomic compare-and-set. A concurrent locker blocks on the row lock and then re-checks the WHERE
  -- against the committed version (EvalPlanQual), so it gets 0 rows.
  update public.booking_slots
     set status = 'locked', locked_by_session_id = me.session_id, locked_by_student_id = me.student_id,
         lock_expires_at = now() + make_interval(secs => v_cfg.hold_seconds)
   where id = p_slot
     and (status = 'available'
          or (status = 'locked' and (lock_expires_at <= now() or locked_by_session_id = me.session_id)))
  returning lock_expires_at into v_exp;
  if v_exp is null then return jsonb_build_object('ok', false, 'code', 'slot_taken'); end if;
  return jsonb_build_object('ok', true, 'lock_expires_at', v_exp, 'server_now', now());
end $$;
```
`unlock_slot` and `unlock_all_session` reset rows `where locked_by_session_id = me.session_id and status = 'locked'`.

### 4.6 Book transaction (shared core for student, instructor, auto-assign)
```sql
create function app.book_core(p_student uuid, p_slot uuid, p_original uuid, p_source text,
                              p_session uuid, p_student_rules boolean, p_actor uuid default null)
returns public.slot_bookings language plpgsql security definer set search_path = '' as $$
declare v_slot public.booking_slots; v_cfg public.slot_booking_config; v_makeup boolean;
        v_count int; v_row public.slot_bookings;
begin
  select * into v_slot from public.booking_slots where id = p_slot for update;
  if not found then perform app.err('PF404', 'slot_not_found'); end if;
  select * into v_cfg from public.slot_booking_config
   where section_id = v_slot.section_id and speech_type_id = v_slot.speech_type_id for update;  -- per section+type mutex
  if not found then perform app.err('PF409', 'booking_not_configured'); end if;
  if v_slot.status = 'booked' then perform app.err('PF409', 'slot_taken'); end if;
  if v_slot.status = 'locked' and v_slot.lock_expires_at > now()
     and v_slot.locked_by_session_id is distinct from p_session then perform app.err('PF409', 'slot_locked'); end if;
  if not exists (select 1 from public.students_roster where id = p_student and section_id = v_slot.section_id and is_active) then
    perform app.err('PF403', 'student_not_in_section'); end if;
  select is_makeup into v_makeup from public.speech_types where id = v_slot.speech_type_id;

  if p_student_rules then
    if not v_cfg.enabled or now() < v_cfg.opens_at or now() >= v_cfg.closes_at then perform app.err('PF423', 'booking_window_closed'); end if;
    if v_slot.slot_date < app.ny_today() then perform app.err('PF422', 'slot_in_past'); end if;
    select count(*) into v_count from public.slot_bookings
     where student_id = p_student and speech_type_id = v_slot.speech_type_id;
    if v_count >= v_cfg.max_slots_per_student then perform app.err('PF409', 'max_slots_reached'); end if;
    if not v_makeup and not v_cfg.allow_multi_slot and v_count > 0 then perform app.err('PF409', 'already_booked'); end if;
    if v_cfg.sequential_day_lock and exists (
         select 1 from public.booking_slots s
          where s.section_id = v_slot.section_id and s.speech_type_id = v_slot.speech_type_id
            and s.slot_date >= app.ny_today() and s.slot_date < v_slot.slot_date
            and (s.status = 'available' or (s.status = 'locked' and s.lock_expires_at <= now()))) then
      perform app.err('PF409', 'earlier_day_open'); end if;
  end if;

  insert into public.slot_bookings(slot_id, section_id, speech_type_id, student_id, original_speech_type_id,
                                   confirmation_code, source, created_by)
  values (p_slot, v_slot.section_id, v_slot.speech_type_id, p_student, p_original,
          app.gen_code(8), p_source, p_actor)
  returning * into v_row;            -- makeup trigger fires here; sync trigger marks the slot booked
  return v_row;
end $$;
```
`app.student_book(p_token, p_slot, p_original)` = `require_student` + `book_core(..., 'student', me.session_id, true)`. `app.admin_book_student` = `assert_section_owner` + `book_core(..., 'instructor', null, false, auth.uid())`. Instructors skip the window, max and sequential rules but not the makeup trigger, slot uniqueness or a live student hold. Semantics of `sequential_day_lock` (an earlier day must fill first) need to be confirmed against the live code before build.

### 4.7 Waitlist mover
```sql
create function app.promote_waitlist(p_slot uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_slot public.booking_slots; v_w public.swap_waitlist; v_b public.slot_bookings;
        v_has boolean; v_next uuid := p_slot; v_moves int := 0;
begin
  for i in 1..50 loop                                    -- bounded chain of moves
    select * into v_slot from public.booking_slots where id = v_next for update;
    exit when not found or v_slot.status = 'booked' or v_slot.slot_date < app.ny_today()
           or (v_slot.status = 'locked' and v_slot.lock_expires_at > now());
    select * into v_w from public.swap_waitlist w
     where w.section_id = v_slot.section_id and w.speech_type_id = v_slot.speech_type_id
       and w.desired_date = v_slot.slot_date and w.status = 'waiting'
     order by w.created_at, w.id limit 1 for update skip locked;
    exit when not found;
    select * into v_b from public.slot_bookings b
     where b.student_id = v_w.student_id and b.speech_type_id = v_w.speech_type_id
       and b.original_speech_type_id is not distinct from v_w.original_speech_type_id
     limit 1 for update;
    v_has := found;
    begin                                                -- subtransaction per waiter
      if v_has then
        update public.slot_bookings set slot_id = v_slot.id, source = 'waitlist', updated_at = now() where id = v_b.id;
        v_next := v_b.slot_id;                           -- old slot is now free: try to fill it too
      else
        insert into public.slot_bookings(slot_id, section_id, speech_type_id, student_id,
                                         original_speech_type_id, confirmation_code, source)
        values (v_slot.id, v_slot.section_id, v_slot.speech_type_id, v_w.student_id,
                v_w.original_speech_type_id, app.gen_code(8), 'waitlist');
        v_next := null;
      end if;
      update public.swap_waitlist set status = 'promoted', resolved_at = now() where id = v_w.id;
      insert into public.swap_notifications(student_id, section_id, kind, payload)
      values (v_w.student_id, v_w.section_id, case when v_has then 'swap_completed' else 'waitlist_booked' end,
              jsonb_build_object('slot_id', v_slot.id, 'slot_date', v_slot.slot_date, 'slot_number', v_slot.slot_number));
      v_moves := v_moves + 1;
    exception when others then
      update public.swap_waitlist set status = 'failed', fail_reason = left(sqlerrm, 200), resolved_at = now()
       where id = v_w.id;
      continue;                                          -- same slot, next waiter
    end;
    exit when v_next is null;
  end loop;
  return v_moves;
end $$;
```
Callers, all in the same transaction as the change that freed the slot: student `cancel` and `reschedule`, `admin_cancel_booking`, `admin_move_booking`, slot creation (`generate_slots`, `copy_booking_settings`), the lock-expiry cron job, and a 5-minute sweep job as a safety net.

### 4.8 Cascade delete
Every child FK of `sections` and `students_roster` is declared `on delete cascade`. `sections.instructor_id → auth.users on delete cascade`, so account deletion removes everything.
```sql
create function app.trg_section_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log(actor_id, actor_kind, action, target_table, target_id, details)
  values ((select auth.uid()), 'instructor', 'section.delete', 'sections', old.id,
          jsonb_build_object('name', old.name,
            'roster', (select count(*) from public.students_roster where section_id = old.id),
            'feedback', (select count(*) from public.peer_feedback where section_id = old.id)));
  return old;
end $$;
create trigger sections_before_delete before delete on public.sections
  for each row execute function app.trg_section_deleted();

create function app.delete_instructor_account() returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  select email into v_email from auth.users where id = (select auth.uid());
  if app.is_super_admin() and (select count(*) from public.allowed_instructors
                                where is_super_admin and revoked_at is null) = 1 then
    perform app.err('PF409', 'last_super_admin'); end if;
  update public.allowed_instructors set revoked_at = now() where email = v_email::extensions.citext;
  delete from public.sections where instructor_id = (select auth.uid());   -- cascades
end $$;
```
After this commits, the edge calls `auth.admin.deleteUser(uid)`, which cascades `instructor_profiles`, `instructor_secrets` and `backup_codes`.

### 4.9 Whitelist auth hook (Before User Created)
```sql
create function app.hook_instructor_whitelist(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(event -> 'user' ->> 'email');
begin
  if v_email is null or not exists (select 1 from public.allowed_instructors
       where email = v_email::extensions.citext and revoked_at is null) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403,
             'message', 'This email has not been invited.'));
  end if;
  return '{}'::jsonb;
end $$;
revoke execute on function app.hook_instructor_whitelist(jsonb) from public, anon, authenticated;
grant execute on function app.hook_instructor_whitelist(jsonb) to supabase_auth_admin;
```
Enable it under Auth → Hooks → Before User Created (`pg-functions://postgres/app/hook_instructor_whitelist`). Also: disable anonymous sign-ins and all OAuth/phone providers, require email confirmation, set the minimum password length to 12, and turn on leaked-password protection if the plan allows.

### 4.10 Cleanup jobs (pg_cron)
```sql
create function app.job_release_expired_locks() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in update public.booking_slots set status = 'available', locked_by_session_id = null,
                  locked_by_student_id = null, lock_expires_at = null
            where status = 'locked' and lock_expires_at < now() returning id
  loop perform app.promote_waitlist(r.id); end loop;
end $$;

create function app.job_hourly_cleanup() returns void
language sql security definer set search_path = '' as $$
  delete from public.student_sessions where expires_at < now() - interval '1 day' or revoked_at < now() - interval '1 day';
  delete from public.auth_events where created_at < now() - interval '30 days';
  delete from public.auth_lockouts where locked_until < now() - interval '1 day';
  update public.access_codes set active = false where active and expires_at < now();
  delete from public.swap_notifications where read_at < now() - interval '180 days';
  update public.students_roster set locked_until = null where locked_until < now();
$$;

create function app.job_waitlist_sweep() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select distinct s.id from public.booking_slots s join public.swap_waitlist w
             on w.section_id = s.section_id and w.speech_type_id = s.speech_type_id
            and w.desired_date = s.slot_date and w.status = 'waiting'
           where s.status = 'available' and s.slot_date >= app.ny_today()
  loop perform app.promote_waitlist(r.id); end loop;
end $$;

select cron.schedule('release-expired-locks', '* * * * *',   $$select app.job_release_expired_locks()$$);
select cron.schedule('hourly-cleanup',        '7 * * * *',   $$select app.job_hourly_cleanup()$$);
select cron.schedule('waitlist-sweep',        '*/5 * * * *', $$select app.job_waitlist_sweep()$$);
select cron.schedule('purge-cron-history',    '0 4 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
```
Correctness never depends on cron: `lock_slot` and `book_core` already treat an expired lock as free. Cron only tidies up and promotes waiters.

### 4.11 Auto-assign (sketch)
`app.auto_assign_remaining_slots(p_section, p_type)`: assert ownership. Refuse makeup types and refuse while `now() < closes_at`. Then:
`with e as (select id, row_number() over (order by random()) rn from students_roster r where section_id = p_section and is_active and not exists (booking for p_type)), o as (select id, row_number() over (order by slot_date, slot_number) rn from booking_slots where ... and slot_date >= ny_today() and (status = 'available' or (status = 'locked' and lock_expires_at <= now())))`. Loop over `e join o using (rn)` and call `book_core(..., 'auto_assign', null, false)` in a subtransaction for each pair, collecting failures. Existing bookings are never touched. `get_auto_assign_eligibility` returns the same two counts without writing.

`app.copy_booking_settings(p_source, p_targets uuid[], p_types uuid[] /*null = all*/, p_parts text[] /*rules,windows,makeup_limits,dates_slots*/)` asserts ownership of the source and every target. It handles each target in its own `begin ... exception` block. It upserts the config (`on conflict (section_id, speech_type_id) do update` for the selected parts only), replaces `makeup_capacity_limits` rows, inserts missing slots with `on conflict do nothing` (never deleting booked slots), runs `promote_waitlist` on new slots, and calls `generate_submit_codes_from_schedule` when `schedule_enabled`. It returns `[{section_id, ok, created_slots, error}]`.

---

## 5. API surface

All edge functions run with `verify_jwt = false` at the gateway and authenticate themselves. Inputs are checked by Zod with `.strict()`. Every response includes `server_now` (for `serverNow()`). Errors look like `{error:{code,message}}` with the HTTP status taken from `PFxxx`. CORS allows only the Vercel origin(s).

| Function | Action | Caller | Input | Auth check → `app` function |
|---|---|---|---|---|
| `public-api` | `list_sections` | sign-in wizard | – | none, IP-rate-limited → `list_public_sections` (current semester, name and id only) |
| | `get_roster_names` | wizard | section_id | none (public on purpose), 60/IP/10 min → `{id, display_name, is_claimed}` |
| | `get_legal_current`, `server_time` | anyone | doc_type? | none |
| `student-auth` | `claim` | first sign-in | student_id, pin (4 digits), pin_confirm | edge MACs the PIN → `student_claim` (only if unclaimed; same IP limits) |
| | `sign_in` | wizard | student_id, pin | → `student_sign_in` (5 misses → 24 h; IP spray guard) |
| | `get_profile` | 5-min validator | session token | `require_student` |
| | `change_pin` | settings | current_pin, new_pin | token + current PIN MAC (counts toward the lockout) → new token |
| | `sign_out` | – | token | revokes the session |
| | `request_pin_reset` | locked/forgot screen | student_id, reason | none; one pending per student, 3/IP/hour |
| | `validate_name`, `submit_name_correction` | student | first, last / requested names | token |
| `student-api` | `verify_submit_access` | rating page | code | token; `submit_code` bucket: 10 misses/15 min → 15-min lock; code active, today's NY date, own section |
| | `list_today_presenters`, `list_completed` | rating page | code | token + valid code |
| | `submit_feedback` | rating page | code, presenter_id, 5 ratings, comments | token, **code re-verified**, presenter scheduled today, not self, profanity filter (edge), unique guard |
| | `get_student_feedback`, `career_stats`, `get_section_roster`, `list_sections` | home, history, profile | speech_type_id? | token; only released and non-hidden items, no rater identity; `days_submitted`, `submission_count`, `locked: submission_count = 0` |
| | `report_feedback` | history | feedback_id, reason | token; must be the presenter |
| | `get_picker`, `get_slots` | booking | speech_type_id | token; window and past-date filtering on the server |
| | `lock_slot`, `unlock_slot`, `unlock_all_session` | booking | slot_id | token → 4.5 |
| | `book`, `book_makeup` | booking | slot_id, original_speech_type_id (makeup) | token → `student_book` → 4.6 |
| | `cancel`, `reschedule` | manage bookings | booking_id, new_slot_id | token, owns the booking, window open; frees the slot → `promote_waitlist` |
| | `get_my_bookings`, `lookup` | manage | confirmation_code | token; own bookings only |
| | `join_waitlist`, `leave_waitlist`, `my_waitlists` | manage | speech_type_id, desired_date | token; the date must have slots and differ from the current booking date |
| | `get_notifications`, `mark_notifications_read` | bell | ids? | token |
| | `send_message`, `list_mine`, `mark_read` | messages | body | token; 10 sends/hour |
| `instructor-auth` | `login` | login page | email, password | IP and email lockout check → server-side `signInWithPassword` → records the result → returns the session (client calls `setSession`). Email: 5 misses/15 min → 15-min lock. IP: 20 misses/hour → **7-day IP block**. |
| | `recover_with_backup_code` | login | email, code, new_password | lockout buckets; bcrypt compare; single use |
| `instructor-api` | `batch_init` | dashboard load | – | JWT + `is_instructor` → profile, sections, semesters, types, counts |
| | sections: `create_section`, `update_section`, `delete_section` | | | JWT + owner |
| | semesters: `list_semesters`, `create_semester`, `set_current_semester` | | | JWT (set current = super admin) |
| | speech types: `create_speech_type`, `update_speech_type`, `archive_speech_type`, `reorder_speech_types` | | | JWT; owner or super admin for system rows |
| | students: `add_student`, `bulk_import_students` (≤ 500 rows), `update_student`, `toggle_student_active`, `delete_student`, `set_university_id` (edge encrypts), `unlock_student` | | | JWT + section owner |
| | PIN and names: `list_pin_resets`, `reset_student_pin`, `deny_pin_reset`, `list_name_corrections`, `approve_name_correction` (updates roster and snapshots), `deny_name_correction` | | | JWT + owner |
| | schedule: `list_presenters`, `save_schedule_draft`, `publish_schedule`, `clear_schedule`, `generate_submit_codes_from_schedule` | | | JWT + owner |
| | codes: `list_codes`, `create_code`, `deactivate_code`, `delete_code` | | | JWT + owner |
| | feedback config: `get_feedback_config`, `update_feedback_config` | | | JWT + owner |
| | moderation: `get_feedback`, `release_feedback` (presenter, section or all), `unrelease_feedback`, `flag_feedback`, `unflag_feedback`, `moderate_feedback` (edit/hide, keeps the original), `reassign_feedback`, `clear_report`, `delete_feedback` | | | JWT + owner |
| | booking: `get_booking_config`, `upsert_booking_config`, `set_makeup_limits`, `generate_slots`, `add_slot`, `delete_slot` (only if not booked), `list_bookings`, `list_waitlist`, `remove_from_waitlist`, `admin_book_student`, `admin_move_booking`, `admin_cancel_booking`, `admin_force_swap` (deferred unique), `get_auto_assign_eligibility`, `auto_assign_remaining_slots`, `copy_booking_settings`, `export_schedule` | | | JWT + owner of every section touched |
| | grades: `export_grades` (CSV rows: `least(10, days)`), `get_stats` | | | JWT + owner |
| | messages: `list_section_messages`, `reply_message`, `mark_message_read` | | | JWT + owner |
| | profile: `get_profile`, `update_profile`, `generate_backup_codes`, `delete_account` | | | JWT |
| | legal: `get_legal_draft` | | | JWT |
| `ai` | `generate_insights` | instructor | section_id, presenter_id, speech_type_id | JWT + owner. Decrypts the keys and tries providers in `ai_provider_order` (20 s timeout each). Names are pseudonymised before sending. If every provider fails, local `generateFallbackInsights`. |
| | `fetch_models`, `save_ai_key`, `delete_ai_key` | profile | provider, key | JWT; keys AES-GCM encrypted, returns `has_key` only |
| `super-admin` | `invite_instructor`, `revoke_instructor`, `list_instructors` | super admin | email, is_super_admin | JWT + `is_super_admin` → whitelist row + `auth.admin.inviteUserByEmail` |
| | `publish_legal`, `legal_history` | super admin | doc_type, title, body_md | JWT + super admin; inserts version `n+1` and moves `site_legal_current` |
| | `vault_store`, `vault_list`, `vault_reveal` | hidden vault page | label, secret | JWT + super admin + `aal2` when MFA is enrolled; AES-GCM with `VAULT_KEY`; reveal is audited |

Secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (only for `auth.admin.*`), `EDGE_DB_URL` (the `edge_api` role through the Supavisor pooler at :6543), `PIN_PEPPER`, `UNIVERSITY_ID_KEY`, `UNIVERSITY_ID_HMAC_KEY`, `AI_KEY_ENC_KEY`, `VAULT_KEY`, `RESEND_API_KEY`, `ALLOWED_ORIGINS`.

---

## 6. Student auth: weaknesses in the blueprint and the fix

| # | Blueprint weakness | Impact | Fix in this design |
|---|---|---|---|
| W1 | The client hashes the 4-digit PIN with unsalted SHA-256. | There are only 10,000 possible hashes. A DB leak, log line or XSS read of `sessionStorage` reveals the PIN in milliseconds, and the hash itself works as the password. | The raw PIN goes over TLS to the server only. Storage is `bcrypt(HMAC(PIN_PEPPER, student_id:pin))`. Without the pepper, a DB dump cannot be brute-forced, and the student_id salt prevents shared precomputation. |
| W2 | `pinHash` is replayed on every call and stays valid until the PIN changes. | A captured value is a permanent credential. | An opaque random token, stored hashed, expiring at `min(12h, NY midnight)`, revocable through `session_version`. PIN change or reset, deactivation and lockout kill every session at once. |
| W3 | The lockout is per student only. | Spraying: an attacker tries PIN `1234` against all 600 public roster names, 4 tries each, without ever triggering a lockout (the expected hit rate is about 0.04% per try per account). | The `pin_ip` bucket allows 30 misses per IP per hour, then a 1-hour block. Plus roster-name IP limits and an alert when one IP fails on more than 10 distinct students. |
| W4 | Names are public, so anyone can lock any student out for 24 hours (5 bad tries). | A griefing DoS. | Kept on purpose, because the rule is required. Mitigations: the IP bucket limits mass lockouts, instructors get `unlock_student`, and the locked screen offers "request PIN reset". |
| W5 | Unclaimed accounts (and accounts after a PIN reset) can be claimed by anyone who knows the name. | Account takeover before the real student signs in. | The UX is unchanged by default. An optional per-section flag `require_claim_code` lets the instructor hand out a 6-character one-time code (stored hashed) for first claims and resets. Claims are audited, and the instructor sees "claimed at / from IP". |
| W6 | The failure counter can roll back. | If the verify path raised an exception, the `attempt_count += 1` would be rolled back with it, and the lockout would never happen. | `student_sign_in` returns a result instead of raising on failure, so the update commits (see 4.2, tested in 8.3). |
| W7 | Instructors call `signInWithPassword` directly on GoTrue. | The edge lockout pre-check can be bypassed by calling GoTrue straight away. | Login goes through `instructor-auth`, which calls GoTrue server-side. GoTrue's own rate limits are tightened as a second layer. On a plan that has it, the Password Verification hook can enforce the lockout inside Auth itself. |

The UX is unchanged: section → name → 4 digits. The client keeps the token in `sessionStorage` and the name and ids in `localStorage`. The 1-minute expiry check and 5-minute `get_profile` validator stay, and any 401 expires the session.

---

## 7. Migration files (`supabase/migrations/`)

| # | File | Contents |
|---|---|---|
| 1 | `0001_extensions_roles_schemas.sql` | `pgcrypto`, `citext`, `pg_cron` (in `extensions`); `create schema app`; `edge_api` login role (password set out of band), `grant usage on schema app` |
| 2 | `0002_util.sql` | `touch_updated_at`, `ny_today`, `ny_next_midnight`, `gen_code`, `err` |
| 3 | `0003_core_tables.sql` | semesters, speech_types, sections, students_roster, section_feedback_config, instructor_profiles, instructor_secrets, instructor_backup_codes, allowed_instructors |
| 4 | `0004_feedback_tables.sql` | presenter_schedule, access_codes, peer_feedback |
| 5 | `0005_booking_tables.sql` | slot_booking_config, makeup_capacity_limits, booking_slots, slot_bookings (deferrable unique), swap_waitlist, swap_notifications |
| 6 | `0006_comm_tables.sql` | student_messages, pin_reset_requests, name_correction_requests |
| 7 | `0007_security_tables.sql` | student_sessions, auth_events, auth_lockouts, site_legal_versions/current, admin_vault_credentials, audit_log |
| 8 | `0008_privileges.sql` | revoke all from anon/authenticated, including default privileges; grant SELECT (column lists for the roster) to authenticated; the `instructor_roster` view |
| 9 | `0009_rls.sql` | enable RLS everywhere, helper functions, all policies from section 3 |
| 10 | `0010_triggers.sql` | updated_at triggers, makeup capacity, slot sync, broadcast, section-delete audit |
| 11 | `0011_rpc_student_auth.sql` | `require_student`, `student_claim`, `student_sign_in`, `change_pin`, `sign_out`, `request_pin_reset`, name checks, `bump_ip_failures`, `check_lockout` |
| 12 | `0012_rpc_feedback.sql` | submit-code verify, presenter lists, `submit_feedback`, `get_student_feedback`, `career_stats`, report |
| 13 | `0013_rpc_booking.sql` | `sync_slot_status`, `lock_slot`, unlocks, `book_core`, `student_book`, cancel, reschedule, `promote_waitlist`, waitlist actions, notifications |
| 14 | `0014_rpc_instructor.sql` | ownership asserts and every `instructor-api` action |
| 15 | `0015_rpc_booking_admin.sql` | admin book/move/cancel/force-swap, `copy_booking_settings`, auto-assign, `generate_submit_codes_from_schedule`, `export_grades` view `app.v_participation` |
| 16 | `0016_rpc_super_admin.sql` | invite/revoke rows, legal publish/history, vault rows, `delete_instructor_account` |
| 17 | `0017_auth_hook.sql` | `hook_instructor_whitelist` and its grants |
| 18 | `0018_cron.sql` | the jobs from 4.10 |
| 19 | `0019_grants_edge_api.sql` | `revoke execute on all functions in schema app from public`; `grant execute` on each entry-point function to `edge_api` only |
| 20 | `seed.sql` | speech types and the current semester. The super-admin email goes in a separate uncommitted `seed.local.sql`. |

---

## 8. Test plan

Tooling: pgTAP through `supabase test db` (local stack) for single-session rules, plus a Deno script (`tests/db/concurrency.test.ts`) that opens N separate `postgres-js` connections as `edge_api` for races. Fixtures: 1 instructor, 1 section with 30 students, a Regular config, a Make-up config with a limit of 3 for Introductory, and 10 slots.

### 8.1 Concurrent lock race
1. Sign in 20 students (20 tokens). Fire `app.lock_slot(token_i, S)` from 20 connections released together by a barrier (`Promise.all` after every connection has run `select 1`). Expect exactly 1 `ok:true` and 19 `slot_taken`, and the slot row has `locked_by_session_id` = the winner.
2. Repeat 50 times with random slots. Expect no deadlock errors (`40P01`) and no 500s.
3. Expired hold: set `lock_expires_at = now() - 1s` on the winner. Another student's `lock_slot` succeeds. The old holder's `book` fails with `slot_locked`.
4. Book race: 2 students who each hold no lock call `student_book` on the same available slot. Expect one booking and one `slot_taken`, and `count(*) from slot_bookings where slot_id = S` is 1.
5. Same-student double tab: 2 parallel `book` calls on different slots of a regular type. Expect one success and one `already_booked` (the config `FOR UPDATE` serializes them).
6. Force swap of A↔B ends with both slots `booked`, which shows the deferred unique and sync trigger work.

### 8.2 Makeup limit of 3 for Introductory, through every writer path
Fill 3 Introductory makeups using a different path each time, then try the 4th through **each** path, with the DB reset per case. Every 4th attempt must fail with `makeup_capacity_full`:
| Path | Call |
|---|---|
| student | `student_book(token, slot, intro_id)` |
| instructor | `admin_book_student(...)` with claims set |
| move | `admin_move_booking` of a makeup booking for another original type (Informative) changed to Introductory, and a slot move inside the makeup type (must succeed, because a booking does not count against itself) |
| waitlist | a waiter with `original = intro` is promoted on cancel: the waitlist row ends as `failed`, no booking is made, and the next waiter is tried |
| auto-assign | refuses makeup types (`PF422`), and `book_core` called directly with `p_student_rules=false` still fails |
| copy settings | copying limits never creates bookings; afterwards the 4th still fails |
| raw SQL | `insert into slot_bookings` as `postgres` fails (trigger) |
| concurrency | with 2 used, 5 connections book the 3rd at once: exactly 1 succeeds |
Also check: a duplicate original for the same student gives `makeup_duplicate_original`; a makeup without an original gives `makeup_requires_one_original_type`; a regular booking with an original is rejected; a mismatched slot and section is rejected.

### 8.3 Lockout after 5 PIN failures
1. 4 wrong PINs give `attempts_left` 4, 3, 2, 1. The 5th gives `locked` with `locked_until ≈ now()+24h`.
2. **Commit check:** after each call, a *separate connection* reads `failed_pin_attempts`, which proves the increment was not rolled back.
3. A 6th attempt with the **correct** PIN still gives `locked`, and no session row is created.
4. Every existing session for that student fails `require_student` with `PF401` while locked.
5. Time travel (`update ... set locked_until = now() - 1s`): the correct PIN succeeds and the counter resets to 0. Then 4 misses and a success leave the counter at 0 (no carry-over).
6. 5 parallel wrong attempts end with the counter at the lock state, with no lost updates (the roster row is `FOR UPDATE`).
7. IP spray: 31 misses across 31 different students from one IP gives `ip_locked` on the next attempt, even for an untouched student.
8. `unlock_student` and `reset_student_pin` clear the lock; the reset also bumps `session_version`.
9. The same structure for `submit_code` (10 misses/15 min) and the instructor email (5) and IP buckets (7-day block).

Also run: a participation-grade parity test (SQL `least(10, count(distinct feedback_date))` against `dayBasedGrade.ts` on the same fixtures), and a NY-midnight session expiry across a DST boundary.
