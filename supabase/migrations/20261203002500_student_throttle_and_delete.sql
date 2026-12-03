-- 2500: classroom-safe student throttles, and student deletion that cannot erase other people's participation.
-- Review fixes 1 and 2. Nothing here edits an earlier migration: every function is `create or replace`
-- with its signature unchanged (so the grants from 2000 stay), or a new internal helper (no grant).
--
-- @internal: rl_release, ip_fail

-- ---------------------------------------------------------------------------------------------
-- helpers (internal: not granted to app_edge)

-- give back one hit of a limiter counter (never un-blocks an active block)
create function app.rl_release(p_scope text, p_key text) returns void
language sql security definer set search_path = '' as $$
  update public.rate_limits set hits = greatest(hits - 1, 0)
   where scope = p_scope and key = p_key and coalesce(blocked_until, '-infinity'::timestamptz) < now() $$;

-- Per-IP limiter for FAILED student attempts only. A whole class sits behind one NAT address, so the limiter
-- must never be able to refuse a correct PIN: it is consulted only after a failure has already happened, and it
-- only changes the ANSWER to that failure (invalid_credentials -> ip_throttled once the IP has too many misses).
-- The per-student counters (5 misses = 24 h lock, claim-code limiter) are applied independently and still bound
-- guessing for every individual account, whatever the IP.
create function app.ip_fail(p_scope text, p_ip text, p_limit int, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if app.rl_hit(p_scope, p_ip, p_limit, interval '15 minutes', interval '15 minutes') then
    return p_body;
  end if;
  return jsonb_build_object('ok', false, 'code', 'ip_throttled');
end $$;

revoke execute on function app.rl_release(text, text), app.ip_fail(text, text, int, jsonb)
  from public, anon, authenticated, app_edge;

-- ---------------------------------------------------------------------------------------------
-- PIN check: no up-front IP gate. 100 failed attempts per IP per 15 minutes (a classroom of 30 with typos fits;
-- a script spraying a roster does not). Successful logins never count and are never refused by the IP limiter.
create or replace function app.check_pin(p_student uuid, p_proof text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k public.student_credentials; v_fail smallint; v_ip text := coalesce(host(p_ip), 'unknown'); v_until timestamptz;
begin
  select * into k from public.student_credentials where student_id = p_student for update;
  if k.student_id is null or k.pin_hash is null
     or not exists (select 1 from public.students_roster where id = p_student and is_active) then
    return app.ip_fail('login_fail_ip', v_ip, 100, jsonb_build_object('ok', false, 'code', 'invalid_credentials'));
  end if;
  if k.locked_until is not null and k.locked_until > now() then
    return jsonb_build_object('ok', false, 'code', 'locked', 'locked_until', k.locked_until);
  end if;
  if k.locked_until is not null then
    k.failed_count := 0;                        -- the lock expired: fresh counter
  end if;
  if extensions.crypt(coalesce(p_proof, ''), k.pin_hash) = k.pin_hash then
    update public.student_credentials set failed_count = 0, locked_until = null where student_id = p_student;
    return jsonb_build_object('ok', true, 'pin_version', k.pin_version, 'previous_failures', k.failed_count);
  end if;
  v_fail := k.failed_count + 1;
  v_until := case when v_fail >= 5 then now() + interval '24 hours' end;
  update public.student_credentials
     set failed_count = v_fail, last_failed_at = now(), locked_until = v_until
   where student_id = p_student;
  if v_fail >= 5 then
    perform app.rl_hit('login_fail_ip', v_ip, 100, interval '15 minutes', interval '15 minutes');
    insert into public.security_events (actor_kind, actor_id, event, ip) values ('student', p_student, 'pin_lockout', p_ip);
    return jsonb_build_object('ok', false, 'code', 'locked', 'locked_until', v_until);
  end if;
  return app.ip_fail('login_fail_ip', v_ip, 100,
                     jsonb_build_object('ok', false, 'code', 'invalid_credentials', 'attempts_left', 5 - v_fail));
end $$;

-- Claim: only FAILED claims count against the IP (unknown student, already claimed, bad claim code). A successful
-- first claim is never refused by the IP limiter, so a class claiming accounts at the same moment is unaffected.
create or replace function app.student_claim(p_student uuid, p_proof text, p_claim_code text, p_ip inet, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.students_roster; s public.sections; k public.student_credentials;
  v_ip text := coalesce(host(p_ip), 'unknown'); v_ver int; v_sess jsonb;
begin
  if p_proof is null or length(p_proof) < 16 then
    perform app.fail('PF422', 'invalid_proof');
  end if;
  select * into r from public.students_roster where id = p_student and is_active;
  if r.id is null then
    return app.ip_fail('claim_ip', v_ip, 100, jsonb_build_object('ok', false, 'code', 'invalid_credentials'));
  end if;
  select * into s from public.sections where id = r.section_id;
  if not s.sign_in_enabled then
    return jsonb_build_object('ok', false, 'code', 'sign_in_disabled');
  end if;
  select * into k from public.student_credentials where student_id = p_student for update;
  if k.pin_hash is not null then
    return app.ip_fail('claim_ip', v_ip, 100, jsonb_build_object('ok', false, 'code', 'already_claimed'));
  end if;
  if k.claim_code_hash is not null or s.require_claim_code then
    if app.rl_blocked('claim_code_fail', p_student::text) then
      return jsonb_build_object('ok', false, 'code', 'ip_throttled');
    end if;
    if p_claim_code is null or k.claim_code_hash is null or k.claim_code_expires_at < now()
       or extensions.crypt(upper(btrim(p_claim_code)), k.claim_code_hash) <> k.claim_code_hash then
      perform app.rl_hit('claim_code_fail', p_student::text, 5, interval '15 minutes', interval '60 minutes');
      return app.ip_fail('claim_ip', v_ip, 100, jsonb_build_object('ok', false, 'code', 'claim_code_invalid'));
    end if;
  end if;
  v_ver := k.pin_version + 1;
  update public.student_credentials
     set pin_hash = extensions.crypt(p_proof, extensions.gen_salt('bf', 10)), pin_version = v_ver,
         failed_count = 0, locked_until = null, claim_code_hash = null, claim_code_expires_at = null
   where student_id = p_student;
  update public.students_roster set claimed_at = now() where id = p_student;
  perform app.rl_clear('claim_code_fail', p_student::text);
  v_sess := app.new_student_session(p_student, v_ver, p_ip, p_ua);
  return jsonb_build_object('ok', true, 'token', v_sess ->> 'token', 'expires_at', v_sess -> 'expires_at',
                            'server_now', now(), 'student', app.student_json(p_student));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Student deletion. peer_feedback rows cascade from BOTH the rater and the presenter, so deleting a presenter would
-- silently lower every rater's days_submitted (participation grade). Chosen fix: refuse (PF409 student_has_feedback)
-- while any feedback row references the student, and tell the instructor to deactivate instead (the roster row,
-- its feedback and every grade stay intact; the student can no longer sign in and drops out of lineups and lists).
-- Deleting a WHOLE SECTION (or an instructor account) still removes its feedback on purpose: the grades go with it.
-- The roster row is locked first, so a feedback insert racing this call either finishes before the check (and is
-- seen by it) or waits on the row lock and then fails its foreign key.
create or replace function app.student_delete(p_user uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.own_student(p_user, p_student);
  perform 1 from public.students_roster where id = p_student for update;
  if exists (select 1 from public.peer_feedback f where f.reviewer_id = p_student or f.presenter_id = p_student) then
    perform app.fail('PF409', 'student_has_feedback');
  end if;
  delete from public.students_roster where id = p_student;     -- cascades; the sync trigger frees booked slots
  return jsonb_build_object('ok', true);
end $$;
