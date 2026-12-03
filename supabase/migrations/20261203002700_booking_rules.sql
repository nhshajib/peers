-- 2700: booking rules. Review fixes 5 to 10 and the future-slots-only rule for auto-assign.
--   5  a make-up needs NO active regular booking of its original type (PF409 has_regular_booking), for every writer
--   6  a swap promotion fulfils the student's sibling waiting entries for the same booking
--   7  promote_waitlist never waits on a waiter's booking row (skip locked): no more lock-order deadlock with the
--      waiter's own reschedule / admin force swap
--   8  lock_slot enforces max slots, sequential day lock and a 2x hold_seconds cap on refreshing a hold; a single-slot
--      hold move promotes the waitlist for the slot it releases
--   9  lowering a make-up limit no longer freezes existing make-ups (moves, swaps)
--  10  admin booking respects max_slots_per_student for regular types (PF409 max_slots_reached)
-- Every function keeps its signature (create or replace), so the grants from 2000 stay in force.

-- ---------------------------------------------------------------------------------------------
-- Make-up trigger (every writer path). Lock order: slot, student row, then config (taken here, last).
-- An UPDATE that leaves an ACTIVE make-up with the same student, type and original type (a move, a force swap)
-- does not change any count, so it skips the duplicate / regular / capacity checks: a limit lowered below the
-- number of existing make-ups must not freeze them.
create or replace function app.enforce_makeup_booking_capacity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_slot public.booking_slots; v_makeup boolean; v_orig public.speech_types;
  v_cfg uuid; v_limit int; v_used int;
begin
  if new.status <> 'active' then
    return new;
  end if;
  select * into v_slot from public.booking_slots where id = new.slot_id;
  if v_slot.id is null then perform app.fail('PF404', 'slot_not_found'); end if;
  if v_slot.section_id <> new.section_id or v_slot.speech_type_id <> new.speech_type_id then
    perform app.fail('PF422', 'booking_slot_mismatch');
  end if;

  select t.is_makeup into v_makeup from public.speech_types t where t.id = new.speech_type_id;
  if not coalesce(v_makeup, false) then
    if new.original_speech_type_id is not null then
      perform app.fail('PF422', 'original_type_only_for_makeup');
    end if;
    return new;
  end if;

  if new.original_speech_type_id is null then
    perform app.fail('PF422', 'makeup_requires_one_original_type');
  end if;
  select * into v_orig from public.speech_types t where t.id = new.original_speech_type_id;
  if v_orig.id is null or v_orig.is_makeup then
    perform app.fail('PF422', 'invalid_original_type');
  end if;

  if tg_op = 'UPDATE' then
    if old.status = 'active' and old.student_id = new.student_id and old.section_id = new.section_id
       and old.speech_type_id = new.speech_type_id and old.original_speech_type_id is not distinct from new.original_speech_type_id then
      return new;                                                 -- same make-up, only moved
    end if;
  end if;

  select g.id into v_cfg from public.slot_booking_config g
   where g.section_id = new.section_id and g.speech_type_id = new.speech_type_id
   for update;                                                    -- serialisation point
  if v_cfg is null then perform app.fail('PF404', 'booking_not_configured'); end if;

  if exists (select 1 from public.slot_bookings b
              where b.student_id = new.student_id and b.status = 'active' and b.id <> new.id
                and b.speech_type_id = new.speech_type_id
                and b.original_speech_type_id = new.original_speech_type_id) then
    perform app.fail('PF409', 'makeup_duplicate_original_type');
  end if;

  -- blueprint 7.4: a make-up replaces a MISSED speech; a student who still holds the regular booking has not missed it
  if exists (select 1 from public.slot_bookings b
              where b.student_id = new.student_id and b.status = 'active'
                and b.speech_type_id = new.original_speech_type_id) then
    perform app.fail('PF409', 'has_regular_booking');
  end if;

  select l.max_bookings into v_limit from public.makeup_capacity_limits l
   where l.config_id = v_cfg and l.original_speech_type_id = new.original_speech_type_id;
  if v_limit is null then perform app.fail('PF409', 'makeup_type_not_offered'); end if;

  select count(*) into v_used from public.slot_bookings b
   where b.section_id = new.section_id and b.speech_type_id = new.speech_type_id
     and b.status = 'active' and b.original_speech_type_id = new.original_speech_type_id and b.id <> new.id;
  if v_used >= v_limit then perform app.fail('PF409', 'makeup_capacity_full'); end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- book_core: as 1200, plus the instructor path now honours max_slots_per_student for regular types.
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
                                    confirmation_code, booked_by)
  values (p_slot, s.section_id, s.speech_type_id, p_student, p_original, app.new_confirmation_code(), p_source)
  returning * into b;                                    -- 3. config (make-up trigger); trigger marks the slot booked
  update public.swap_waitlist set status = 'fulfilled', resolved_at = now()
   where student_id = p_student and speech_type_id = s.speech_type_id and status = 'waiting' and current_booking_id is null;
  return b;
end $$;

-- ---------------------------------------------------------------------------------------------
-- lock_slot. New checks before the hold is taken: the student's active bookings of the type against the cap
-- (single mode: 1, multi mode: max_slots_per_student; make-ups are capped by the make-up limits instead),
-- sequential_day_lock, and a hold that this student has already extended to 2 x hold_seconds cannot be refreshed again
-- (locked_at keeps the start of the continuous hold; the expiry never goes beyond start + 2 x hold_seconds).
create or replace function app.lock_slot(p_token text, p_slot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c app.student_ctx; s public.booking_slots; g public.slot_booking_config; t public.speech_types; r record;
  v_exp timestamptz; v_held int; v_booked int; v_max int; v_cap interval;
begin
  c := app.require_student(p_token);
  select * into s from public.booking_slots where id = p_slot and section_id = c.section_id;
  if s.id is null then perform app.fail('PF404', 'slot_not_found'); end if;
  select * into g from public.slot_booking_config where section_id = s.section_id and speech_type_id = s.speech_type_id;
  if not app.cfg_open(g) then perform app.fail('PF423', 'booking_closed'); end if;
  if s.slot_date < app.course_today() then perform app.fail('PF422', 'slot_in_past'); end if;
  select * into t from public.speech_types where id = s.speech_type_id;

  select count(*) into v_booked from public.slot_bookings
   where student_id = c.student_id and status = 'active' and speech_type_id = s.speech_type_id;
  v_max := case when g.allow_multi_slot then g.max_slots_per_student else 1 end;
  if not t.is_makeup and v_booked >= v_max then perform app.fail('PF409', 'max_slots_reached'); end if;

  if g.allow_multi_slot then
    select count(*) into v_held from public.booking_slots
     where locked_by_session_id = c.session_id and status = 'locked' and lock_expires_at > now()
       and speech_type_id = s.speech_type_id and id <> p_slot;
    if v_held + v_booked >= g.max_slots_per_student then perform app.fail('PF409', 'too_many_holds'); end if;
  end if;

  if g.sequential_day_lock and exists (
       select 1 from public.booking_slots e
        where e.section_id = s.section_id and e.speech_type_id = s.speech_type_id
          and e.slot_date < s.slot_date and e.slot_date >= app.course_today()
          and (e.status = 'available' or (e.status = 'locked' and e.lock_expires_at <= now()))) then
    perform app.fail('PF409', 'earlier_days_open');
  end if;

  v_cap := make_interval(secs => 2 * g.hold_seconds);
  if s.status = 'locked' and s.locked_by_student_id = c.student_id and s.lock_expires_at > now()
     and now() >= coalesce(s.locked_at, now()) + v_cap then
    perform app.fail('PF409', 'hold_limit_reached');
  end if;

  update public.booking_slots x
     set status = 'locked', locked_by_student_id = c.student_id, locked_by_session_id = c.session_id,
         locked_at = case when x.status = 'locked' and x.locked_by_student_id = c.student_id and x.lock_expires_at > now()
                          then coalesce(x.locked_at, now()) else now() end,
         lock_expires_at = least(now() + make_interval(secs => g.hold_seconds),
                                 case when x.status = 'locked' and x.locked_by_student_id = c.student_id and x.lock_expires_at > now()
                                      then coalesce(x.locked_at, now()) + v_cap else now() + v_cap end)
   where x.id = p_slot
     and (x.status = 'available'
          or (x.status = 'locked' and (x.lock_expires_at <= now() or x.locked_by_student_id = c.student_id)))
  returning x.lock_expires_at into v_exp;
  if v_exp is null then perform app.fail('PF409', 'slot_taken'); end if;

  if not g.allow_multi_slot then       -- single-slot mode: moving the hold releases the previous one
    for r in
      update public.booking_slots set status = 'available', locked_by_student_id = null, locked_by_session_id = null,
             locked_at = null, lock_expires_at = null
       where locked_by_session_id = c.session_id and status = 'locked' and id <> p_slot
         and speech_type_id = s.speech_type_id
      returning id
    loop
      perform app.promote_waitlist(r.id);                         -- the freed slot may be what a waiter is after
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'slot_id', p_slot, 'lock_expires_at', v_exp, 'server_now', now());
end $$;

-- ---------------------------------------------------------------------------------------------
-- Waitlist mover. Lock order is slot, then waiter, then the waiter's booking. Every other writer (move_booking,
-- admin_force_swap, release_booking) takes the BOOKING first and the slot after, so waiting for the waiter's booking
-- while holding the slot was a lock-order inversion (deadlock). The waiter's booking is now taken with SKIP LOCKED:
-- when a concurrent writer is busy with it, this waiter is skipped for this pass (it stays 'waiting'; the next pass or
-- the 5-minute sweep serves it) and the next waiter is tried.
create or replace function app.promote_waitlist(p_slot uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_cur uuid := p_slot; v_next uuid; v_retry boolean; v_n int := 0; v_skip uuid[] := '{}'; v_busy boolean;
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
       and (x.desired_date is null or x.desired_date = s.slot_date) and x.id <> all (v_skip)
     order by x.created_at, x.id for update skip locked limit 1;
    exit when w.id is null;
    v_next := null; v_retry := false; v_busy := false;
    begin
      if w.current_booking_id is not null then
        if not exists (select 1 from public.slot_bookings where id = w.current_booking_id and status = 'active') then
          perform app.fail('PF410', 'stale_waiter');
        end if;
        select * into o from public.slot_bookings where id = w.current_booking_id and status = 'active' for update skip locked;
        if o.id is null then
          v_busy := true;                                                      -- somebody is changing it right now
        else
          update public.slot_bookings set slot_id = s.id where id = o.id;      -- FK + make-up trigger re-validate
          v_next := o.slot_id;                                                  -- their old slot is now free: chain
          update public.swap_waitlist set status = 'fulfilled', resolved_at = now()   -- one booking, one move: the
           where student_id = w.student_id and current_booking_id = o.id               -- sibling entries are done too
             and status = 'waiting' and id <> w.id;
        end if;
      else
        perform app.book_core(w.student_id, s.id, null, 'waitlist', null);   -- same rules as a normal booking
      end if;
      if v_busy then
        v_skip := v_skip || w.id;
        v_retry := true;
      else
        update public.swap_waitlist set status = 'promoted', resolved_at = now(), promoted_slot_id = s.id where id = w.id;
        insert into public.swap_notifications (student_id, section_id, kind, payload)
        values (w.student_id, s.section_id, 'waitlist_promoted',
                jsonb_build_object('slot_id', s.id, 'date', s.slot_date, 'slot_number', s.slot_number));
        v_n := v_n + 1;
      end if;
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

-- ---------------------------------------------------------------------------------------------
-- instructor booking administration: future slots only for auto-assign, no past dates in copies
create or replace function app.copy_booking_settings(p_user uuid, p_source uuid, p_targets uuid[], p_types uuid[] default null,
                                          p_parts text[] default array['rules', 'windows', 'makeup', 'dates_slots']) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_target uuid; g public.slot_booking_config; tg public.slot_booking_config; v_cfg uuid; v_results jsonb := '[]';
  v_slots int; v_cfgs int; v_new int; v_enabled boolean; v_open timestamptz; v_close timestamptz; s record; src_sched boolean;
begin
  perform app.assert_owner(p_user, p_source);
  if p_targets is null or cardinality(p_targets) = 0 then perform app.fail('PF422', 'targets_required'); end if;
  if not (p_parts <@ array['rules', 'windows', 'makeup', 'dates_slots']::text[]) then perform app.fail('PF422', 'invalid_parts'); end if;
  foreach v_target in array p_targets loop
    perform app.assert_owner(p_user, v_target);               -- every target must be the caller's, or nothing runs
  end loop;
  select schedule_enabled into src_sched from public.sections where id = p_source;
  foreach v_target in array p_targets loop
    v_slots := 0; v_cfgs := 0;
    begin
      if v_target = p_source then raise exception 'same_section' using errcode = 'PF422'; end if;
      for g in select * from public.slot_booking_config where section_id = p_source
                and (p_types is null or speech_type_id = any (p_types)) loop
        select * into tg from public.slot_booking_config where section_id = v_target and speech_type_id = g.speech_type_id;
        v_open  := case when 'windows' = any (p_parts) then g.opens_at else tg.opens_at end;
        v_close := case when 'windows' = any (p_parts) then g.closes_at else tg.closes_at end;
        v_enabled := case when 'rules' = any (p_parts) then g.enabled else coalesce(tg.enabled, false) end;
        if v_open is null or v_close is null then v_enabled := false; end if;
        insert into public.slot_booking_config as c (section_id, speech_type_id, enabled, opens_at, closes_at,
               max_slots_per_student, hold_seconds, allow_multi_slot, sequential_day_lock)
        values (v_target, g.speech_type_id, v_enabled, v_open, v_close,
          case when 'rules' = any (p_parts) then g.max_slots_per_student else coalesce(tg.max_slots_per_student, 1) end,
          case when 'rules' = any (p_parts) then g.hold_seconds else coalesce(tg.hold_seconds, 120) end,
          case when 'rules' = any (p_parts) then g.allow_multi_slot else coalesce(tg.allow_multi_slot, false) end,
          case when 'rules' = any (p_parts) then g.sequential_day_lock else coalesce(tg.sequential_day_lock, false) end)
        on conflict (section_id, speech_type_id) do update set
          enabled = excluded.enabled, opens_at = excluded.opens_at, closes_at = excluded.closes_at,
          max_slots_per_student = excluded.max_slots_per_student, hold_seconds = excluded.hold_seconds,
          allow_multi_slot = excluded.allow_multi_slot, sequential_day_lock = excluded.sequential_day_lock
        returning c.id into v_cfg;
        v_cfgs := v_cfgs + 1;
        if 'makeup' = any (p_parts) then
          delete from public.makeup_capacity_limits where config_id = v_cfg;
          insert into public.makeup_capacity_limits (config_id, original_speech_type_id, max_bookings)
          select v_cfg, l.original_speech_type_id, l.max_bookings from public.makeup_capacity_limits l where l.config_id = g.id;
        end if;
        if 'dates_slots' = any (p_parts) then
          for s in
            insert into public.booking_slots (section_id, speech_type_id, slot_date, slot_number)
            select v_target, x.speech_type_id, x.slot_date, x.slot_number from public.booking_slots x
             where x.section_id = p_source and x.speech_type_id = g.speech_type_id
               and x.slot_date >= app.course_today()                   -- past dates are never copied
            on conflict (section_id, speech_type_id, slot_date, slot_number) do nothing
            returning id
          loop
            v_slots := v_slots + 1;
            perform app.promote_waitlist(s.id);
          end loop;
        end if;
      end loop;
      if src_sched then
        perform app.generate_submit_codes_from_schedule(p_user, v_target);
      end if;
      v_results := v_results || jsonb_build_object('section_id', v_target, 'ok', true, 'configs', v_cfgs, 'created_slots', v_slots);
    exception when others then
      v_results := v_results || jsonb_build_object('section_id', v_target, 'ok', false, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('results', v_results, 'server_now', now());
end $$;

create or replace function app.get_auto_assign_eligibility(p_user uuid, p_section uuid, p_type uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g public.slot_booking_config; t public.speech_types; v_e int; v_o int;
begin
  perform app.assert_owner(p_user, p_section);
  select * into t from public.speech_types where id = p_type;
  if t.id is null then perform app.fail('PF404', 'speech_type_not_found'); end if;
  select * into g from public.slot_booking_config where section_id = p_section and speech_type_id = p_type;
  select count(*) into v_e from public.students_roster r
   where r.section_id = p_section and r.is_active
     and not exists (select 1 from public.slot_bookings b where b.student_id = r.id and b.speech_type_id = p_type and b.status = 'active');
  select count(*) into v_o from public.booking_slots s
   where s.section_id = p_section and s.speech_type_id = p_type and s.slot_date > app.course_today()
     and (s.status = 'available' or (s.status = 'locked' and s.lock_expires_at <= now()));
  return jsonb_build_object('eligible_students', v_e, 'open_slots', v_o, 'will_assign', least(v_e, v_o),
    'unassigned_students', greatest(v_e - v_o, 0), 'spare_slots', greatest(v_o - v_e, 0),
    'is_makeup', t.is_makeup, 'window_closed', g.id is not null and g.closes_at is not null and g.closes_at < now(),
    'server_now', now());
end $$;

create or replace function app.auto_assign_remaining_slots(p_user uuid, p_section uuid, p_type uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g public.slot_booking_config; t public.speech_types; r record; v_e int; v_assigned int := 0; v_failed int := 0;
begin
  perform app.assert_owner(p_user, p_section);
  select * into t from public.speech_types where id = p_type;
  if t.id is null then perform app.fail('PF404', 'speech_type_not_found'); end if;
  if t.is_makeup then perform app.fail('PF422', 'makeup_not_auto_assignable'); end if;
  select * into g from public.slot_booking_config where section_id = p_section and speech_type_id = p_type for update;
  if g.id is null then perform app.fail('PF404', 'booking_not_configured'); end if;
  if g.closes_at is null or now() < g.closes_at then perform app.fail('PF409', 'window_still_open'); end if;
  select count(*) into v_e from public.students_roster ro
   where ro.section_id = p_section and ro.is_active
     and not exists (select 1 from public.slot_bookings b where b.student_id = ro.id and b.speech_type_id = p_type and b.status = 'active');
  for r in
    with e as (select r2.id, row_number() over (order by random()) rn from public.students_roster r2
                where r2.section_id = p_section and r2.is_active
                  and not exists (select 1 from public.slot_bookings b where b.student_id = r2.id
                                   and b.speech_type_id = p_type and b.status = 'active')),
         o as (select s.id, row_number() over (order by s.slot_date, s.slot_number) rn from public.booking_slots s
                where s.section_id = p_section and s.speech_type_id = p_type and s.slot_date > app.course_today()
                  and (s.status = 'available' or (s.status = 'locked' and s.lock_expires_at <= now())))
    select e.id as student_id, o.id as slot_id from e join o using (rn) order by rn
  loop
    begin
      perform app.book_core(r.student_id, r.slot_id, null, 'auto_assign', null);
      v_assigned := v_assigned + 1;
    exception when others then
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('assigned', v_assigned, 'failed', v_failed,
                            'unassigned', greatest(v_e - v_assigned, 0), 'server_now', now());
end $$;

