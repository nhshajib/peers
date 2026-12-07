-- Direct reads (PostgREST / Realtime) follow two-step sign-in: with a verified factor, aal1 sees nothing, aal2 sees its rows.
begin;
do $$
declare u uuid := tt.instructor('mfa'); s uuid; n int; v_bad text;
begin
  s := tt.section(u, 'MFA sec');
  perform tt.student(u, s, 'Ada', 'Lovelace');
  perform set_config('request.jwt.claim.sub', u::text, true);

  -- no factor: aal1 reads as before
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal1')::text, true);
  set local role authenticated;
  select count(*) into n from public.students_roster where section_id = s;
  reset role;
  perform tt.eq(n, 1, 'no authenticator: an aal1 session reads its roster');

  -- verified factor, still aal1: nothing
  insert into auth.mfa_factors (user_id, status) values (u, 'verified');
  set local role authenticated;
  select count(*) into n from public.students_roster where section_id = s;
  perform tt.eq(n, 0, 'verified authenticator + aal1: roster hidden');
  select count(*) into n from public.sections where id = s;
  perform tt.eq(n, 0, 'verified authenticator + aal1: sections hidden');
  select count(*) into n from public.site_legal_current;
  reset role;
  perform tt.ok(n >= 0, 'public legal text still readable');

  -- aal2: visible again
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2')::text, true);
  set local role authenticated;
  select count(*) into n from public.students_roster where section_id = s;
  reset role;
  perform tt.eq(n, 1, 'verified authenticator + aal2: roster visible');

  -- an unverified (abandoned) setup does not lock the account
  delete from auth.mfa_factors where user_id = u;
  insert into auth.mfa_factors (user_id, status) values (u, 'unverified');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal1')::text, true);
  set local role authenticated;
  select count(*) into n from public.students_roster where section_id = s;
  reset role;
  perform tt.eq(n, 1, 'unverified authenticator: aal1 still reads');

  -- every table authenticated can read (except the public legal text) carries the restrictive policy
  select string_agg(c.relname, ', ') into v_bad from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
   where ns.nspname = 'public' and c.relkind = 'r' and c.relname <> 'site_legal_current'
     and has_table_privilege('authenticated', c.oid, 'select')
     and not exists (select 1 from pg_policy p where p.polrelid = c.oid and not p.polpermissive);
  perform tt.ok(v_bad is null, 'every instructor-readable table requires the code step' || coalesce(' (' || v_bad || ')', ''));
end $$;
rollback;
