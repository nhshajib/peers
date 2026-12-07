-- Instructor, super-admin and auth-hook RPCs: ownership (BOLA), RLS reads, whitelist, legal, vault, backup codes.
begin;
do $$
declare
  boss uuid := tt.instructor('boss', true); u uuid := tt.instructor('ia'); u2 uuid := tt.instructor('ib');
  sec uuid; sec2 uuid; info uuid := tt.stype('Informative'); mk uuid := tt.stype('Make-up Speech'); today date := app.course_today();
  s1 uuid; s2 uuid; r jsonb; v_id uuid; n int; v_code text; cid uuid; w uuid; st2 uuid; own_type uuid;
  hexa text := encode(extensions.digest('a', 'sha256'), 'hex'); hexb text := encode(extensions.digest('b', 'sha256'), 'hex');
  new_email text := tt.email('newcomer'); codes jsonb; uid uuid; tok text;
begin
  ------------------------------------------------------------------ identity
  perform tt.eq((app.whoami(boss) ->> 'is_super_admin')::boolean, true, 'whoami: super admin');
  perform tt.eq((app.whoami(u) ->> 'is_super_admin')::boolean, false, 'whoami: plain instructor');
  perform tt.expect_err(format('select app.whoami(%L)', gen_random_uuid()), 'PF403', 'forbidden');
  perform tt.expect_err('select app.whoami(null)', 'PF403', 'forbidden');
  r := app.get_profile(u);
  perform tt.eq(r ->> 'display_name', 'ia', 'on_auth_user_created creates the profile from the email prefix');
  perform tt.eq((app.update_profile(u, 'Prof A', 'America/Chicago', array['groq', 'gemini'], '{"gemini":"m"}') ->> 'display_name'), 'Prof A', 'update_profile');
  perform tt.expect_err(format('select app.update_profile(%L, null, %L)', u, 'Nowhere/Land'), 'PF422', 'invalid_time_zone');
  perform tt.expect_err(format('select app.update_profile(%L, null, null, %L)', u, array['evil']), 'PF422', 'invalid_provider');

  ------------------------------------------------------------------ semesters and speech types
  perform tt.eq((select name from public.semesters where is_current), 'Spring 2027', 'seed: current semester is Spring 2027');
  perform tt.eq((select count(*)::int from public.speech_types where owner_id is null and name in ('Introductory', 'Informative', 'Persuasive', 'Special Occasion', 'Make-up Speech')), 5, 'seed: five global speech types');
  perform tt.eq((select count(*)::int from public.speech_types where is_makeup and owner_id is null), 1, 'seed: exactly one make-up type');
  v_id := (app.semester_create(u, 'Fall 2027', date '2027-08-25', date '2027-12-10') ->> 'id')::uuid;
  perform tt.expect_err(format('select app.semester_create(%L, %L, %L, %L)', u, 'Fall 2027', date '2027-08-25', date '2027-12-10'), 'PF409', 'semester_exists');
  perform tt.expect_err(format('select app.semester_create(%L, %L, %L, %L)', u, 'Bad', date '2027-08-25', date '2027-01-01'), 'PF422', 'invalid_semester');
  perform tt.expect_err(format('select app.semester_update(%L, %L, %L)', u, v_id, 'Hijack'), 'PF403', 'forbidden');
  perform tt.expect_err(format('select app.semester_set_current(%L, %L)', u, v_id), 'PF403', 'forbidden');
  perform app.semester_update(boss, v_id, 'Fall 2027 (renamed)');
  perform app.semester_set_current(boss, v_id);
  perform tt.eq((select count(*)::int from public.semesters where is_current), 1, 'one current semester');
  perform app.semester_set_current(boss, (select id from public.semesters where name = 'Spring 2027'));

  own_type := (app.speech_type_create(u, 'Demonstration', false, 9) ->> 'id')::uuid;
  perform tt.expect_err(format('select app.speech_type_create(%L, %L)', u, 'Demonstration'), 'PF409', 'speech_type_exists');
  perform tt.expect_err(format('select app.speech_type_create(%L, %L, false, 0, true)', u, 'Global Try'), 'PF403', 'forbidden');
  perform app.speech_type_create(boss, 'Global Extra', false, 10, true);
  perform tt.eq((select owner_id from public.speech_types where name = 'Global Extra'), null, 'super admin can create a global type');
  perform app.speech_type_update(u, own_type, 'Demonstration Speech', 8, true);
  perform tt.expect_err(format('select app.speech_type_update(%L, %L, %L)', u2, own_type, 'Stolen'), 'PF404', 'speech_type_not_found');
  perform tt.expect_err(format('select app.speech_type_update(%L, %L, %L)', u, info, 'Renamed'), 'PF404', 'speech_type_not_found');
  perform app.speech_type_reorder(u, array[own_type]);
  perform tt.eq((select count(*)::int from jsonb_array_elements(app.batch_init(u2) -> 'speech_types') x where x ->> 'name' = 'Demonstration Speech'), 0, 'another instructor does not see a private type');
  perform tt.eq((select count(*)::int from jsonb_array_elements(app.batch_init(u) -> 'speech_types') x where x ->> 'name' = 'Demonstration Speech'), 1, 'the owner sees it');

  ------------------------------------------------------------------ sections, roster
  sec := tt.section(u, 'IA One'); sec2 := tt.section(u2, 'IB One');
  perform tt.expect_err(format('select app.section_create(%L, %L)', u, 'IA One'), 'PF409', 'section_exists');
  perform tt.eq((select count(*)::int from public.section_feedback_config where section_id = sec), 1, 'a new section gets default feedback criteria');
  perform app.section_update(u, sec, 'IA One', '{"show_last_name": false}', true, true, false);
  perform tt.eq((select require_claim_code from public.sections where id = sec), true, 'section_update flags');
  perform tt.expect_err(format('select app.section_update(%L, %L, %L)', u2, sec, 'x'), 'PF403', 'forbidden');
  perform tt.expect_err(format('select app.section_update(%L, %L, null, %L)', u, sec, '[1]'), 'PF422', 'invalid_student_view_fields');
  s1 := (app.student_add(u, sec, 'Ann', 'Lee', extensions.digest('u1', 'sha256'), '\xdeadbeef', 1) ->> 'id')::uuid;
  perform tt.expect_err(format('select app.student_add(%L, %L, %L, %L)', u, sec, 'ann', 'LEE'), 'PF409', 'student_exists');
  perform tt.expect_err(format('select app.student_add(%L, %L, %L, %L, %L)', u, sec, 'Bo', 'Li', '\x01'::bytea), 'PF422', 'invalid_university_id');
  perform tt.expect_err(format('select app.student_add(%L, %L, %L, %L, %L, %L)', u, sec, 'Cy', 'Li', extensions.digest('u1', 'sha256'), '\x01'::bytea), 'PF409', 'student_exists');
  r := app.import_students(u, sec, jsonb_build_array(
    jsonb_build_object('first_name', 'Dee', 'last_name', 'Ray', 'univ_id_hmac', hexa, 'univ_id_ct', 'cafebabe', 'key_version', 1),
    jsonb_build_object('first_name', 'Eve', 'last_name', 'Fox'),
    jsonb_build_object('first_name', 'Dee', 'last_name', 'Ray'),
    jsonb_build_object('first_name', 'Gus', 'last_name', 'Hall', 'univ_id_hmac', hexa, 'univ_id_ct', 'aa'),
    jsonb_build_object('first_name', 'Hal', 'last_name', 'Ito', 'univ_id_hmac', 'zz', 'univ_id_ct', 'aa'),
    jsonb_build_object('first_name', '', 'last_name', 'Blank')));
  perform tt.eq((r ->> 'inserted')::int, 2, 'bulk import inserts the valid rows');
  perform tt.eq(jsonb_array_length(r -> 'duplicates'), 2, 'bulk import skips duplicate names and university ids');
  perform tt.eq(jsonb_array_length(r -> 'errors'), 2, 'bulk import reports invalid rows');
  perform tt.eq((select count(*)::int from public.roster_private where section_id = sec), 2, 'encrypted university ids stored as bytes (hmac + ciphertext)');
  perform tt.expect_err(format('select app.import_students(%L, %L, %L)', u, sec, (select jsonb_agg(jsonb_build_object('first_name', 'A' || i, 'last_name', 'B')) from generate_series(1, 501) i)), 'PF422', 'too_many_rows');
  perform tt.expect_err(format('select app.import_students(%L, %L, %L)', u2, sec, '[]'::jsonb), 'PF403', 'forbidden');
  perform tt.eq(jsonb_array_length(app.students_list(u, sec) -> 'students'), 3, 'students_list');
  perform tt.ok(app.students_list(u, sec)::text !~* 'univ_id|pin_hash|ciphertext|hmac', 'students_list exposes no secrets');
  perform app.student_update(u, s1, 'Anne', null);
  perform tt.eq((select display_name from public.students_roster where id = s1), 'Anne Lee', 'student_update');
  perform tt.expect_err(format('select app.student_update(%L, %L, %L, %L)', u2, s1, 'X', 'Y'), 'PF404', 'student_not_found');
  perform app.student_set_university_id(u, s1, extensions.digest('u9', 'sha256'), '\x0102', 2);
  perform tt.eq((app.student_issue_claim_code(u, s1) ->> 'claim_code') is not null, true, 'student_issue_claim_code');
  perform tt.expect_err(format('select app.student_issue_claim_code(%L, %L)', u2, s1), 'PF404', 'student_not_found');
  perform tt.claim_fast(s1);
  perform tt.expect_err(format('select app.student_issue_claim_code(%L, %L)', u, s1), 'PF409', 'already_claimed');
  tok := tt.session(s1);
  perform app.student_toggle_active(u, s1, false);
  perform tt.expect_err(format('select app.session_check(%L)', tok), 'PF401', 'session_invalid');
  perform tt.eq(jsonb_array_length(app.get_roster_names(sec) -> 'students'), 2, 'inactive students are hidden from sign-in');
  perform app.student_toggle_active(u, s1, true);
  perform app.student_delete(u, (select id from public.students_roster where section_id = sec and first_name = 'Eve'));
  perform tt.eq(jsonb_array_length(app.students_list(u, sec) -> 'students'), 2, 'student_delete');

  ------------------------------------------------------------------ schedule and codes
  s2 := (select id from public.students_roster where section_id = sec and first_name = 'Dee');
  perform app.presenters_save(u, sec, jsonb_build_array(jsonb_build_object('student_id', s2, 'speech_type_id', info, 'scheduled_date', today + 1, 'presentation_order', 1)));
  perform tt.eq(jsonb_array_length(app.presenters_list(u, sec) -> 'rows'), 1, 'presenters_list');
  perform tt.eq(jsonb_array_length(app.presenters_list(u, sec, today + 5) -> 'rows'), 0, 'presenters_list date filter');
  perform app.schedule_publish(u, sec, info);
  perform tt.eq(jsonb_array_length(app.codes_list(u, sec) -> 'codes'), 1, 'codes_list shows the published date code');
  select a.id, a.code into cid, v_code from public.access_codes a where a.section_id = sec;
  perform tt.expect_err(format('select app.codes_generate(%L, %L, %L, %L)', u, sec, info, today + 1), 'PF409', 'code_exists');
  perform app.codes_generate(u, sec, info, today + 3);
  perform tt.expect_err(format('select app.codes_generate(%L, %L, %L, %L)', u, sec, info, today - 3), 'PF422', 'invalid_date');
  perform app.codes_regenerate(u, cid);
  perform tt.ok((select a.code from public.access_codes a where a.id = cid) <> v_code, 'codes_regenerate rotates the code');
  perform app.codes_deactivate(u, cid);
  perform tt.eq((select active from public.access_codes where id = cid), false, 'codes_deactivate');
  perform tt.expect_err(format('select app.codes_regenerate(%L, %L)', u2, cid), 'PF404', 'code_not_found');
  perform tt.expect_err(format('select app.codes_list(%L, %L)', u2, sec), 'PF403', 'forbidden');
  perform app.presenters_delete(u, sec, array(select id from public.presenter_schedule where section_id = sec));
  perform tt.eq(jsonb_array_length(app.presenters_list(u, sec) -> 'rows'), 0, 'presenters_delete');

  ------------------------------------------------------------------ booking admin reads
  perform tt.cfg(u, sec, info);
  perform tt.eq(jsonb_array_length(app.booking_config_get(u, sec) -> 'configs'), 1, 'booking_config_get');
  perform tt.expect_err(format('select app.booking_config_set(%L, %L, %L, %L)', u, sec, info, '{"max_slots_per_student": 0}'::jsonb), 'PF422', 'invalid_config');
  perform tt.expect_err(format('select app.booking_config_set(%L, %L, %L, %L)', u, sec, info, jsonb_build_object('enabled', true, 'opens_at', null, 'closes_at', null)), 'PF422', 'invalid_config');
  perform tt.expect_err(format('select app.booking_config_set(%L, %L, %L, %L)', u, sec, info, jsonb_build_object('makeup_limits', '{}'::jsonb)), 'PF422', 'makeup_limits_only_for_makeup');
  perform tt.expect_err(format('select app.booking_config_set(%L, %L, %L, %L)', u2, sec, info, '{}'::jsonb), 'PF403', 'forbidden');
  perform tt.expect_err(format('select app.booking_config_set(%L, %L, %L, %L)', u, sec, mk, jsonb_build_object('makeup_limits', jsonb_build_object(mk::text, 1))), 'PF422', 'invalid_makeup_limit');
  perform tt.slots(u, sec, info, 2, 1);
  perform tt.eq((app.bookings_list(u, sec) -> 'bookings') = '[]'::jsonb, true, 'bookings_list starts empty');
  perform app.admin_book_student(u, s2, tt.slot(sec, info, 1, 1));
  perform tt.eq(jsonb_array_length(app.bookings_list(u, sec, info) -> 'bookings'), 1, 'bookings_list');
  perform tt.eq((app.slots_delete_empty(u, sec, info) ->> 'deleted')::int, 1, 'slots_delete_empty removes the unused slot only');
  w := (select id from public.slot_bookings limit 1);
  perform tt.expect_err(format('select app.admin_cancel_booking(%L, %L)', u2, w), 'PF404', 'booking_not_found');
  perform tt.expect_err(format('select app.bookings_list(%L, %L)', u2, sec), 'PF403', 'forbidden');
  perform tt.eq(jsonb_array_length(app.waitlist_list(u, sec) -> 'waitlist'), 0, 'waitlist_list');
  perform tt.ok(jsonb_typeof(app.slots_list(u, sec, (select id from public.speech_types limit 1)) -> 'slots') = 'array', 'slots_list returns the slot array');
  perform tt.expect_err(format('select app.slots_list(%L, %L, %L)', u2, sec, (select id from public.speech_types limit 1)), 'PF403', 'forbidden');
  perform tt.expect_err(format('select app.waitlist_remove(%L, %L)', u, gen_random_uuid()), 'PF404', 'waitlist_entry_not_found');

  ------------------------------------------------------------------ stats, batch_init, account
  r := app.stats(u, sec);
  perform tt.eq((r ->> 'students')::int, 2, 'stats counts students');
  perform tt.eq((r ->> 'active_bookings')::int, 1, 'stats counts bookings');
  perform tt.expect_err(format('select app.stats(%L, %L)', u2, sec), 'PF403', 'forbidden');
  r := app.batch_init(u);
  perform tt.ok(r ? 'sections' and r ? 'semesters' and r ? 'speech_types' and r ? 'profile' and r ? 'pending' and r ? 'server_now', 'batch_init returns everything the dashboard needs');
  perform tt.eq(jsonb_array_length(r -> 'sections'), 1, 'batch_init lists only the caller''s sections');

  ------------------------------------------------------------------ AI helpers and backup codes
  perform app.ai_key_put(u, 'gemini', '\xabcdef', '1234', 1);
  perform tt.eq(app.ai_keys_get(u) #>> '{keys,0,ciphertext_hex}', 'abcdef', 'ai_keys_get returns the ciphertext hex for the edge');
  perform tt.ok(app.get_profile(u)::text !~ 'abcdef', 'the profile never carries key material');
  perform tt.expect_err(format('select app.ai_key_put(%L, %L, %L, %L)', u, 'other', '\x01'::bytea, 'x'), 'PF422', 'invalid_provider');
  perform tt.eq(app.ai_context(u, sec) ->> 'count', '0', 'ai_context is anonymised aggregate data');
  perform app.ai_run_record(u, sec, 'gemini', 'm', '{}', '{"tips":[]}');
  perform tt.expect_err(format('select app.ai_run_record(%L, %L, null, null, null, null)', u2, sec), 'PF403', 'forbidden');
  perform app.ai_key_delete(u, 'gemini');
  perform tt.eq((select count(*)::int from public.instructor_ai_keys where user_id = u), 0, 'ai_key_delete');

  codes := app.backup_codes_generate(u);
  perform tt.eq(jsonb_array_length(codes -> 'codes'), 10, 'ten backup codes');
  perform tt.eq(app.backup_code_verify(tt.email('ia'), (codes -> 'codes') ->> 0, '10.3.3.3') ->> 'ok', 'true', 'a backup code verifies');
  perform tt.eq(app.backup_code_verify(tt.email('ia'), (codes -> 'codes') ->> 0, '10.3.3.3') ->> 'ok', 'true', 'verifying alone does not burn the code');
  perform tt.eq(app.backup_code_consume(u, (app.backup_code_verify(tt.email('ia'), (codes -> 'codes') ->> 0, '10.3.3.3') ->> 'code_id')::uuid, '10.3.3.3') ->> 'ok', 'true', 'consume burns it');
  perform tt.eq(app.backup_code_verify(tt.email('ia'), (codes -> 'codes') ->> 0, '10.3.3.3') ->> 'code', 'invalid_code', 'a used code is refused');
  for n in 1..5 loop perform app.backup_code_verify(tt.email('ia'), 'WRONG' || n, '10.3.3.3'); end loop;
  perform tt.eq(app.backup_code_verify(tt.email('ia'), (codes -> 'codes') ->> 1, '10.3.3.3') ->> 'code', 'rate_limited', 'backup code attempts are rate limited');

  ------------------------------------------------------------------ instructor login throttling (reserve before the password check)
  perform tt.eq(app.instructor_login_reserve(tt.email('ia'), '10.4.4.4') ->> 'allowed', 'true', 'login reserve allows a clean caller');
  for n in 1..5 loop perform app.instructor_login_reserve(tt.email('ia'), '10.4.4.4'); end loop;
  perform tt.eq(app.instructor_login_reserve(tt.email('ia'), '10.4.4.4') ->> 'code', 'locked', '5 attempts without a success lock the email');
  perform app.instructor_login_finish(tt.email('ib'), '10.4.4.5', 'success');
  perform tt.eq(app.instructor_login_reserve(tt.email('ib'), '10.4.4.5') ->> 'allowed', 'true', 'a success clears the email counter');
  for n in 1..31 loop perform app.instructor_login_reserve(tt.email('x' || n), '10.4.4.6'); end loop;
  perform tt.eq(app.instructor_login_reserve(tt.email('fresh'), '10.4.4.6') ->> 'code', 'ip_blocked', '30+ failures block the IP');
  perform tt.ok((select blocked_until > now() + interval '6 days' from public.rate_limits where scope = 'instr_login_ip' and key = '10.4.4.6'), 'the IP block lasts 7 days');
  -- password verification hook (optional): 5 misses reject, a valid password clears
  uid := (select id from auth.users where email = tt.email('ib'));
  for n in 1..6 loop perform app.hook_password_verification(jsonb_build_object('user_id', uid, 'valid', false)); end loop;
  perform tt.eq(app.hook_password_verification(jsonb_build_object('user_id', uid, 'valid', true)) ->> 'decision', 'reject', 'password hook rejects after repeated misses');
  perform app.rl_clear('instr_login_user', uid::text);
  perform tt.eq(app.hook_password_verification(jsonb_build_object('user_id', uid, 'valid', true)) ->> 'decision', 'continue', 'password hook continues for a valid password');

  ------------------------------------------------------------------ whitelist hook, invites, revoke
  r := app.hook_instructor_whitelist(jsonb_build_object('user', jsonb_build_object('email', new_email)));
  perform tt.eq((r #>> '{error,http_code}')::int, 403, 'sign-up is refused for an email that is not invited');
  perform tt.expect_err(format('select app.sa_invite_add(%L, %L)', u, new_email), 'PF403', 'forbidden');
  perform tt.expect_err(format('select app.sa_invite_add(%L, %L)', boss, 'not-an-email'), 'PF422', 'invalid_email');
  perform app.sa_invite_add(boss, upper(new_email), false);
  perform tt.eq(app.hook_instructor_whitelist(jsonb_build_object('user', jsonb_build_object('email', upper(new_email)))), '{}'::jsonb, 'an invited email passes the hook (case-insensitive)');
  insert into auth.users (email, email_confirmed_at, raw_user_meta_data) values (new_email, now(), '{"display_name":"Newcomer"}') returning id into uid;
  perform tt.eq((select accepted_user_id from public.allowed_instructors where email = new_email), uid, 'the auth.users trigger links the invite to the user');
  perform tt.eq((select display_name from public.instructor_profiles where user_id = uid), 'Newcomer', 'profile created from metadata');
  perform tt.eq((app.whoami(uid) ->> 'is_super_admin')::boolean, false, 'the new instructor is active');
  perform tt.eq(jsonb_array_length(app.sa_instructors_list(boss) -> 'instructors') >= 4, true, 'sa_instructors_list');
  perform tt.expect_err(format('select app.sa_instructors_list(%L)', u), 'PF403', 'forbidden');
  perform app.sa_invite_revoke(boss, new_email);
  perform tt.expect_err(format('select app.whoami(%L)', uid), 'PF403', 'forbidden');
  perform tt.expect_err(format('select app.stats(%L, %L)', uid, sec), 'PF403', 'forbidden');
  perform tt.ok(app.hook_instructor_whitelist(jsonb_build_object('user', jsonb_build_object('email', new_email))) ? 'error', 'a revoked email cannot re-register');
  perform tt.expect_err(format('select app.sa_invite_revoke(%L, %L)', boss, tt.email('boss')), 'PF409', 'last_super_admin');
  perform tt.expect_err(format('select app.delete_instructor_account(%L)', boss), 'PF409', 'last_super_admin');

  ------------------------------------------------------------------ legal and vault
  perform tt.eq(app.get_legal_current('privacy') ->> 'version', '0', 'no legal text before the super admin publishes');
  perform tt.expect_err(format('select app.legal_publish(%L, %L, %L)', u, 'privacy', 'text'), 'PF403', 'forbidden');
  perform app.legal_publish(boss, 'privacy', 'v1 text');
  r := app.legal_publish(boss, 'privacy', 'v2 text');
  perform tt.eq(r ->> 'version', '2', 'legal versions increment');
  perform tt.eq(app.get_legal_current('privacy') ->> 'body_md', 'v2 text', 'current legal text is the latest version');
  perform tt.eq(app.legal_get_current(u, 'privacy') ->> 'version', '2', 'instructors read the current text');
  perform tt.eq(jsonb_array_length(app.legal_history(boss, 'privacy') -> 'versions'), 2, 'legal history');
  perform tt.expect_err(format('select app.legal_history(%L, %L)', u, 'privacy'), 'PF403', 'forbidden');
  perform tt.expect_err(format('select app.legal_publish(%L, %L, %L)', boss, 'imprint', 'x'), 'PF422', 'invalid_doc_type');
  perform app.vault_put(boss, 'recovery-1', '\x0a0b', '\x0c0d', 1);
  perform tt.expect_err(format('select app.vault_put(%L, %L, %L, %L)', u, 'x', '\x01'::bytea, '\x02'::bytea), 'PF403', 'forbidden');
  perform tt.ok(app.vault_list(boss)::text !~ '0a0b', 'vault_list returns labels only');
  perform tt.eq(app.vault_reveal(boss, 'recovery-1') ->> 'ciphertext_hex', '0a0b', 'vault_reveal returns the ciphertext');
  perform tt.eq((select count(*)::int from public.security_events where event = 'vault_reveal'), 1, 'every reveal is audited');
  perform tt.expect_err(format('select app.vault_reveal(%L, %L)', u, 'recovery-1'), 'PF403', 'forbidden');
  perform app.vault_delete(boss, 'recovery-1');

  ------------------------------------------------------------------ RLS reads as the API roles
  perform set_config('request.jwt.claim.sub', u::text, true);
  set local role authenticated;
  perform tt.eq((select count(*)::int from public.sections), 1, 'RLS: an instructor sees only their own sections');
  perform tt.eq((select count(*)::int from public.students_roster), 2, 'RLS: roster limited to owned sections');
  perform tt.eq((select count(*)::int from public.allowed_instructors), 1, 'RLS: allowed_instructors shows only the own row');
  perform tt.expect_err('select * from public.student_credentials', '42501');
  perform tt.expect_err('select * from public.roster_private', '42501');
  perform tt.expect_err('select * from public.student_sessions', '42501');
  perform tt.expect_err('select * from public.rate_limits', '42501');
  perform tt.expect_err('select * from public.admin_vault_credentials', '42501');
  perform tt.expect_err('select * from public.instructor_ai_keys', '42501');
  perform tt.expect_err('select * from public.swap_notifications', '42501');
  perform tt.expect_err('update public.sections set name = ''x''', '42501');
  perform tt.expect_err('delete from public.students_roster', '42501');
  perform tt.expect_err('select app.whoami(null)', '42501');
  perform tt.eq((select count(*)::int from public.site_legal_versions), 0, 'RLS: legal history is hidden from non-super instructors');
  reset role;
  perform set_config('request.jwt.claim.sub', boss::text, true);
  set local role authenticated;
  perform tt.ok((select count(*)::int from public.allowed_instructors) >= 4, 'RLS: super admin reads the whitelist');
  perform tt.eq((select count(*)::int from public.site_legal_versions), 2, 'RLS: super admin reads legal history');
  reset role;
  perform set_config('request.jwt.claim.sub', uid::text, true);   -- revoked instructor
  set local role authenticated;
  perform tt.eq((select count(*)::int from public.sections), 0, 'RLS: a revoked instructor sees nothing');
  reset role;
  set local role anon;
  perform tt.expect_err('select * from public.sections', '42501');
  perform tt.expect_err('select * from public.students_roster', '42501');
  perform tt.eq((select count(*)::int from public.site_legal_current), 1, 'RLS: anon can read the public legal pointer');
  perform tt.expect_err('select app.get_legal_current(''privacy'')', '42501');
  reset role;

  ------------------------------------------------------------------ account deletion
  perform tt.cfg(u2, sec2, info);
  r := app.delete_instructor_account(u2);
  perform tt.eq((select count(*)::int from public.sections where instructor_id = u2), 0, 'delete_instructor_account removes the sections');
  perform tt.ok((select revoked_at is not null from public.allowed_instructors where email = tt.email('ib')), 'delete_instructor_account revokes the whitelist row');
  perform tt.ok(app.hook_instructor_whitelist(jsonb_build_object('user', jsonb_build_object('email', tt.email('ib')))) ? 'error', 'a deleted instructor cannot sign up again');
  perform tt.expect_err(format('select app.delete_section(%L, %L)', u, gen_random_uuid()), 'PF403', 'forbidden');
  perform app.delete_section(u, sec);
  perform tt.eq((select count(*)::int from public.sections where id = sec), 0, 'delete_section');
  perform tt.eq((select count(*)::int from public.security_events where event = 'section_deleted' and actor_id = u), 1, 'section deletion is audited');
end $$;
rollback;
