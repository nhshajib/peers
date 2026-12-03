-- 0800: privileges and row level security.
-- RLS is on for every public table. anon and authenticated get NO table privileges except the
-- explicit SELECT grants below, and there is no INSERT/UPDATE/DELETE policy anywhere: a browser can
-- never write a table. All writes go through app.* RPCs (edge function -> app_edge role).
-- Students have no database identity at all. Secret tables have RLS on and zero policies.

-- API roles must not inherit anything from Supabase's default privileges, now or for future tables.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Instructor read access: sections the instructor owns (children carry section_id)
do $$
declare t text;
begin
  foreach t in array array[
    'students_roster', 'presenter_schedule', 'access_codes', 'peer_feedback', 'section_feedback_config',
    'slot_booking_config', 'booking_slots', 'slot_bookings', 'swap_waitlist', 'student_messages',
    'pin_reset_requests', 'name_correction_requests', 'ai_insight_runs'] loop
    execute format('create policy %I on public.%I for select to authenticated using (authz.owns_section(section_id))',
                   t || '_owner_read', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

create policy sections_owner_read on public.sections for select to authenticated
  using (authz.is_instructor() and instructor_id = (select auth.uid()));
grant select on public.sections to authenticated;

create policy makeup_limits_owner_read on public.makeup_capacity_limits for select to authenticated
  using (exists (select 1 from public.slot_booking_config g
                  where g.id = config_id and authz.owns_section(g.section_id)));
grant select on public.makeup_capacity_limits to authenticated;

create policy instructor_profiles_self_read on public.instructor_profiles for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.instructor_profiles to authenticated;

create policy allowed_instructors_read on public.allowed_instructors for select to authenticated
  using (accepted_user_id = (select auth.uid()) or authz.is_super_admin());
grant select on public.allowed_instructors to authenticated;

create policy speech_types_read on public.speech_types for select to authenticated
  using (authz.is_instructor() and (owner_id is null or owner_id = (select auth.uid())));
grant select on public.speech_types to authenticated;

create policy semesters_read on public.semesters for select to authenticated using (authz.is_instructor());
grant select on public.semesters to authenticated;

create policy site_legal_current_public_read on public.site_legal_current for select to anon, authenticated using (true);
grant select on public.site_legal_current to anon, authenticated;

create policy site_legal_versions_admin_read on public.site_legal_versions for select to authenticated
  using (authz.is_super_admin());
grant select on public.site_legal_versions to authenticated;

-- No policy and no grant (service path only): student_credentials, roster_private, student_sessions,
-- instructor_ai_keys, instructor_backup_codes, rate_limits, security_events, admin_vault_credentials,
-- swap_notifications.
