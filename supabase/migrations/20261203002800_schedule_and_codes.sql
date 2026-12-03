-- 2800: schedule and submit codes. Review fixes 4 and the "plausible" items for the schedule.
--   - presenters_save keeps published_at for every (speech type, date) pair that was already published
--   - presenters_save, today_presenters and submit_feedback refuse / hide deactivated students
--   - codes_generate reactivates a deactivated code for the same (section, type, date) instead of failing code_exists
-- Same signatures as before (create or replace), so the grants from 2000 stay in force.

-- p_rows: [{student_id, speech_type_id, scheduled_date, presentation_order}]. For every (type, date) pair in the
-- payload the stored lineup is replaced. A pair that was ALREADY PUBLISHED stays published (published_at is carried
-- over, also to students added to that lineup): saving a reorder must not hide today's list from the class or
-- invalidate a submit code. A pair that was only a draft stays a draft; publishing is a separate step.
-- Deactivated students cannot be scheduled (PF422 student_inactive).
create or replace function app.presenters_save(p_user uuid, p_section uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; v_pub jsonb;
begin
  perform app.assert_owner(p_user, p_section);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then perform app.fail('PF422', 'invalid_rows'); end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as x(student_id uuid, speech_type_id uuid)
              where not exists (select 1 from public.students_roster ro where ro.id = x.student_id and ro.section_id = p_section)
                 or not exists (select 1 from public.speech_types t where t.id = x.speech_type_id
                                 and (t.owner_id is null or t.owner_id = p_user))) then
    perform app.fail('PF422', 'invalid_row_reference');
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as x(student_id uuid)
              join public.students_roster ro on ro.id = x.student_id and ro.section_id = p_section and not ro.is_active) then
    perform app.fail('PF422', 'student_inactive');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('t', q.speech_type_id, 'd', q.scheduled_date, 'p', q.pub)), '[]'::jsonb) into v_pub
    from (select ps.speech_type_id, ps.scheduled_date, min(ps.published_at) as pub
            from public.presenter_schedule ps
           where ps.section_id = p_section and ps.published_at is not null
             and (ps.speech_type_id, ps.scheduled_date) in (select x.speech_type_id, x.scheduled_date
                                                              from jsonb_to_recordset(p_rows) as x(speech_type_id uuid, scheduled_date date))
           group by ps.speech_type_id, ps.scheduled_date) q;
  delete from public.presenter_schedule ps
   where ps.section_id = p_section
     and (ps.speech_type_id, ps.scheduled_date) in (select x.speech_type_id, x.scheduled_date
                                                      from jsonb_to_recordset(p_rows) as x(speech_type_id uuid, scheduled_date date));
  begin
    insert into public.presenter_schedule (section_id, student_id, speech_type_id, scheduled_date, presentation_order, published_at)
    select p_section, x.student_id, x.speech_type_id, x.scheduled_date, x.presentation_order,
           (select y.p from jsonb_to_recordset(v_pub) as y(t uuid, d date, p timestamptz)
             where y.t = x.speech_type_id and y.d = x.scheduled_date)
      from jsonb_to_recordset(p_rows) as x(student_id uuid, speech_type_id uuid, scheduled_date date, presentation_order int);
    get diagnostics n = row_count;
    set constraints public.presenter_schedule_order_uk immediate;   -- check the lineup now, not at commit
    set constraints public.presenter_schedule_order_uk deferred;
  exception when unique_violation then perform app.fail('PF409', 'duplicate_schedule_row');
            when check_violation or not_null_violation then perform app.fail('PF422', 'invalid_row');
  end;
  return jsonb_build_object('saved', n);
end $$;

create or replace function app.today_presenters(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; r jsonb; v_type uuid;
begin
  c := app.require_student(p_token);
  r := app.resolve_submit_code(c.student_id, c.section_id, p_code);
  if not (r ->> 'ok')::boolean then
    return r;
  end if;
  v_type := (r ->> 'speech_type_id')::uuid;
  return jsonb_build_object('ok', true, 'speech_type_id', v_type, 'server_now', now(),
    'presenters', coalesce((
      select jsonb_agg(jsonb_build_object('presenter_id', ro.id, 'display_name', ro.display_name,
                                          'presentation_order', ps.presentation_order) order by ps.presentation_order)
        from public.presenter_schedule ps
        join public.students_roster ro on ro.id = ps.student_id and ro.is_active
       where ps.section_id = c.section_id and ps.speech_type_id = v_type and ps.scheduled_date = app.course_today()
         and ps.published_at is not null and ps.student_id <> c.student_id
         and not exists (select 1 from public.peer_feedback f
                          where f.reviewer_id = c.student_id and f.presenter_id = ps.student_id
                            and f.speech_type_id = v_type and f.feedback_date = app.course_today())), '[]'::jsonb));
end $$;

create or replace function app.submit_feedback(p_token text, p_code text, p_presenter uuid, p_ratings jsonb,
                                    p_comments text, p_filtered boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c app.student_ctx; r jsonb; v_type uuid; k text; v int; v_id uuid; v_ratings smallint[] := '{}';
begin
  c := app.require_student(p_token);
  r := app.resolve_submit_code(c.student_id, c.section_id, p_code);       -- the code is re-checked on submit
  if not (r ->> 'ok')::boolean then
    return r;
  end if;
  v_type := (r ->> 'speech_type_id')::uuid;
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
  if not exists (select 1 from public.presenter_schedule ps
                  join public.students_roster pr on pr.id = ps.student_id and pr.is_active      -- no feedback for a deactivated student
                  where ps.section_id = c.section_id and ps.speech_type_id = v_type and ps.student_id = p_presenter
                    and ps.scheduled_date = app.course_today() and ps.published_at is not null) then
    perform app.fail('PF422', 'presenter_not_scheduled');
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

-- A deactivated code for the same (section, type, date) is reactivated with a fresh code (the old one may have
-- leaked, which is why it was switched off); an active code still answers PF409 code_exists.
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
  return jsonb_build_object('ok', true);
end $$;
