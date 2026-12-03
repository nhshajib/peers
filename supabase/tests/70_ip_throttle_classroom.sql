-- Review fix 1: per-IP student throttles must survive a classroom behind one NAT address.
--   * only FAILED attempts count against the IP; successful logins and claims never do
--   * a correct PIN is never refused by an IP limiter (the per-student 5-miss / 24 h lock is separate and unchanged)
--   * the IP limit is classroom scale: 100 failures per 15 minutes
do $$
declare
  u uuid := tt.instructor('ipc'); sec uuid := tt.section(u, 'Ip Class'); sec2 uuid := tt.section(u, 'Ip Class 2');
  ids uuid[] := tt.students(u, sec, 40); more uuid[] := tt.students(u, sec2, 106);
  fresh uuid[] := tt.students(u, sec, 12, 'F');
  i int; r jsonb; ip inet := '10.50.0.1'; n_ok int := 0; v_throttled int := 0;
begin
  for i in 1..40 loop perform tt.claim_fast(ids[i]); end loop;
  for i in 1..106 loop perform tt.claim_fast(more[i]); end loop;

  -- 1. the whole class mistypes once from one address (40 failures: more than the old limit of 20) ...
  for i in 1..40 loop
    r := app.student_login(ids[i], tt.proof(ids[i], '0001'), ip, 'ua');
    perform tt.eq(r ->> 'code', 'invalid_credentials', 'class typo ' || i || ' is an ordinary wrong-PIN answer');
  end loop;
  -- ... and then every student enters the correct PIN: nobody is refused
  for i in 1..40 loop
    r := app.student_login(ids[i], tt.proof(ids[i], '4827'), ip, 'ua');
    if r ->> 'ok' = 'true' then n_ok := n_ok + 1; end if;
  end loop;
  perform tt.eq(n_ok, 40, 'all 40 correct PINs succeed from the same IP after 40 class-wide typos');
  perform tt.eq((select hits from public.rate_limits where scope = 'login_fail_ip' and key = '10.50.0.1'), 40, 'only the 40 failures were counted, not the 40 successes');

  -- 2. successful first claims never count: 12 students claim from one address (the old limit was 10 per 15 minutes)
  n_ok := 0;
  for i in 1..12 loop
    r := app.student_claim(fresh[i], tt.proof(fresh[i], '4827'), null, ip, 'ua');
    if r ->> 'ok' = 'true' then n_ok := n_ok + 1; end if;
  end loop;
  perform tt.eq(n_ok, 12, '12 successful claims from one IP all succeed');
  perform tt.ok(not exists (select 1 from public.rate_limits where scope = 'claim_ip' and key = '10.50.0.1'), 'successful claims leave no claim_ip counter');

  -- 3. 100 failures per 15 minutes throttle the IP's FAILURE answers; correct PINs still work
  perform app.rl_clear('login_fail_ip', '10.50.0.1');
  for i in 1..101 loop
    r := app.student_login(more[i], tt.proof(more[i], '0001'), ip, 'ua');
    if r ->> 'code' = 'ip_throttled' then v_throttled := v_throttled + 1; end if;
  end loop;
  perform tt.eq(v_throttled, 1, 'the 101st failure from the IP is the first one answered ip_throttled (100 failures per 15 minutes are allowed)');
  r := app.student_login(more[102], tt.proof(more[102], '0001'), ip, 'ua');
  perform tt.eq(r ->> 'code', 'ip_throttled', 'further failures from the throttled IP answer ip_throttled');
  r := app.student_login(more[103], tt.proof(more[103], '4827'), ip, 'ua');
  perform tt.eq(r ->> 'ok', 'true', 'a correct PIN is never refused by the IP limiter, even from a throttled IP');
  -- the per-student lock keeps working under the IP throttle: 5 misses lock the account, a correct PIN is then refused
  for i in 1..5 loop r := app.student_login(more[104], tt.proof(more[104], '0001'), ip, 'ua'); end loop;
  perform tt.eq(r ->> 'code', 'locked', 'the 5th miss locks the student even while the IP is throttled');
  perform tt.eq(app.student_login(more[104], tt.proof(more[104], '4827'), ip, 'ua') ->> 'code', 'locked', 'the per-student lockout still refuses the correct PIN');
  perform tt.eq((select failed_count::int from public.student_credentials where student_id = more[105]), 0, 'untouched students have no misses');
  r := app.student_login(more[105], tt.proof(more[105], '0001'), '10.50.0.2', 'ua');
  perform tt.eq(r ->> 'code', 'invalid_credentials', 'a different IP is unaffected by the throttle');

  -- 4. failed claims count; a successful claim from a throttled IP still works
  perform app.rl_clear('claim_ip', '10.50.0.9');
  v_throttled := 0;
  for i in 1..101 loop
    r := app.student_claim(gen_random_uuid(), tt.proof(more[1], '4827'), null, '10.50.0.9', 'ua');   -- unknown student ids
    if r ->> 'code' = 'ip_throttled' then v_throttled := v_throttled + 1; end if;
  end loop;
  perform tt.eq(v_throttled, 1, 'the 101st failed claim from an IP is throttled (100 per 15 minutes)');
  update public.student_credentials set pin_hash = null where student_id = more[106];
  r := app.student_claim(more[106], tt.proof(more[106], '4827'), null, '10.50.0.9', 'ua');
  perform tt.eq(r ->> 'ok', 'true', 'a successful claim is never refused by the IP limiter');
end $$;

select tt.cleanup('ipc');
delete from public.rate_limits where key like '10.50.%';
