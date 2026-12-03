-- 1500: instructor RPCs, part 3: booking administration.

create function app.booking_config_get(p_user uuid, p_section uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('configs', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', g.id, 'speech_type_id', g.speech_type_id, 'speech_type', t.name, 'is_makeup', t.is_makeup,
             'enabled', g.enabled, 'opens_at', g.opens_at, 'closes_at', g.closes_at,
             'max_slots_per_student', g.max_slots_per_student, 'hold_seconds', g.hold_seconds,
             'allow_multi_slot', g.allow_multi_slot, 'sequential_day_lock', g.sequential_day_lock,
             'makeup_limits', coalesce((select jsonb_object_agg(l.original_speech_type_id::text, l.max_bookings)
                                          from public.makeup_capacity_limits l where l.config_id = g.id), '{}'::jsonb),
             'makeup_remaining', case when t.is_makeup then app.makeup_remaining(g.section_id, g.speech_type_id) else '[]'::jsonb end,
             'slot_count', (select count(*) from public.booking_slots s where s.section_id = g.section_id and s.speech_type_id = g.speech_type_id),
             'booked_count', (select count(*) from public.slot_bookings b where b.section_id = g.section_id
                               and b.speech_type_id = g.speech_type_id and b.status = 'active'))
             order by t.sort_order, t.name)
      from public.slot_booking_config g join public.speech_types t on t.id = g.speech_type_id
     where g.section_id = p_section), '[]'::jsonb), 'server_now', now());
end $$;

-- p_cfg keys (all optional): enabled, opens_at, closes_at, max_slots_per_student, hold_seconds,
-- allow_multi_slot, sequential_day_lock, makeup_limits {"<original speech type id>": n} (replaces the set;
-- a missing original type means NOT offered, 0 means closed). Existing bookings are never touched.
create function app.booking_config_set(p_user uuid, p_section uuid, p_type uuid, p_cfg jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.speech_types; g public.slot_booking_config; v_id uuid; e record; v_orig public.speech_types;
begin
  perform app.assert_owner(p_user, p_section);
  if p_cfg is null or jsonb_typeof(p_cfg) <> 'object' then perform app.fail('PF422', 'invalid_config'); end if;
  select * into t from public.speech_types where id = p_type and (owner_id is null or owner_id = p_user);
  if t.id is null then perform app.fail('PF404', 'speech_type_not_found'); end if;
  select * into g from public.slot_booking_config where section_id = p_section and speech_type_id = p_type for update;
  begin
    insert into public.slot_booking_config as c (section_id, speech_type_id, enabled, opens_at, closes_at, max_slots_per_student,
                                                 hold_seconds, allow_multi_slot, sequential_day_lock)
    values (p_section, p_type,
      case when p_cfg ? 'enabled' then (p_cfg ->> 'enabled')::boolean else coalesce(g.enabled, false) end,
      case when p_cfg ? 'opens_at' then (p_cfg ->> 'opens_at')::timestamptz else g.opens_at end,
      case when p_cfg ? 'closes_at' then (p_cfg ->> 'closes_at')::timestamptz else g.closes_at end,
      case when p_cfg ? 'max_slots_per_student' then (p_cfg ->> 'max_slots_per_student')::int else coalesce(g.max_slots_per_student, 1) end,
      case when p_cfg ? 'hold_seconds' then (p_cfg ->> 'hold_seconds')::int else coalesce(g.hold_seconds, 120) end,
      case when p_cfg ? 'allow_multi_slot' then (p_cfg ->> 'allow_multi_slot')::boolean else coalesce(g.allow_multi_slot, false) end,
      case when p_cfg ? 'sequential_day_lock' then (p_cfg ->> 'sequential_day_lock')::boolean else coalesce(g.sequential_day_lock, false) end)
    on conflict (section_id, speech_type_id) do update set
      enabled = excluded.enabled, opens_at = excluded.opens_at, closes_at = excluded.closes_at,
      max_slots_per_student = excluded.max_slots_per_student, hold_seconds = excluded.hold_seconds,
      allow_multi_slot = excluded.allow_multi_slot, sequential_day_lock = excluded.sequential_day_lock
    returning c.id into v_id;
  exception when check_violation or invalid_text_representation or invalid_datetime_format then
    perform app.fail('PF422', 'invalid_config');
  end;

  if p_cfg ? 'makeup_limits' then
    if not t.is_makeup then perform app.fail('PF422', 'makeup_limits_only_for_makeup'); end if;
    if jsonb_typeof(p_cfg -> 'makeup_limits') <> 'object' then perform app.fail('PF422', 'invalid_config'); end if;
    delete from public.makeup_capacity_limits where config_id = v_id;
    for e in select key, value from jsonb_each_text(p_cfg -> 'makeup_limits') loop
      begin
        select * into v_orig from public.speech_types where id = e.key::uuid and not is_makeup
           and (owner_id is null or owner_id = p_user);
        if v_orig.id is null or e.value::int < 0 then perform app.fail('PF422', 'invalid_makeup_limit'); end if;
        insert into public.makeup_capacity_limits (config_id, original_speech_type_id, max_bookings)
        values (v_id, v_orig.id, e.value::int);
      exception when invalid_text_representation then perform app.fail('PF422', 'invalid_makeup_limit');
      end;
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'config_id', v_id);
end $$;

-- adds slots 1..n for each date; never touches existing or booked slots
create function app.slots_generate(p_user uuid, p_section uuid, p_type uuid, p_dates date[], p_slots_per_day int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int; r record; v_new int := 0;
begin
  perform app.assert_owner(p_user, p_section);
  if not exists (select 1 from public.speech_types where id = p_type and (owner_id is null or owner_id = p_user)) then
    perform app.fail('PF404', 'speech_type_not_found');
  end if;
  if p_dates is null or cardinality(p_dates) = 0 or cardinality(p_dates) > 200
     or p_slots_per_day is null or p_slots_per_day not between 1 and 50 then
    perform app.fail('PF422', 'invalid_slots');
  end if;
  for r in
    insert into public.booking_slots (section_id, speech_type_id, slot_date, slot_number)
    select p_section, p_type, d, n2 from unnest(p_dates) d, generate_series(1, p_slots_per_day) n2
    on conflict (section_id, speech_type_id, slot_date, slot_number) do nothing
    returning id
  loop
    v_new := v_new + 1;
    perform app.promote_waitlist(r.id);
  end loop;
  return jsonb_build_object('created', v_new);
end $$;

-- deletes slots that never had a booking (booking history is kept)
create function app.slots_delete_empty(p_user uuid, p_section uuid, p_type uuid, p_dates date[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int; v_kept int;
begin
  perform app.assert_owner(p_user, p_section);
  delete from public.booking_slots s
   where s.section_id = p_section and s.speech_type_id = p_type and (p_dates is null or s.slot_date = any (p_dates))
     and (s.status = 'available' or (s.status = 'locked' and s.lock_expires_at <= now()))
     and not exists (select 1 from public.slot_bookings b where b.slot_id = s.id);
  get diagnostics n = row_count;
  select count(*) into v_kept from public.booking_slots s
   where s.section_id = p_section and s.speech_type_id = p_type and (p_dates is null or s.slot_date = any (p_dates))
     and s.status <> 'booked' and exists (select 1 from public.slot_bookings b where b.slot_id = s.id);
  return jsonb_build_object('deleted', n, 'kept_with_history', v_kept);
end $$;

-- parts: rules | windows | makeup | dates_slots. One failing target does not abort the others.
create function app.copy_booking_settings(p_user uuid, p_source uuid, p_targets uuid[], p_types uuid[] default null,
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

-- bookings -------------------------------------------------------------------------------------------------------------------
create function app.bookings_list(p_user uuid, p_section uuid, p_type uuid default null, p_status text default 'active') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('bookings', coalesce((
    select jsonb_agg(app.booking_json(b.id) || jsonb_build_object('student_id', b.student_id, 'student_name', r.display_name)
                     order by s.slot_date, s.speech_type_id, s.slot_number)
      from public.slot_bookings b
      join public.booking_slots s on s.id = b.slot_id
      join public.students_roster r on r.id = b.student_id
     where b.section_id = p_section and (p_type is null or b.speech_type_id = p_type)
       and (p_status is null or p_status = 'all' or b.status = p_status)), '[]'::jsonb), 'server_now', now());
end $$;

create function app.admin_book_student(p_user uuid, p_student uuid, p_slot uuid, p_original uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.booking_slots; b public.slot_bookings;
begin
  s := app.own_slot(p_user, p_slot);
  b := app.book_core(p_student, p_slot, p_original, 'instructor', null);
  return jsonb_build_object('ok', true, 'booking', app.booking_json(b.id), 'server_now', now());
end $$;

-- p_original (optional) changes the make-up's original type in the same statement; the trigger re-checks capacity
create function app.admin_move_booking(p_user uuid, p_booking uuid, p_new_slot uuid, p_original uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.slot_bookings; s public.booking_slots;
begin
  b := app.own_booking(p_user, p_booking);
  s := app.own_slot(p_user, p_new_slot);
  perform app.move_booking(p_booking, p_new_slot, 'instructor', null, p_original);
  return jsonb_build_object('ok', true, 'booking', app.booking_json(p_booking), 'server_now', now());
end $$;

create function app.admin_cancel_booking(p_user uuid, p_booking uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.slot_bookings;
begin
  b := app.own_booking(p_user, p_booking);
  perform app.release_booking(p_booking);
  return jsonb_build_object('ok', true, 'server_now', now());
end $$;

-- atomic two-booking swap using the deferrable unique constraint
create function app.admin_force_swap(p_user uuid, p_booking_a uuid, p_booking_b uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.slot_bookings; b public.slot_bookings;
begin
  a := app.own_booking(p_user, p_booking_a);
  b := app.own_booking(p_user, p_booking_b);
  if a.id = b.id then perform app.fail('PF422', 'same_booking'); end if;
  perform 1 from public.slot_bookings where id in (a.id, b.id) order by id for update;
  select * into a from public.slot_bookings where id = p_booking_a;
  select * into b from public.slot_bookings where id = p_booking_b;
  if a.status <> 'active' or b.status <> 'active' then perform app.fail('PF404', 'booking_not_found'); end if;
  if a.section_id <> b.section_id or a.speech_type_id <> b.speech_type_id then perform app.fail('PF422', 'type_mismatch'); end if;
  set constraints public.slot_bookings_slot_key_uk deferred;
  update public.slot_bookings set slot_id = case id when a.id then b.slot_id else a.slot_id end where id in (a.id, b.id);
  set constraints public.slot_bookings_slot_key_uk immediate;
  return jsonb_build_object('ok', true, 'server_now', now());
end $$;

-- auto-assign (after the deadline; never replaces a booking; make-up types are refused) -------------------------------------
create function app.get_auto_assign_eligibility(p_user uuid, p_section uuid, p_type uuid) returns jsonb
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
   where s.section_id = p_section and s.speech_type_id = p_type and s.slot_date >= app.course_today()
     and (s.status = 'available' or (s.status = 'locked' and s.lock_expires_at <= now()));
  return jsonb_build_object('eligible_students', v_e, 'open_slots', v_o, 'will_assign', least(v_e, v_o),
    'unassigned_students', greatest(v_e - v_o, 0), 'spare_slots', greatest(v_o - v_e, 0),
    'is_makeup', t.is_makeup, 'window_closed', g.id is not null and g.closes_at is not null and g.closes_at < now(),
    'server_now', now());
end $$;

create function app.auto_assign_remaining_slots(p_user uuid, p_section uuid, p_type uuid) returns jsonb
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
                where s.section_id = p_section and s.speech_type_id = p_type and s.slot_date >= app.course_today()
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

-- waitlist admin ------------------------------------------------------------------------------------------------------------------
create function app.waitlist_list(p_user uuid, p_section uuid, p_type uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_owner(p_user, p_section);
  return jsonb_build_object('waitlist', coalesce((
    select jsonb_agg(jsonb_build_object('id', w.id, 'student_id', w.student_id, 'student_name', r.display_name,
             'speech_type_id', w.speech_type_id, 'speech_type', t.name, 'desired_date', w.desired_date,
             'current_booking_id', w.current_booking_id, 'created_at', w.created_at) order by w.created_at, w.id)
      from public.swap_waitlist w
      join public.students_roster r on r.id = w.student_id
      join public.speech_types t on t.id = w.speech_type_id
     where w.section_id = p_section and w.status = 'waiting' and (p_type is null or w.speech_type_id = p_type)), '[]'::jsonb));
end $$;

create function app.waitlist_remove(p_user uuid, p_waitlist uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w public.swap_waitlist;
begin
  w := app.own_waitlist(p_user, p_waitlist);
  update public.swap_waitlist set status = 'left', resolved_at = now() where id = p_waitlist and status = 'waiting';
  return jsonb_build_object('ok', true);
end $$;
