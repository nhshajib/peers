-- 2000: execute privileges. Nobody but the owner can run an app function by default; every ENTRY POINT is
-- granted explicitly to app_edge (and nobody else). Internal building blocks take an unchecked identity
-- (book_core, move_booking, check_pin, ...), triggers, cron jobs and hooks are NOT granted to app_edge.
-- When you add a function, add it to the right side of this list; tests/50_catalog.sql fails if you forget.

revoke execute on all functions in schema app from public, anon, authenticated, app_edge;

do $$
declare
  r record;
  v_internal text[] := array[
    'fail', 'touch_updated_at', 'next_ny_midnight', 'random_code', 'new_confirmation_code', 'default_criteria', 'rl_clear',
    'require_student', 'days_submitted', 'participation_score',
    'assert_instructor', 'assert_super', 'is_super', 'assert_owner',
    'own_student', 'own_feedback', 'own_slot', 'own_booking', 'own_waitlist', 'own_code', 'own_message',
    'own_pin_request', 'own_name_request', 'cfg_open',
    'student_json', 'new_student_session', 'check_pin', 'resolve_submit_code',
    'booking_json', 'makeup_remaining', 'book_core', 'release_booking', 'move_booking', 'promote_waitlist',
    'sync_slot_status', 'issue_claim_code', 'upsert_submit_code'];
begin
  for r in select p.oid::regprocedure as sig, p.proname, p.prorettype = 'trigger'::regtype as is_trigger
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.prokind = 'f' loop
    if r.is_trigger or r.proname = any (v_internal) or r.proname like 'trg\_%' or r.proname like 'hook\_%'
       or r.proname like 'job\_%' or r.proname like 'on\_auth%' then
      continue;
    end if;
    execute format('grant execute on function %s to app_edge', r.sig);
  end loop;
end $$;

grant execute on function app.hook_instructor_whitelist(jsonb), app.hook_password_verification(jsonb) to supabase_auth_admin;
