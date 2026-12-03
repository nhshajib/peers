-- 1900: cleanup jobs (pg_cron, UTC). Correctness never depends on cron: lock_slot and book_core already treat an
-- expired hold as free. Cron tidies up and promotes waiters.

create function app.job_release_expired_locks() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id from public.booking_slots where status = 'locked' and lock_expires_at <= now() order by id for update skip locked loop
    update public.booking_slots set status = 'available', locked_by_student_id = null, locked_by_session_id = null,
           locked_at = null, lock_expires_at = null where id = r.id;
    perform app.promote_waitlist(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- safety net: any available slot with a matching waiter gets promoted
create function app.job_waitlist_sweep() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select distinct s.id from public.booking_slots s
             join public.swap_waitlist w on w.section_id = s.section_id and w.speech_type_id = s.speech_type_id
              and w.status = 'waiting' and (w.desired_date is null or w.desired_date = s.slot_date)
            where s.status = 'available' and s.slot_date >= app.course_today() loop
    n := n + app.promote_waitlist(r.id);
  end loop;
  return n;
end $$;

create function app.job_cleanup_hourly() returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.access_codes set active = false where active and expires_at < now();
  delete from public.access_codes where expires_at < now() - interval '30 days';
  delete from public.student_sessions where expires_at < now() - interval '1 day' or revoked_at < now() - interval '1 day';
  delete from public.rate_limits where window_start < now() - interval '7 days' and coalesce(blocked_until, '-infinity'::timestamptz) < now();
  -- after the deadline nothing moves students silently (auto-assign takes over)
  update public.swap_waitlist w set status = 'expired', resolved_at = now()
   where w.status = 'waiting' and exists (select 1 from public.slot_booking_config g
          where g.section_id = w.section_id and g.speech_type_id = w.speech_type_id and g.closes_at < now());
end $$;

create function app.job_cleanup_nightly() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  delete from public.security_events where at < now() - interval '180 days';
  delete from public.swap_notifications where read_at < now() - interval '90 days';
  update public.student_credentials set failed_count = 0, locked_until = null where locked_until < now() - interval '1 day';
  -- drift repair: slot status must match its active booking (the trigger keeps this true; this is a belt and braces check)
  for r in select s.id from public.booking_slots s
            where (s.status <> 'booked' and exists (select 1 from public.slot_bookings b where b.slot_id = s.id and b.status = 'active'))
               or (s.status = 'booked' and not exists (select 1 from public.slot_bookings b where b.slot_id = s.id and b.status = 'active')) loop
    perform app.sync_slot_status(r.id);
  end loop;
end $$;

select cron.schedule('release-expired-locks', '* * * * *',   $$select app.job_release_expired_locks()$$);
select cron.schedule('waitlist-sweep',        '*/5 * * * *', $$select app.job_waitlist_sweep()$$);
select cron.schedule('cleanup-hourly',        '7 * * * *',   $$select app.job_cleanup_hourly()$$);
select cron.schedule('cleanup-nightly',       '15 7 * * *',  $$select app.job_cleanup_nightly()$$);
select cron.schedule('purge-cron-history',    '0 4 * * *',   $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
