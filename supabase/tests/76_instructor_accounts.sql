-- Review fixes 3 (sequential part; the race is in concurrency.mjs) and the instructor-account items:
-- re-inviting a revoked instructor, the atomic login limiter, backup codes burned only after the factors are gone.
begin;
do $$
declare
  a uuid := tt.instructor('acc1', true); b uuid := tt.instructor('acc2', true); c uuid := tt.instructor('acc3');
  r jsonb; codes jsonb; v jsonb; n int;
begin
  update public.allowed_instructors set is_super_admin = false where email not in (tt.email('acc1'), tt.email('acc2'));  -- only our two (rolled back)

  ------------------------------------------------------------------ super admin removal is serialised and never reaches zero
  perform app.sa_invite_revoke(a, tt.email('acc2'));
  perform tt.expect_err(format('select app.sa_invite_revoke(%L, %L)', a, tt.email('acc1')), 'PF409', 'last_super_admin');
  perform tt.expect_err(format('select app.delete_instructor_account(%L)', a), 'PF409', 'last_super_admin');
  perform tt.expect_err(format('select app.sa_invite_revoke(%L, %L)', b, tt.email('acc1')), 'PF403', 'forbidden');   -- the revoked one can do nothing
  perform tt.eq((select count(*)::int from public.allowed_instructors where is_super_admin and revoked_at is null), 1, 'exactly one super admin is left');

  ------------------------------------------------------------------ re-invite
  r := app.sa_invite_add(a, tt.email('acc2'), true);
  perform tt.eq(r ->> 'status', 'reactivated', 'inviting a revoked, previously accepted instructor reports reactivated');
  perform tt.eq((r ->> 'accepted_user_id')::uuid, b, 'and names the existing Auth user so the edge can lift the ban');
  perform tt.ok((select revoked_at is null from public.allowed_instructors where email = tt.email('acc2')), 'the whitelist row is active again');
  perform tt.eq(app.sa_invite_add(a, tt.email('acc2'), true) ->> 'status', 'already_active', 'inviting an active instructor changes nothing');
  perform tt.eq(app.sa_invite_add(a, tt.email('acc-new'), false) ->> 'status', 'invited', 'a new address is a plain invitation');
  perform tt.eq((app.sa_invite_add(a, tt.email('acc-new'), false) -> 'accepted_user_id'), 'null'::jsonb, 'with no Auth user yet');

  ------------------------------------------------------------------ instructor login limiter: reserve, then settle
  for n in 1..5 loop
    perform tt.eq(app.instructor_login_reserve(tt.email('acc3'), '10.60.0.1') ->> 'allowed', 'true', 'attempt ' || n || ' is reserved');
  end loop;
  perform tt.eq(app.instructor_login_reserve(tt.email('acc3'), '10.60.0.1') ->> 'code', 'locked', 'the 6th parallel attempt is refused before any password check');
  perform tt.eq((select hits from public.rate_limits where scope = 'instr_login_ip' and key = '10.60.0.1'), 5, 'a refused attempt does not count against the IP');
  perform app.instructor_login_finish(tt.email('acc4'), '10.60.0.2', 'success');
  perform tt.eq(app.instructor_login_reserve(tt.email('acc4'), '10.60.0.2') ->> 'allowed', 'true', 'reserve works for a clean pair');
  perform app.instructor_login_finish(tt.email('acc4'), '10.60.0.2', 'release');
  perform tt.eq((select hits from public.rate_limits where scope = 'instr_login_email' and key = tt.email('acc4')), 0, 'release returns the reserved attempt (outage, unconfirmed email)');
  perform app.instructor_login_finish(tt.email('acc4'), '10.60.0.2', 'failure');
  perform tt.expect_err(format('select app.instructor_login_finish(%L, %L, %L)', tt.email('acc4'), '10.60.0.2', 'bogus'), 'PF422', 'invalid_outcome');
  perform app.instructor_login_reserve(tt.email('acc5'), '10.60.0.3');
  perform app.instructor_login_finish(tt.email('acc5'), '10.60.0.3', 'success');
  perform tt.ok(not exists (select 1 from public.rate_limits where scope = 'instr_login_email' and key = tt.email('acc5')), 'success clears the email counter');
  perform tt.eq((select hits from public.rate_limits where scope = 'instr_login_ip' and key = '10.60.0.3'), 0, 'and gives the IP hit back');

  ------------------------------------------------------------------ backup codes: verify, remove factors (edge), consume
  codes := app.backup_codes_generate(c);
  v := app.backup_code_verify(tt.email('acc3'), (codes -> 'codes') ->> 0, '10.60.0.4');
  perform tt.eq(v ->> 'ok', 'true', 'a good code verifies');
  perform tt.eq((select count(*)::int from public.instructor_backup_codes where user_id = c and used_at is not null), 0, 'verify does not burn the code (the factor removal may still fail)');
  perform tt.eq(app.backup_code_verify(tt.email('acc3'), (codes -> 'codes') ->> 0, '10.60.0.4') ->> 'ok', 'true', 'so it can be retried');
  perform tt.eq(app.backup_code_consume((v ->> 'user_id')::uuid, (v ->> 'code_id')::uuid, '10.60.0.4') ->> 'ok', 'true', 'consume marks it used');
  perform tt.eq(app.backup_code_consume((v ->> 'user_id')::uuid, (v ->> 'code_id')::uuid, '10.60.0.4') ->> 'code', 'invalid_code', 'a second consume (a racing redeem) is refused');
  perform tt.eq(app.backup_code_consume(a, (v ->> 'code_id')::uuid, '10.60.0.4') ->> 'code', 'invalid_code', 'a code id of another account is refused');
  perform tt.eq(app.backup_code_verify(tt.email('acc3'), (codes -> 'codes') ->> 0, '10.60.0.4') ->> 'code', 'invalid_code', 'a consumed code no longer verifies');
end $$;
rollback;
select tt.cleanup('acc');
delete from public.rate_limits where key like '10.60.%' or key like 'acc%';
