-- 1700: Supabase Auth hooks and the auth.users trigger.
-- Dashboard: Authentication > Hooks > Before User Created -> app.hook_instructor_whitelist.
-- app.hook_password_verification is created here but its activation is optional (needs a paid plan).

-- Sign-up is by invitation only. Because the hook runs for invites, magic links and OAuth creation, no other route creates users.
create function app.hook_instructor_whitelist(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.allowed_instructors
                  where email = lower(event #>> '{user,email}') and revoked_at is null) then
    return jsonb_build_object('error', jsonb_build_object('message', 'Sign-up is by invitation only.', 'http_code', 403));
  end if;
  return '{}'::jsonb;
end $$;

-- links the new auth user to its whitelist row and creates the profile
create function app.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.allowed_instructors set accepted_user_id = new.id, accepted_at = now()
   where email = lower(new.email) and revoked_at is null;
  insert into public.instructor_profiles (user_id, display_name)
  values (new.id, coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
                           nullif(split_part(new.email, chr(64), 1), ''), 'Instructor'))
  on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.on_auth_user_created();

-- Password verification hook: 5 misses in 15 minutes lock the account for 30 minutes, even for direct
-- calls to the Auth endpoint. Optional; the login proxy (app.instructor_login_*) works on every plan.
create function app.hook_password_verification(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text := event ->> 'user_id';
begin
  if app.rl_blocked('instr_login_user', k) then
    return jsonb_build_object('decision', 'reject', 'message', 'Too many attempts. Try again later.');
  end if;
  if (event ->> 'valid')::boolean then
    perform app.rl_clear('instr_login_user', k);
  else
    perform app.rl_hit('instr_login_user', k, 5, interval '15 minutes', interval '30 minutes');
  end if;
  return jsonb_build_object('decision', 'continue');
end $$;

revoke execute on function app.hook_instructor_whitelist(jsonb), app.hook_password_verification(jsonb)
  from public, anon, authenticated, app_edge;
grant execute on function app.hook_instructor_whitelist(jsonb), app.hook_password_verification(jsonb) to supabase_auth_admin;
