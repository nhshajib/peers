-- 1800: realtime. Instructors subscribe with postgres_changes (RLS filters rows to their sections).
-- Students get broadcast only (triggers in 0900 call realtime.send with no PII).

do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['slot_bookings', 'booking_slots', 'student_messages', 'pin_reset_requests'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
