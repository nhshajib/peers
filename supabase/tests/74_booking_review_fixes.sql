-- Review fixes 5 to 10, auto-assign on future slots only, copy without past dates.

-- 5. make-up needs no active regular booking of its original type, 9. lowered limits do not freeze existing make-ups
begin;
do $$
declare
  f jsonb := tt.makeup_fixture(3, 6, 'rb'); u uuid := (f ->> 'user')::uuid; sec uuid := (f ->> 'section')::uuid;
  mk uuid := (f ->> 'makeup')::uuid; intro uuid := (f ->> 'intro')::uuid; info uuid := (f ->> 'info')::uuid;
  st uuid[] := array(select jsonb_array_elements_text(f -> 'students')::uuid); tok text[]; i int; b jsonb; v_a uuid; v_b uuid; v_c uuid;
begin
  for i in 1..6 loop tok[i] := tt.session(st[i]); end loop;
  perform tt.cfg(u, sec, intro); perform tt.slots(u, sec, intro, 3, 2);
  b := app.book_slot(tok[1], tt.slot(sec, intro, 1, 1));
  perform tt.expect_err(format('select app.book_makeup(%L, %L, %L)', tok[1], tt.slot(sec, mk, 1, 1), intro), 'PF409', 'has_regular_booking');
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L, %L)', u, st[1], tt.slot(sec, mk, 1, 1), intro), 'PF409', 'has_regular_booking');
  perform tt.expect_err(format('insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, original_speech_type_id, confirmation_code, booked_by)
                                values (%L, %L, %L, %L, %L, ''RAWREG01'', ''instructor'')', tt.slot(sec, mk, 1, 1), sec, mk, st[1], intro), 'PF409', 'has_regular_booking');
  -- a make-up for ANOTHER original type is fine, and so is the same type once the regular booking is cancelled
  perform app.book_makeup(tok[1], tt.slot(sec, mk, 1, 1), info);
  perform tt.ok(true, 'a make-up for a type the student has no regular booking for is allowed');
  perform app.cancel_booking(tok[1], (b ->> 'booking_id')::uuid);
  perform app.admin_book_student(u, st[1], tt.slot(sec, mk, 1, 2), intro);
  perform tt.ok(true, 'after cancelling the regular booking the make-up for that type is allowed');

end $$;
rollback;

begin;
do $$
declare
  f jsonb := tt.makeup_fixture(3, 6, 'rm'); u uuid := (f ->> 'user')::uuid; sec uuid := (f ->> 'section')::uuid;
  mk uuid := (f ->> 'makeup')::uuid; intro uuid := (f ->> 'intro')::uuid; info uuid := (f ->> 'info')::uuid;
  st uuid[] := array(select jsonb_array_elements_text(f -> 'students')::uuid); tok text[]; i int; v_a uuid; v_b uuid; v_c uuid;
begin
  for i in 1..6 loop tok[i] := tt.session(st[i]); end loop;
  -- 9. three make-ups for Introductory, then the limit is lowered to 1
  v_a := (app.book_makeup(tok[1], tt.slot(sec, mk, 1, 1), intro) ->> 'booking_id')::uuid;
  v_b := (app.book_makeup(tok[2], tt.slot(sec, mk, 2, 1), intro) ->> 'booking_id')::uuid;
  v_c := (app.book_makeup(tok[3], tt.slot(sec, mk, 2, 2), intro) ->> 'booking_id')::uuid;
  perform app.booking_config_set(u, sec, mk, jsonb_build_object('makeup_limits', jsonb_build_object(intro::text, 1, info::text, 5)));
  perform app.admin_move_booking(u, v_a, tt.slot(sec, mk, 3, 1));
  perform tt.ok(true, 'admin can move an existing make-up after the limit was lowered below the booked count');
  perform app.admin_force_swap(u, v_b, v_c);
  perform tt.ok(true, 'admin can swap two existing make-ups after the limit was lowered');
  perform app.reschedule_booking(tok[3], v_c, tt.slot(sec, mk, 3, 2));
  perform tt.ok(true, 'a student can reschedule an existing make-up after the limit was lowered');
  perform tt.expect_err(format('select app.book_makeup(%L, %L, %L)', tok[4], tt.slot(sec, mk, 4, 1), intro), 'PF409', 'makeup_capacity_full');
end $$;
rollback;

-- 10. admin booking respects max_slots_per_student for regular types
begin;
do $$
declare
  f jsonb := tt.makeup_fixture(3, 3, 'ra'); u uuid := (f ->> 'user')::uuid; sec uuid := (f ->> 'section')::uuid;
  info uuid := (f ->> 'info')::uuid; st uuid[] := array(select jsonb_array_elements_text(f -> 'students')::uuid);
begin
  perform tt.cfg(u, sec, info); perform tt.slots(u, sec, info, 3, 2);
  perform app.admin_book_student(u, st[1], tt.slot(sec, info, 1, 1));
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L)', u, st[1], tt.slot(sec, info, 2, 1)), 'PF409', 'max_slots_reached');
  perform tt.eq((select count(*)::int from public.slot_bookings where student_id = st[1] and speech_type_id = info and status = 'active'), 1, 'the instructor cannot double-book a regular type');
  perform tt.cfg(u, sec, info, '{"allow_multi_slot": true, "max_slots_per_student": 2}');
  perform app.admin_book_student(u, st[1], tt.slot(sec, info, 2, 1));
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L)', u, st[1], tt.slot(sec, info, 3, 1)), 'PF409', 'max_slots_reached');
  perform tt.ok(true, 'multi-slot mode allows up to max_slots_per_student, then refuses');
end $$;
rollback;

-- 8. lock_slot rules
begin;
do $$
declare
  f jsonb := tt.makeup_fixture(3, 4, 'rl'); u uuid := (f ->> 'user')::uuid; sec uuid := (f ->> 'section')::uuid;
  info uuid := (f ->> 'info')::uuid; pers uuid := tt.stype('Persuasive'); st uuid[] := array(select jsonb_array_elements_text(f -> 'students')::uuid);
  tok text[]; i int; r jsonb; v_at timestamptz; v_exp timestamptz; v_slot uuid;
begin
  for i in 1..4 loop tok[i] := tt.session(st[i]); end loop;
  perform tt.cfg(u, sec, info); perform tt.slots(u, sec, info, 4, 2);
  -- a student who already holds a booking of the type (single mode) cannot hold another slot of it
  perform app.book_slot(tok[1], tt.slot(sec, info, 1, 1));
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[1], tt.slot(sec, info, 2, 1)), 'PF409', 'max_slots_reached');
  perform tt.eq((select status from public.booking_slots where id = tt.slot(sec, info, 2, 1)), 'available', 'and the slot stays free for classmates');
  -- ... in multi mode the cap is max_slots_per_student
  perform tt.cfg(u, sec, info, '{"allow_multi_slot": true, "max_slots_per_student": 2}');
  perform app.lock_slot(tok[1], tt.slot(sec, info, 2, 1));
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[1], tt.slot(sec, info, 3, 1)), 'PF409', 'too_many_holds');
  perform app.book_slot(tok[1], tt.slot(sec, info, 2, 1));
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[1], tt.slot(sec, info, 3, 1)), 'PF409', 'max_slots_reached');

  -- sequential day lock applies at hold time
  perform tt.cfg(u, sec, pers, '{"sequential_day_lock": true}'); perform tt.slots(u, sec, pers, 3, 1);
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[2], tt.slot(sec, pers, 2, 1)), 'PF409', 'earlier_days_open');
  perform app.lock_slot(tok[2], tt.slot(sec, pers, 1, 1));
  perform tt.ok(true, 'the earliest open day can be held');
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[3], tt.slot(sec, pers, 3, 1)), 'PF409', 'earlier_days_open');

  -- a hold can be refreshed, but not beyond 2 x hold_seconds from the start of the continuous hold
  perform tt.cfg(u, sec, info, '{"allow_multi_slot": false, "hold_seconds": 60}');
  v_slot := tt.slot(sec, info, 4, 1);
  perform app.lock_slot(tok[3], v_slot);
  update public.booking_slots set locked_at = now() - interval '50 seconds' where id = v_slot;
  v_at := (select locked_at from public.booking_slots where id = v_slot);
  r := app.lock_slot(tok[3], v_slot);
  perform tt.eq((select locked_at from public.booking_slots where id = v_slot), v_at, 'a refresh keeps the start of the continuous hold');
  v_exp := (r ->> 'lock_expires_at')::timestamptz;
  perform tt.ok(v_exp <= v_at + interval '120 seconds' + interval '1 second', 'the refreshed expiry never passes start + 2 x hold_seconds');
  update public.booking_slots set locked_at = now() - interval '3 hours' where id = v_slot;
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[3], v_slot), 'PF409', 'hold_limit_reached');
  -- another student still cannot take a live hold
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[4], v_slot), 'PF409', 'slot_taken');
  -- once the hold has expired it is anybody's again
  update public.booking_slots set lock_expires_at = now() - interval '1 second' where id = v_slot;
  perform app.lock_slot(tok[4], v_slot);
  perform tt.ok(true, 'an expired hold can be taken by a classmate');
end $$;
rollback;

-- 8 (last item). single-slot hold move promotes the waitlist for the slot it releases; 6. sibling waiting entries
begin;
do $$
declare
  u uuid := tt.instructor('rw'); sec uuid := tt.section(u, 'Wait'); st uuid[] := tt.students(u, sec, 4);
  info uuid := tt.stype('Informative'); tok text[]; i int; v_wb uuid; v_cancel uuid; w1 jsonb; w2 jsonb;
begin
  for i in 1..4 loop tok[i] := tt.session(st[i]); end loop;
  perform tt.cfg(u, sec, info); perform tt.slots(u, sec, info, 3, 1);
  -- student 1 holds the only day-1 slot; student 2 is booked on day 2 and waits for day 1
  perform app.lock_slot(tok[1], tt.slot(sec, info, 1, 1));
  v_wb := (app.book_slot(tok[2], tt.slot(sec, info, 2, 1)) ->> 'booking_id')::uuid;
  w1 := app.join_waitlist(tok[2], info, app.course_today() + 1);
  -- student 1 moves the hold to day 3: day 1 is released and the waiter must get it right away
  perform app.lock_slot(tok[1], tt.slot(sec, info, 3, 1));
  perform tt.eq((select slot_id from public.slot_bookings where id = v_wb), tt.slot(sec, info, 1, 1), 'moving a single hold promotes the waiter into the released slot');
  perform tt.eq((select status from public.swap_waitlist where id = (w1 ->> 'waitlist_id')::uuid), 'promoted', 'the waitlist entry is promoted');
end $$;
rollback;

begin;
do $$
declare
  u uuid := tt.instructor('rs'); sec uuid := tt.section(u, 'Sibling'); st uuid[] := tt.students(u, sec, 3);
  info uuid := tt.stype('Informative'); tok text[]; i int; v_wb uuid; v_cb uuid; w1 jsonb; w2 jsonb;
begin
  for i in 1..3 loop tok[i] := tt.session(st[i]); end loop;
  perform tt.cfg(u, sec, info); perform tt.slots(u, sec, info, 3, 1);
  v_cb := (app.book_slot(tok[1], tt.slot(sec, info, 1, 1)) ->> 'booking_id')::uuid;
  perform app.book_slot(tok[3], tt.slot(sec, info, 2, 1));
  v_wb := (app.book_slot(tok[2], tt.slot(sec, info, 3, 1)) ->> 'booking_id')::uuid;
  w1 := app.join_waitlist(tok[2], info, app.course_today() + 1);
  w2 := app.join_waitlist(tok[2], info, app.course_today() + 2);
  perform tt.eq((select count(*)::int from public.swap_waitlist where student_id = st[2] and status = 'waiting'), 2, 'fixture: two waiting entries for one booking');
  perform app.cancel_booking(tok[1], v_cb);                              -- frees day 1: student 2 is promoted
  perform tt.eq((select slot_id from public.slot_bookings where id = v_wb), tt.slot(sec, info, 1, 1), 'the first matching entry promotes the swap');
  perform tt.eq((select status from public.swap_waitlist where id = (w1 ->> 'waitlist_id')::uuid), 'promoted', 'that entry is promoted');
  perform tt.eq((select status from public.swap_waitlist where id = (w2 ->> 'waitlist_id')::uuid), 'fulfilled', 'the sibling entry for the same booking is fulfilled, not left waiting');
  perform tt.eq((select count(*)::int from public.swap_waitlist where student_id = st[2] and status = 'waiting'), 0, 'no waiting entry is left behind');
  -- and a later free slot on day 2 does not move the student again
  perform app.admin_cancel_booking(u, (select id from public.slot_bookings where student_id = st[3] and status = 'active'));
  perform tt.eq((select slot_id from public.slot_bookings where id = v_wb), tt.slot(sec, info, 1, 1), 'the fulfilled sibling never moves the student a second time');
end $$;
rollback;

-- auto-assign and eligibility use future slots only, copy skips past dates
begin;
do $$
declare
  u uuid := tt.instructor('rf'); sec uuid := tt.section(u, 'Future'); st uuid[] := tt.students(u, sec, 3);
  info uuid := tt.stype('Informative'); today date := app.course_today(); r jsonb; v_slot_today uuid;
begin
  perform tt.cfg(u, sec, info, jsonb_build_object('opens_at', now() - interval '3 days', 'closes_at', now() - interval '1 hour'));
  perform app.slots_generate(u, sec, info, array[today - 2, today, today + 1], 1);
  r := app.get_auto_assign_eligibility(u, sec, info);
  perform tt.eq((r ->> 'open_slots')::int, 1, 'eligibility counts only slots after today');
  perform tt.eq((r ->> 'will_assign')::int, 1, 'will_assign follows the future slots');
  r := app.auto_assign_remaining_slots(u, sec, info);
  perform tt.eq((r ->> 'assigned')::int, 1, 'auto-assign assigns one student');
  perform tt.eq((select count(*)::int from public.slot_bookings b join public.booking_slots s on s.id = b.slot_id where b.section_id = sec and s.slot_date <= today), 0, 'nobody is assigned to a slot today or in the past');
end $$;
rollback;

-- copy_booking_settings skips past dates
begin;
do $$
declare
  u uuid := tt.instructor('rc'); sec uuid := tt.section(u, 'Copy src'); tgt uuid := tt.section(u, 'Copy dst');
  info uuid := tt.stype('Informative'); today date := app.course_today();
begin
  perform tt.cfg(u, sec, info);
  perform app.slots_generate(u, sec, info, array[today - 2, today, today + 1], 1);
  perform app.copy_booking_settings(u, sec, array[tgt], array[info], array['dates_slots']);
  perform tt.eq((select array_agg(slot_date order by slot_date) from public.booking_slots where section_id = tgt), array[today, today + 1], 'copy skips past dates (today and later are copied)');
end $$;
rollback;

select tt.cleanup('r');
