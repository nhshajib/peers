-- get_slots also returns how many students wait for each date (waitlist_counts: {"YYYY-MM-DD": n}),
-- so a full date can say "Full, 3 on the waitlist". Counts only; no names or ids.

create or replace function app.get_slots(p_token text, p_type uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx; g public.slot_booking_config; t public.speech_types;
begin
  c := app.require_student(p_token);
  select * into g from public.slot_booking_config where section_id = c.section_id and speech_type_id = p_type;
  if not app.cfg_open(g) then
    perform app.fail('PF423', 'booking_closed');
  end if;
  select * into t from public.speech_types where id = p_type;
  return jsonb_build_object(
    'speech_type_id', p_type, 'speech_type', t.name, 'is_makeup', t.is_makeup,
    'config', jsonb_build_object('opens_at', g.opens_at, 'closes_at', g.closes_at,
              'max_slots_per_student', g.max_slots_per_student, 'allow_multi_slot', g.allow_multi_slot,
              'hold_seconds', g.hold_seconds, 'sequential_day_lock', g.sequential_day_lock),
    'slots', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'slot_date', s.slot_date, 'slot_number', s.slot_number,
               'status', case when s.status = 'locked' and s.lock_expires_at <= now() then 'available' else s.status end,
               'held_by_me', s.status = 'locked' and s.lock_expires_at > now() and s.locked_by_student_id = c.student_id,
               'lock_expires_at', case when s.status = 'locked' and s.lock_expires_at > now()
                                        and s.locked_by_student_id = c.student_id then s.lock_expires_at end,
               'booked_by_me', exists (select 1 from public.slot_bookings b
                                        where b.slot_id = s.id and b.status = 'active' and b.student_id = c.student_id))
               order by s.slot_date, s.slot_number)
        from public.booking_slots s
       where s.section_id = c.section_id and s.speech_type_id = p_type and s.slot_date >= app.course_today()), '[]'::jsonb),
    'my_bookings', coalesce((select jsonb_agg(app.booking_json(b.id) order by b.created_at)
                               from public.slot_bookings b
                              where b.student_id = c.student_id and b.speech_type_id = p_type and b.status = 'active'), '[]'::jsonb),
    'makeup_remaining', case when t.is_makeup then app.makeup_remaining(c.section_id, p_type) else '[]'::jsonb end,
    'waitlist_counts', coalesce((select jsonb_object_agg(w.desired_date, w.n)
                                   from (select desired_date, count(*) n from public.swap_waitlist
                                          where section_id = c.section_id and speech_type_id = p_type and status = 'waiting'
                                            and desired_date >= app.course_today()
                                          group by desired_date) w), '{}'::jsonb),
    'server_now', now());
end $$;

