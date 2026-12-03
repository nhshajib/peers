-- 1100: student feedback, messages, notifications. Every RPC starts with app.require_student(p_token).
-- Output is an explicit allow-list: received feedback never carries reviewer identity.

-- Validate a submit code for this student's section and today. A wrong code RETURNS (so the miss counts);
-- an already-blocked caller gets PF429; an expired or stale code gets PF410.
create function app.resolve_submit_code(p_student uuid, p_section uuid, p_code text) returns jsonb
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

create function app.verify_submit_access(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; r jsonb;
begin
  c := app.require_student(p_token);
  r := app.resolve_submit_code(c.student_id, c.section_id, p_code);
  if not (r ->> 'ok')::boolean then
    return r;
  end if;
  return r || jsonb_build_object(
    'speech_type', (select jsonb_build_object('id', t.id, 'name', t.name) from public.speech_types t
                     where t.id = (r ->> 'speech_type_id')::uuid),
    'server_now', now());
end $$;

create function app.today_presenters(p_token text, p_code text) returns jsonb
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
        join public.students_roster ro on ro.id = ps.student_id
       where ps.section_id = c.section_id and ps.speech_type_id = v_type and ps.scheduled_date = app.course_today()
         and ps.published_at is not null and ps.student_id <> c.student_id
         and not exists (select 1 from public.peer_feedback f
                          where f.reviewer_id = c.student_id and f.presenter_id = ps.student_id
                            and f.speech_type_id = v_type and f.feedback_date = app.course_today())), '[]'::jsonb));
end $$;

create function app.list_completed(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; r jsonb; v_type uuid;
begin
  c := app.require_student(p_token);
  r := app.resolve_submit_code(c.student_id, c.section_id, p_code);
  if not (r ->> 'ok')::boolean then
    return r;
  end if;
  v_type := (r ->> 'speech_type_id')::uuid;
  return jsonb_build_object('ok', true, 'server_now', now(),
    'presenter_ids', coalesce((select jsonb_agg(f.presenter_id) from public.peer_feedback f
                                where f.reviewer_id = c.student_id and f.speech_type_id = v_type
                                  and f.feedback_date = app.course_today()), '[]'::jsonb));
end $$;

create function app.submit_feedback(p_token text, p_code text, p_presenter uuid, p_ratings jsonb,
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

create function app.career_stats(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx; v_days int;
begin
  c := app.require_student(p_token);
  v_days := app.days_submitted(c.student_id);
  return jsonb_build_object(
    'days_submitted', v_days, 'participation_score', app.participation_score(v_days),
    'submission_count', (select count(*) from public.peer_feedback where reviewer_id = c.student_id),
    'received_released', (select count(*) from public.peer_feedback
                           where presenter_id = c.student_id and feedback_released and not hidden),
    'by_speech_type', coalesce((select jsonb_agg(jsonb_build_object('speech_type_id', t.id, 'name', t.name, 'count', x.n))
                                  from (select speech_type_id, count(*) n from public.peer_feedback
                                         where reviewer_id = c.student_id group by 1) x
                                  join public.speech_types t on t.id = x.speech_type_id), '[]'::jsonb),
    'server_now', now());
end $$;

-- Released, non-hidden feedback addressed to the caller. Locked until the caller has submitted once.
create function app.get_student_feedback(p_token text, p_speech_type uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx; v_count int; v_days int; v_items jsonb;
begin
  c := app.require_student(p_token);
  select count(*) into v_count from public.peer_feedback where reviewer_id = c.student_id;
  v_days := app.days_submitted(c.student_id);
  if v_count = 0 then
    return jsonb_build_object('locked', true, 'submission_count', 0, 'days_submitted', 0,
                              'participation_score', 0, 'items', '[]'::jsonb, 'server_now', now());
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id, 'speech_type_id', f.speech_type_id, 'speech_type', t.name,
           'ratings', jsonb_build_object('preparation', f.preparation, 'nonverbals', f.nonverbals,
                                         'clarity', f.clarity, 'interest', f.interest, 'dynamism', f.dynamism),
           'comments', f.comments, 'released_at', f.released_at, 'reported', f.reported)
           order by f.released_at desc, f.id), '[]'::jsonb)
    into v_items
    from public.peer_feedback f join public.speech_types t on t.id = f.speech_type_id
   where f.presenter_id = c.student_id and f.feedback_released and not f.hidden
     and (p_speech_type is null or f.speech_type_id = p_speech_type);
  return jsonb_build_object('locked', false, 'submission_count', v_count, 'days_submitted', v_days,
                            'participation_score', app.participation_score(v_days), 'items', v_items, 'server_now', now());
end $$;

create function app.report_feedback(p_token text, p_feedback uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; n int;
begin
  c := app.require_student(p_token);
  update public.peer_feedback
     set reported = true, report_reason = left(p_reason, 500), reported_by = c.student_id
   where id = p_feedback and presenter_id = c.student_id and feedback_released and not hidden;
  get diagnostics n = row_count;
  if n = 0 then perform app.fail('PF404', 'feedback_not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

create function app.get_section_roster(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx;
begin
  c := app.require_student(p_token);
  return jsonb_build_object('students', coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'display_name', r.display_name) order by lower(r.last_name), lower(r.first_name))
      from public.students_roster r where r.section_id = c.section_id and r.is_active and r.id <> c.student_id), '[]'::jsonb));
end $$;

create function app.student_list_sections(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx;
begin
  c := app.require_student(p_token);
  return jsonb_build_object('sections', coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'student_view_fields', s.student_view_fields))
      from public.sections s where s.id = c.section_id), '[]'::jsonb));
end $$;

-- messages -----------------------------------------------------------------------------------
create function app.student_message_send(p_token text, p_subject text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; v_id uuid;
begin
  c := app.require_student(p_token);
  if length(btrim(coalesce(p_body, ''))) = 0 or length(p_body) > 4000 or length(coalesce(p_subject, '')) > 200 then
    perform app.fail('PF422', 'invalid_message');
  end if;
  if not app.rl_hit('student_message', c.student_id::text, 10, interval '1 hour', interval '1 hour') then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;
  insert into public.student_messages (section_id, student_id, sender_role, subject, body)
  values (c.section_id, c.student_id, 'student', nullif(btrim(p_subject), ''), btrim(p_body))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function app.student_messages_list(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx;
begin
  c := app.require_student(p_token);
  return jsonb_build_object('messages', coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'sender_role', m.sender_role, 'parent_id', m.parent_id,
             'subject', m.subject, 'body', m.body, 'read_at', m.read_at, 'created_at', m.created_at)
             order by m.created_at desc)
      from (select * from public.student_messages where student_id = c.student_id
             order by created_at desc limit 100) m), '[]'::jsonb),
    'unread_count', (select count(*) from public.student_messages
                      where student_id = c.student_id and sender_role = 'instructor' and read_at is null));
end $$;

create function app.student_message_mark_read(p_token text, p_ids uuid[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; n int;
begin
  c := app.require_student(p_token);
  update public.student_messages set read_at = now()
   where student_id = c.student_id and sender_role = 'instructor' and read_at is null
     and (p_ids is null or id = any (p_ids));
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'updated', n);
end $$;

-- notifications ----------------------------------------------------------------------------------
create function app.get_notifications(p_token text, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx;
begin
  c := app.require_student(p_token);
  return jsonb_build_object('notifications', coalesce((
    select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'payload', n.payload,
                                        'read_at', n.read_at, 'created_at', n.created_at) order by n.created_at desc)
      from (select * from public.swap_notifications where student_id = c.student_id
             order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) n), '[]'::jsonb),
    'unread_count', (select count(*) from public.swap_notifications where student_id = c.student_id and read_at is null),
    'server_now', now());
end $$;

create function app.mark_notifications_read(p_token text, p_ids uuid[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; n int;
begin
  c := app.require_student(p_token);
  update public.swap_notifications set read_at = now()
   where student_id = c.student_id and read_at is null and (p_ids is null or id = any (p_ids));
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'updated', n);
end $$;
