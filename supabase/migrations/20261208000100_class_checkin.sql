-- Class check-in: only students who were in the room can rate.
-- The day's submit code stays the same (no rotating code: owner decision). What changes:
--   * The instructor opens a CHECK-IN WINDOW on the code (Schedule page, "Start check-in"; default 90 minutes,
--     "End check-in" closes it early). Entering the code checks the student in, and only while the window is open.
--   * Rating needs a check-in, not just the code: a code passed around after class is useless, and a check-in made in
--     class keeps working until the code expires at New York midnight (owner decision: finish ratings at home).
--   * Passive flags for the instructor, never blocks (owner decision): a different network from the projecting
--     laptop, one phone used for two students, a late check-in. The instructor can mark a student present or remove
--     a check-in (which also removes that student's ratings for the code, so the day's credit goes).
-- Research: backend-architect and security-engineer agents (both preferred a rotating code, declined by the owner;
-- this keeps their window, per-student check-in and flag design).

alter table public.access_codes
  add column checkin_opened_at timestamptz,
  add column checkin_closes_at timestamptz;

create table public.class_checkins (
  id uuid primary key default gen_random_uuid(),
  access_code_id uuid not null references public.access_codes (id) on delete cascade,
  section_id uuid not null references public.sections (id) on delete cascade,
  student_id uuid not null references public.students_roster (id) on delete cascade,
  checked_in_at timestamptz not null default now(),
  source text not null check (source in ('code', 'instructor')),
  ip inet,
  user_agent text check (length(user_agent) <= 200),
  device_id uuid,
  unique (access_code_id, student_id)
);
create index class_checkins_device_idx on public.class_checkins (section_id, device_id) where device_id is not null;
create index class_checkins_student_idx on public.class_checkins (student_id);

-- the projecting laptop's public addresses while check-in is open ("same network as the room")
create table public.checkin_room_ips (
  access_code_id uuid not null references public.access_codes (id) on delete cascade,
  ip inet not null,
  last_seen timestamptz not null default now(),
  primary key (access_code_id, ip)
);

-- read through the instructor API only: RLS on, no policy, no grants
alter table public.class_checkins enable row level security;
alter table public.checkin_room_ips enable row level security;
revoke all on public.class_checkins, public.checkin_room_ips from anon, authenticated;

-- @internal: match_submit_code, checkin_window_open, checkin_payload, note_room_ip
-- The code check that used to be resolve_submit_code (same limits and answers), without the check-in requirement.
create function app.match_submit_code(p_student uuid, p_section uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ac public.access_codes;
begin
  if app.rl_blocked('submit_code', p_student::text) then
    perform app.fail('PF429', 'too_many_attempts');
  end if;
  select * into ac from public.access_codes
   where section_id = p_section and code = upper(btrim(coalesce(p_code, ''))) and active;
  if ac.id is null then
    perform app.rl_hit('submit_code', p_student::text, 10, interval '15 minutes', interval '15 minutes');
    return jsonb_build_object('ok', false, 'code', 'invalid_code');
  end if;
  if ac.expires_at <= now() then
    perform app.fail('PF410', 'code_expired');
  end if;
  if ac.valid_on <> app.course_today() then
    perform app.fail('PF410', 'code_not_valid_today');
  end if;
  return jsonb_build_object('ok', true, 'access_code_id', ac.id, 'speech_type_id', ac.speech_type_id,
                            'valid_on', ac.valid_on, 'expires_at', ac.expires_at);
end $$;

-- Every rating path (today_presenters, list_completed, submit_feedback) goes through here: a valid code AND a
-- check-in for it.
create or replace function app.resolve_submit_code(p_student uuid, p_section uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  r := app.match_submit_code(p_student, p_section, p_code);
  if (r ->> 'ok')::boolean and not exists (
       select 1 from public.class_checkins k
        where k.access_code_id = (r ->> 'access_code_id')::uuid and k.student_id = p_student) then
    return jsonb_build_object('ok', false, 'code', 'not_checked_in');
  end if;
  return r;
end $$;

create function app.checkin_window_open(p_code public.access_codes) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_code.checkin_opened_at is not null and p_code.checkin_closes_at is not null
     and now() >= p_code.checkin_opened_at and now() < p_code.checkin_closes_at $$;

create function app.checkin_payload(p_code_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'access_code_id', c.id, 'code', c.code, 'speech_type_id', c.speech_type_id,
           'valid_on', c.valid_on, 'expires_at', c.expires_at,
           'speech_type', jsonb_build_object('id', t.id, 'name', t.name), 'server_now', now())
    from public.access_codes c join public.speech_types t on t.id = c.speech_type_id
   where c.id = p_code_id $$;

create function app.note_room_ip(p_code uuid, p_ip inet) returns void
language sql security definer set search_path = '' as $$
  insert into public.checkin_room_ips (access_code_id, ip) select p_code, p_ip where p_ip is not null
  on conflict (access_code_id, ip) do update set last_seen = now() $$;

-- Entering the code: checks the student in while the window is open. A student already checked in for this code may
-- enter it again at any time until it expires (new device, after class).
drop function app.verify_submit_access(text, text);
create function app.verify_submit_access(p_token text, p_code text, p_ip inet default null, p_ua text default null,
                                         p_device uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; r jsonb; ac public.access_codes;
begin
  c := app.require_student(p_token);
  r := app.match_submit_code(c.student_id, c.section_id, p_code);
  if not (r ->> 'ok')::boolean then
    return r;
  end if;
  select * into ac from public.access_codes where id = (r ->> 'access_code_id')::uuid;
  if not exists (select 1 from public.class_checkins k where k.access_code_id = ac.id and k.student_id = c.student_id) then
    if not app.checkin_window_open(ac) then
      return jsonb_build_object('ok', false, 'code', 'checkin_closed');
    end if;
    insert into public.class_checkins (access_code_id, section_id, student_id, source, ip, user_agent, device_id)
    values (ac.id, ac.section_id, c.student_id, 'code', p_ip, left(p_ua, 200), p_device)
    on conflict (access_code_id, student_id) do nothing;
  end if;
  return app.checkin_payload(ac.id);
end $$;

-- The rating page on arrival: today's check-in, so a revisit or another device needs no code.
create function app.checkin_status(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx; v_id uuid;
begin
  c := app.require_student(p_token);
  select k.access_code_id into v_id
    from public.class_checkins k join public.access_codes a on a.id = k.access_code_id
   where k.student_id = c.student_id and a.active and a.expires_at > now() and a.valid_on = app.course_today()
   order by k.checked_in_at desc limit 1;
  if v_id is null then
    return jsonb_build_object('ok', true, 'checked_in', false, 'server_now', now());
  end if;
  return app.checkin_payload(v_id) || jsonb_build_object('checked_in', true);
end $$;

-- Instructor: open check-in on today's code (reopening extends it), or close it now.
create function app.checkin_open(p_user uuid, p_code uuid, p_minutes int default 90, p_ip inet default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes;
begin
  v := app.own_code(p_user, p_code);
  if not v.active or v.expires_at <= now() or v.valid_on <> app.course_today() then
    perform app.fail('PF422', 'code_not_today');
  end if;
  if p_minutes is null or p_minutes not between 5 and 240 then perform app.fail('PF422', 'invalid_minutes'); end if;
  update public.access_codes
     set checkin_opened_at = case when app.checkin_window_open(v) then checkin_opened_at else now() end,
         checkin_closes_at = least(now() + make_interval(mins => p_minutes), expires_at)
   where id = p_code;
  perform app.note_room_ip(p_code, p_ip);
  return jsonb_build_object('ok', true, 'opened_at', (select checkin_opened_at from public.access_codes where id = p_code),
                            'closes_at', (select checkin_closes_at from public.access_codes where id = p_code), 'server_now', now());
end $$;

create function app.checkin_close(p_user uuid, p_code uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes;
begin
  v := app.own_code(p_user, p_code);
  update public.access_codes set checkin_closes_at = now()
   where id = p_code and checkin_closes_at is not null and checkin_closes_at > now();
  return jsonb_build_object('ok', true, 'server_now', now());
end $$;

-- Instructor: the roster for one code, who is checked in, and the flags. Polled while the Schedule page is open; while
-- check-in is open the caller's address is remembered as the room's network.
create function app.checkins_list(p_user uuid, p_code uuid, p_ip inet default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes; v_common inet[];
begin
  v := app.own_code(p_user, p_code);
  if app.checkin_window_open(v) then perform app.note_room_ip(p_code, p_ip); end if;
  -- the two most common student addresses also count as the room (campus Wi-Fi with several exits)
  select coalesce(array_agg(x.ip), '{}') into v_common from (
    select k.ip from public.class_checkins k where k.access_code_id = p_code and k.ip is not null
     group by k.ip having count(*) >= 3 order by count(*) desc limit 2) x;
  return jsonb_build_object(
    'window', jsonb_build_object('opened_at', v.checkin_opened_at, 'closes_at', v.checkin_closes_at, 'open', app.checkin_window_open(v)),
    'checked_in', (select count(*) from public.class_checkins k where k.access_code_id = p_code),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
               'student_id', ro.id, 'display_name', ro.display_name,
               'checked_in_at', k.checked_in_at, 'source', k.source,
               'rated', (select count(*) from public.peer_feedback f
                          where f.reviewer_id = ro.id and f.speech_type_id = v.speech_type_id and f.feedback_date = v.valid_on),
               'flags', case when k.id is null then '[]'::jsonb else to_jsonb(array_remove(array[
                  case when k.source = 'code' and k.ip is not null
                            and exists (select 1 from public.checkin_room_ips ri where ri.access_code_id = p_code)
                            and not exists (select 1 from public.checkin_room_ips ri where ri.access_code_id = p_code and ri.ip = k.ip)
                            and not (k.ip = any (v_common)) then 'different_network' end,
                  case when k.source = 'code' and v.checkin_opened_at is not null
                            and k.checked_in_at > v.checkin_opened_at + interval '20 minutes' then 'late' end,
                  case when k.device_id is not null and exists (
                         select 1 from public.class_checkins k2 join public.access_codes a2 on a2.id = k2.access_code_id
                          where k2.section_id = k.section_id and k2.device_id = k.device_id and k2.student_id <> k.student_id
                            and a2.valid_on = v.valid_on) then 'shared_phone' end], null)) end,
               'shared_with', case when k.device_id is null then null else (
                  select jsonb_agg(distinct r2.display_name) from public.class_checkins k2
                    join public.access_codes a2 on a2.id = k2.access_code_id
                    join public.students_roster r2 on r2.id = k2.student_id
                   where k2.section_id = k.section_id and k2.device_id = k.device_id and k2.student_id <> k.student_id
                     and a2.valid_on = v.valid_on) end)
             order by (k.id is null), ro.display_name)
        from public.students_roster ro
        left join public.class_checkins k on k.access_code_id = p_code and k.student_id = ro.id
       where ro.section_id = v.section_id and (ro.is_active or k.id is not null)), '[]'::jsonb),
    'server_now', now());
end $$;

-- Instructor: mark a student present (a dead phone, arrived after check-in closed).
create function app.checkin_add(p_user uuid, p_code uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes;
begin
  v := app.own_code(p_user, p_code);
  if not exists (select 1 from public.students_roster ro where ro.id = p_student and ro.section_id = v.section_id) then
    perform app.fail('PF404', 'student_not_found');
  end if;
  insert into public.class_checkins (access_code_id, section_id, student_id, source)
  values (p_code, v.section_id, p_student, 'instructor')
  on conflict (access_code_id, student_id) do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- Instructor: remove a check-in. The student's ratings for this code go with it, so the day no longer counts.
create function app.checkin_remove(p_user uuid, p_code uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes; n_ratings int; n int;
begin
  v := app.own_code(p_user, p_code);
  delete from public.class_checkins where access_code_id = p_code and student_id = p_student;
  get diagnostics n = row_count;
  if n = 0 then perform app.fail('PF404', 'checkin_not_found'); end if;
  delete from public.peer_feedback f
   where f.section_id = v.section_id and f.reviewer_id = p_student and f.speech_type_id = v.speech_type_id
     and f.feedback_date = v.valid_on;
  get diagnostics n_ratings = row_count;
  insert into public.security_events (actor_kind, actor_id, event, meta)
  values ('instructor', p_user, 'checkin_removed',
          jsonb_build_object('student_id', p_student, 'access_code_id', p_code, 'ratings_removed', n_ratings));
  return jsonb_build_object('ok', true, 'ratings_removed', n_ratings);
end $$;

-- codes_list also reports the check-in window and count (the Schedule page band)
create or replace function app.codes_list(p_user uuid, p_section uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('codes', coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'speech_type_id', c.speech_type_id,
             'speech_type', t.name, 'valid_on', c.valid_on, 'expires_at', c.expires_at,
             'active', c.active and c.expires_at > now(),
             'checkin_opened_at', c.checkin_opened_at, 'checkin_closes_at', c.checkin_closes_at,
             'checkin_open', app.checkin_window_open(c),
             'checked_in', (select count(*) from public.class_checkins k where k.access_code_id = c.id))
             order by c.valid_on desc, t.name)
      from public.access_codes c join public.speech_types t on t.id = c.speech_type_id
     where c.section_id = p_section), '[]'::jsonb), 'server_now', now());
end $$;

revoke all on function app.match_submit_code(uuid, uuid, text), app.checkin_window_open(public.access_codes),
  app.checkin_payload(uuid), app.note_room_ip(uuid, inet) from public;
revoke all on function app.verify_submit_access(text, text, inet, text, uuid), app.checkin_status(text),
  app.checkin_open(uuid, uuid, int, inet), app.checkin_close(uuid, uuid), app.checkins_list(uuid, uuid, inet),
  app.checkin_add(uuid, uuid, uuid), app.checkin_remove(uuid, uuid, uuid) from public;
grant execute on function app.verify_submit_access(text, text, inet, text, uuid), app.checkin_status(text),
  app.checkin_open(uuid, uuid, int, inet), app.checkin_close(uuid, uuid), app.checkins_list(uuid, uuid, inet),
  app.checkin_add(uuid, uuid, uuid), app.checkin_remove(uuid, uuid, uuid) to app_edge;
