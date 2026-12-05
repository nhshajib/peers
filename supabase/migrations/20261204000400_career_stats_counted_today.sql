-- career_stats also says whether today is already counted and how many presenters the student rated today, so the
-- dashboard knows it on any device (it used to depend on the class code saved in that browser).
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
    'server_now', now());
end $$;
