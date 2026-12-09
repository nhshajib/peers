-- Live class: the presenters under a code, "Start class", and calling who presents next.
--   * The presenters under a submit code are the published presenter_schedule rows for the code's (section, speech
--     type, day). One source of truth: the Schedule page lineup and the Live class screen edit the same rows. Making a
--     code publishes that day's lineup, so the presenters come with it.
--   * "Start class" (owner decision: one button) opens check-in and calls the first presenter. The instructor then
--     calls who presents next (Call next, or any presenter in the list), and students see who is presenting now.
--   * Students can rate the current presenter and anyone already called (owner decision), until the code expires at
--     midnight. Presenters not yet called are locked. "End class" closes check-in; ratings for presenters who
--     presented keep working until midnight.
--   * Calls live per code in class_calls, not on presenter_schedule: presenters_save deletes and reinserts the
--     lineup, which would forget who was called. Regenerating a code keeps the row id, so calls survive a new code.

alter table public.access_codes
  add column class_started_at timestamptz,
  add column class_ended_at timestamptz,
  add column current_presenter_id uuid references public.students_roster (id) on delete set null,
  add column current_since timestamptz;

create table public.class_calls (
  access_code_id uuid not null references public.access_codes (id) on delete cascade,
  student_id uuid not null references public.students_roster (id) on delete cascade,
  called_at timestamptz not null default clock_timestamp(),
  primary key (access_code_id, student_id)
);
create index class_calls_student_idx on public.class_calls (student_id);
alter table public.class_calls enable row level security;
revoke all on public.class_calls from anon, authenticated;

-- A class already running when this ships keeps working: everyone in its lineup counts as called.
update public.access_codes set class_started_at = checkin_opened_at,
       class_ended_at = case when checkin_closes_at <= now() then checkin_closes_at end
 where checkin_opened_at is not null and valid_on >= app.course_today() and class_started_at is null;
insert into public.class_calls (access_code_id, student_id)
select a.id, ps.student_id from public.access_codes a
  join public.presenter_schedule ps on ps.section_id = a.section_id and ps.speech_type_id = a.speech_type_id
   and ps.scheduled_date = a.valid_on and ps.published_at is not null
 where a.class_started_at is not null and a.valid_on >= app.course_today()
on conflict do nothing;

-- @internal: class_payload, own_code_locked, own_live_code, class_call_student, class_current
-- Who is presenting now, as students can see it: only an active student still in the code's published lineup.
create function app.class_current(p_code public.access_codes) returns uuid
language sql stable security definer set search_path = '' as $$
  select p_code.current_presenter_id where exists (
    select 1 from public.presenter_schedule ps join public.students_roster ro on ro.id = ps.student_id and ro.is_active
     where ps.section_id = p_code.section_id and ps.speech_type_id = p_code.speech_type_id
       and ps.scheduled_date = p_code.valid_on and ps.published_at is not null and ps.student_id = p_code.current_presenter_id) $$;

create function app.class_payload(p_code uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ok', true, 'code_id', c.id, 'section_id', c.section_id, 'code', c.code, 'valid_on', c.valid_on, 'expires_at', c.expires_at,
    'active', c.active and c.expires_at > now(), 'today', c.valid_on = app.course_today(),
    'speech_type', jsonb_build_object('id', t.id, 'name', t.name),
    'started_at', c.class_started_at, 'ended_at', c.class_ended_at,
    'running', c.class_started_at is not null and c.class_ended_at is null,
    'checkin', jsonb_build_object('opened_at', c.checkin_opened_at, 'closes_at', c.checkin_closes_at,
                                  'open', app.checkin_window_open(c),
                                  'checked_in', (select count(*) from public.class_checkins k where k.access_code_id = c.id)),
    'current', (select jsonb_build_object('student_id', ro.id, 'display_name', ro.display_name, 'since', c.current_since)
                  from public.students_roster ro where ro.id = app.class_current(c)),
    'presenters', coalesce((
      select jsonb_agg(jsonb_build_object(
               'student_id', ro.id, 'display_name', ro.display_name, 'order', ps.presentation_order,
               'is_active', ro.is_active,
               'status', case when ro.id = app.class_current(c) then 'current'
                              when cc.student_id is not null then 'called' else 'upcoming' end,
               'called_at', cc.called_at,
               'ratings', (select count(*) from public.peer_feedback f
                            where f.section_id = c.section_id and f.presenter_id = ro.id
                              and f.speech_type_id = c.speech_type_id and f.feedback_date = c.valid_on))
             order by ps.presentation_order)
        from public.presenter_schedule ps
        join public.students_roster ro on ro.id = ps.student_id
        left join public.class_calls cc on cc.access_code_id = c.id and cc.student_id = ps.student_id
       where ps.section_id = c.section_id and ps.speech_type_id = c.speech_type_id and ps.scheduled_date = c.valid_on
         and ps.published_at is not null), '[]'::jsonb),
    'server_now', now())
  from public.access_codes c join public.speech_types t on t.id = c.speech_type_id
  where c.id = p_code $$;

-- The instructor's code, row-locked: every change to a code's class or lineup runs one at a time (two Call next
-- taps, two tabs, an add racing a reorder).
create function app.own_code_locked(p_user uuid, p_code uuid) returns public.access_codes
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes;
begin
  perform app.own_code(p_user, p_code);
  select * into v from public.access_codes where id = p_code for update;
  return v;
end $$;

-- ... and checked for a class that can run now: today's, active, started and not ended.
create function app.own_live_code(p_user uuid, p_code uuid) returns public.access_codes
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes;
begin
  v := app.own_code_locked(p_user, p_code);
  if not v.active or v.expires_at <= now() or v.valid_on <> app.course_today() then
    perform app.fail('PF422', 'code_not_today');
  end if;
  if v.class_started_at is null then perform app.fail('PF409', 'class_not_started'); end if;
  if v.class_ended_at is not null then perform app.fail('PF409', 'class_ended'); end if;
  return v;
end $$;

-- Make a presenter in the code's lineup the current one (and called, for good).
create function app.class_call_student(p_code public.access_codes, p_student uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.presenter_schedule ps
                  where ps.section_id = p_code.section_id and ps.speech_type_id = p_code.speech_type_id
                    and ps.scheduled_date = p_code.valid_on and ps.published_at is not null and ps.student_id = p_student) then
    perform app.fail('PF422', 'presenter_not_scheduled');
  end if;
  if not exists (select 1 from public.students_roster where id = p_student and is_active) then
    perform app.fail('PF422', 'student_inactive');
  end if;
  insert into public.class_calls (access_code_id, student_id) values (p_code.id, p_student)
  on conflict (access_code_id, student_id) do nothing;
  update public.access_codes set current_presenter_id = p_student, current_since = now() where id = p_code.id;
end $$;

-- Start class: open check-in and call the first presenter. Starting again resumes an ended class (check-in reopens;
-- nobody new is called automatically once someone has been).
create function app.class_start(p_user uuid, p_code uuid, p_minutes int default 90, p_ip inet default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes; v_first uuid;
begin
  perform app.own_code_locked(p_user, p_code);
  perform app.checkin_open(p_user, p_code, p_minutes, p_ip);   -- today's code, minutes
  update public.access_codes set class_started_at = coalesce(class_started_at, now()), class_ended_at = null
   where id = p_code returning * into v;
  if v.current_presenter_id is null and not exists (select 1 from public.class_calls where access_code_id = p_code) then
    select ps.student_id into v_first from public.presenter_schedule ps
      join public.students_roster ro on ro.id = ps.student_id and ro.is_active
     where ps.section_id = v.section_id and ps.speech_type_id = v.speech_type_id and ps.scheduled_date = v.valid_on
       and ps.published_at is not null
     order by ps.presentation_order limit 1;
    if v_first is not null then perform app.class_call_student(v, v_first); end if;
  end if;
  return app.class_payload(p_code);
end $$;

create function app.class_end(p_user uuid, p_code uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.own_code_locked(p_user, p_code);
  perform app.checkin_close(p_user, p_code);
  update public.access_codes set class_ended_at = coalesce(class_ended_at, now()), current_presenter_id = null,
         current_since = null
   where id = p_code and class_started_at is not null;
  return app.class_payload(p_code);
end $$;

create function app.class_state(p_user uuid, p_code uuid, p_ip inet default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes;
begin
  v := app.own_code(p_user, p_code);
  if app.checkin_window_open(v) then perform app.note_room_ip(p_code, p_ip); end if;
  return app.class_payload(p_code);
end $$;

create function app.class_call(p_user uuid, p_code uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.class_call_student(app.own_live_code(p_user, p_code), p_student);
  return app.class_payload(p_code);
end $$;

-- Call next: the lowest-order presenter not called yet. p_after is the presenter the instructor saw as current; if
-- that is stale (a double tap, a second tab), nothing moves and the fresh state comes back.
create function app.class_next(p_user uuid, p_code uuid, p_after uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes; v_next uuid;
begin
  v := app.own_live_code(p_user, p_code);
  if app.class_current(v) is distinct from p_after then
    return app.class_payload(p_code) || jsonb_build_object('stale', true);
  end if;
  select ps.student_id into v_next from public.presenter_schedule ps
    join public.students_roster ro on ro.id = ps.student_id and ro.is_active
   where ps.section_id = v.section_id and ps.speech_type_id = v.speech_type_id and ps.scheduled_date = v.valid_on
     and ps.published_at is not null
     and not exists (select 1 from public.class_calls cc where cc.access_code_id = p_code and cc.student_id = ps.student_id)
   order by ps.presentation_order limit 1;
  if v_next is null then
    update public.access_codes set current_presenter_id = null, current_since = null where id = p_code;
    return app.class_payload(p_code) || jsonb_build_object('done', true);
  end if;
  perform app.class_call_student(v, v_next);
  return app.class_payload(p_code);
end $$;

-- Undo a wrong call, only while nobody has rated that presenter for the day.
create function app.class_uncall(p_user uuid, p_code uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes; n int;
begin
  v := app.own_code_locked(p_user, p_code);
  -- an earlier day's lineup and calls are history: they stay as they were
  if v.valid_on < app.course_today() then perform app.fail('PF422', 'code_past'); end if;
  -- delete first: a rating being submitted holds a share lock on the call, so this waits for it and the check
  -- below sees that rating (and rolls the delete back)
  delete from public.class_calls where access_code_id = p_code and student_id = p_student;
  get diagnostics n = row_count;
  if n = 0 then perform app.fail('PF404', 'call_not_found'); end if;
  if exists (select 1 from public.peer_feedback f
              where f.section_id = v.section_id and f.presenter_id = p_student and f.speech_type_id = v.speech_type_id
                and f.feedback_date = v.valid_on) then
    perform app.fail('PF409', 'presenter_has_ratings');
  end if;
  update public.access_codes set current_presenter_id = null, current_since = null
   where id = p_code and current_presenter_id = p_student;
  insert into public.security_events (actor_kind, actor_id, event, meta)
  values ('instructor', p_user, 'class_call_undone', jsonb_build_object('student_id', p_student, 'access_code_id', p_code));
  return app.class_payload(p_code);
end $$;

-- The presenters under a code: add (appended, published), remove (not once rated), reorder.
create function app.code_presenters_add(p_user uuid, p_code uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes; ro public.students_roster;
begin
  v := app.own_code_locked(p_user, p_code);
  -- an earlier day's lineup and calls are history: they stay as they were
  if v.valid_on < app.course_today() then perform app.fail('PF422', 'code_past'); end if;
  select * into ro from public.students_roster where id = p_student and section_id = v.section_id;
  if ro.id is null then perform app.fail('PF404', 'student_not_found'); end if;
  if not ro.is_active then perform app.fail('PF422', 'student_inactive'); end if;
  if exists (select 1 from public.presenter_schedule ps
              where ps.section_id = v.section_id and ps.speech_type_id = v.speech_type_id
                and ps.scheduled_date = v.valid_on and ps.student_id = p_student) then
    perform app.fail('PF409', 'already_scheduled');
  end if;
  -- the code's lineup is public: publish any draft rows of it with the new one
  update public.presenter_schedule set published_at = now(), updated_at = now()
   where section_id = v.section_id and speech_type_id = v.speech_type_id and scheduled_date = v.valid_on
     and published_at is null;
  insert into public.presenter_schedule (section_id, student_id, speech_type_id, scheduled_date, presentation_order, published_at)
  select v.section_id, p_student, v.speech_type_id, v.valid_on, coalesce(max(ps.presentation_order), 0) + 1, now()
    from public.presenter_schedule ps
   where ps.section_id = v.section_id and ps.speech_type_id = v.speech_type_id and ps.scheduled_date = v.valid_on;
  update public.sections set schedule_enabled = true where id = v.section_id and not schedule_enabled;
  return app.class_payload(p_code);
end $$;

create function app.code_presenters_remove(p_user uuid, p_code uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes; n int;
begin
  v := app.own_code_locked(p_user, p_code);
  -- an earlier day's lineup and calls are history: they stay as they were
  if v.valid_on < app.course_today() then perform app.fail('PF422', 'code_past'); end if;
  -- delete first (see class_uncall): a rating in flight holds a share lock on the schedule row
  delete from public.presenter_schedule ps
   where ps.section_id = v.section_id and ps.speech_type_id = v.speech_type_id and ps.scheduled_date = v.valid_on
     and ps.student_id = p_student;
  get diagnostics n = row_count;
  if n = 0 then perform app.fail('PF404', 'presenter_not_found'); end if;
  if exists (select 1 from public.peer_feedback f
              where f.section_id = v.section_id and f.presenter_id = p_student and f.speech_type_id = v.speech_type_id
                and f.feedback_date = v.valid_on) then
    perform app.fail('PF409', 'presenter_has_ratings');
  end if;
  delete from public.class_calls where access_code_id = p_code and student_id = p_student;
  update public.access_codes set current_presenter_id = null, current_since = null
   where id = p_code and current_presenter_id = p_student;
  insert into public.security_events (actor_kind, actor_id, event, meta)
  values ('instructor', p_user, 'presenter_removed', jsonb_build_object('student_id', p_student, 'access_code_id', p_code));
  return app.class_payload(p_code);
end $$;

-- p_order: every student id in the code's published lineup (what class_payload lists), once, in the new order.
-- Draft rows keep their places, so the published rows only trade order numbers among themselves.
create function app.code_presenters_reorder(p_user uuid, p_code uuid, p_order uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.access_codes;
begin
  v := app.own_code_locked(p_user, p_code);
  -- an earlier day's lineup and calls are history: they stay as they were
  if v.valid_on < app.course_today() then perform app.fail('PF422', 'code_past'); end if;
  if p_order is null or cardinality(p_order) <> (select count(distinct x) from unnest(p_order) x)
     or (select array_agg(x order by x) from unnest(p_order) x) is distinct from
        (select array_agg(ps.student_id order by ps.student_id) from public.presenter_schedule ps
          where ps.section_id = v.section_id and ps.speech_type_id = v.speech_type_id and ps.scheduled_date = v.valid_on
            and ps.published_at is not null) then
    perform app.fail('PF422', 'invalid_order');
  end if;
  update public.presenter_schedule ps set presentation_order = o.n, updated_at = now()
    from unnest(p_order) with ordinality as o(id, n)
   where ps.section_id = v.section_id and ps.speech_type_id = v.speech_type_id and ps.scheduled_date = v.valid_on
     and ps.published_at is not null and ps.student_id = o.id;
  set constraints public.presenter_schedule_order_uk immediate;
  set constraints public.presenter_schedule_order_uk deferred;
  return app.class_payload(p_code);
end $$;

-- A presenter leaving a lineup by any path (presenters_save, presenters_delete, the roster) loses their call and stops
-- being current. Deferred to commit: presenters_save deletes and reinserts the whole lineup in one go, and a student
-- still in the lineup at commit keeps their call.
create function app.trg_presenter_unscheduled() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.presenter_schedule ps
                  where ps.section_id = old.section_id and ps.speech_type_id = old.speech_type_id
                    and ps.scheduled_date = old.scheduled_date and ps.student_id = old.student_id) then
    delete from public.class_calls cc using public.access_codes a
     where a.id = cc.access_code_id and a.section_id = old.section_id and a.speech_type_id = old.speech_type_id
       and a.valid_on = old.scheduled_date and cc.student_id = old.student_id;
    update public.access_codes set current_presenter_id = null, current_since = null
     where section_id = old.section_id and speech_type_id = old.speech_type_id and valid_on = old.scheduled_date
       and current_presenter_id = old.student_id;
  end if;
  return null;
end $$;
create constraint trigger presenter_unscheduled after delete on public.presenter_schedule
  deferrable initially deferred for each row execute function app.trg_presenter_unscheduled();

-- A lineup saved for a day whose code exists is published with it: the code's presenters are public.
create function app.trg_presenter_publish_with_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.published_at is null and exists (
       select 1 from public.access_codes a where a.section_id = new.section_id and a.speech_type_id = new.speech_type_id
          and a.valid_on = new.scheduled_date and a.active and a.expires_at > now()) then
    new.published_at := now();
  end if;
  return new;
end $$;
create trigger presenter_publish_with_code before insert on public.presenter_schedule
  for each row execute function app.trg_presenter_publish_with_code();

-- Making a code publishes that day's lineup (the presenters come with the code) and returns the code's id.
create or replace function app.codes_generate(p_user uuid, p_section uuid, p_speech_type uuid, p_valid_on date) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  if not exists (select 1 from public.speech_types where id = p_speech_type and (owner_id is null or owner_id = p_user)) then
    perform app.fail('PF404', 'speech_type_not_found');
  end if;
  if p_valid_on is null or p_valid_on < app.course_today() then perform app.fail('PF422', 'invalid_date'); end if;
  if not app.upsert_submit_code(p_section, p_speech_type, p_valid_on, false) then
    if exists (select 1 from public.access_codes where section_id = p_section and speech_type_id = p_speech_type
                  and valid_on = p_valid_on and not active) then
      perform app.upsert_submit_code(p_section, p_speech_type, p_valid_on, true);
    else
      perform app.fail('PF409', 'code_exists');
    end if;
  end if;
  update public.presenter_schedule set published_at = now(), updated_at = now()
   where section_id = p_section and speech_type_id = p_speech_type and scheduled_date = p_valid_on and published_at is null;
  return jsonb_build_object('ok', true, 'code_id', (select id from public.access_codes
    where section_id = p_section and code_type = 'submit' and speech_type_id = p_speech_type and valid_on = p_valid_on),
    'presenters', (select count(*) from public.presenter_schedule
                    where section_id = p_section and speech_type_id = p_speech_type and scheduled_date = p_valid_on));
end $$;

-- codes_list: the class state and the number of presenters under each code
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
             'checked_in', (select count(*) from public.class_checkins k where k.access_code_id = c.id),
             'class_started_at', c.class_started_at, 'class_ended_at', c.class_ended_at,
             'current_presenter', (select ro.display_name from public.students_roster ro where ro.id = app.class_current(c)),
             'current_presenter_id', app.class_current(c),
             'presenters', (select count(*) from public.presenter_schedule ps
                             where ps.section_id = c.section_id and ps.speech_type_id = c.speech_type_id
                               and ps.scheduled_date = c.valid_on and ps.published_at is not null),
             'called', (select count(*) from public.class_calls cc where cc.access_code_id = c.id))
             order by c.valid_on desc, t.name)
      from public.access_codes c join public.speech_types t on t.id = c.speech_type_id
     where c.section_id = p_section), '[]'::jsonb), 'server_now', now());
end $$;

-- Students: the whole published lineup (except themself) with who is presenting, who was called and whom they rated.
create or replace function app.today_presenters(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; r jsonb; v public.access_codes;
begin
  c := app.require_student(p_token);
  r := app.resolve_submit_code(c.student_id, c.section_id, p_code);
  if not (r ->> 'ok')::boolean then
    return r;
  end if;
  select * into v from public.access_codes where id = (r ->> 'access_code_id')::uuid;
  return jsonb_build_object('ok', true, 'speech_type_id', v.speech_type_id, 'server_now', now(),
    'class', jsonb_build_object('started', v.class_started_at is not null, 'ended', v.class_ended_at is not null,
                                'running', v.class_started_at is not null and v.class_ended_at is null),
    'current_presenter_id', app.class_current(v),
    'you_are_presenting', app.class_current(v) = c.student_id,
    'presenters', coalesce((
      select jsonb_agg(jsonb_build_object('presenter_id', ro.id, 'display_name', ro.display_name,
                                          'presentation_order', ps.presentation_order,
                                          'status', case when ro.id = app.class_current(v) then 'current'
                                                         when cc.student_id is not null then 'called' else 'upcoming' end,
                                          'rated', exists (select 1 from public.peer_feedback f
                                                            where f.reviewer_id = c.student_id and f.presenter_id = ps.student_id
                                                              and f.speech_type_id = v.speech_type_id
                                                              and f.feedback_date = v.valid_on))
             order by ps.presentation_order)
        from public.presenter_schedule ps
        join public.students_roster ro on ro.id = ps.student_id and ro.is_active
        left join public.class_calls cc on cc.access_code_id = v.id and cc.student_id = ps.student_id
       where ps.section_id = c.section_id and ps.speech_type_id = v.speech_type_id and ps.scheduled_date = v.valid_on
         and ps.published_at is not null and ps.student_id <> c.student_id), '[]'::jsonb));
end $$;

-- Rating also needs the presenter to have been called in class.
create or replace function app.submit_feedback(p_token text, p_code text, p_presenter uuid, p_ratings jsonb,
                                    p_comments text, p_filtered boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c app.student_ctx; r jsonb; v_type uuid; v_code uuid; k text; v_id uuid; v_ratings smallint[] := '{}';
begin
  c := app.require_student(p_token);
  r := app.resolve_submit_code(c.student_id, c.section_id, p_code);       -- the code and the check-in, on every submit
  if not (r ->> 'ok')::boolean then
    return r;
  end if;
  v_type := (r ->> 'speech_type_id')::uuid;
  v_code := (r ->> 'access_code_id')::uuid;
  if p_presenter = c.student_id then
    perform app.fail('PF422', 'cannot_rate_self');
  end if;
  if p_ratings is null or jsonb_typeof(p_ratings) <> 'object' then
    perform app.fail('PF422', 'invalid_rating');
  end if;
  foreach k in array array['preparation', 'nonverbals', 'clarity', 'interest', 'dynamism'] loop
    if jsonb_typeof(p_ratings -> k) is distinct from 'number'
       or (p_ratings ->> k)::numeric <> floor((p_ratings ->> k)::numeric)
       or (p_ratings ->> k)::numeric not between 1 and 5 then
      perform app.fail('PF422', 'invalid_rating');
    end if;
    v_ratings := v_ratings || (p_ratings ->> k)::smallint;
  end loop;
  if length(coalesce(p_comments, '')) > 2000 then
    perform app.fail('PF422', 'comments_too_long');
  end if;
  -- key-share locks on the schedule row and the call: removing the presenter or undoing the call waits for this
  -- rating and then sees it (class_uncall, code_presenters_remove)
  perform 1 from public.presenter_schedule ps
    join public.students_roster pr on pr.id = ps.student_id and pr.is_active
   where ps.section_id = c.section_id and ps.speech_type_id = v_type and ps.student_id = p_presenter
     and ps.scheduled_date = app.course_today() and ps.published_at is not null
   for key share of ps;
  if not found then
    perform app.fail('PF422', 'presenter_not_scheduled');
  end if;
  perform 1 from public.class_calls cc where cc.access_code_id = v_code and cc.student_id = p_presenter for key share;
  if not found then
    perform app.fail('PF423', 'presenter_not_called');
  end if;
  begin
    insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, feedback_date,
                                      preparation, nonverbals, clarity, interest, dynamism, comments, comments_filtered)
    values (c.section_id, v_type, c.student_id, p_presenter, app.course_today(),
            v_ratings[1], v_ratings[2], v_ratings[3], v_ratings[4], v_ratings[5],
            nullif(btrim(p_comments), ''), coalesce(p_filtered, false))
    returning id into v_id;
  exception when unique_violation then
    perform app.fail('PF409', 'already_submitted');
  end;
  return jsonb_build_object('ok', true, 'feedback_id', v_id,
                            'days_submitted', app.days_submitted(c.student_id), 'server_now', now());
end $$;

revoke all on function app.class_payload(uuid), app.own_live_code(uuid, uuid), app.own_code_locked(uuid, uuid),
  app.class_current(public.access_codes), app.trg_presenter_unscheduled(), app.trg_presenter_publish_with_code(),
  app.class_call_student(public.access_codes, uuid) from public;
revoke all on function app.class_start(uuid, uuid, int, inet), app.class_end(uuid, uuid), app.class_state(uuid, uuid, inet),
  app.class_call(uuid, uuid, uuid), app.class_next(uuid, uuid, uuid), app.class_uncall(uuid, uuid, uuid),
  app.code_presenters_add(uuid, uuid, uuid), app.code_presenters_remove(uuid, uuid, uuid),
  app.code_presenters_reorder(uuid, uuid, uuid[]) from public;
grant execute on function app.class_start(uuid, uuid, int, inet), app.class_end(uuid, uuid), app.class_state(uuid, uuid, inet),
  app.class_call(uuid, uuid, uuid), app.class_next(uuid, uuid, uuid), app.class_uncall(uuid, uuid, uuid),
  app.code_presenters_add(uuid, uuid, uuid), app.code_presenters_remove(uuid, uuid, uuid),
  app.code_presenters_reorder(uuid, uuid, uuid[]) to app_edge;
