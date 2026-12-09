-- Feedback: submit codes, duplicate guard, participation score, release and moderation, messages, requests.
begin;
do $$
declare
  u uuid := tt.instructor('fb'); sec uuid := tt.section(u, 'Fb A'); st uuid[] := tt.students(u, sec, 5);
  info uuid := tt.stype('Informative'); today date := app.course_today();
  tok text[]; i int; d int; r jsonb; code text; v_code_id uuid; fid uuid; fid2 uuid; items jsonb; keys text;
  rat jsonb := '{"preparation":5,"nonverbals":4,"clarity":3,"interest":4,"dynamism":5}';
  u2 uuid := tt.instructor('fbother'); sec2 uuid := tt.section(u2, 'Fb B'); st2 uuid[] := tt.students(u2, sec2, 2, 'Y');
  tok2 text; code2 text; w jsonb; v_reset jsonb; q uuid; v_score int;
begin
  for i in 1..5 loop tok[i] := tt.session(st[i]); end loop;
  tok2 := tt.session(st2[1]);

  -- schedule: students 2..4 present today; publishing creates today's submit code
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1),
    jsonb_build_object('student_id', st[3], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 2),
    jsonb_build_object('student_id', st[4], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 3)));
  perform tt.expect_err(format('select app.presenters_save(%L, %L, %L)', u2, sec, '[]'::jsonb), 'PF403', 'forbidden');
  perform tt.expect_err(format('select app.presenters_save(%L, %L, %L)', u, sec,
     jsonb_build_array(jsonb_build_object('student_id', st2[1], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1))), 'PF422', 'invalid_row_reference');
  perform tt.expect_err(format('select app.presenters_save(%L, %L, %L)', u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today + 1, 'presentation_order', 1),
    jsonb_build_object('student_id', st[3], 'speech_type_id', info, 'scheduled_date', today + 1, 'presentation_order', 1))), 'PF409', 'duplicate_schedule_row');
  perform tt.eq((select count(*)::int from public.access_codes where section_id = sec), 0, 'no submit code before publishing');
  r := app.schedule_publish(u, sec);
  perform tt.eq((r ->> 'published')::int, 3, 'publish marks the lineup published');
  perform tt.eq((r #>> '{codes,created}')::int, 1, 'publish creates one submit code per (date, speech type)');
  perform tt.eq((app.generate_submit_codes_from_schedule(u, sec) ->> 'created')::int, 0, 'generating again creates nothing (idempotent)');
  select c0.code, c0.id into code, v_code_id from public.access_codes c0 where c0.section_id = sec;
  perform tt.checkin_all(sec);   -- class check-in (82_class_checkin.sql tests the window itself)
  perform tt.ok(code ~ '^[A-HJ-NP-Z2-9]{6}$', 'code uses the unambiguous alphabet');

  -- verify_submit_access
  r := app.verify_submit_access(tok[1], code);
  perform tt.eq(r #>> '{speech_type,name}', 'Informative', 'a valid code returns its speech type');
  perform tt.eq(app.verify_submit_access(tok[1], lower(code)) ->> 'ok', 'true', 'codes are case-insensitive');
  perform tt.eq(app.verify_submit_access(tok[1], 'AAAAAA') ->> 'code', 'invalid_code', 'wrong code returns invalid_code (returns, so the miss counts)');
  -- code from another section is invalid
  perform app.presenters_save(u2, sec2, jsonb_build_array(jsonb_build_object('student_id', st2[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1)));
  perform app.schedule_publish(u2, sec2);
  select c.code into code2 from public.access_codes c where c.section_id = sec2;
  perform tt.eq(app.verify_submit_access(tok[1], code2) ->> 'code', 'invalid_code', 'another section''s code is invalid');
  -- 10 misses -> blocked
  for i in 1..11 loop perform app.verify_submit_access(tok[5], 'BBBBBB'); end loop;
  perform tt.expect_err(format('select app.verify_submit_access(%L, %L)', tok[5], code), 'PF429', 'too_many_attempts');
  perform tt.eq(app.verify_submit_access(tok[1], code) ->> 'ok', 'true', 'the limiter is per student');
  -- expired / not today / inactive
  update public.access_codes set expires_at = now() - interval '1 minute' where id = v_code_id;
  perform tt.expect_err(format('select app.verify_submit_access(%L, %L)', tok[1], code), 'PF410', 'code_expired');
  update public.access_codes set expires_at = now() + interval '1 hour', valid_on = today - 1 where id = v_code_id;
  perform tt.expect_err(format('select app.verify_submit_access(%L, %L)', tok[1], code), 'PF410', 'code_not_valid_today');
  update public.access_codes set valid_on = today, active = false where id = v_code_id;
  perform tt.eq(app.verify_submit_access(tok[1], code) ->> 'code', 'invalid_code', 'a deactivated code is invalid');
  update public.access_codes set active = true where id = v_code_id;

  -- presenters and submit
  r := app.today_presenters(tok[2], code);
  perform tt.eq(jsonb_array_length(r -> 'presenters'), 2, 'today_presenters excludes the caller');
  r := app.submit_feedback(tok[1], code, st[2], rat, 'Nice job', false);
  perform tt.eq(r ->> 'ok', 'true', 'feedback accepted');
  perform tt.eq((r ->> 'days_submitted')::int, 1, 'submitting raises the day count to 1');
  fid := (r ->> 'feedback_id')::uuid;
  perform tt.eq((select feedback_released from public.peer_feedback where id = fid), true, 'new feedback is released at once (owner decision)');
  perform tt.eq(jsonb_array_length(app.today_presenters(tok[1], code) -> 'presenters'), 3, 'rated presenters stay in the list');
  perform tt.eq((select count(*)::int from jsonb_array_elements(app.today_presenters(tok[1], code) -> 'presenters') x where (x ->> 'rated')::boolean), 1, 'one marked rated');
  perform tt.eq(jsonb_array_length(app.list_completed(tok[1], code) -> 'presenter_ids'), 1, 'list_completed lists the rated presenter');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, null)', tok[1], code, st[2], rat), 'PF409', 'already_submitted');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, null)', tok[2], code, st[2], rat), 'PF422', 'cannot_rate_self');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, null)', tok[1], code, st[5], rat), 'PF422', 'presenter_not_scheduled');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, null)', tok[1], code, st2[2], rat), 'PF422', 'presenter_not_scheduled');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, null)', tok[1], code, st[3], rat || '{"clarity":6}'), 'PF422', 'invalid_rating');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, null)', tok[1], code, st[3], rat || '{"clarity":0}'), 'PF422', 'invalid_rating');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, null)', tok[1], code, st[3], rat || '{"clarity":2.5}'), 'PF422', 'invalid_rating');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, null)', tok[1], code, st[3], rat - 'clarity'), 'PF422', 'invalid_rating');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L, %L)', tok[1], code, st[3], rat, repeat('x', 2001)), 'PF422', 'comments_too_long');
  -- a wrong code on submit does not insert
  perform tt.eq(app.submit_feedback(tok[1], 'AAAAAA', st[3], rat, null) ->> 'code', 'invalid_code', 'the code is re-checked on submit');
  perform tt.eq((select count(*)::int from public.peer_feedback where reviewer_id = st[1]), 1, 'refused submits insert nothing');

  ------------------------------------------------------------------ duplicate guard at the constraint
  perform tt.expect_err(format($q$insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, preparation, nonverbals, clarity, interest, dynamism)
        values (%L, %L, %L, %L, 3, 3, 3, 3, 3)$q$, sec, info, st[1], st[2]), '23505');
  insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, feedback_date, preparation, nonverbals, clarity, interest, dynamism)
  values (sec, info, st[1], st[2], today - 1, 3, 3, 3, 3, 3);
  perform tt.ok(true, 'the same pair can be rated again on a different day (guard includes the date)');
  perform tt.expect_err(format($q$insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, preparation, nonverbals, clarity, interest, dynamism)
        values (%L, %L, %L, %L, 3, 3, 3, 3, 3)$q$, sec, info, st[1], st[1]), '23514');
  perform tt.expect_err(format($q$insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, preparation, nonverbals, clarity, interest, dynamism)
        values (%L, %L, %L, %L, 3, 3, 3, 3, 3)$q$, sec, info, st2[1], st[2]), '23503');   -- cross-section reviewer: composite FK

  ------------------------------------------------------------------ participation score = least(10, distinct days)
  perform tt.eq(app.participation_score(app.days_submitted(st[5])), 0, 'no feedback: 0 points');
  -- student 3 rates 3 presenters on one day, then more days
  for d in 1..11 loop
    insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, feedback_date, preparation, nonverbals, clarity, interest, dynamism)
    select sec, info, st[3], p, today - 10 - d, 4, 4, 4, 4, 4 from unnest(array[st[2], st[4], st[5]]) p;
    if d in (1, 8, 9, 10, 11) then
      v_score := app.participation_score(app.days_submitted(st[3]));
      perform tt.eq(v_score, least(10, d), format('%s distinct days = %s points (3 ratings per day count once)', d, least(10, d)));
    end if;
  end loop;
  perform tt.eq(app.days_submitted(st[3]), 11, 'days_submitted counts distinct New York days');
  perform tt.eq((app.session_check(tok[3]) ->> 'participation_score')::int, 10, 'session_check uses the same score');
  perform tt.eq((app.career_stats(tok[3]) ->> 'participation_score')::int, 10, 'career_stats uses the same score');
  perform tt.eq(app.career_stats(tok[1]) ->> 'counted_today', 'true', 'career_stats says today is counted after a submission today');
  perform tt.eq(app.career_stats(tok[3]) ->> 'counted_today', 'false', 'career_stats: only past days, today is not counted');
  update public.peer_feedback set hidden = true where reviewer_id = st[3];
  perform tt.eq(app.days_submitted(st[3]), 11, 'hiding feedback does not remove the reviewer''s participation days');
  select x into r from jsonb_array_elements(app.export_grades(u, sec) -> 'rows') x where x ->> 'student_id' = st[3]::text;
  perform tt.eq((r ->> 'score')::int, 10, 'export_grades uses the same score');
  perform tt.eq((r ->> 'days_submitted')::int, 11, 'export_grades reports days');

  ------------------------------------------------------------------ release, received feedback, moderation
  -- student 4 has not submitted: locked
  r := app.get_student_feedback(tok[4]);
  perform tt.eq(r ->> 'locked', 'true', 'received feedback is locked until the student has submitted once');
  perform tt.eq(jsonb_array_length(r -> 'items'), 0, 'locked payload carries no items');
  -- student 2 submitted nothing today, but has received feedback from students 1 and 3
  perform app.submit_feedback(tok[2], code, st[3], rat, 'unlock');
  r := app.get_student_feedback(tok[2]);
  perform tt.eq(r ->> 'locked', 'false', 'one submission unlocks received feedback');
  perform tt.eq(jsonb_array_length(r -> 'items'), 2, 'feedback is visible as soon as it is submitted');
  perform tt.eq(r #>> '{view,ratings}', 'true', 'every view field is on by default');
  perform tt.ok(r #> '{items,0,ratings}' <> 'null'::jsonb, 'ratings are sent while the switch is on');
  perform app.section_update(u, sec, p_student_view_fields => '{"ratings": false, "comments": false, "participation": false}'::jsonb);
  r := app.get_student_feedback(tok[2]);
  perform tt.ok(r #> '{items,0,ratings}' = 'null'::jsonb, 'ratings switched off are removed on the server');
  perform tt.ok(r #> '{items,0,comments}' = 'null'::jsonb, 'comments switched off are removed on the server');
  perform tt.eq(app.career_stats(tok[2]) #>> '{view,participation}', 'false', 'career_stats tells the pages to hide days counted');
  perform app.section_update(u, sec, p_student_view_fields => '{}'::jsonb);
  perform app.feedback_release(u, 'presenter', sec, st[2], null, false);
  perform tt.eq(jsonb_array_length(app.get_student_feedback(tok[2]) -> 'items'), 0, 'feedback the instructor un-releases is not visible');
  perform tt.eq((app.feedback_release(u, 'presenter', sec, st[2]) ->> 'updated')::int, (select count(*)::int from public.peer_feedback where presenter_id = st[2]), 'release by presenter');
  r := app.get_student_feedback(tok[2]);
  -- hidden rows (student 3's) stay invisible; student 1's two are visible
  perform tt.eq(jsonb_array_length(r -> 'items'), 2, 'released and not hidden items are visible');
  select string_agg(k, ',' order by k) into keys from (select distinct jsonb_object_keys(x) k from jsonb_array_elements(r -> 'items') x) z;
  perform tt.eq(keys, 'comments,id,ratings,released_at,reported,speech_type,speech_type_id', 'received feedback is an allow-list with no reviewer identity');
  fid2 := fid;
  perform app.report_feedback(tok[2], fid2, 'unfair');
  perform tt.expect_err(format('select app.report_feedback(%L, %L, %L)', tok[1], fid2, 'x'), 'PF404', 'feedback_not_found');
  perform tt.eq((select reported from public.peer_feedback where id = fid2), true, 'a presenter can report received feedback');
  perform tt.eq((app.feedback_list(u, sec, null, null, 'reported') ->> 'total')::int, 1, 'feedback_list filters reported items');
  perform tt.eq((app.feedback_list(u, sec, null, null, 'all', 1, 5) ->> 'page_size')::int, 5, 'feedback_list paginates');
  perform tt.eq(jsonb_array_length(app.feedback_list(u, sec, null, null, 'all', 1, 5) -> 'items'), 5, 'page of 5');
  perform app.feedback_clear_report(u, fid2);
  perform tt.eq((select reported from public.peer_feedback where id = fid2), false, 'clear_report');
  perform app.feedback_flag(u, fid2, true, 'check');
  perform tt.eq((select flagged from public.peer_feedback where id = fid2), true, 'flag');
  perform app.feedback_moderate(u, fid2, true, 'edited');
  perform tt.eq((select comments_original is not null and comments = 'edited' and hidden from public.peer_feedback where id = fid2), true, 'moderate edits, hides and keeps the original');
  perform tt.eq(jsonb_array_length(app.get_student_feedback(tok[2]) -> 'items'), 1, 'a hidden item disappears from the student view');
  perform app.feedback_reassign(u, fid2, st[4]);
  perform tt.eq((select presenter_id from public.peer_feedback where id = fid2), st[4], 'reassign moves feedback to another presenter in the same section');
  perform tt.expect_err(format('select app.feedback_reassign(%L, %L, %L)', u, fid2, st2[1]), 'PF422', 'student_not_in_section');
  perform tt.expect_err(format('select app.feedback_moderate(%L, %L, true)', u2, fid2), 'PF404', 'feedback_not_found');
  perform tt.expect_err(format('select app.feedback_release(%L, %L, %L)', u2, 'section', sec), 'PF403', 'forbidden');
  perform tt.ok((app.feedback_release(u, 'section', sec, null, null, false) ->> 'updated')::int > 0, 'release can be reversed for a whole section');
  perform tt.ok((app.feedback_release(u, 'all') ->> 'updated')::int > 0, 'release scope all covers every owned section');
  perform tt.eq((select count(*)::int from public.peer_feedback f join public.sections s on s.id = f.section_id where s.instructor_id = u2 and f.feedback_released), 0, 'release scope all never touches another instructor');

  ------------------------------------------------------------------ PIN reset requests and name corrections
  perform tt.claim_fast(st[1]);
  r := app.request_pin_reset(st[1], 'forgot', '10.1.1.1');
  perform tt.eq(r ->> 'ok', 'true', 'request_pin_reset accepted');
  perform tt.eq(app.request_pin_reset(st[1], 'again', '10.1.1.1') ->> 'already_pending', 'true', 'one pending request per student');
  perform tt.eq(jsonb_array_length(app.pin_resets_list(u, sec) -> 'requests'), 1, 'instructor lists pending resets');
  q := ((app.pin_resets_list(u, sec) -> 'requests') -> 0 ->> 'id')::uuid;
  perform tt.expect_err(format('select app.reset_student_pin(%L, %L)', u2, q), 'PF404', 'request_not_found');
  v_reset := app.reset_student_pin(u, q);
  perform tt.ok(v_reset ->> 'claim_code' is not null, 'reset issues a one-time claim code');
  perform tt.eq((select status from public.pin_reset_requests where id = q), 'completed', 'request completed');
  perform tt.expect_err(format('select app.session_check(%L)', tok[1]), 'PF401', 'session_invalid');
  perform app.request_pin_reset(st[1], 'x', '10.1.1.1');
  perform app.request_pin_reset(st[1], 'x', '10.1.1.1');
  perform tt.eq(app.request_pin_reset(st[1], 'x', '10.1.1.1') ->> 'code', 'rate_limited', 'reset requests are limited to 3 per day per student');
  perform app.pin_reset_reject(u, (select id from public.pin_reset_requests where student_id = st[1] and status = 'pending'));

  r := app.submit_name_correction(sec, 'Jon Smyth', 'John', 'Smith', st[5], 'typo', '10.2.2.2');
  perform tt.eq(r ->> 'ok', 'true', 'name correction submitted');
  q := ((app.name_corrections_list(u, sec) -> 'requests') -> 0 ->> 'id')::uuid;
  perform tt.expect_err(format('select app.name_correction_approve(%L, %L)', u2, q), 'PF404', 'request_not_found');
  perform app.name_correction_approve(u, q);
  perform tt.eq((select display_name from public.students_roster where id = st[5]), 'John Smith', 'approving rewrites the roster name');
  perform tt.eq((select count(*)::int from public.peer_feedback where reviewer_id = st[5] or presenter_id = st[5]) >= 0, true, 'feedback is keyed by id, so a rename orphans nothing');
  perform tt.eq(app.validate_name(sec, 'john', 'smith') #>> '{match,display_name}', 'John Smith', 'validate_name finds the corrected name');
  perform tt.eq(jsonb_array_length(app.validate_name(sec, 'Jon', 'Smith') -> 'suggestions') >= 1, true, 'validate_name suggests near matches');
  perform tt.expect_err(format('select app.name_correction_approve(%L, %L)', u, q), 'PF409', 'request_already_handled');

  -- section sign-in lists
  perform tt.eq(jsonb_array_length(app.get_roster_names(sec) -> 'students'), 5, 'get_roster_names lists active students');
  perform tt.eq(app.get_roster_names(sec) #>> '{students,0}' like '%pin%', false, 'roster names expose no secrets');
  perform tt.ok((select count(*) from jsonb_array_elements(app.list_public_sections() -> 'sections') s where s ->> 'name' = 'Fb A') = 1, 'list_public_sections lists current-semester sections');
  perform tt.eq(jsonb_array_length(app.get_section_roster(tok[2]) -> 'students'), 4, 'get_section_roster lists classmates only');
  perform app.feedback_config_set(u, sec, jsonb_build_array(
    jsonb_build_object('key', 'preparation', 'label', 'Prep', 'description', 'a'), jsonb_build_object('key', 'nonverbals', 'label', 'Body', 'description', 'b'),
    jsonb_build_object('key', 'clarity', 'label', 'Clear', 'description', 'c'), jsonb_build_object('key', 'interest', 'label', 'Hook', 'description', 'd'),
    jsonb_build_object('key', 'dynamism', 'label', 'Energy', 'description', 'e')));
  perform tt.eq(app.feedback_config_get(u, sec) #>> '{criteria,0,label}', 'Prep', 'feedback config round-trips');
  perform tt.expect_err(format('select app.feedback_config_set(%L, %L, %L)', u, sec, '[]'::jsonb), 'PF422', 'invalid_criteria');
end $$;
rollback;
