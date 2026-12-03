-- 1000: student authentication RPCs.
-- The edge computes proof = hex(HMAC-SHA256(PIN_PEPPER, student_id || ':' || pin)); the database only ever
-- sees the proof, stores bcrypt(proof), and issues opaque 256-bit session tokens (only their sha256 is stored).
-- Failure paths RETURN jsonb (never raise) so the failure counter commits.

create function app.student_json(p_student uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'first_name', r.first_name, 'last_name', r.last_name,
           'display_name', r.display_name, 'section_id', r.section_id, 'section_name', s.name)
    from public.students_roster r join public.sections s on s.id = r.section_id
   where r.id = p_student $$;

create function app.new_student_session(p_student uuid, p_pin_version int, p_ip inet, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_token text; v_exp timestamptz := least(now() + interval '12 hours', app.next_ny_midnight());
begin
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.student_sessions (student_id, token_hash, pin_version, expires_at, ip, user_agent)
  values (p_student, extensions.digest(convert_to(v_token, 'utf8'), 'sha256'), p_pin_version, v_exp, p_ip, left(p_ua, 200));
  return jsonb_build_object('token', v_token, 'expires_at', v_exp);
end $$;

-- Shared by login and change_pin. Counts under a row lock so concurrent guesses cannot exceed the limit.
-- Lockout (5 misses -> 24h) blocks PIN ENTRY only; it does not kill live sessions.
create function app.check_pin(p_student uuid, p_proof text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k public.student_credentials; v_fail smallint; v_ip text := coalesce(host(p_ip), 'unknown'); v_until timestamptz;
begin
  if app.rl_blocked('login_fail_ip', v_ip) then
    return jsonb_build_object('ok', false, 'code', 'ip_throttled');
  end if;
  select * into k from public.student_credentials where student_id = p_student for update;
  if k.student_id is null or k.pin_hash is null
     or not exists (select 1 from public.students_roster where id = p_student and is_active) then
    return jsonb_build_object('ok', false, 'code', 'invalid_credentials');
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
  perform app.rl_hit('login_fail_ip', v_ip, 20, interval '15 minutes', interval '15 minutes');
  if v_fail >= 5 then
    insert into public.security_events (actor_kind, actor_id, event, ip) values ('student', p_student, 'pin_lockout', p_ip);
    return jsonb_build_object('ok', false, 'code', 'locked', 'locked_until', v_until);
  end if;
  return jsonb_build_object('ok', false, 'code', 'invalid_credentials', 'attempts_left', 5 - v_fail);
end $$;

create function app.student_login(p_student uuid, p_proof text, p_ip inet, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_sess jsonb;
begin
  if exists (select 1 from public.students_roster ro join public.sections s on s.id = ro.section_id
              where ro.id = p_student and not s.sign_in_enabled) then
    return jsonb_build_object('ok', false, 'code', 'sign_in_disabled');
  end if;
  r := app.check_pin(p_student, p_proof, p_ip);
  if not (r ->> 'ok')::boolean then
    return r;
  end if;
  v_sess := app.new_student_session(p_student, (r ->> 'pin_version')::int, p_ip, p_ua);
  if (r ->> 'previous_failures')::int >= 3 then
    insert into public.swap_notifications (student_id, section_id, kind, payload)
    select p_student, section_id, 'failed_logins', jsonb_build_object('count', (r ->> 'previous_failures')::int)
      from public.students_roster where id = p_student;
  end if;
  return jsonb_build_object('ok', true, 'token', v_sess ->> 'token', 'expires_at', v_sess -> 'expires_at',
                            'server_now', now(), 'student', app.student_json(p_student));
end $$;

-- First claim, or claim after an instructor reset (needs the one-time claim code in that case).
create function app.student_claim(p_student uuid, p_proof text, p_claim_code text, p_ip inet, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.students_roster; s public.sections; k public.student_credentials;
  v_ip text := coalesce(host(p_ip), 'unknown'); v_ver int; v_sess jsonb;
begin
  if app.rl_blocked('claim_ip', v_ip) or not app.rl_hit('claim_ip', v_ip, 10, interval '15 minutes', interval '15 minutes') then
    return jsonb_build_object('ok', false, 'code', 'ip_throttled');
  end if;
  if p_proof is null or length(p_proof) < 16 then
    perform app.fail('PF422', 'invalid_proof');
  end if;
  select * into r from public.students_roster where id = p_student and is_active;
  if r.id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_credentials');
  end if;
  select * into s from public.sections where id = r.section_id;
  if not s.sign_in_enabled then
    return jsonb_build_object('ok', false, 'code', 'sign_in_disabled');
  end if;
  select * into k from public.student_credentials where student_id = p_student for update;
  if k.pin_hash is not null then
    return jsonb_build_object('ok', false, 'code', 'already_claimed');
  end if;
  if k.claim_code_hash is not null or s.require_claim_code then
    if app.rl_blocked('claim_code_fail', p_student::text) then
      return jsonb_build_object('ok', false, 'code', 'ip_throttled');
    end if;
    if p_claim_code is null or k.claim_code_hash is null or k.claim_code_expires_at < now()
       or extensions.crypt(upper(btrim(p_claim_code)), k.claim_code_hash) <> k.claim_code_hash then
      perform app.rl_hit('claim_code_fail', p_student::text, 5, interval '15 minutes', interval '60 minutes');
      return jsonb_build_object('ok', false, 'code', 'claim_code_invalid');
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

create function app.student_change_pin(p_token text, p_old_proof text, p_new_proof text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; r jsonb; v_ver int;
begin
  c := app.require_student(p_token);
  if p_new_proof is null or length(p_new_proof) < 16 then
    perform app.fail('PF422', 'invalid_proof');
  end if;
  r := app.check_pin(c.student_id, p_old_proof, p_ip);           -- a wrong old PIN counts toward the same lockout
  if not (r ->> 'ok')::boolean then
    return r;
  end if;
  v_ver := (r ->> 'pin_version')::int + 1;
  update public.student_credentials
     set pin_hash = extensions.crypt(p_new_proof, extensions.gen_salt('bf', 10)), pin_version = v_ver
   where student_id = c.student_id;
  update public.student_sessions set revoked_at = now()
   where student_id = c.student_id and id <> c.session_id and revoked_at is null;
  update public.student_sessions set pin_version = v_ver where id = c.session_id;
  return jsonb_build_object('ok', true, 'server_now', now());
end $$;

create function app.student_logout(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.student_sessions set revoked_at = now()
   where token_hash = extensions.digest(convert_to(coalesce(p_token, ''), 'utf8'), 'sha256') and revoked_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- 5-minute validator and home screen header
create function app.session_check(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; v_exp timestamptz; v_days int;
begin
  c := app.require_student(p_token);
  update public.student_sessions set last_seen_at = now() where id = c.session_id returning expires_at into v_exp;
  v_days := app.days_submitted(c.student_id);
  return jsonb_build_object('ok', true, 'student', app.student_json(c.student_id), 'expires_at', v_exp,
                            'days_submitted', v_days, 'participation_score', app.participation_score(v_days),
                            'server_now', now());
end $$;

-- ---------------------------------------------------------------------------------------------
-- public sign-in wizard
create function app.list_public_sections() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('sections', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name), '[]'::jsonb),
                            'server_now', now())
    from public.sections s join public.semesters m on m.id = s.semester_id and m.is_current
   where s.sign_in_enabled $$;

create function app.get_roster_names(p_section uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('students', coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'display_name', r.display_name, 'is_claimed', k.pin_hash is not null)
           order by lower(r.last_name), lower(r.first_name)), '[]'::jsonb), 'server_now', now())
    from public.students_roster r
    join public.sections s on s.id = r.section_id and s.sign_in_enabled
    join public.student_credentials k on k.student_id = r.id
   where r.section_id = p_section and r.is_active $$;

create function app.validate_name(p_section uuid, p_first text, p_last text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_key text := lower(regexp_replace(btrim(coalesce(p_first, '')) || ' ' || btrim(coalesce(p_last, '')), '\s+', ' ', 'g'));
        v_match jsonb; v_sugg jsonb;
begin
  select jsonb_build_object('id', r.id, 'display_name', r.display_name, 'is_claimed', k.pin_hash is not null)
    into v_match
    from public.students_roster r join public.student_credentials k on k.student_id = r.id
   where r.section_id = p_section and r.is_active and r.name_key = v_key;
  select coalesce(jsonb_agg(x.j order by x.sim desc), '[]'::jsonb) into v_sugg from (
    select jsonb_build_object('id', r.id, 'display_name', r.display_name, 'is_claimed', k.pin_hash is not null) as j,
           extensions.similarity(r.name_key, v_key) as sim
      from public.students_roster r join public.student_credentials k on k.student_id = r.id
     where r.section_id = p_section and r.is_active and extensions.similarity(r.name_key, v_key) > 0.25
     order by sim desc limit 3) x;
  return jsonb_build_object('match', v_match, 'suggestions', v_sugg);
end $$;

-- "I forgot my PIN" (3 per day per student, 10 per hour per IP; one pending request per student)
create function app.request_pin_reset(p_student uuid, p_note text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.students_roster; v_id uuid;
begin
  if not app.rl_hit('pin_reset_ip', coalesce(host(p_ip), 'unknown'), 10, interval '1 hour', interval '1 hour')
     or not app.rl_hit('pin_reset_student', p_student::text, 3, interval '1 day', interval '1 day') then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;
  select * into r from public.students_roster where id = p_student and is_active;
  if r.id is null then
    return jsonb_build_object('ok', true, 'already_pending', false);       -- same answer: no enumeration
  end if;
  insert into public.pin_reset_requests (student_id, section_id, note)
  values (p_student, r.section_id, left(p_note, 500))
  on conflict (student_id) where status = 'pending' do nothing
  returning id into v_id;
  return jsonb_build_object('ok', true, 'already_pending', v_id is null);
end $$;

create function app.submit_name_correction(p_section uuid, p_typed_name text, p_first text, p_last text,
                                           p_student uuid, p_reason text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.rl_hit('name_correction_ip', coalesce(host(p_ip), 'unknown'), 10, interval '1 hour', interval '1 hour') then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;
  if not exists (select 1 from public.sections where id = p_section) then
    perform app.fail('PF404', 'section_not_found');
  end if;
  if length(btrim(coalesce(p_first, ''))) = 0 or length(btrim(coalesce(p_last, ''))) = 0 then
    perform app.fail('PF422', 'invalid_name');
  end if;
  if p_student is not null and not exists (select 1 from public.students_roster where id = p_student and section_id = p_section) then
    perform app.fail('PF404', 'student_not_found');
  end if;
  insert into public.name_correction_requests (section_id, student_id, typed_name, requested_first, requested_last, reason)
  values (p_section, p_student, left(p_typed_name, 200), btrim(p_first), btrim(p_last), left(p_reason, 500));
  return jsonb_build_object('ok', true);
end $$;

create function app.get_legal_current(p_doc_type text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('doc_type', c.doc_type, 'version', v.version, 'body_md', v.body_md,
                                            'published_at', v.published_at)
                     from public.site_legal_current c join public.site_legal_versions v on v.id = c.version_id
                    where c.doc_type = p_doc_type), jsonb_build_object('doc_type', p_doc_type, 'version', 0, 'body_md', '')) $$;
