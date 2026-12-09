-- Test helpers (schema tt). Loaded by run.sh after the migrations. TEST ONLY.
-- Emails are assembled at run time so no address is written in any file.

drop schema if exists tt cascade;
create schema tt;
grant usage on schema tt to public;

create function tt.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is not true then
    raise exception 'FAIL: %', p_msg;
  end if;
  raise notice 'PASS: %', p_msg;
end $$;

create function tt.eq(p_actual anyelement, p_expected anyelement, p_msg text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAIL: % (expected %, got %)', p_msg, p_expected, p_actual;
  end if;
  raise notice 'PASS: %', p_msg;
end $$;

-- run a statement that must fail with the given SQLSTATE (and message, when given)
create function tt.expect_err(p_sql text, p_state text, p_msg text default null) returns void language plpgsql as $$
declare v_failed boolean := false; v_state text; v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    v_failed := true; v_state := sqlstate; v_msg := sqlerrm;
  end;
  if not v_failed then
    raise exception 'FAIL: expected % but it succeeded: %', p_state, p_sql;
  end if;
  if v_state <> p_state or (p_msg is not null and v_msg <> p_msg) then
    raise exception 'FAIL: expected % % but got % %: %', p_state, p_msg, v_state, v_msg, left(p_sql, 120);
  end if;
  raise notice 'PASS: % -> % %', left(p_sql, 70), v_state, v_msg;
end $$;

create function tt.email(p_label text) returns text language sql immutable as
$$ select lower(p_label) || chr(64) || 'example.test' $$;

-- an invited, accepted instructor (the on_auth_user_created trigger links the whitelist row)
create function tt.instructor(p_label text, p_super boolean default false) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.allowed_instructors (email, is_super_admin) values (tt.email(p_label), p_super)
  on conflict (email) do nothing;
  insert into auth.users (email, email_confirmed_at) values (tt.email(p_label), now()) returning id into v;
  return v;
end $$;

create function tt.stype(p_name text) returns uuid language sql stable as
$$ select id from public.speech_types where name = p_name and owner_id is null $$;

create function tt.section(p_user uuid, p_name text default 'Sec A') returns uuid language sql as
$$ select (app.section_create(p_user, p_name) ->> 'id')::uuid $$;

create function tt.student(p_user uuid, p_section uuid, p_first text, p_last text) returns uuid language sql as
$$ select (app.student_add(p_user, p_section, p_first, p_last) ->> 'id')::uuid $$;

create function tt.students(p_user uuid, p_section uuid, p_n int, p_prefix text default 'S') returns uuid[] language plpgsql as $$
declare v uuid[] := '{}'; i int;
begin
  for i in 1..p_n loop
    v := v || tt.student(p_user, p_section, p_prefix || i, 'Student');
  end loop;
  return v;
end $$;

-- a session without the bcrypt cost (the claim and login paths are tested separately)
create function tt.session(p_student uuid) returns text language plpgsql as $$
declare v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  update public.student_credentials set pin_version = greatest(pin_version, 1) where student_id = p_student;
  insert into public.student_sessions (student_id, token_hash, pin_version, expires_at)
  select p_student, extensions.digest(convert_to(v_token, 'utf8'), 'sha256'), pin_version, now() + interval '2 hours'
    from public.student_credentials where student_id = p_student;
  return v_token;
end $$;

create function tt.proof(p_student uuid, p_pin text) returns text language sql immutable as
$$ select md5(p_student::text || ':' || p_pin) || md5(p_pin || p_student::text) $$;

-- booking configuration: window now-1h .. now+7d unless overridden
create function tt.cfg(p_user uuid, p_section uuid, p_type uuid, p_extra jsonb default '{}') returns void language plpgsql as $$
begin
  perform app.booking_config_set(p_user, p_section, p_type,
    jsonb_build_object('enabled', true, 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '7 days') || p_extra);
end $$;

-- slots on today + 1.. days
create function tt.slots(p_user uuid, p_section uuid, p_type uuid, p_days int, p_per_day int) returns void language plpgsql as $$
begin
  perform app.slots_generate(p_user, p_section, p_type,
    (select array_agg(app.course_today() + d) from generate_series(1, p_days) d), p_per_day);
end $$;

create function tt.slot(p_section uuid, p_type uuid, p_day int, p_num int default 1) returns uuid language sql stable as
$$ select id from public.booking_slots where section_id = p_section and speech_type_id = p_type
      and slot_date = app.course_today() + p_day and slot_number = p_num $$;

-- section with a full makeup setup: Introductory + Make-up configured, makeup limit for Introductory = p_limit
create function tt.makeup_fixture(p_limit int, p_students int default 6, p_label text default 'mk')
returns jsonb language plpgsql as $$
declare u uuid; s uuid; mk uuid := tt.stype('Make-up Speech'); intro uuid := tt.stype('Introductory');
        info uuid := tt.stype('Informative'); st uuid[];
begin
  u := tt.instructor(p_label || gen_random_uuid()::text);
  s := tt.section(u);
  st := tt.students(u, s, p_students);
  perform tt.cfg(u, s, mk, jsonb_build_object('makeup_limits',
            jsonb_build_object(intro::text, p_limit, info::text, 5)));
  perform tt.slots(u, s, mk, 6, 3);
  return jsonb_build_object('user', u, 'section', s, 'students', to_jsonb(st), 'makeup', mk, 'intro', intro, 'info', info);
end $$;

-- claim without the bcrypt cost-10 delay (cost 4 hashes verify identically through crypt())
create function tt.claim_fast(p_student uuid, p_pin text default '4827') returns void language plpgsql as $$
begin
  update public.student_credentials
     set pin_hash = extensions.crypt(tt.proof(p_student, p_pin), extensions.gen_salt('bf', 4)), pin_version = pin_version + 1
   where student_id = p_student;
  update public.students_roster set claimed_at = now() where id = p_student;
end $$;

create function tt.cleanup(p_label text) returns void language plpgsql as $$
begin
  delete from auth.users where email like lower(p_label) || '%' || chr(64) || 'example.test';
  delete from public.allowed_instructors where email like lower(p_label) || '%' || chr(64) || 'example.test';
end $$;

-- class check-in for older tests: open the window on every code of the section and check every student in
create function tt.checkin_all(p_section uuid) returns void language plpgsql as $$
begin
  update public.access_codes set checkin_opened_at = now() - interval '1 minute', checkin_closes_at = now() + interval '1 hour'
   where section_id = p_section;
  insert into public.class_checkins (access_code_id, section_id, student_id, source)
  select a.id, a.section_id, ro.id, 'instructor' from public.access_codes a join public.students_roster ro on ro.section_id = a.section_id
   where a.section_id = p_section
  on conflict (access_code_id, student_id) do nothing;
  -- live class: started, everyone in each published lineup already called
  update public.access_codes set class_started_at = coalesce(class_started_at, now() - interval '1 minute')
   where section_id = p_section;
  insert into public.class_calls (access_code_id, student_id)
  select a.id, ps.student_id from public.access_codes a
    join public.presenter_schedule ps on ps.section_id = a.section_id and ps.speech_type_id = a.speech_type_id
     and ps.scheduled_date = a.valid_on and ps.published_at is not null
   where a.section_id = p_section
  on conflict do nothing;
end $$;

-- live class: start the class on one code and call everyone in its published lineup
create function tt.call_all(p_code uuid) returns void language plpgsql as $$
begin
  update public.access_codes set class_started_at = coalesce(class_started_at, now()) where id = p_code;
  insert into public.class_calls (access_code_id, student_id)
  select a.id, ps.student_id from public.access_codes a
    join public.presenter_schedule ps on ps.section_id = a.section_id and ps.speech_type_id = a.speech_type_id
     and ps.scheduled_date = a.valid_on and ps.published_at is not null
   where a.id = p_code
  on conflict do nothing;
end $$;
