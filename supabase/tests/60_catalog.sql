-- Catalog checks: RLS, privileges, function hygiene, grants, cron, realtime, structure.
do $$
declare
  v_bad text; v_n int; t record; f record;
  v_entry_non_jsonb text[] := array['rl_hit', 'rl_blocked', 'course_today'];
begin
  -- RLS -----------------------------------------------------------------------------------------------
  select string_agg(c.relname, ', ') into v_bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  perform tt.ok(v_bad is null, 'RLS is enabled on every public table' || coalesce(' (missing: ' || v_bad || ')', ''));
  select string_agg(c.relname, ', ') into v_bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p');
  perform tt.ok(v_bad is null, 'every public table has a primary key' || coalesce(' (missing: ' || v_bad || ')', ''));
  -- secret tables: RLS on, zero policies, zero grants for the API roles
  for t in select unnest(array['student_credentials', 'roster_private', 'student_sessions', 'instructor_ai_keys', 'instructor_backup_codes',
                               'rate_limits', 'security_events', 'admin_vault_credentials', 'swap_notifications']) as name loop
    perform tt.ok(not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.name)
                  and not has_table_privilege('anon', 'public.' || t.name, 'select,insert,update,delete')
                  and not has_table_privilege('authenticated', 'public.' || t.name, 'select,insert,update,delete')
                  and not has_table_privilege('anon', 'public.' || t.name, 'select')
                  and not has_table_privilege('authenticated', 'public.' || t.name, 'select'), 'secret table ' || t.name || ': no policy, no grants');
  end loop;
  -- API roles: SELECT only, never write privileges; anon only the public legal pointer
  select string_agg(distinct g.table_name || ':' || g.privilege_type || ':' || g.grantee, ', ') into v_bad
    from information_schema.role_table_grants g
   where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated') and g.privilege_type <> 'SELECT';
  perform tt.ok(v_bad is null, 'anon and authenticated hold no write privileges on any table' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(distinct g.table_name, ', ') into v_bad from information_schema.role_table_grants g
   where g.table_schema = 'public' and g.grantee = 'anon' and g.table_name <> 'site_legal_current';
  perform tt.ok(v_bad is null, 'anon can read only site_legal_current' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(c.relname, ', ') into v_bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, 'select')
     and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname);
  perform tt.ok(v_bad is null, 'every table readable by authenticated has a policy' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(c.relname, ', ') into v_bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'S' and (has_sequence_privilege('anon', c.oid, 'usage') or has_sequence_privilege('authenticated', c.oid, 'usage'));
  perform tt.ok(v_bad is null, 'API roles have no sequence privileges');
  perform tt.eq((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'), 0, 'no functions live in the public schema');

  -- app functions ---------------------------------------------------------------------------------------
  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app';
  perform tt.ok(v_n > 150, format('%s functions in schema app', v_n));
  select string_agg(p.proname, ', ') into v_bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('app', 'authz') and not (p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c in ('search_path=""', 'search_path=')));
  perform tt.ok(v_bad is null, 'every app/authz function is SECURITY DEFINER with search_path set' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(p.proname, ', ') into v_bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
  perform tt.ok(v_bad is null, 'no app function is executable by anon or authenticated' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(p.proname, ', ') into v_bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
         lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where n.nspname = 'app' and a.grantee = 0 and a.privilege_type = 'EXECUTE';
  perform tt.ok(v_bad is null, 'no app function is executable by PUBLIC' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(p.proname, ', ') into v_bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'authz' and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'));
  perform tt.ok(v_bad is null, 'authz helpers: authenticated yes, anon no');
  perform tt.ok(not has_schema_privilege('anon', 'app', 'usage') and not has_schema_privilege('authenticated', 'app', 'usage'), 'anon and authenticated have no USAGE on schema app');
  perform tt.ok(not has_schema_privilege('anon', 'authz', 'usage') and has_schema_privilege('authenticated', 'authz', 'usage'), 'authz schema: authenticated only');

  -- app_edge: execute on entry points only, no table access ---------------------------------------------
  perform tt.ok((select not rolcanlogin from pg_roles where rolname = 'app_edge'), 'app_edge is NOLOGIN in the migration');
  perform tt.ok(has_schema_privilege('app_edge', 'app', 'usage'), 'app_edge has USAGE on schema app');
  select string_agg(c.relname, ', ') into v_bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v') and has_table_privilege('app_edge', c.oid, 'select,insert,update,delete');
  perform tt.ok(v_bad is null, 'app_edge has no table privileges' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(p.proname, ', ') into v_bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname in ('book_core', 'move_booking', 'release_booking', 'promote_waitlist', 'check_pin', 'require_student', 'assert_owner',
         'assert_instructor', 'assert_super', 'resolve_submit_code', 'issue_claim_code', 'sync_slot_status', 'fail', 'own_student', 'own_booking', 'upsert_submit_code')
     and has_function_privilege('app_edge', p.oid, 'execute');
  perform tt.ok(v_bad is null, 'app_edge cannot call internal building blocks that take an unchecked identity' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(p.proname, ', ') into v_bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and (p.proname like 'trg\_%' or p.proname like 'hook\_%' or p.proname like 'job\_%' or p.proname like 'on\_auth%')
     and has_function_privilege('app_edge', p.oid, 'execute');
  perform tt.ok(v_bad is null, 'app_edge cannot call triggers, hooks or cron jobs');
  perform tt.ok(has_function_privilege('supabase_auth_admin', 'app.hook_instructor_whitelist(jsonb)', 'execute')
                and has_function_privilege('supabase_auth_admin', 'app.hook_password_verification(jsonb)', 'execute'), 'supabase_auth_admin can run the auth hooks');
  perform tt.ok(not has_function_privilege('app_edge', 'app.hook_instructor_whitelist(jsonb)', 'execute'), 'app_edge cannot run the auth hooks');
  select string_agg(p.proname, ', ') into v_bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and has_function_privilege('app_edge', p.oid, 'execute') and p.prorettype <> 'jsonb'::regtype and p.proname <> all (v_entry_non_jsonb);
  perform tt.ok(v_bad is null, 'every entry point returns jsonb' || coalesce(' (' || v_bad || ')', ''));
  -- identity checks are present in every entry point
  select string_agg(p.proname, ', ') into v_bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and has_function_privilege('app_edge', p.oid, 'execute')
     and (p.proargnames)[1] = 'p_user' and p.prosrc !~ 'app\.(assert_|own_)';
  perform tt.ok(v_bad is null, 'every p_user RPC asserts ownership or role in SQL' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(p.proname, ', ') into v_bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and has_function_privilege('app_edge', p.oid, 'execute')
     and (p.proargnames)[1] = 'p_token' and p.prosrc !~ 'app\.(require_student|book_slot)' and p.proname <> 'student_logout';
  perform tt.ok(v_bad is null, 'every p_token RPC validates the session in SQL' || coalesce(' (' || v_bad || ')', ''));

  -- structure ---------------------------------------------------------------------------------------------
  select string_agg(table_name || '.' || column_name, ', ') into v_bad from information_schema.columns
   where table_schema = 'public' and data_type = 'timestamp without time zone';
  perform tt.ok(v_bad is null, 'every timestamp column is timestamptz' || coalesce(' (' || v_bad || ')', ''));
  select string_agg(c.table_name, ', ') into v_bad from information_schema.columns c
   where c.table_schema = 'public' and c.column_name = 'updated_at'
     and not exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || c.table_name)::regclass and g.tgname = 'trg_touch_updated_at');
  perform tt.ok(v_bad is null, 'every table with updated_at has the touch trigger' || coalesce(' (' || v_bad || ')', ''));
  perform tt.eq((select count(*)::int from cron.job where jobname in ('release-expired-locks', 'waitlist-sweep', 'cleanup-hourly', 'cleanup-nightly', 'purge-cron-history')), 5, 'five cron jobs are scheduled');
  perform tt.eq((select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
                  and tablename in ('slot_bookings', 'booking_slots', 'pin_reset_requests')), 3, 'realtime publication carries the three instructor tables');
  perform tt.ok(to_regclass('public.student_messages') is null, 'the messages feature is removed');
  perform tt.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname ~ 'message'), 'no messaging functions remain');
  perform tt.ok(not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('student_credentials', 'roster_private', 'student_sessions')), 'no secret table is published to realtime');
  perform tt.ok(exists (select 1 from pg_trigger where tgname = 'on_auth_user_created' and tgrelid = 'auth.users'::regclass), 'the auth.users trigger exists');
  perform tt.ok(exists (select 1 from pg_constraint where conname = 'slot_bookings_slot_key_uk' and condeferrable), 'one-active-booking-per-slot constraint is deferrable');
  perform tt.ok((select count(*) from pg_trigger where tgrelid = 'public.slot_bookings'::regclass and tgname in ('trg_enforce_makeup_capacity', 'trg_booking_sync') and tgenabled = 'O') = 2, 'make-up and slot-sync triggers are enabled');
  perform tt.ok((select count(*) from pg_constraint where contype = 'f' and conrelid in
                  ('public.slot_bookings'::regclass, 'public.peer_feedback'::regclass, 'public.presenter_schedule'::regclass) and array_length(conkey, 1) > 1) >= 5,
                'composite (id, section_id) FKs make cross-section rows impossible');
end $$;

-- app_edge in action
begin;
do $$
declare u uuid := tt.instructor('cat'); n int;
begin
  set local role app_edge;
  perform tt.eq(jsonb_array_length(app.list_public_sections() -> 'sections') >= 0, true, 'app_edge can call an entry point');
  perform tt.expect_err('select * from public.sections', '42501');
  perform tt.expect_err('select count(*) from public.student_credentials', '42501');
  perform tt.expect_err('select app.fail(''PF422'', ''x'')', '42501');
  perform tt.expect_err('select app.book_core(gen_random_uuid(), gen_random_uuid(), null, ''instructor'')', '42501');
  perform tt.expect_err('select app.hook_instructor_whitelist(''{}''::jsonb)', '42501');
  reset role;
  perform tt.eq(app.course_today() = (now() at time zone 'America/New_York')::date, true, 'course_today is the New York date');
end $$;
rollback;
