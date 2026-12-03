-- 0900: triggers. These enforce the rules for EVERY writer path (student RPC, instructor RPC, move,
-- auto-assign, waitlist mover, cron, raw SQL as postgres or service_role).

-- updated_at ---------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['semesters', 'speech_types', 'instructor_profiles', 'sections', 'students_roster',
    'presenter_schedule', 'section_feedback_config', 'peer_feedback', 'slot_booking_config', 'booking_slots',
    'slot_bookings', 'instructor_ai_keys'] loop
    execute format('create trigger trg_touch_updated_at before update on public.%I
                    for each row execute function app.touch_updated_at()', t);
  end loop;
end $$;

-- every roster row gets its (empty) credentials row ----------------------------------------------
create function app.trg_roster_credentials() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.student_credentials (student_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger trg_roster_credentials after insert on public.students_roster
  for each row execute function app.trg_roster_credentials();

-- make-up capacity (section 8.2) ---------------------------------------------------------------
-- Serialised per (section, make-up type) by locking the config row, so concurrent writers queue.
-- Lock order everywhere: slot, then student row, then config (this trigger takes config last).
-- READ COMMITTED: the count after FOR UPDATE takes a fresh snapshot and sees the previous writer's row.
create function app.enforce_makeup_booking_capacity() returns trigger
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

  select l.max_bookings into v_limit from public.makeup_capacity_limits l
   where l.config_id = v_cfg and l.original_speech_type_id = new.original_speech_type_id;
  if v_limit is null then perform app.fail('PF409', 'makeup_type_not_offered'); end if;

  select count(*) into v_used from public.slot_bookings b
   where b.section_id = new.section_id and b.speech_type_id = new.speech_type_id
     and b.status = 'active' and b.original_speech_type_id = new.original_speech_type_id and b.id <> new.id;
  if v_used >= v_limit then perform app.fail('PF409', 'makeup_capacity_full'); end if;
  return new;
end $$;

create trigger trg_enforce_makeup_capacity
  before insert or update of slot_id, status, student_id, original_speech_type_id, speech_type_id, section_id
  on public.slot_bookings for each row execute function app.enforce_makeup_booking_capacity();

-- slot status is DERIVED from active bookings (every writer path) -----------------------------------
-- booked  = an active booking exists. Without one, a booked slot becomes available; a live hold stays.
create function app.sync_slot_status(p_slot uuid) returns void
language sql security definer set search_path = '' as $$
  update public.booking_slots s
     set status = x.st,
         locked_by_student_id = case when x.st = 'locked' then s.locked_by_student_id end,
         locked_by_session_id = case when x.st = 'locked' then s.locked_by_session_id end,
         locked_at            = case when x.st = 'locked' then s.locked_at end,
         lock_expires_at      = case when x.st = 'locked' then s.lock_expires_at end
    from (select case when exists (select 1 from public.slot_bookings b where b.slot_id = p_slot and b.status = 'active')
                      then 'booked'
                      when s2.status = 'booked' then 'available'
                      else s2.status end as st
            from public.booking_slots s2 where s2.id = p_slot) x
   where s.id = p_slot and s.status <> x.st $$;

create function app.trg_booking_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform app.sync_slot_status(old.slot_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform app.sync_slot_status(new.slot_id);
  end if;
  return null;
end $$;
create trigger trg_booking_sync after insert or delete or update of slot_id, status on public.slot_bookings
  for each row execute function app.trg_booking_sync();

-- broadcast (students have no JWT, so no postgres_changes for them). No PII: ids, status, date. ---
create function app.trg_slot_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(
    jsonb_build_object('slot_id', new.id, 'status', new.status, 'date', new.slot_date),
    'slot', 'section:' || new.section_id || ':' || new.speech_type_id, false);
  return null;
end $$;
create trigger trg_slot_broadcast_ins after insert on public.booking_slots
  for each row execute function app.trg_slot_broadcast();
create trigger trg_slot_broadcast_upd after update of status on public.booking_slots
  for each row when (old.status is distinct from new.status) execute function app.trg_slot_broadcast();

create function app.trg_notification_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'notify', 'student:' || new.student_id, false);
  return null;
end $$;
create trigger trg_notification_broadcast after insert on public.swap_notifications
  for each row execute function app.trg_notification_broadcast();

-- section delete audit (the cascade itself is declarative ON DELETE CASCADE) ------------------------
create function app.trg_section_before_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.security_events (actor_kind, actor_id, event, meta)
  values ('instructor', old.instructor_id, 'section_deleted', jsonb_build_object(
    'section_id', old.id, 'name', old.name,
    'students', (select count(*) from public.students_roster where section_id = old.id),
    'feedback', (select count(*) from public.peer_feedback where section_id = old.id),
    'bookings', (select count(*) from public.slot_bookings where section_id = old.id)));
  return old;
end $$;
create trigger trg_section_before_delete before delete on public.sections
  for each row execute function app.trg_section_before_delete();
