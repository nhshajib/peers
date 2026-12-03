-- 0700: shared helpers. Every function: SECURITY DEFINER, search_path = '', fully qualified names.
-- Error contract: raise with SQLSTATE PF401/403/404/409/410/422/423/429 and a machine code as the message.
--   PF401 session invalid   PF403 forbidden        PF404 not found      PF409 conflict
--   PF410 gone / expired    PF422 invalid input    PF423 closed         PF429 throttled
-- Paths that must persist a counter (wrong PIN, wrong code, rate limit hit) RETURN jsonb instead.

create function app.fail(p_code text, p_msg text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  raise exception using errcode = p_code, message = p_msg;
end $$;

create function app.touch_updated_at() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- the course calendar is always New York
create function app.course_today() returns date
language sql stable security definer set search_path = '' as
$$ select (now() at time zone 'America/New_York')::date $$;

create function app.next_ny_midnight() returns timestamptz
language sql stable security definer set search_path = '' as
$$ select (date_trunc('day', now() at time zone 'America/New_York') + interval '1 day') at time zone 'America/New_York' $$;

create function app.server_time() returns jsonb
language sql stable security definer set search_path = '' as
$$ select jsonb_build_object('server_now', now(), 'course_today', app.course_today()) $$;

-- 6 or 8 character codes from an unambiguous 32-letter alphabet (no I, O, 0, 1; 256 % 32 = 0 so no bias)
create function app.random_code(p_len int) returns text
language sql volatile security definer set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(x.b, i) % 32) + 1, 1), '' order by i)
  from (select extensions.gen_random_bytes(p_len) as b) x, generate_series(0, p_len - 1) i $$;

create function app.new_confirmation_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v text;
begin
  loop
    v := app.random_code(8);
    exit when not exists (select 1 from public.slot_bookings where confirmation_code = v);
  end loop;
  return v;
end $$;

create function app.default_criteria() returns jsonb
language sql immutable security definer set search_path = '' as $$
  select jsonb_build_array(
    jsonb_build_object('key', 'preparation', 'label', 'Preparation', 'description', 'Evidence of practice and organisation'),
    jsonb_build_object('key', 'nonverbals', 'label', 'Nonverbals', 'description', 'Eye contact, posture, gestures'),
    jsonb_build_object('key', 'clarity', 'label', 'Clarity', 'description', 'Clear structure and message'),
    jsonb_build_object('key', 'interest', 'label', 'Interest', 'description', 'Held the audience''s attention'),
    jsonb_build_object('key', 'dynamism', 'label', 'Dynamism', 'description', 'Energy, vocal variety and delivery')) $$;

-- atomic fixed-window limiter with block. Returns true when the caller is still allowed.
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
    update public.rate_limits set blocked_until = now() + p_block
     where scope = p_scope and key = p_key
    returning * into r;
  end if;
  return coalesce(r.blocked_until, '-infinity'::timestamptz) < now();
end $$;

create function app.rl_blocked(p_scope text, p_key text) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.rate_limits where scope = p_scope and key = p_key and blocked_until > now()) $$;

create function app.rl_clear(p_scope text, p_key text) returns void
language sql security definer set search_path = '' as
$$ delete from public.rate_limits where scope = p_scope and key = p_key $$;

-- ---------------------------------------------------------------------------------------------
-- student identity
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
  if c.student_id is null then
    perform app.fail('PF401', 'session_invalid');
  end if;
  return c;
end $$;

-- participation: one point per distinct New York day with at least one rating, capped at 10
create function app.days_submitted(p_student uuid) returns int
language sql stable security definer set search_path = '' as
$$ select count(distinct feedback_date)::int from public.peer_feedback where reviewer_id = p_student $$;

create function app.participation_score(p_days int) returns int
language sql immutable security definer set search_path = '' as
$$ select least(10, greatest(0, coalesce(p_days, 0))) $$;

-- ---------------------------------------------------------------------------------------------
-- instructor identity (every instructor RPC takes p_user and re-checks in SQL)
create function app.assert_instructor(p_user uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null or not exists (select 1 from public.allowed_instructors a
                                    where a.accepted_user_id = p_user and a.revoked_at is null) then
    perform app.fail('PF403', 'forbidden');
  end if;
end $$;

create function app.assert_super(p_user uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null or not exists (select 1 from public.allowed_instructors a
                                    where a.accepted_user_id = p_user and a.revoked_at is null and a.is_super_admin) then
    perform app.fail('PF403', 'forbidden');
  end if;
end $$;

create function app.is_super(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.allowed_instructors a
                   where a.accepted_user_id = p_user and a.revoked_at is null and a.is_super_admin) $$;

create function app.assert_owner(p_user uuid, p_section uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null or p_section is null
     or not exists (select 1 from public.sections s
                      join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
                     where s.id = p_section and s.instructor_id = p_user) then
    perform app.fail('PF403', 'forbidden');
  end if;
end $$;

-- Object-level lookups: an unknown id and somebody else's id both answer PF404 (no enumeration).
create function app.own_student(p_user uuid, p_student uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select r.section_id into v from public.students_roster r
    join public.sections s on s.id = r.section_id
    join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
   where r.id = p_student and s.instructor_id = p_user;
  if v is null then perform app.fail('PF404', 'student_not_found'); end if;
  return v;
end $$;

create function app.own_feedback(p_user uuid, p_feedback uuid) returns public.peer_feedback
language plpgsql stable security definer set search_path = '' as $$
declare v public.peer_feedback;
begin
  select f.* into v from public.peer_feedback f
    join public.sections s on s.id = f.section_id
    join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
   where f.id = p_feedback and s.instructor_id = p_user;
  if v.id is null then perform app.fail('PF404', 'feedback_not_found'); end if;
  return v;
end $$;

create function app.own_slot(p_user uuid, p_slot uuid) returns public.booking_slots
language plpgsql stable security definer set search_path = '' as $$
declare v public.booking_slots;
begin
  select b.* into v from public.booking_slots b
    join public.sections s on s.id = b.section_id
    join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
   where b.id = p_slot and s.instructor_id = p_user;
  if v.id is null then perform app.fail('PF404', 'slot_not_found'); end if;
  return v;
end $$;

create function app.own_booking(p_user uuid, p_booking uuid) returns public.slot_bookings
language plpgsql stable security definer set search_path = '' as $$
declare v public.slot_bookings;
begin
  select b.* into v from public.slot_bookings b
    join public.sections s on s.id = b.section_id
    join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
   where b.id = p_booking and s.instructor_id = p_user;
  if v.id is null then perform app.fail('PF404', 'booking_not_found'); end if;
  return v;
end $$;

create function app.own_waitlist(p_user uuid, p_id uuid) returns public.swap_waitlist
language plpgsql stable security definer set search_path = '' as $$
declare v public.swap_waitlist;
begin
  select w.* into v from public.swap_waitlist w
    join public.sections s on s.id = w.section_id
    join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
   where w.id = p_id and s.instructor_id = p_user;
  if v.id is null then perform app.fail('PF404', 'waitlist_entry_not_found'); end if;
  return v;
end $$;

create function app.own_code(p_user uuid, p_id uuid) returns public.access_codes
language plpgsql stable security definer set search_path = '' as $$
declare v public.access_codes;
begin
  select c.* into v from public.access_codes c
    join public.sections s on s.id = c.section_id
    join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
   where c.id = p_id and s.instructor_id = p_user;
  if v.id is null then perform app.fail('PF404', 'code_not_found'); end if;
  return v;
end $$;

create function app.own_message(p_user uuid, p_id uuid) returns public.student_messages
language plpgsql stable security definer set search_path = '' as $$
declare v public.student_messages;
begin
  select m.* into v from public.student_messages m
    join public.sections s on s.id = m.section_id
    join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
   where m.id = p_id and s.instructor_id = p_user;
  if v.id is null then perform app.fail('PF404', 'message_not_found'); end if;
  return v;
end $$;

create function app.own_pin_request(p_user uuid, p_id uuid) returns public.pin_reset_requests
language plpgsql stable security definer set search_path = '' as $$
declare v public.pin_reset_requests;
begin
  select q.* into v from public.pin_reset_requests q
    join public.sections s on s.id = q.section_id
    join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
   where q.id = p_id and s.instructor_id = p_user;
  if v.id is null then perform app.fail('PF404', 'request_not_found'); end if;
  return v;
end $$;

create function app.own_name_request(p_user uuid, p_id uuid) returns public.name_correction_requests
language plpgsql stable security definer set search_path = '' as $$
declare v public.name_correction_requests;
begin
  select q.* into v from public.name_correction_requests q
    join public.sections s on s.id = q.section_id
    join public.allowed_instructors a on a.accepted_user_id = s.instructor_id and a.revoked_at is null
   where q.id = p_id and s.instructor_id = p_user;
  if v.id is null then perform app.fail('PF404', 'request_not_found'); end if;
  return v;
end $$;

-- booking window helper: a missing config or a missing window is always closed
create function app.cfg_open(g public.slot_booking_config) returns boolean
language sql stable security definer set search_path = '' as $$
  select g.id is not null and g.enabled and g.opens_at is not null and g.closes_at is not null
         and now() >= g.opens_at and now() < g.closes_at $$;

-- ---------------------------------------------------------------------------------------------
-- authz: used by RLS policies (instructor reads through PostgREST)
create function authz.is_instructor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.allowed_instructors a
                  where a.accepted_user_id = (select auth.uid()) and a.revoked_at is null) $$;

create function authz.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.allowed_instructors a
                  where a.accepted_user_id = (select auth.uid()) and a.revoked_at is null and a.is_super_admin) $$;

create function authz.owns_section(p_section uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select authz.is_instructor() and exists (select 1 from public.sections s
          where s.id = p_section and s.instructor_id = (select auth.uid())) $$;

revoke execute on all functions in schema authz from public, anon;
grant execute on all functions in schema authz to authenticated;
