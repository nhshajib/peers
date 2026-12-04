-- Owner decisions (2026-12-04):
-- 1. Peer feedback is released to the presenter as soon as it is submitted. Instructors can still hide a response
--    or un-release it (feedback_release with p_release = false); new rows simply start released.
-- 2. Booking confirmation codes are removed completely: the column, its generator, lookup_booking, and the code in
--    booking_json / book_slot results. A booking is identified by its id only.

alter table public.peer_feedback alter column feedback_released set default true;
alter table public.peer_feedback alter column released_at set default now();
update public.peer_feedback set feedback_released = true, released_at = coalesce(released_at, now())
 where not feedback_released;

create or replace function app.book_core(p_student uuid, p_slot uuid, p_original uuid, p_source text, p_session uuid default null)
returns public.slot_bookings language plpgsql security definer set search_path = '' as $$
declare
  s public.booking_slots; g public.slot_booking_config; t public.speech_types; b public.slot_bookings;
  v_admin boolean := p_source in ('instructor', 'auto_assign'); v_n int; v_max int; v_ok boolean;
begin
  select * into s from public.booking_slots where id = p_slot for update;                       -- 1. slot
  if s.id is null then perform app.fail('PF404', 'slot_not_found'); end if;
  perform 1 from public.students_roster                                                          -- 2. student
   where id = p_student and section_id = s.section_id and is_active for no key update;
  if not found then perform app.fail('PF403', 'student_not_in_section'); end if;
  select * into g from public.slot_booking_config where section_id = s.section_id and speech_type_id = s.speech_type_id;
  select * into t from public.speech_types where id = s.speech_type_id;

  v_ok := s.status = 'available'
          or (s.status = 'locked' and (s.lock_expires_at <= now() or v_admin or s.locked_by_student_id = p_student));
  if not v_ok then perform app.fail('PF409', 'slot_taken'); end if;

  if not v_admin then
    if not app.cfg_open(g) then perform app.fail('PF423', 'booking_closed'); end if;
    if s.slot_date < app.course_today() then perform app.fail('PF422', 'slot_in_past'); end if;
    if g.sequential_day_lock and p_source = 'student' and exists (
         select 1 from public.booking_slots e
          where e.section_id = s.section_id and e.speech_type_id = s.speech_type_id
            and e.slot_date < s.slot_date and e.slot_date >= app.course_today()
            and (e.status = 'available' or (e.status = 'locked' and e.lock_expires_at <= now()))) then
      perform app.fail('PF409', 'earlier_days_open');
    end if;
  end if;
  -- the per-student cap applies to every regular booking, whoever writes it (the window and day rules above do not)
  if not t.is_makeup then
    select count(*) into v_n from public.slot_bookings
     where student_id = p_student and speech_type_id = s.speech_type_id and status = 'active';
    v_max := case when g.allow_multi_slot then g.max_slots_per_student else 1 end;
    if v_n >= v_max then
      perform app.fail('PF409', 'max_slots_reached');
    end if;
  end if;

  if not t.is_makeup and p_original is not null then
    perform app.fail('PF422', 'original_type_only_for_makeup');
  end if;
  insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, original_speech_type_id,
                                    booked_by)
  values (p_slot, s.section_id, s.speech_type_id, p_student, p_original, p_source)
  returning * into b;                                    -- 3. config (make-up trigger); trigger marks the slot booked
  update public.swap_waitlist set status = 'fulfilled', resolved_at = now()
   where student_id = p_student and speech_type_id = s.speech_type_id and status = 'waiting' and current_booking_id is null;
  return b;
end $$;

create or replace function app.booking_json(p_booking uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'booking_id', b.id, 'status', b.status,
    'speech_type_id', b.speech_type_id, 'speech_type', t.name,
    'slot_id', b.slot_id, 'slot_date', s.slot_date, 'slot_number', s.slot_number,
    'original_speech_type_id', b.original_speech_type_id,
    'missed_speech_types', case when o.id is null then '[]'::jsonb else jsonb_build_array(o.name) end,
    'booked_by', b.booked_by, 'created_at', b.created_at, 'cancelled_at', b.cancelled_at)
    from public.slot_bookings b
    join public.booking_slots s on s.id = b.slot_id
    join public.speech_types t on t.id = b.speech_type_id
    left join public.speech_types o on o.id = b.original_speech_type_id
   where b.id = p_booking $$;

create or replace function app.book_slot(p_token text, p_slot uuid, p_original uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; b public.slot_bookings;
begin
  c := app.require_student(p_token);
  if not exists (select 1 from public.booking_slots where id = p_slot and section_id = c.section_id) then
    perform app.fail('PF404', 'slot_not_found');         -- BOLA guard: the slot must be in the caller's section
  end if;
  b := app.book_core(c.student_id, p_slot, p_original, 'student', c.session_id);
  return jsonb_build_object('ok', true, 'booking', app.booking_json(b.id), 'booking_id', b.id,
                            'server_now', now());
end $$;

drop function app.lookup_booking(text, text);
alter table public.slot_bookings drop column confirmation_code;
drop function app.new_confirmation_code();
