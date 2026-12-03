-- 1200: slot booking.
-- Lock order everywhere: slot, then student row, then config (the make-up trigger takes config last).
-- Slot status is derived by trigger from active bookings (0900); these functions never set 'booked'.

create function app.booking_json(p_booking uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'booking_id', b.id, 'confirmation_code', b.confirmation_code, 'status', b.status,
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

-- remaining make-up places per original type, as [{original_speech_type_id, name, limit, used, remaining}]
create function app.makeup_remaining(p_section uuid, p_type uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'original_speech_type_id', l.original_speech_type_id, 'name', o.name,
           'limit', l.max_bookings, 'used', u.n, 'remaining', greatest(l.max_bookings - u.n, 0))
           order by o.sort_order, o.name), '[]'::jsonb)
    from public.slot_booking_config g
    join public.makeup_capacity_limits l on l.config_id = g.id
    join public.speech_types o on o.id = l.original_speech_type_id
    cross join lateral (select count(*)::int n from public.slot_bookings b
                         where b.section_id = g.section_id and b.speech_type_id = g.speech_type_id
                           and b.status = 'active' and b.original_speech_type_id = l.original_speech_type_id) u
   where g.section_id = p_section and g.speech_type_id = p_type $$;

create function app.get_picker(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c app.student_ctx; r record; v_items jsonb := '[]'::jsonb; v_state text; v_open int; v_mine jsonb; v_rem jsonb;
begin
  c := app.require_student(p_token);
  for r in
    select g.id as cfg_id, g.speech_type_id, g.opens_at, g.closes_at, g.max_slots_per_student, g.allow_multi_slot,
           g.hold_seconds, g.sequential_day_lock, t.name, t.is_makeup, t.sort_order
      from public.slot_booking_config g join public.speech_types t on t.id = g.speech_type_id
     where g.section_id = c.section_id and g.enabled
     order by t.sort_order, t.name
  loop
    select count(*) into v_open from public.booking_slots s
     where s.section_id = c.section_id and s.speech_type_id = r.speech_type_id and s.slot_date >= app.course_today()
       and (s.status = 'available' or (s.status = 'locked' and s.lock_expires_at <= now()));
    select coalesce(jsonb_agg(app.booking_json(b.id) order by b.created_at), '[]'::jsonb) into v_mine
      from public.slot_bookings b
     where b.student_id = c.student_id and b.speech_type_id = r.speech_type_id and b.status = 'active';
    v_rem := case when r.is_makeup then app.makeup_remaining(c.section_id, r.speech_type_id) end;
    v_state := case
      when not r.is_makeup and jsonb_array_length(v_mine) >= case when r.allow_multi_slot then r.max_slots_per_student else 1 end
        then 'booked'
      when now() < r.opens_at then 'upcoming'
      when now() >= r.closes_at then 'closed'
      when v_open = 0 then 'full'
      when r.is_makeup and not exists (select 1 from jsonb_array_elements(v_rem) e where (e ->> 'remaining')::int > 0)
        then 'full'
      else 'open' end;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'speech_type_id', r.speech_type_id, 'name', r.name, 'is_makeup', r.is_makeup, 'state', v_state,
      'opens_at', r.opens_at, 'closes_at', r.closes_at, 'open_slots', v_open, 'my_bookings', v_mine,
      'max_slots_per_student', r.max_slots_per_student, 'allow_multi_slot', r.allow_multi_slot,
      'hold_seconds', r.hold_seconds, 'sequential_day_lock', r.sequential_day_lock,
      'makeup_remaining', coalesce(v_rem, '[]'::jsonb)));
  end loop;
  return jsonb_build_object('types', v_items, 'server_now', now());
end $$;

create function app.get_slots(p_token text, p_type uuid) returns jsonb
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
    'server_now', now());
end $$;

-- Atomic hold. The UPDATE ... WHERE is the compare-and-set: in READ COMMITTED a loser blocks on the
-- winner's row lock, re-evaluates the WHERE on the new row version, matches 0 rows and gets slot_taken.
create function app.lock_slot(p_token text, p_slot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c app.student_ctx; s public.booking_slots; g public.slot_booking_config;
  v_exp timestamptz; v_held int; v_booked int;
begin
  c := app.require_student(p_token);
  select * into s from public.booking_slots where id = p_slot and section_id = c.section_id;
  if s.id is null then perform app.fail('PF404', 'slot_not_found'); end if;
  select * into g from public.slot_booking_config where section_id = s.section_id and speech_type_id = s.speech_type_id;
  if not app.cfg_open(g) then perform app.fail('PF423', 'booking_closed'); end if;
  if s.slot_date < app.course_today() then perform app.fail('PF422', 'slot_in_past'); end if;

  if g.allow_multi_slot then
    select count(*) into v_held from public.booking_slots
     where locked_by_session_id = c.session_id and status = 'locked' and lock_expires_at > now()
       and speech_type_id = s.speech_type_id and id <> p_slot;
    select count(*) into v_booked from public.slot_bookings
     where student_id = c.student_id and status = 'active' and speech_type_id = s.speech_type_id;
    if v_held + v_booked >= g.max_slots_per_student then perform app.fail('PF409', 'too_many_holds'); end if;
  end if;

  update public.booking_slots x
     set status = 'locked', locked_by_student_id = c.student_id, locked_by_session_id = c.session_id,
         locked_at = now(), lock_expires_at = now() + make_interval(secs => g.hold_seconds)
   where x.id = p_slot
     and (x.status = 'available'
          or (x.status = 'locked' and (x.lock_expires_at <= now() or x.locked_by_student_id = c.student_id)))
  returning x.lock_expires_at into v_exp;
  if v_exp is null then perform app.fail('PF409', 'slot_taken'); end if;

  if not g.allow_multi_slot then       -- single-slot mode: moving the hold releases the previous one
    update public.booking_slots set status = 'available', locked_by_student_id = null, locked_by_session_id = null,
           locked_at = null, lock_expires_at = null
     where locked_by_session_id = c.session_id and status = 'locked' and id <> p_slot
       and speech_type_id = s.speech_type_id;
  end if;
  return jsonb_build_object('ok', true, 'slot_id', p_slot, 'lock_expires_at', v_exp, 'server_now', now());
end $$;

create function app.unlock_slot(p_token text, p_slot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; v_id uuid;
begin
  c := app.require_student(p_token);
  update public.booking_slots set status = 'available', locked_by_student_id = null, locked_by_session_id = null,
         locked_at = null, lock_expires_at = null
   where id = p_slot and section_id = c.section_id and status = 'locked' and locked_by_session_id = c.session_id
  returning id into v_id;
  if v_id is not null then perform app.promote_waitlist(v_id); end if;
  return jsonb_build_object('ok', true, 'released', v_id is not null, 'server_now', now());
end $$;

create function app.unlock_all_session(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; r record; n int := 0;
begin
  c := app.require_student(p_token);
  for r in update public.booking_slots set status = 'available', locked_by_student_id = null,
              locked_by_session_id = null, locked_at = null, lock_expires_at = null
            where locked_by_session_id = c.session_id and status = 'locked' returning id
  loop
    perform app.promote_waitlist(r.id);
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'released', n, 'server_now', now());
end $$;

-- ---------------------------------------------------------------------------------------------
-- One booking core for every writer. p_source: student | instructor | auto_assign | waitlist.
-- instructor and auto_assign skip the window and per-student rules but still pass through the
-- triggers and constraints (make-up capacity, one active booking per slot).
create function app.book_core(p_student uuid, p_slot uuid, p_original uuid, p_source text, p_session uuid default null)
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
    if not t.is_makeup then
      select count(*) into v_n from public.slot_bookings
       where student_id = p_student and speech_type_id = s.speech_type_id and status = 'active';
      v_max := case when g.allow_multi_slot then g.max_slots_per_student else 1 end;
      if v_n >= v_max then
        perform app.fail('PF409', 'max_slots_reached');
      end if;
    end if;
    if g.sequential_day_lock and p_source = 'student' and exists (
         select 1 from public.booking_slots e
          where e.section_id = s.section_id and e.speech_type_id = s.speech_type_id
            and e.slot_date < s.slot_date and e.slot_date >= app.course_today()
            and (e.status = 'available' or (e.status = 'locked' and e.lock_expires_at <= now()))) then
      perform app.fail('PF409', 'earlier_days_open');
    end if;
  end if;

  if not t.is_makeup and p_original is not null then
    perform app.fail('PF422', 'original_type_only_for_makeup');
  end if;
  insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, original_speech_type_id,
                                    confirmation_code, booked_by)
  values (p_slot, s.section_id, s.speech_type_id, p_student, p_original, app.new_confirmation_code(), p_source)
  returning * into b;                                    -- 3. config (make-up trigger); trigger marks the slot booked
  update public.swap_waitlist set status = 'fulfilled', resolved_at = now()
   where student_id = p_student and speech_type_id = s.speech_type_id and status = 'waiting' and current_booking_id is null;
  return b;
end $$;

create function app.book_slot(p_token text, p_slot uuid, p_original uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; b public.slot_bookings;
begin
  c := app.require_student(p_token);
  if not exists (select 1 from public.booking_slots where id = p_slot and section_id = c.section_id) then
    perform app.fail('PF404', 'slot_not_found');         -- BOLA guard: the slot must be in the caller's section
  end if;
  b := app.book_core(c.student_id, p_slot, p_original, 'student', c.session_id);
  return jsonb_build_object('ok', true, 'booking', app.booking_json(b.id), 'booking_id', b.id,
                            'confirmation_code', b.confirmation_code, 'server_now', now());
end $$;

create function app.book_makeup(p_token text, p_slot uuid, p_original uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_original is null then perform app.fail('PF422', 'makeup_requires_one_original_type'); end if;
  if not exists (select 1 from public.booking_slots s join public.speech_types t on t.id = s.speech_type_id
                  where s.id = p_slot and t.is_makeup) then
    perform app.fail('PF422', 'not_a_makeup_slot');
  end if;
  return app.book_slot(p_token, p_slot, p_original);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Cancel and move
create function app.release_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.slot_bookings;
begin
  select * into b from public.slot_bookings where id = p_booking and status = 'active' for update;
  if b.id is null then perform app.fail('PF404', 'booking_not_found'); end if;
  update public.slot_bookings set status = 'cancelled', cancelled_at = now() where id = p_booking;   -- trigger frees the slot
  update public.swap_waitlist set status = 'left', resolved_at = now()
   where current_booking_id = p_booking and status = 'waiting';
  perform app.promote_waitlist(b.slot_id);
end $$;

create function app.cancel_booking(p_token text, p_booking uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; b public.slot_bookings; g public.slot_booking_config;
begin
  c := app.require_student(p_token);
  select * into b from public.slot_bookings where id = p_booking and student_id = c.student_id and status = 'active';
  if b.id is null then perform app.fail('PF404', 'booking_not_found'); end if;
  select * into g from public.slot_booking_config where section_id = b.section_id and speech_type_id = b.speech_type_id;
  if not app.cfg_open(g) then perform app.fail('PF423', 'booking_closed'); end if;
  perform app.release_booking(p_booking);
  return jsonb_build_object('ok', true, 'server_now', now());
end $$;

create function app.move_booking(p_booking uuid, p_new_slot uuid, p_source text, p_session uuid default null,
                                 p_original uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.slot_bookings; ns public.booking_slots; g public.slot_booking_config; v_old uuid;
begin
  select * into b from public.slot_bookings where id = p_booking and status = 'active' for update;
  if b.id is null then perform app.fail('PF404', 'booking_not_found'); end if;
  v_old := b.slot_id;
  if v_old = p_new_slot then perform app.fail('PF422', 'same_slot'); end if;
  perform 1 from public.booking_slots where id in (v_old, p_new_slot) order by id for update;   -- ordered: no deadlock between movers
  select * into ns from public.booking_slots where id = p_new_slot;
  if ns.id is null or ns.section_id <> b.section_id or ns.speech_type_id <> b.speech_type_id then
    perform app.fail('PF404', 'slot_not_found');
  end if;
  if not (ns.status = 'available'
          or (ns.status = 'locked' and (ns.lock_expires_at <= now() or p_source = 'instructor'
                                        or ns.locked_by_student_id = b.student_id))) then
    perform app.fail('PF409', 'slot_taken');
  end if;
  if p_source = 'student' then
    select * into g from public.slot_booking_config where section_id = b.section_id and speech_type_id = b.speech_type_id;
    if not app.cfg_open(g) then perform app.fail('PF423', 'booking_closed'); end if;
    if ns.slot_date < app.course_today() then perform app.fail('PF422', 'slot_in_past'); end if;
    if g.sequential_day_lock and exists (
         select 1 from public.booking_slots e
          where e.section_id = ns.section_id and e.speech_type_id = ns.speech_type_id
            and e.slot_date < ns.slot_date and e.slot_date >= app.course_today() and e.id <> v_old
            and (e.status = 'available' or (e.status = 'locked' and e.lock_expires_at <= now()))) then
      perform app.fail('PF409', 'earlier_days_open');
    end if;
  end if;
  -- composite FK and the make-up trigger re-validate; the sync trigger marks new slot booked, old slot available
  update public.slot_bookings
     set slot_id = p_new_slot, original_speech_type_id = coalesce(p_original, original_speech_type_id)
   where id = p_booking;
  perform app.promote_waitlist(v_old);
end $$;

create function app.reschedule_booking(p_token text, p_booking uuid, p_new_slot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx;
begin
  c := app.require_student(p_token);
  if not exists (select 1 from public.slot_bookings where id = p_booking and student_id = c.student_id and status = 'active') then
    perform app.fail('PF404', 'booking_not_found');
  end if;
  perform app.move_booking(p_booking, p_new_slot, 'student', c.session_id);
  return jsonb_build_object('ok', true, 'booking', app.booking_json(p_booking), 'server_now', now());
end $$;

-- ---------------------------------------------------------------------------------------------
-- Waitlist mover: used by cancel, reschedule, admin cancel/move, unlock, lock expiry and the sweep.
-- Promotes first-come by created_at, only while the booking window is open (after the deadline,
-- auto-assign takes over). A swap promotion frees the swapper's old slot, so the loop continues on it.
create function app.promote_waitlist(p_slot uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_cur uuid := p_slot; v_next uuid; v_retry boolean; v_n int := 0;
  s public.booking_slots; w public.swap_waitlist; o public.slot_bookings;
begin
  loop
    select * into s from public.booking_slots where id = v_cur for update;
    exit when s.id is null or s.status <> 'available' or s.slot_date < app.course_today();
    perform 1 from public.slot_booking_config
     where section_id = s.section_id and speech_type_id = s.speech_type_id and enabled
       and now() >= opens_at and now() < closes_at;
    exit when not found;
    select * into w from public.swap_waitlist x
     where x.section_id = s.section_id and x.speech_type_id = s.speech_type_id and x.status = 'waiting'
       and (x.desired_date is null or x.desired_date = s.slot_date)
     order by x.created_at, x.id for update skip locked limit 1;
    exit when w.id is null;
    v_next := null; v_retry := false;
    begin
      if w.current_booking_id is not null then
        select * into o from public.slot_bookings where id = w.current_booking_id and status = 'active' for update;
        if o.id is null then perform app.fail('PF410', 'stale_waiter'); end if;
        update public.slot_bookings set slot_id = s.id where id = o.id;      -- FK + make-up trigger re-validate
        v_next := o.slot_id;                                                  -- their old slot is now free: chain
      else
        perform app.book_core(w.student_id, s.id, null, 'waitlist', null);   -- same rules as a normal booking
      end if;
      update public.swap_waitlist set status = 'promoted', resolved_at = now(), promoted_slot_id = s.id where id = w.id;
      insert into public.swap_notifications (student_id, section_id, kind, payload)
      values (w.student_id, s.section_id, 'waitlist_promoted',
              jsonb_build_object('slot_id', s.id, 'date', s.slot_date, 'slot_number', s.slot_number));
      v_n := v_n + 1;
    exception when sqlstate 'PF403' or sqlstate 'PF404' or sqlstate 'PF409' or sqlstate 'PF410'
                 or sqlstate 'PF422' or sqlstate 'PF423' then
      update public.swap_waitlist set status = 'expired', resolved_at = now() where id = w.id;   -- rule failure: drop this waiter
      v_retry := true;
    end;
    continue when v_retry;
    exit when v_next is null;
    v_cur := v_next;
  end loop;
  return v_n;
end $$;

create function app.join_waitlist(p_token text, p_type uuid, p_desired_date date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c app.student_ctx; g public.slot_booking_config; t public.speech_types; b public.slot_bookings;
  v_id uuid; v_date date;
begin
  c := app.require_student(p_token);
  select * into t from public.speech_types where id = p_type;
  if t.id is null then perform app.fail('PF404', 'speech_type_not_found'); end if;
  if t.is_makeup then perform app.fail('PF422', 'waitlist_not_for_makeup'); end if;   -- capacity is the make-up gate
  select * into g from public.slot_booking_config where section_id = c.section_id and speech_type_id = p_type;
  if not app.cfg_open(g) then perform app.fail('PF423', 'booking_closed'); end if;
  select b2.* into b from public.slot_bookings b2
   where b2.student_id = c.student_id and b2.speech_type_id = p_type and b2.status = 'active'
   order by b2.created_at limit 1;
  if b.id is not null then
    if p_desired_date is null then perform app.fail('PF422', 'desired_date_required'); end if;
    select slot_date into v_date from public.booking_slots where id = b.slot_id;
    if v_date = p_desired_date then perform app.fail('PF422', 'already_booked_on_date'); end if;
  end if;
  if p_desired_date is not null and not exists (
       select 1 from public.booking_slots s where s.section_id = c.section_id and s.speech_type_id = p_type
          and s.slot_date = p_desired_date and s.slot_date >= app.course_today()) then
    perform app.fail('PF422', 'no_slots_on_date');
  end if;
  begin
    insert into public.swap_waitlist (section_id, speech_type_id, student_id, desired_date, current_booking_id)
    values (c.section_id, p_type, c.student_id, p_desired_date, b.id)
    returning id into v_id;
  exception when unique_violation then
    perform app.fail('PF409', 'already_waiting');
  end;
  return jsonb_build_object('ok', true, 'waitlist_id', v_id,
    'position', (select count(*) from public.swap_waitlist x
                  where x.section_id = c.section_id and x.speech_type_id = p_type and x.status = 'waiting'
                    and (x.created_at, x.id) <= (select (y.created_at, y.id) from public.swap_waitlist y where y.id = v_id)),
    'server_now', now());
end $$;

create function app.leave_waitlist(p_token text, p_waitlist uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.student_ctx; n int;
begin
  c := app.require_student(p_token);
  update public.swap_waitlist set status = 'left', resolved_at = now()
   where id = p_waitlist and student_id = c.student_id and status = 'waiting';
  get diagnostics n = row_count;
  if n = 0 then perform app.fail('PF404', 'waitlist_entry_not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

create function app.my_waitlists(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx;
begin
  c := app.require_student(p_token);
  return jsonb_build_object('waitlists', coalesce((
    select jsonb_agg(jsonb_build_object(
             'waitlist_id', w.id, 'speech_type_id', w.speech_type_id, 'speech_type', t.name,
             'desired_date', w.desired_date, 'current_booking_id', w.current_booking_id, 'created_at', w.created_at,
             'position', (select count(*) from public.swap_waitlist x
                           where x.section_id = w.section_id and x.speech_type_id = w.speech_type_id
                             and x.status = 'waiting' and (x.created_at, x.id) <= (w.created_at, w.id)))
             order by w.created_at)
      from public.swap_waitlist w join public.speech_types t on t.id = w.speech_type_id
     where w.student_id = c.student_id and w.status = 'waiting'), '[]'::jsonb), 'server_now', now());
end $$;

create function app.get_my_bookings(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx;
begin
  c := app.require_student(p_token);
  return jsonb_build_object(
    'active', coalesce((select jsonb_agg(app.booking_json(b.id) order by s.slot_date, s.slot_number)
                          from public.slot_bookings b join public.booking_slots s on s.id = b.slot_id
                         where b.student_id = c.student_id and b.status = 'active'), '[]'::jsonb),
    'cancelled', coalesce((select jsonb_agg(app.booking_json(x.id) order by x.cancelled_at desc)
                             from (select id, cancelled_at from public.slot_bookings
                                    where student_id = c.student_id and status = 'cancelled'
                                    order by cancelled_at desc limit 10) x), '[]'::jsonb),
    'server_now', now());
end $$;

-- own bookings only (an unknown code and somebody else's code answer the same)
create function app.lookup_booking(p_token text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.student_ctx; v_id uuid;
begin
  c := app.require_student(p_token);
  select id into v_id from public.slot_bookings
   where confirmation_code = upper(btrim(coalesce(p_code, ''))) and student_id = c.student_id;
  if v_id is null then perform app.fail('PF404', 'booking_not_found'); end if;
  return jsonb_build_object('booking', app.booking_json(v_id), 'server_now', now());
end $$;
