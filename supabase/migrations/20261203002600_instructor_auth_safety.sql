-- 2600: instructor-side safety. Review fixes 3 (super-admin races), the atomic instructor login limiter,
-- backup codes that are only burned after the MFA factors are gone, and re-inviting a revoked instructor.
--
-- Replaced entry points (dropped here, their callers move to the new ones in the same release):
--   instructor_login_precheck / instructor_login_record  ->  instructor_login_reserve / instructor_login_finish
--   backup_code_redeem                                    ->  backup_code_verify / backup_code_consume

-- ---------------------------------------------------------------------------------------------
-- Super admins. Every operation that can REMOVE a super admin takes one transaction-scoped advisory lock first and
-- counts afterwards, so two concurrent revocations (or a revocation racing an account deletion) are serialised and
-- the second one sees the first one's result. Without it both counted "2 super admins" and both succeeded.
create function app.lock_super_admins() returns void
language sql security definer set search_path = '' as
$$ select pg_advisory_xact_lock(hashtextextended('peerfeedback:super_admins', 0)) $$;

-- Revoking keeps the whitelist row (and accepted_user_id) with revoked_at set. The sign-in hook refuses a revoked
-- email, and the edge also bans the Auth user. A super admin can invite the same email again (sa_invite_add), which
-- clears revoked_at; the edge then lifts the ban and sends a recovery link. The last active super admin cannot be revoked.
create or replace function app.sa_invite_revoke(p_user uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); a public.allowed_instructors;
begin
  perform app.assert_super(p_user);
  perform app.lock_super_admins();
  perform app.assert_super(p_user);                 -- the caller may have been revoked while we waited for the lock
  select * into a from public.allowed_instructors where email = v_email for update;
  if a.email is null then perform app.fail('PF404', 'invite_not_found'); end if;
  if a.is_super_admin and a.revoked_at is null
     and (select count(*) from public.allowed_instructors where is_super_admin and revoked_at is null) <= 1 then
    perform app.fail('PF409', 'last_super_admin');
  end if;
  update public.allowed_instructors set revoked_at = coalesce(revoked_at, now()) where email = v_email;
  insert into public.security_events (actor_kind, actor_id, event, meta) values ('instructor', p_user, 'instructor_revoked',
    jsonb_build_object('accepted_user_id', a.accepted_user_id));
  return jsonb_build_object('ok', true, 'accepted_user_id', a.accepted_user_id);
end $$;

create or replace function app.delete_instructor_account(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_instructor(p_user);
  perform app.lock_super_admins();
  perform app.assert_instructor(p_user);
  if app.is_super(p_user) and (select count(*) from public.allowed_instructors where is_super_admin and revoked_at is null) <= 1 then
    perform app.fail('PF409', 'last_super_admin');
  end if;
  update public.allowed_instructors set revoked_at = coalesce(revoked_at, now()) where accepted_user_id = p_user;
  insert into public.security_events (actor_kind, actor_id, event) values ('instructor', p_user, 'account_deleted');
  delete from public.sections where instructor_id = p_user;
  return jsonb_build_object('ok', true);
end $$;

-- Invite. status: invited (new or never accepted) | reactivated (was accepted, then revoked: the Auth user still
-- exists, so the edge lifts the ban and sends a recovery link instead of an invitation) | already_active (nothing changed).
create or replace function app.sa_invite_add(p_user uuid, p_email text, p_is_super boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); prev public.allowed_instructors; v_status text;
begin
  perform app.assert_super(p_user);
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 320 then perform app.fail('PF422', 'invalid_email'); end if;
  select * into prev from public.allowed_instructors where email = v_email for update;
  if prev.email is not null and prev.accepted_user_id is not null and prev.revoked_at is null then
    return jsonb_build_object('ok', true, 'email', v_email, 'status', 'already_active', 'accepted_user_id', prev.accepted_user_id);
  end if;
  insert into public.allowed_instructors (email, is_super_admin, invited_by) values (v_email, coalesce(p_is_super, false), p_user)
  on conflict (email) do update set revoked_at = null, is_super_admin = excluded.is_super_admin, invited_by = excluded.invited_by,
                                    invited_at = now();
  v_status := case when prev.accepted_user_id is not null then 'reactivated' else 'invited' end;
  insert into public.security_events (actor_kind, actor_id, event, meta)
  values ('instructor', p_user, 'instructor_invited', jsonb_build_object('super', coalesce(p_is_super, false), 'status', v_status));
  return jsonb_build_object('ok', true, 'email', v_email, 'status', v_status, 'accepted_user_id', prev.accepted_user_id);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Instructor login limiter, atomic. The old precheck-then-record pair let N parallel requests all pass the check
-- before any failure was recorded. Now the attempt is RESERVED (counted) before the password is checked, using the
-- limiter's own atomic upsert, so at most 5 parallel attempts per email (and 30 per IP) can be in flight.
-- finish() settles the reservation: success clears the email counter and returns the IP hit; a credential failure
-- keeps the count; an outage / unconfirmed email / upstream 429 returns both hits (not the user's fault).
create function app.instructor_login_reserve(p_email text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_ip text := coalesce(host(p_ip), 'unknown');
begin
  if app.rl_blocked('instr_login_ip', v_ip) then
    return jsonb_build_object('allowed', false, 'code', 'ip_blocked');
  end if;
  if app.rl_blocked('instr_login_email', v_email) then
    return jsonb_build_object('allowed', false, 'code', 'locked');
  end if;
  if not app.rl_hit('instr_login_ip', v_ip, 30, interval '24 hours', interval '7 days') then
    return jsonb_build_object('allowed', false, 'code', 'ip_blocked');
  end if;
  if not app.rl_hit('instr_login_email', v_email, 5, interval '15 minutes', interval '15 minutes') then
    perform app.rl_release('instr_login_ip', v_ip);
    return jsonb_build_object('allowed', false, 'code', 'locked');
  end if;
  return jsonb_build_object('allowed', true);
end $$;

create function app.instructor_login_finish(p_email text, p_ip inet, p_outcome text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_ip text := coalesce(host(p_ip), 'unknown');
begin
  if p_outcome = 'success' then
    perform app.rl_clear('instr_login_email', v_email);
    perform app.rl_release('instr_login_ip', v_ip);
  elsif p_outcome = 'release' then
    perform app.rl_release('instr_login_email', v_email);
    perform app.rl_release('instr_login_ip', v_ip);
  elsif p_outcome <> 'failure' then
    perform app.fail('PF422', 'invalid_outcome');
  end if;
  return jsonb_build_object('ok', true);
end $$;

drop function app.instructor_login_precheck(text, inet);
drop function app.instructor_login_record(text, inet, boolean);

-- ---------------------------------------------------------------------------------------------
-- Backup codes. verify() checks the code WITHOUT burning it; the edge removes the MFA factors; only then consume()
-- marks the code used. If the factor removal fails the code is still good and the instructor can retry.
create function app.backup_code_verify(p_email text, p_code text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_user uuid; r record; v_hit uuid;
begin
  if app.rl_blocked('backup_code', v_email) then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;
  select u.id into v_user from auth.users u
    join public.allowed_instructors a on a.accepted_user_id = u.id and a.revoked_at is null
   where lower(u.email) = v_email;
  if v_user is not null then
    for r in select id, code_hash from public.instructor_backup_codes where user_id = v_user and used_at is null loop
      if extensions.crypt(upper(btrim(coalesce(p_code, ''))), r.code_hash) = r.code_hash then v_hit := r.id; exit; end if;
    end loop;
  end if;
  if v_hit is null then
    perform app.rl_hit('backup_code', v_email, 5, interval '1 hour', interval '1 hour');
    return jsonb_build_object('ok', false, 'code', 'invalid_code');
  end if;
  return jsonb_build_object('ok', true, 'user_id', v_user, 'code_id', v_hit);
end $$;

-- false answer = somebody else used this code in the meantime
create function app.backup_code_consume(p_account uuid, p_code uuid, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.instructor_backup_codes set used_at = now()
   where id = p_code and user_id = p_account and used_at is null;
  get diagnostics n = row_count;
  if n = 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_code');
  end if;
  insert into public.security_events (actor_kind, actor_id, event, ip) values ('instructor', p_account, 'backup_code_redeemed', p_ip);
  return jsonb_build_object('ok', true, 'user_id', p_account);
end $$;

drop function app.backup_code_redeem(text, text, inet);

-- ---------------------------------------------------------------------------------------------
-- privileges: new functions start with PUBLIC execute, so close that first
-- @internal: lock_super_admins
revoke execute on function app.lock_super_admins(), app.instructor_login_reserve(text, inet),
  app.instructor_login_finish(text, inet, text), app.backup_code_verify(text, text, inet),
  app.backup_code_consume(uuid, uuid, inet) from public, anon, authenticated, app_edge;
grant execute on function app.instructor_login_reserve(text, inet), app.instructor_login_finish(text, inet, text),
  app.backup_code_verify(text, text, inet), app.backup_code_consume(uuid, uuid, inet) to app_edge;
