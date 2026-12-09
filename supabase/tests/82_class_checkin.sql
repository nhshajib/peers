-- Class check-in: the code checks a student in only while the instructor's window is open; rating needs a check-in;
-- flags (different network, same phone, late); mark present; remove (takes the ratings with it).
begin;
do $$
declare
  u uuid := tt.instructor('ci'); sec uuid := tt.section(u, 'Ci A'); st uuid[] := tt.students(u, sec, 5);
  u2 uuid := tt.instructor('ciother');
  info uuid := tt.stype('Informative'); today date := app.course_today();
  tok text[]; i int; r jsonb; code text; cid uuid; d1 uuid := gen_random_uuid(); flags jsonb; s jsonb;
  rat jsonb := '{"preparation":5,"nonverbals":4,"clarity":3,"interest":4,"dynamism":5}';
begin
  for i in 1..5 loop tok[i] := tt.session(st[i]); end loop;
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1),
    jsonb_build_object('student_id', st[3], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 2),
    jsonb_build_object('student_id', st[4], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 3)));
  perform app.schedule_publish(u, sec);
  select a.code, a.id into code, cid from public.access_codes a where a.section_id = sec;

  -- window closed: the right code does not check in, and nothing can be rated
  perform tt.eq(app.verify_submit_access(tok[1], code) ->> 'code', 'checkin_closed', 'before check-in opens the code is refused');
  perform tt.eq(app.today_presenters(tok[1], code) ->> 'code', 'not_checked_in', 'no presenter list without a check-in');
  perform tt.eq(app.submit_feedback(tok[1], code, st[2], rat, null) ->> 'code', 'not_checked_in', 'no rating without a check-in');
  perform tt.eq(app.checkin_status(tok[1]) ->> 'checked_in', 'false', 'checkin_status: not checked in');
  perform tt.eq(app.verify_submit_access(tok[1], 'AAAAAA') ->> 'code', 'invalid_code', 'a wrong code is still invalid_code');

  -- only the owner opens it, only for today's code, sensible lengths
  perform tt.expect_err(format('select app.checkin_open(%L, %L)', u2, cid), 'PF404', 'code_not_found');
  perform tt.expect_err(format('select app.checkin_open(%L, %L, 1)', u, cid), 'PF422', 'invalid_minutes');
  r := app.checkin_open(u, cid, 90, '10.0.0.1'::inet);
  perform tt.call_all(cid);   -- live class (84): everyone called, so ratings test only the check-in
  perform tt.ok((r ->> 'closes_at')::timestamptz >= least(now() + interval '89 minutes', (select expires_at from public.access_codes where id = cid)),
                'opens for 90 minutes (never past the code''s midnight)');
  perform tt.eq((app.codes_list(u, sec) #>> '{codes,0,checkin_open}'), 'true', 'codes_list reports the open window');

  -- in the room: checked in, and the payload carries the code for later
  r := app.verify_submit_access(tok[1], code, '10.0.0.1'::inet, 'ua-1', d1);
  perform tt.eq(r ->> 'ok', 'true', 'open window: the code checks the student in');
  perform tt.eq(r ->> 'code', code, 'the payload carries the code');
  perform tt.eq((select count(*)::int from public.class_checkins where access_code_id = cid), 1, 'one check-in row');
  perform tt.eq(app.submit_feedback(tok[1], code, st[2], rat, null) ->> 'ok', 'true', 'a checked-in student rates');
  perform tt.eq(app.checkin_status(tok[1]) ->> 'code', code, 'checkin_status returns today''s code');

  -- outside network + the same phone as student 1
  perform tt.eq(app.verify_submit_access(tok[2], code, '192.0.2.9'::inet, 'ua-1', d1) ->> 'ok', 'true', 'flags never block');
  s := app.checkins_list(u, cid, '10.0.0.1'::inet);
  perform tt.eq((s ->> 'checked_in')::int, 2, 'checkins_list counts check-ins');
  select x -> 'flags' into flags from jsonb_array_elements(s -> 'students') x where x ->> 'student_id' = st[2]::text;
  perform tt.ok(flags ? 'different_network' and flags ? 'shared_phone', 'student 2: different network and same phone');
  select x -> 'flags' into flags from jsonb_array_elements(s -> 'students') x where x ->> 'student_id' = st[1]::text;
  perform tt.ok(flags ? 'shared_phone' and not flags ? 'different_network', 'student 1: same phone, room network');
  perform tt.ok((select x -> 'shared_with' from jsonb_array_elements(s -> 'students') x where x ->> 'student_id' = st[1]::text) ? (select display_name from public.students_roster where id = st[2]),
                'shared_with names the other student');
  perform tt.eq((select (x ->> 'rated')::int from jsonb_array_elements(s -> 'students') x where x ->> 'student_id' = st[1]::text), 1, 'rated count');
  perform tt.eq(jsonb_array_length(s -> 'students'), 5, 'whole roster listed');

  -- late
  update public.class_checkins set checked_in_at = now() + interval '30 minutes' where student_id = st[2];
  s := app.checkins_list(u, cid);
  perform tt.ok((select x -> 'flags' from jsonb_array_elements(s -> 'students') x where x ->> 'student_id' = st[2]::text) ? 'late', 'late check-in flagged');

  -- closed: newcomers refused, checked-in students keep rating and may re-enter the code (until midnight)
  perform app.checkin_close(u, cid);
  perform tt.eq(app.verify_submit_access(tok[3], code) ->> 'code', 'checkin_closed', 'after close a new student is refused');
  perform tt.eq(app.verify_submit_access(tok[1], code) ->> 'ok', 'true', 'a checked-in student can enter the code again after close');
  perform tt.eq(app.submit_feedback(tok[1], code, st[3], rat, null) ->> 'ok', 'true', 'and keeps rating after close');

  -- mark present
  perform tt.expect_err(format('select app.checkin_add(%L, %L, %L)', u, cid, gen_random_uuid()), 'PF404', 'student_not_found');
  perform app.checkin_add(u, cid, st[3]);
  perform tt.eq(app.submit_feedback(tok[3], code, st[2], rat, null) ->> 'ok', 'true', 'marked present: can rate');
  perform tt.eq((select x ->> 'source' from jsonb_array_elements(app.checkins_list(u, cid) -> 'students') x where x ->> 'student_id' = st[3]::text),
                'instructor', 'source instructor');

  -- remove: check-in and that day's ratings go, the student is back to not checked in
  r := app.checkin_remove(u, cid, st[1]);
  perform tt.eq((r ->> 'ratings_removed')::int, 2, 'remove takes the student''s ratings for the code');
  perform tt.eq((select count(*)::int from public.peer_feedback where reviewer_id = st[1]), 0, 'ratings gone');
  perform tt.eq(app.today_presenters(tok[1], code) ->> 'code', 'not_checked_in', 'removed student cannot rate');
  perform tt.ok(exists (select 1 from public.security_events where event = 'checkin_removed'), 'removal is logged');
  perform tt.expect_err(format('select app.checkin_remove(%L, %L, %L)', u, cid, st[1]), 'PF404', 'checkin_not_found');
  perform tt.expect_err(format('select app.checkins_list(%L, %L)', u2, cid), 'PF404', 'code_not_found');

  -- a code for another day cannot be opened
  perform app.codes_generate(u, sec, info, today + 1);
  perform tt.expect_err(format('select app.checkin_open(%L, %L)', u,
    (select id from public.access_codes where section_id = sec and valid_on = today + 1)), 'PF422', 'code_not_today');
end $$;
rollback;
