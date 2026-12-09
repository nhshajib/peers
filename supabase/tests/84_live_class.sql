-- Live class: Start class calls the first presenter, Call next / call anyone, undo; only called presenters can be
-- rated (also after End class, until the code expires); presenters under a code: add, remove, reorder.
begin;
do $$
declare
  u uuid := tt.instructor('lc'); sec uuid := tt.section(u, 'Lc A'); st uuid[] := tt.students(u, sec, 6);
  u2 uuid := tt.instructor('lcother');
  info uuid := tt.stype('Informative'); pers uuid := tt.stype('Persuasive'); today date := app.course_today();
  tok text[]; i int; r jsonb; code text; cid uuid; cid2 uuid;
  rat jsonb := '{"preparation":5,"nonverbals":4,"clarity":3,"interest":4,"dynamism":5}';
begin
  for i in 1..6 loop tok[i] := tt.session(st[i]); end loop;
  -- presenters 2, 3, 4 today; students 1 and 6 only rate
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1),
    jsonb_build_object('student_id', st[3], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 2),
    jsonb_build_object('student_id', st[4], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 3)));
  perform app.schedule_publish(u, sec);
  select a.code, a.id into code, cid from public.access_codes a where a.section_id = sec and a.speech_type_id = info;
  perform tt.eq((select (x ->> 'presenters')::int from jsonb_array_elements(app.codes_list(u, sec) -> 'codes') x
                  where x ->> 'id' = cid::text), 3, 'codes_list: 3 presenters under the code');

  -- nothing runs before Start class
  perform tt.expect_err(format('select app.class_call(%L, %L, %L)', u, cid, st[2]), 'PF409', 'class_not_started');
  perform tt.expect_err(format('select app.class_state(%L, %L)', u2, cid), 'PF404', 'code_not_found');
  perform tt.expect_err(format('select app.class_start(%L, %L)', u2, cid), 'PF404', 'code_not_found');

  -- Start class: check-in opens, the first presenter is called
  r := app.class_start(u, cid, 90, '10.0.0.1'::inet);
  perform tt.eq(r #>> '{current,student_id}', st[2]::text, 'start calls presenter 1');
  perform tt.eq(r #>> '{checkin,open}', 'true', 'start opens check-in');
  perform tt.eq(r ->> 'running', 'true', 'running');
  perform tt.eq((select x ->> 'status' from jsonb_array_elements(r -> 'presenters') x where x ->> 'student_id' = st[3]::text),
                'upcoming', 'presenter 2 upcoming');
  r := app.class_start(u, cid);
  perform tt.eq(r #>> '{current,student_id}', st[2]::text, 'start again changes nothing');
  perform tt.eq((select count(*)::int from public.class_calls where access_code_id = cid), 1, 'one call');

  -- students: lineup with statuses, self left out; only called presenters can be rated
  perform tt.eq(app.verify_submit_access(tok[1], code) ->> 'ok', 'true', 'student 1 checks in');
  perform tt.eq(app.verify_submit_access(tok[6], code) ->> 'ok', 'true', 'student 6 checks in');
  perform tt.eq(app.verify_submit_access(tok[3], code) ->> 'ok', 'true', 'presenter 2 checks in');
  r := app.today_presenters(tok[1], code);
  perform tt.eq(jsonb_array_length(r -> 'presenters'), 3, 'student sees the whole lineup');
  perform tt.eq(r ->> 'current_presenter_id', st[2]::text, 'student sees who is presenting');
  perform tt.eq(r -> 'presenters' -> 0 ->> 'status', 'current', 'first is current');
  perform tt.eq(r -> 'presenters' -> 1 ->> 'status', 'upcoming', 'second is upcoming');
  perform tt.eq(jsonb_array_length(app.today_presenters(tok[3], code) -> 'presenters'), 2, 'a presenter does not see themself');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L::jsonb, null)', tok[1], code, st[3], rat), 'PF423',
                        'presenter_not_called');
  perform tt.eq(app.submit_feedback(tok[1], code, st[2], rat, null) ->> 'ok', 'true', 'current presenter can be rated');
  r := app.today_presenters(tok[1], code);
  perform tt.eq(r -> 'presenters' -> 0 ->> 'rated', 'true', 'rated presenters stay in the list, marked rated');

  -- Call next: stale p_after does nothing; then presenter 2
  r := app.class_next(u, cid, st[4]);
  perform tt.eq(r ->> 'stale', 'true', 'stale next is refused quietly');
  perform tt.eq(r #>> '{current,student_id}', st[2]::text, 'still presenter 1');
  r := app.class_next(u, cid, st[2]);
  perform tt.eq(r #>> '{current,student_id}', st[3]::text, 'next calls presenter 2');
  perform tt.eq((select x ->> 'status' from jsonb_array_elements(r -> 'presenters') x where x ->> 'student_id' = st[2]::text),
                'called', 'presenter 1 is called, no longer current');
  perform tt.eq(app.submit_feedback(tok[6], code, st[2], rat, null) ->> 'ok', 'true', 'an earlier presenter can still be rated');

  -- call anyone out of order; undo a wrong call (no ratings yet); undo is blocked once rated
  r := app.class_call(u, cid, st[4]);
  perform tt.eq(r #>> '{current,student_id}', st[4]::text, 'call presenter 3 out of order');
  r := app.class_uncall(u, cid, st[4]);
  perform tt.ok(r -> 'current' = 'null'::jsonb, 'undo of the current presenter leaves nobody current');
  perform tt.ok(exists (select 1 from public.security_events where event = 'class_call_undone'), 'undo is logged');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L::jsonb, null)', tok[1], code, st[4], rat), 'PF423',
                        'presenter_not_called');
  perform tt.expect_err(format('select app.class_uncall(%L, %L, %L)', u, cid, st[2]), 'PF409', 'presenter_has_ratings');
  perform tt.expect_err(format('select app.class_uncall(%L, %L, %L)', u, cid, st[4]), 'PF404', 'call_not_found');
  perform tt.expect_err(format('select app.class_call(%L, %L, %L)', u, cid, st[1]), 'PF422', 'presenter_not_scheduled');
  perform app.class_call(u, cid, st[3]);
  -- another instructor cannot touch this class or its presenters
  perform tt.expect_err(format('select app.class_call(%L, %L, %L)', u2, cid, st[2]), 'PF404', 'code_not_found');
  perform tt.expect_err(format('select app.class_next(%L, %L, %L)', u2, cid, st[3]), 'PF404', 'code_not_found');
  perform tt.expect_err(format('select app.class_uncall(%L, %L, %L)', u2, cid, st[3]), 'PF404', 'code_not_found');
  perform tt.expect_err(format('select app.class_end(%L, %L)', u2, cid), 'PF404', 'code_not_found');
  perform tt.expect_err(format('select app.code_presenters_add(%L, %L, %L)', u2, cid, st[5]), 'PF404', 'code_not_found');
  perform tt.expect_err(format('select app.code_presenters_remove(%L, %L, %L)', u2, cid, st[3]), 'PF404', 'code_not_found');
  perform tt.expect_err(format('select app.code_presenters_reorder(%L, %L, %L)', u2, cid, array[st[2], st[3], st[4]]), 'PF404', 'code_not_found');

  -- presenters under the code: add appends (and can be called), reorder, remove
  r := app.code_presenters_add(u, cid, st[5]);
  perform tt.eq((r -> 'presenters' -> 3 ->> 'student_id'), st[5]::text, 'added presenter goes last');
  perform tt.expect_err(format('select app.code_presenters_add(%L, %L, %L)', u, cid, st[5]), 'PF409', 'already_scheduled');
  perform tt.expect_err(format('select app.code_presenters_add(%L, %L, %L)', u, cid, gen_random_uuid()), 'PF404', 'student_not_found');
  perform tt.expect_err(format('select app.code_presenters_reorder(%L, %L, %L)', u, cid, array[st[2], st[3]]), 'PF422', 'invalid_order');
  perform tt.expect_err(format('select app.code_presenters_reorder(%L, %L, %L)', u, cid, array[st[2], st[2], st[3], st[4]]), 'PF422', 'invalid_order');
  r := app.code_presenters_reorder(u, cid, array[st[2], st[3], st[5], st[4]]);
  perform tt.eq((r -> 'presenters' -> 2 ->> 'student_id'), st[5]::text, 'reordered');
  r := app.class_next(u, cid, st[3]);
  perform tt.eq(r #>> '{current,student_id}', st[5]::text, 'next follows the new order');
  perform tt.expect_err(format('select app.code_presenters_remove(%L, %L, %L)', u, cid, st[2]), 'PF409', 'presenter_has_ratings');
  r := app.code_presenters_remove(u, cid, st[5]);
  perform tt.ok(r -> 'current' = 'null'::jsonb, 'removing the current presenter clears current');
  perform tt.eq(jsonb_array_length(r -> 'presenters'), 3, 'removed');
  perform tt.expect_err(format('select app.code_presenters_remove(%L, %L, %L)', u, cid, st[5]), 'PF404', 'presenter_not_found');

  -- presenters_save during class keeps the calls
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1),
    jsonb_build_object('student_id', st[3], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 2),
    jsonb_build_object('student_id', st[4], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 3)));
  perform tt.eq((select count(*)::int from public.class_calls where access_code_id = cid), 2, 'a lineup save keeps the calls');
  -- a save that drops the current presenter: their call goes and nobody is current (checked at commit)
  perform app.class_call(u, cid, st[3]);
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1),
    jsonb_build_object('student_id', st[4], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 2)));
  set constraints public.presenter_unscheduled immediate;
  set constraints public.presenter_unscheduled deferred;
  r := app.class_state(u, cid);
  perform tt.ok(r -> 'current' = 'null'::jsonb, 'dropped from the lineup: no longer current');
  perform tt.ok(not exists (select 1 from public.class_calls where access_code_id = cid and student_id = st[3]), 'and the call is gone');
  r := app.code_presenters_add(u, cid, st[3]);
  perform tt.eq((select x ->> 'status' from jsonb_array_elements(r -> 'presenters') x where x ->> 'student_id' = st[3]::text),
                'upcoming', 'added back: must be called again');

  -- next to the end: presenter 3, then done
  perform app.class_call(u, cid, st[3]);
  r := app.class_next(u, cid, st[3]);
  perform tt.eq(r #>> '{current,student_id}', st[4]::text, 'last presenter');
  r := app.class_next(u, cid, st[4]);
  perform tt.eq(r ->> 'done', 'true', 'done after the last presenter');

  -- End class: check-in closes, called presenters can still be rated, nothing can be called
  r := app.class_end(u, cid);
  perform tt.eq(r ->> 'running', 'false', 'ended');
  perform tt.eq(r #>> '{checkin,open}', 'false', 'check-in closed');
  perform tt.expect_err(format('select app.class_call(%L, %L, %L)', u, cid, st[2]), 'PF409', 'class_ended');
  perform tt.eq(app.submit_feedback(tok[1], code, st[4], rat, null) ->> 'ok', 'true', 'after End class a called presenter can be rated');
  perform tt.eq(app.verify_submit_access(tok[5], code) ->> 'code', 'checkin_closed', 'after End class no new check-in');
  r := app.class_start(u, cid);
  perform tt.ok(r ->> 'running' = 'true' and r -> 'current' = 'null'::jsonb, 'resume: running, nobody called automatically');
  -- the code expires at midnight
  update public.access_codes set expires_at = now() - interval '1 second' where id = cid;
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L::jsonb, null)', tok[6], code, st[3], rat), 'PF410', 'code_expired');

  -- a code for a day with no lineup; adding a presenter publishes it; making a code publishes drafts
  perform app.codes_generate(u, sec, pers, today);
  select id into cid2 from public.access_codes where section_id = sec and speech_type_id = pers and valid_on = today;
  perform tt.eq(jsonb_array_length(app.class_state(u, cid2) -> 'presenters'), 0, 'no lineup yet');
  r := app.code_presenters_add(u, cid2, st[6]);
  perform tt.ok((select published_at is not null from public.presenter_schedule where speech_type_id = pers and student_id = st[6]),
                'added presenter is published');
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[1], 'speech_type_id', pers, 'scheduled_date', today + 2, 'presentation_order', 1)));
  r := app.codes_generate(u, sec, pers, today + 2);
  perform tt.eq((r ->> 'presenters')::int, 1, 'codes_generate reports the presenters');
  perform tt.ok(r ->> 'code_id' is not null, 'codes_generate returns the id');
  perform tt.ok((select published_at is not null from public.presenter_schedule where speech_type_id = pers and student_id = st[1]),
                'making a code publishes that day''s lineup');
  perform tt.expect_err(format('select app.class_start(%L, %L)', u, r ->> 'code_id'), 'PF422', 'code_not_today');
end $$;

-- Second class: deactivated students, presenters_delete, publishing with a live code, you_are_presenting.
do $$
declare
  u uuid := tt.instructor('lc2'); sec uuid := tt.section(u, 'Lc B'); st uuid[] := tt.students(u, sec, 5);
  info uuid := tt.stype('Informative'); today date := app.course_today();
  tok text[]; i int; r jsonb; code text; cid uuid; pid uuid;
  rat jsonb := '{"preparation":5,"nonverbals":4,"clarity":3,"interest":4,"dynamism":5}';
begin
  for i in 1..5 loop tok[i] := tt.session(st[i]); end loop;
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1),
    jsonb_build_object('student_id', st[3], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 2),
    jsonb_build_object('student_id', st[4], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 3)));
  perform app.schedule_publish(u, sec);
  select a.code, a.id into code, cid from public.access_codes a where a.section_id = sec;

  -- the first presenter left the course: Start class calls the second
  update public.students_roster set is_active = false where id = st[2];
  r := app.class_start(u, cid);
  perform tt.eq(r #>> '{current,student_id}', st[3]::text, 'start skips a deactivated presenter');
  perform tt.expect_err(format('select app.class_call(%L, %L, %L)', u, cid, st[2]), 'PF422', 'student_inactive');
  perform app.verify_submit_access(tok[3], code);
  perform tt.eq(app.today_presenters(tok[3], code) ->> 'you_are_presenting', 'true', 'the current presenter is told');

  -- the current presenter is deactivated: hidden as current everywhere, cannot be rated, Next moves on
  update public.students_roster set is_active = false where id = st[3];
  perform app.verify_submit_access(tok[1], code);
  r := app.today_presenters(tok[1], code);
  perform tt.ok(r -> 'current_presenter_id' = 'null'::jsonb, 'students: no current presenter');
  perform tt.ok(not (r -> 'presenters') @> jsonb_build_array(jsonb_build_object('presenter_id', st[3])), 'students: deactivated presenter not listed');
  perform tt.expect_err(format('select app.submit_feedback(%L, %L, %L, %L::jsonb, null)', tok[1], code, st[3], rat), 'PF422', 'presenter_not_scheduled');
  r := app.class_state(u, cid);
  perform tt.ok(r -> 'current' = 'null'::jsonb, 'instructor: no current presenter');
  perform tt.ok((select x ->> 'current_presenter' from jsonb_array_elements(app.codes_list(u, sec) -> 'codes') x
                  where x ->> 'id' = cid::text) is null, 'codes_list: deactivated current presenter not shown');
  r := app.class_next(u, cid, null);
  perform tt.ok(r ->> 'stale' is null and r #>> '{current,student_id}' = st[4]::text, 'Next moves on to the next active presenter');

  -- presenters_delete removes the current presenter: the call goes at commit
  select id into pid from public.presenter_schedule where section_id = sec and student_id = st[4];
  perform app.presenters_delete(u, sec, array[pid]);
  set constraints public.presenter_unscheduled immediate;
  set constraints public.presenter_unscheduled deferred;
  perform tt.ok(app.class_state(u, cid) -> 'current' = 'null'::jsonb, 'presenters_delete: no longer current');
  perform tt.ok(not exists (select 1 from public.class_calls where access_code_id = cid and student_id = st[4]), 'presenters_delete: call gone');

  -- a lineup saved for a day with a live code is published at once; without a live code it stays a draft
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[5], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1)));
  perform tt.ok((select published_at is not null from public.presenter_schedule where section_id = sec and student_id = st[5] and scheduled_date = today),
                'saved into a live code''s day: published');
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[5], 'speech_type_id', info, 'scheduled_date', today + 3, 'presentation_order', 1)));
  perform tt.ok((select published_at is null from public.presenter_schedule where section_id = sec and student_id = st[5] and scheduled_date = today + 3),
                'a day without a code stays a draft');

  -- an earlier day's code: its lineup and calls are history
  update public.access_codes set valid_on = today - 1 where id = cid;
  perform tt.expect_err(format('select app.code_presenters_add(%L, %L, %L)', u, cid, st[1]), 'PF422', 'code_past');
  perform tt.expect_err(format('select app.code_presenters_remove(%L, %L, %L)', u, cid, st[5]), 'PF422', 'code_past');
  perform tt.expect_err(format('select app.class_uncall(%L, %L, %L)', u, cid, st[5]), 'PF422', 'code_past');
  perform tt.expect_err(format('select app.code_presenters_reorder(%L, %L, %L::uuid[])', u, cid, array[st[5]]), 'PF422', 'code_past');
  update public.access_codes set valid_on = today where id = cid;

  -- reorder takes the published lineup only; a draft row for the same day keeps its place
  insert into public.presenter_schedule (section_id, student_id, speech_type_id, scheduled_date, presentation_order, published_at)
  values (sec, st[1], info, today, 99, null);
  update public.presenter_schedule set published_at = null where section_id = sec and student_id = st[1] and scheduled_date = today;
  perform app.code_presenters_add(u, cid, st[4]);
  r := app.class_state(u, cid);
  perform app.code_presenters_reorder(u, cid, (select array_agg((x ->> 'student_id')::uuid order by (x ->> 'order')::int desc)
                                                 from jsonb_array_elements(r -> 'presenters') x));
  perform tt.ok(true, 'reorder: published lineup accepted with a draft row present');
  perform tt.expect_err(format('select app.code_presenters_reorder(%L, %L, %L::uuid[])', u, cid,
    (select array_agg((x ->> 'student_id')::uuid) from jsonb_array_elements(r -> 'presenters') x) || st[1]), 'PF422', 'invalid_order');
end $$;
rollback;
