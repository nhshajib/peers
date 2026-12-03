-- Section 8.3: PIN lockout. No wrapping transaction: COMMIT after each step proves the failure counter persists
-- (failed paths RETURN jsonb; a RAISE would have rolled the counter back).
do $$
declare
  u uuid := tt.instructor('pinlab'); sec uuid := tt.section(u, 'Pin Sec');
  sid uuid := tt.student(u, sec, 'Pat', 'Pin'); sid2 uuid := tt.student(u, sec, 'Quinn', 'Pin');
  good text; bad text; r jsonb; tok text; ip inet := '10.0.0.1'; k public.student_credentials; v_sessions int; i int;
  claim jsonb; v_code text;
begin
  good := tt.proof(sid, '4827'); bad := tt.proof(sid, '0001');
  -- claim, then log in (real bcrypt path)
  claim := app.student_claim(sid, good, null, ip, 'ua');
  perform tt.eq(claim ->> 'ok', 'true', 'first claim succeeds and returns a session');
  perform tt.ok(length(claim ->> 'token') = 64, 'session token is 256 bits of hex');
  r := app.student_claim(sid, good, null, ip, 'ua');
  perform tt.eq(r ->> 'code', 'already_claimed', 'a claimed account cannot be claimed again');
  perform tt.expect_err(format('select app.student_claim(%L, %L, null, %L, %L)', sid2, 'short', ip, 'ua'), 'PF422', 'invalid_proof');
  r := app.student_login(sid, good, ip, 'ua');
  perform tt.eq(r ->> 'ok', 'true', 'correct PIN logs in');
  tok := r ->> 'token';
  commit;

  -- 4 wrong guesses: invalid_credentials with attempts_left 4..1, and the counter is committed each time
  for i in 1..4 loop
    r := app.student_login(sid, bad, ip, 'ua');
    perform tt.eq(r ->> 'code', 'invalid_credentials', format('wrong PIN %s answers invalid_credentials', i));
    perform tt.eq((r ->> 'attempts_left')::int, 5 - i, format('wrong PIN %s leaves %s attempts', i, 5 - i));
    commit;
    perform tt.eq((select failed_count::int from public.student_credentials where student_id = sid), i, format('counter %s committed', i));
  end loop;

  -- 5th wrong guess: 24h lock
  r := app.student_login(sid, bad, ip, 'ua');
  perform tt.eq(r ->> 'code', 'locked', 'fifth miss locks the account');
  commit;
  select * into k from public.student_credentials where student_id = sid;
  perform tt.eq(k.failed_count::int, 5, 'failed_count = 5 after the lockout');
  perform tt.ok(k.locked_until between now() + interval '23 hours 59 minutes' and now() + interval '24 hours 1 minute', 'locked_until is 24h ahead');
  perform tt.eq((select count(*)::int from public.security_events where event = 'pin_lockout' and actor_id = sid), 1, 'pin_lockout event written');

  -- correct PIN while locked fails and issues no session; further attempts do not move locked_until
  select count(*) into v_sessions from public.student_sessions where student_id = sid;
  r := app.student_login(sid, good, ip, 'ua');
  perform tt.eq(r ->> 'code', 'locked', 'correct PIN while locked is refused');
  perform tt.ok(r ->> 'token' is null, 'no token issued while locked');
  r := app.student_login(sid, bad, ip, 'ua');
  commit;
  perform tt.eq((select count(*)::int from public.student_sessions where student_id = sid), v_sessions, 'no session row created while locked');
  perform tt.eq((select locked_until from public.student_credentials where student_id = sid), k.locked_until, 'attempts while locked do not move locked_until');

  -- lockout blocks PIN ENTRY only: the live session survives
  r := app.session_check(tok);
  perform tt.eq(r ->> 'ok', 'true', 'a live session survives the lockout');

  -- admin unlock clears the lock without touching sessions
  perform app.student_unlock(u, sid);
  commit;
  perform tt.eq((select failed_count::int from public.student_credentials where student_id = sid), 0, 'student_unlock resets the counter');
  r := app.student_login(sid, good, ip, 'ua');
  perform tt.eq(r ->> 'ok', 'true', 'login works after unlock');

  -- time travel: an expired lock allows the correct PIN and resets the counter
  update public.student_credentials set failed_count = 5, locked_until = now() - interval '1 second' where student_id = sid;
  commit;
  r := app.student_login(sid, good, ip, 'ua');
  perform tt.eq(r ->> 'ok', 'true', 'correct PIN after the lock expired succeeds');
  commit;
  perform tt.eq((select failed_count::int from public.student_credentials where student_id = sid), 0, 'counter reset after success');
  -- a wrong PIN after expiry starts from 1, not from 5
  update public.student_credentials set failed_count = 5, locked_until = now() - interval '1 second' where student_id = sid;
  r := app.student_login(sid, bad, ip, 'ua');
  perform tt.eq((r ->> 'attempts_left')::int, 4, 'wrong PIN after expiry starts a fresh count');
  commit;

  -- success resets: 4 failures, success, 4 failures -> no lock
  update public.student_credentials set failed_count = 0, locked_until = null where student_id = sid;
  for i in 1..4 loop perform app.student_login(sid, bad, ip, 'ua'); end loop;
  perform app.student_login(sid, good, ip, 'ua');
  for i in 1..4 loop r := app.student_login(sid, bad, ip, 'ua'); end loop;
  commit;
  perform tt.eq(r ->> 'code', 'invalid_credentials', '4 failures, success, 4 failures does not lock');
  perform tt.ok((select locked_until is null from public.student_credentials where student_id = sid), 'no lock after interleaved success');
  perform app.student_unlock(u, sid);
  commit;

  -- change_pin: a wrong old PIN counts toward the same counter; success rotates every other session
  tok := app.student_login(sid, good, ip, 'ua') ->> 'token';
  r := app.student_change_pin(tok, bad, tt.proof(sid, '9173'), ip);
  perform tt.eq(r ->> 'code', 'invalid_credentials', 'change_pin with a wrong old PIN fails');
  commit;
  perform tt.eq((select failed_count::int from public.student_credentials where student_id = sid), 1, 'change_pin miss counts toward the lockout');
  declare other text := app.student_login(sid, good, ip, 'ua') ->> 'token';
  begin
    r := app.student_change_pin(tok, good, tt.proof(sid, '9173'), ip);
    perform tt.eq(r ->> 'ok', 'true', 'change_pin succeeds with the right old PIN');
    commit;
    perform tt.expect_err(format('select app.session_check(%L)', other), 'PF401', 'session_invalid');
    perform tt.eq(app.session_check(tok) ->> 'ok', 'true', 'the calling session survives change_pin');
  end;
  good := tt.proof(sid, '9173');
  perform tt.eq(app.student_login(sid, good, ip, 'ua') ->> 'ok', 'true', 'the new PIN works');
  commit;

  -- instructor reset: clears credentials, kills sessions, requires a one-time claim code
  perform app.student_login(sid, bad, ip, 'ua');
  r := app.reset_student_pin(u, null, sid);
  commit;
  v_code := r ->> 'claim_code';
  perform tt.ok(length(v_code) = 6, 'reset issues a 6 character one-time claim code');
  perform tt.expect_err(format('select app.session_check(%L)', tok), 'PF401', 'session_invalid');
  perform tt.eq((select failed_count::int from public.student_credentials where student_id = sid), 0, 'reset clears the counter');
  perform tt.eq(app.student_login(sid, good, ip, 'ua') ->> 'code', 'invalid_credentials', 'login is impossible after a reset until re-claimed');
  perform tt.eq(app.student_claim(sid, tt.proof(sid, '2468'), null, ip, 'ua') ->> 'code', 'claim_code_invalid', 'claiming without the code fails');
  perform tt.eq(app.student_claim(sid, tt.proof(sid, '2468'), 'ZZZZZZ', ip, 'ua') ->> 'code', 'claim_code_invalid', 'claiming with a wrong code fails');
  perform tt.eq(app.student_claim(sid, tt.proof(sid, '2468'), lower(v_code), ip, 'ua') ->> 'ok', 'true', 'claiming with the code succeeds');
  perform tt.ok((select claim_code_hash is null from public.student_credentials where student_id = sid), 'claim code is single use');
  commit;

  -- unknown student and wrong PIN answer with the same code; unclaimed accounts too
  perform tt.eq(app.student_login(gen_random_uuid(), bad, ip, 'ua') ->> 'code', 'invalid_credentials', 'unknown student: invalid_credentials');
  perform tt.eq(app.student_login(sid2, bad, ip, 'ua') ->> 'code', 'invalid_credentials', 'unclaimed student: invalid_credentials');

  -- require_student: revoked, expired, deactivated and wrong-version tokens all give PF401
  tok := app.student_login(sid, tt.proof(sid, '2468'), ip, 'ua') ->> 'token';
  perform tt.ok((select expires_at <= least(now() + interval '12 hours', app.next_ny_midnight()) + interval '1 second'
                   from public.student_sessions where token_hash = extensions.digest(convert_to(tok, 'utf8'), 'sha256')),
                'session expiry is least(12h, next New York midnight)');
  perform tt.eq(app.session_check(tok) ->> 'ok', 'true', 'fresh token is valid');
  update public.student_sessions set expires_at = now() - interval '1 second' where token_hash = extensions.digest(convert_to(tok, 'utf8'), 'sha256');
  perform tt.expect_err(format('select app.session_check(%L)', tok), 'PF401', 'session_invalid');
  tok := tt.session(sid);
  perform app.student_logout(tok);
  perform tt.expect_err(format('select app.session_check(%L)', tok), 'PF401', 'session_invalid');
  tok := tt.session(sid);
  update public.students_roster set is_active = false where id = sid;
  perform tt.expect_err(format('select app.session_check(%L)', tok), 'PF401', 'session_invalid');
  update public.students_roster set is_active = true where id = sid;
  update public.student_credentials set pin_version = pin_version + 1 where student_id = sid;
  perform tt.expect_err(format('select app.session_check(%L)', tok), 'PF401', 'session_invalid');
  perform tt.expect_err('select app.session_check(null)', 'PF401', 'session_invalid');
  commit;

  -- sign-in can be disabled per section
  update public.sections set sign_in_enabled = false where id = sec;
  perform tt.eq(app.student_login(sid, tt.proof(sid, '2468'), ip, 'ua') ->> 'code', 'sign_in_disabled', 'sign_in_enabled = false blocks login');
  update public.sections set sign_in_enabled = true where id = sec;
  commit;

  -- storage hygiene
  perform tt.ok((select pin_hash like '$2%' from public.student_credentials where student_id = sid), 'PIN is stored as bcrypt');
  perform tt.ok(not exists (select 1 from public.student_credentials where pin_hash = tt.proof(sid, '2468') or pin_hash = encode(extensions.digest('2468', 'sha256'), 'hex')),
                'neither the proof nor a bare sha256 of the PIN is stored');
  perform tt.ok(not has_table_privilege('anon', 'public.student_credentials', 'select') and not has_table_privilege('authenticated', 'public.student_credentials', 'select'),
                'student_credentials has no grants for anon or authenticated');
  perform tt.eq((select count(*)::int from pg_policies where tablename in ('student_credentials', 'roster_private', 'student_sessions')), 0, 'secret tables have no policies');
  commit;
end $$;

-- IP spray guard: failures across different students from one IP throttle that IP only
do $$
declare
  u uuid := tt.instructor('pinip'); sec uuid := tt.section(u, 'Ip Sec'); ids uuid[] := tt.students(u, sec, 22);
  i int; r jsonb; ip inet := '10.9.9.9';
begin
  for i in 1..22 loop perform tt.claim_fast(ids[i]); end loop;
  commit;
  -- a successful login from that IP does not count
  perform tt.eq(app.student_login(ids[1], tt.proof(ids[1], '4827'), ip, 'ua') ->> 'ok', 'true', 'success from the IP before the threshold');
  for i in 2..22 loop
    r := app.student_login(ids[i], tt.proof(ids[i], '0001'), ip, 'ua');
  end loop;
  commit;
  r := app.student_login(ids[1], tt.proof(ids[1], '0001'), ip, 'ua');
  perform tt.eq(r ->> 'code', 'ip_throttled', 'more than 20 failures from one IP throttle that IP');
  r := app.student_login(ids[1], tt.proof(ids[1], '4827'), ip, 'ua');
  perform tt.eq(r ->> 'code', 'ip_throttled', 'even a correct PIN is refused from a throttled IP');
  r := app.student_login(ids[1], tt.proof(ids[1], '4827'), '10.9.9.10', 'ua');
  perform tt.eq(r ->> 'ok', 'true', 'a different IP is unaffected');
  commit;
end $$;

select tt.cleanup('pin');
delete from public.rate_limits;
