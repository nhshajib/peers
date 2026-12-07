-- "What students see" switches (sections.student_view_fields: ratings, comments, participation; each shown unless
-- set to false) now take effect. Ratings and comments the instructor turned off are removed on the server, so a
-- student cannot read them from the API either; participation is reported as a flag the pages follow.

-- @internal: student_view
create or replace function app.student_view(p_section uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ratings', coalesce((s.student_view_fields ->> 'ratings')::boolean, true),
    'comments', coalesce((s.student_view_fields ->> 'comments')::boolean, true),
    'participation', coalesce((s.student_view_fields ->> 'participation')::boolean, true))
    from public.sections s where s.id = p_section $$;
revoke all on function app.student_view(uuid) from public;

create or replace function app.get_student_feedback(p_token text, p_speech_type uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx; v_count int; v_days int; v_items jsonb; v_view jsonb; v_r boolean; v_c boolean;
begin
  c := app.require_student(p_token);
  v_view := coalesce(app.student_view(c.section_id), '{"ratings":true,"comments":true,"participation":true}'::jsonb);
  v_r := (v_view ->> 'ratings')::boolean;
  v_c := (v_view ->> 'comments')::boolean;
  select count(*) into v_count from public.peer_feedback where reviewer_id = c.student_id;
  v_days := app.days_submitted(c.student_id);
  if v_count = 0 then
    return jsonb_build_object('locked', true, 'submission_count', 0, 'days_submitted', 0,
                              'participation_score', 0, 'items', '[]'::jsonb, 'view', v_view, 'server_now', now());
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id, 'speech_type_id', f.speech_type_id, 'speech_type', t.name,
           'ratings', case when v_r then jsonb_build_object('preparation', f.preparation, 'nonverbals', f.nonverbals,
                                         'clarity', f.clarity, 'interest', f.interest, 'dynamism', f.dynamism) end,
           'comments', case when v_c then f.comments end, 'released_at', f.released_at, 'reported', f.reported)
           order by f.released_at desc, f.id), '[]'::jsonb)
    into v_items
    from public.peer_feedback f join public.speech_types t on t.id = f.speech_type_id
   where f.presenter_id = c.student_id and f.feedback_released and not f.hidden
     and (p_speech_type is null or f.speech_type_id = p_speech_type);
  return jsonb_build_object('locked', false, 'submission_count', v_count, 'days_submitted', v_days,
                            'participation_score', app.participation_score(v_days), 'items', v_items,
                            'view', v_view, 'server_now', now());
end $$;

create or replace function app.career_stats(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx; v_days int; v_today int;
begin
  c := app.require_student(p_token);
  v_days := app.days_submitted(c.student_id);
  select count(*) into v_today from public.peer_feedback
   where reviewer_id = c.student_id and feedback_date = app.course_today();
  return jsonb_build_object(
    'days_submitted', v_days, 'participation_score', app.participation_score(v_days),
    'counted_today', v_today > 0, 'rated_today', v_today,
    'submission_count', (select count(*) from public.peer_feedback where reviewer_id = c.student_id),
    'received_released', (select count(*) from public.peer_feedback
                           where presenter_id = c.student_id and feedback_released and not hidden),
    'by_speech_type', coalesce((select jsonb_agg(jsonb_build_object('speech_type_id', t.id, 'name', t.name, 'count', x.n))
                                  from (select speech_type_id, count(*) n from public.peer_feedback
                                         where reviewer_id = c.student_id group by 1) x
                                  join public.speech_types t on t.id = x.speech_type_id), '[]'::jsonb),
    'view', app.student_view(c.section_id),
    'server_now', now());
end $$;
