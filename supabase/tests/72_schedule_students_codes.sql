-- Review fixes 2 and 4 plus the schedule items: student deletion cannot erase grades, republishing is not undone
-- by a save, deactivated students are not presenters, a deactivated code can be generated again.
begin;
do $$
declare
  u uuid := tt.instructor('sch'); sec uuid := tt.section(u, 'Sched'); st uuid[] := tt.students(u, sec, 6);
  info uuid := tt.stype('Informative'); today date := app.course_today(); tok text[]; i int; r jsonb; v_submit text;
  v_code_id uuid; v_old_code text; v_new_code text; v_pub timestamptz; v_days int;
  rat jsonb := '{"preparation":5,"nonverbals":4,"clarity":3,"interest":4,"dynamism":5}';
begin
  for i in 1..6 loop tok[i] := tt.session(st[i]); end loop;

  ------------------------------------------------------------------ 4. presenters_save keeps published lineups published
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1),
    jsonb_build_object('student_id', st[3], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 2),
    jsonb_build_object('student_id', st[4], 'speech_type_id', info, 'scheduled_date', today + 1, 'presentation_order', 1)));
  perform app.schedule_publish(u, sec, info);
  select a.code into v_submit from public.access_codes a where a.section_id = sec and a.valid_on = today;
  perform tt.checkin_all(sec);
  v_pub := (select published_at from public.presenter_schedule where student_id = st[2]);
  perform tt.ok(v_pub is not null, 'fixture: today lineup is published');
  -- a draft for another day, added after publishing
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[5], 'speech_type_id', info, 'scheduled_date', today + 2, 'presentation_order', 1)));
  perform tt.eq((select published_at from public.presenter_schedule where student_id = st[5]), null, 'a new draft lineup stays unpublished');

  -- the instructor reorders today's lineup and adds one more presenter: no republish needed
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[3], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1),
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 2),
    jsonb_build_object('student_id', st[5], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 3)));
  perform tt.eq((select count(*)::int from public.presenter_schedule where scheduled_date = today and published_at is not null), 3,
                'saving a published lineup keeps every row of it published (also a presenter added to it)');
  perform tt.eq((select published_at from public.presenter_schedule where student_id = st[2]), v_pub, 'the original published_at is carried over');
  perform tt.eq((select published_at from public.presenter_schedule where student_id = st[4]), v_pub, 'a day that was not part of the save is untouched');
  r := app.today_presenters(tok[1], v_submit);
  perform tt.eq(jsonb_array_length(r -> 'presenters'), 3, 'students still see the reordered lineup');
  perform tt.eq(r #>> '{presenters,0,presenter_id}', st[3]::text, 'in the new order');
  perform app.submit_feedback(tok[1], v_submit, st[3], rat, 'ok after reorder');
  perform tt.ok(true, 'submitting after the reorder works');
  -- a lineup replaced to be empty for that day and saved again is a fresh draft (nothing to carry over)
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[6], 'speech_type_id', info, 'scheduled_date', today + 3, 'presentation_order', 1)));
  perform tt.eq((select published_at from public.presenter_schedule where student_id = st[6]), null, 'a different date is still a draft');

  ------------------------------------------------------------------ 2. student deletion
  perform app.submit_feedback(tok[1], v_submit, st[2], rat, 'second');
  v_days := app.days_submitted(st[1]);
  perform tt.eq(v_days, 1, 'fixture: st1 has one participation day');
  perform tt.expect_err(format('select app.student_delete(%L, %L)', u, st[2]), 'PF409', 'student_has_feedback');   -- presenter with feedback
  perform tt.expect_err(format('select app.student_delete(%L, %L)', u, st[1]), 'PF409', 'student_has_feedback');   -- rater
  perform tt.eq(app.days_submitted(st[1]), 1, 'the rater keeps the day after the refused deletion');
  perform tt.eq((select count(*)::int from public.peer_feedback where section_id = sec), 2, 'no feedback was removed');
  -- deactivating is the supported way out: grades and feedback stay, the student drops out of sign-in and lineups
  perform app.student_toggle_active(u, st[2], false);
  perform tt.eq(app.days_submitted(st[1]), 1, 'deactivating a presenter leaves the rater grade intact');
  perform tt.eq((select (x ->> 'days_submitted')::int from jsonb_array_elements(app.export_grades(u, sec) -> 'rows') x where x ->> 'student_id' = st[1]::text), 1, 'export_grades still shows the day');
  -- a student nobody rated and who rated nobody can be deleted
  perform tt.eq(app.student_delete(u, st[6]) ->> 'ok', 'true', 'a student without feedback is deleted');
  perform tt.eq((select count(*)::int from public.students_roster where id = st[6]), 0, 'and is gone');

  ------------------------------------------------------------------ inactive presenters
  perform tt.expect_err(format('select app.presenters_save(%L, %L, %L)', u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today + 4, 'presentation_order', 1))), 'PF422', 'student_inactive');
  r := app.today_presenters(tok[4], v_submit);
  perform tt.ok(not exists (select 1 from jsonb_array_elements(r -> 'presenters') x where x ->> 'presenter_id' = st[2]::text), 'today_presenters hides a deactivated presenter');
  perform tt.eq(jsonb_array_length(r -> 'presenters'), 2, 'the active presenters are still listed');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, null)', tok[4], v_submit, st[2], rat), 'PF422', 'presenter_not_scheduled');
  perform app.student_toggle_active(u, st[2], true);
  perform tt.eq(app.submit_feedback(tok[4], v_submit, st[2], rat, null) ->> 'ok', 'true', 'reactivated, the presenter can be rated again');

  ------------------------------------------------------------------ codes_generate reactivates
  perform tt.eq(app.codes_generate(u, sec, info, today + 5) ->> 'ok', 'true', 'a code for a new day is created');
  select a.id, a.code into v_code_id, v_old_code from public.access_codes a where a.section_id = sec and a.valid_on = today + 5;
  perform tt.expect_err(format('select app.codes_generate(%L, %L, %L, %L)', u, sec, info, today + 5), 'PF409', 'code_exists');
  perform app.codes_deactivate(u, v_code_id);
  perform tt.eq((select active from public.access_codes where id = v_code_id), false, 'fixture: the code is deactivated');
  perform tt.eq(app.codes_generate(u, sec, info, today + 5) ->> 'ok', 'true', 'generating again for the same day reactivates instead of code_exists');
  perform tt.eq((select active from public.access_codes where id = v_code_id), true, 'the same row is active again');
  select a.code into v_new_code from public.access_codes a where a.id = v_code_id;
  perform tt.ok(v_new_code <> v_old_code, 'with a fresh code value (the old one may have leaked)');
  perform tt.eq((select count(*)::int from public.access_codes where section_id = sec and valid_on = today + 5), 1, 'still one code per (section, type, day)');
end $$;
rollback;

-- section deletion removes the section's feedback ON PURPOSE (grades go with their section); student deletion refuses instead
begin;
do $$
declare
  u uuid := tt.instructor('sch2'); sec uuid := tt.section(u, 'Sched 2'); st uuid[] := tt.students(u, sec, 3);
  info uuid := tt.stype('Informative'); today date := app.course_today(); tok text; v_submit text;
  rat jsonb := '{"preparation":5,"nonverbals":4,"clarity":3,"interest":4,"dynamism":5}';
begin
  tok := tt.session(st[1]);
  perform app.presenters_save(u, sec, jsonb_build_array(jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1)));
  perform app.schedule_publish(u, sec);
  select a.code into v_submit from public.access_codes a where a.section_id = sec;
  perform tt.checkin_all(sec);
  perform app.submit_feedback(tok, v_submit, st[2], rat, null);
  perform app.delete_section(u, sec);
  perform tt.eq((select count(*)::int from public.peer_feedback where section_id = sec), 0, 'deleting a whole section deletes its feedback (deliberate)');
end $$;
rollback;
select tt.cleanup('sch');
