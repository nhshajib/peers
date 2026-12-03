-- Booking rules: window, past date, max slots, sequential lock, holds, waitlist chain, soft cancel, swap, auto-assign, BOLA.
begin;
do $$
declare
  u uuid := tt.instructor('bk'); u2 uuid := tt.instructor('bkother');
  sec uuid := tt.section(u, 'Book A'); sec2 uuid := tt.section(u2, 'Book B');
  st uuid[] := tt.students(u, sec, 8); st2 uuid[] := tt.students(u2, sec2, 2, 'X');
  info uuid := tt.stype('Informative'); pers uuid := tt.stype('Persuasive'); spec uuid := tt.stype('Special Occasion');
  tok text[]; tok2 text[]; i int; r jsonb; b1 jsonb; b2 jsonb; b3 jsonb; v_slot uuid; v_n int; v_old timestamptz;
  g uuid; w uuid; yesterday uuid; n_before bigint;
begin
  for i in 1..8 loop tok[i] := tt.session(st[i]); end loop;
  for i in 1..2 loop tok2[i] := tt.session(st2[i]); end loop;

  ------------------------------------------------------------------ window, past date
  perform tt.cfg(u, sec, info);
  perform tt.slots(u, sec, info, 4, 2);
  r := app.get_picker(tok[1]);
  perform tt.eq(r #>> '{types,0,state}', 'open', 'picker: an enabled type with a live window is open');
  perform tt.ok(r ->> 'server_now' is not null, 'picker carries server_now');
  perform tt.eq(jsonb_array_length(app.get_slots(tok[1], info) -> 'slots'), 8, 'get_slots returns every future slot');

  r := app.lock_slot(tok[1], tt.slot(sec, info, 1, 1));
  perform tt.ok((r ->> 'lock_expires_at')::timestamptz > now() and r ->> 'server_now' is not null, 'lock_slot returns lock_expires_at and server_now');
  perform tt.eq(round(extract(epoch from (r ->> 'lock_expires_at')::timestamptz - now()))::int, 120, 'hold lasts hold_seconds');
  perform tt.eq((select count(*)::int from realtime.sent_log where topic = 'section:' || sec || ':' || info and payload ->> 'status' = 'locked'),
                1, 'a status change broadcasts on the section topic');

  -- window closed
  update public.slot_booking_config set opens_at = now() - interval '2 days', closes_at = now() - interval '1 hour' where section_id = sec and speech_type_id = info;
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[2], tt.slot(sec, info, 1, 2)), 'PF423', 'booking_closed');
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[2], tt.slot(sec, info, 1, 2)), 'PF423', 'booking_closed');
  perform tt.expect_err(format('select app.get_slots(%L, %L)', tok[2], info), 'PF423', 'booking_closed');
  perform tt.eq(app.get_picker(tok[2]) #>> '{types,0,state}', 'closed', 'picker: closed state');
  -- window not yet open
  update public.slot_booking_config set opens_at = now() + interval '1 day', closes_at = now() + interval '2 days' where section_id = sec and speech_type_id = info;
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[2], tt.slot(sec, info, 1, 2)), 'PF423', 'booking_closed');
  perform tt.eq(app.get_picker(tok[2]) #>> '{types,0,state}', 'upcoming', 'picker: upcoming state');
  -- disabled
  update public.slot_booking_config set enabled = false, opens_at = now() - interval '1 hour', closes_at = now() + interval '1 day' where section_id = sec and speech_type_id = info;
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[2], tt.slot(sec, info, 1, 2)), 'PF423', 'booking_closed');
  update public.slot_booking_config set enabled = true where section_id = sec and speech_type_id = info;

  -- past date: hidden from get_slots, refused by lock and book
  insert into public.booking_slots (section_id, speech_type_id, slot_date, slot_number) values (sec, info, app.course_today() - 1, 1) returning id into yesterday;
  perform tt.eq(jsonb_array_length(app.get_slots(tok[1], info) -> 'slots'), 8, 'past slots are hidden from get_slots');
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[2], yesterday), 'PF422', 'slot_in_past');
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[2], yesterday), 'PF422', 'slot_in_past');

  ------------------------------------------------------------------ holds
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[2], tt.slot(sec, info, 1, 1)), 'PF409', 'slot_taken');
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[2], tt.slot(sec, info, 1, 1)), 'PF409', 'slot_taken');
  perform tt.ok(app.get_slots(tok[2], info) #>> '{slots,0,status}' = 'locked' and (app.get_slots(tok[2], info) #>> '{slots,0,held_by_me}') = 'false', 'another student sees the hold as locked, not as theirs');
  perform tt.eq(app.get_slots(tok[1], info) #>> '{slots,0,held_by_me}', 'true', 'the holder sees held_by_me');
  -- same student re-locks: refreshes the hold
  r := app.lock_slot(tok[1], tt.slot(sec, info, 1, 1));
  perform tt.eq(r ->> 'ok', 'true', 'the holder can refresh their hold');
  -- single-slot mode: moving the hold releases the previous one
  perform app.lock_slot(tok[1], tt.slot(sec, info, 1, 2));
  perform tt.eq((select status from public.booking_slots where id = tt.slot(sec, info, 1, 1)), 'available', 'moving a hold releases the previous one');
  -- an expired hold can be taken, and shows as available before any sweep
  update public.booking_slots set lock_expires_at = now() - interval '1 second' where id = tt.slot(sec, info, 1, 2);
  perform tt.ok((select s ->> 'status' from jsonb_array_elements(app.get_slots(tok[2], info) -> 'slots') s where s ->> 'id' = tt.slot(sec, info, 1, 2)::text) = 'available', 'an expired hold reads as available');
  perform app.lock_slot(tok[2], tt.slot(sec, info, 1, 2));
  perform tt.eq((select locked_by_student_id from public.booking_slots where id = tt.slot(sec, info, 1, 2)), st[2], 'expired hold taken over');
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[1], tt.slot(sec, info, 1, 2)), 'PF409', 'slot_taken');
  -- unlock and unlock_all
  r := app.unlock_slot(tok[2], tt.slot(sec, info, 1, 2));
  perform tt.eq(r ->> 'released', 'true', 'unlock_slot releases the hold');
  perform app.lock_slot(tok[2], tt.slot(sec, info, 2, 1));
  r := app.unlock_all_session(tok[2]);
  perform tt.eq((r ->> 'released')::int, 1, 'unlock_all_session releases the session holds');
  -- the cron sweep
  perform app.lock_slot(tok[3], tt.slot(sec, info, 2, 2));
  update public.booking_slots set lock_expires_at = now() - interval '1 second' where id = tt.slot(sec, info, 2, 2);
  perform tt.eq(app.job_release_expired_locks(), 1, 'cron sweep releases expired holds');
  perform tt.eq((select status from public.booking_slots where id = tt.slot(sec, info, 2, 2)), 'available', 'swept slot is available');

  ------------------------------------------------------------------ booking, max slots, soft cancel
  b1 := app.book_slot(tok[1], tt.slot(sec, info, 1, 1));
  perform tt.eq(length(b1 ->> 'confirmation_code'), 8, 'book returns an 8 character confirmation code');
  perform tt.eq((select status from public.booking_slots where id = tt.slot(sec, info, 1, 1)), 'booked', 'slot status derived by trigger: booked');
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[1], tt.slot(sec, info, 2, 1)), 'PF409', 'max_slots_reached');
  perform tt.eq(app.get_picker(tok[1]) #>> '{types,0,state}', 'booked', 'picker: booked state after booking a regular type');
  -- the slot is single-booked at the constraint level
  perform tt.expect_err(format($q$insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, confirmation_code, booked_by)
      values (%L, %L, %L, %L, 'DUPSLOT1', 'instructor')$q$, tt.slot(sec, info, 1, 1), sec, info, st[2]), '23505');
  -- cancel keeps history and frees the slot
  perform app.cancel_booking(tok[1], (b1 ->> 'booking_id')::uuid);
  perform tt.eq((select status from public.booking_slots where id = tt.slot(sec, info, 1, 1)), 'available', 'cancel frees the slot');
  perform tt.eq((select status from public.slot_bookings where id = (b1 ->> 'booking_id')::uuid), 'cancelled', 'cancelled bookings are kept (soft cancel)');
  perform tt.eq(app.lookup_booking(tok[1], b1 ->> 'confirmation_code') #>> '{booking,status}', 'cancelled', 'lookup finds a cancelled booking by its code');
  perform tt.eq(jsonb_array_length(app.get_my_bookings(tok[1]) -> 'cancelled'), 1, 'get_my_bookings lists cancelled history');
  b1 := app.book_slot(tok[1], tt.slot(sec, info, 1, 1));
  perform tt.ok(true, 'the same slot can be booked again after a cancel');

  ------------------------------------------------------------------ BOLA
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok2[1], tt.slot(sec, info, 3, 1)), 'PF404', 'slot_not_found');
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok2[1], tt.slot(sec, info, 3, 1)), 'PF404', 'slot_not_found');
  perform tt.expect_err(format('select app.cancel_booking(%L, %L)', tok[2], (b1 ->> 'booking_id')::uuid), 'PF404', 'booking_not_found');
  perform tt.expect_err(format('select app.lookup_booking(%L, %L)', tok[2], b1 ->> 'confirmation_code'), 'PF404', 'booking_not_found');
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L)', u2, st2[1], tt.slot(sec, info, 3, 1)), 'PF404', 'slot_not_found');
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L)', u, st2[1], tt.slot(sec, info, 3, 1)), 'PF403', 'student_not_in_section');

  ------------------------------------------------------------------ waitlist chain
  perform app.cancel_booking(tok[1], (b1 ->> 'booking_id')::uuid);
  b1 := app.book_slot(tok[1], tt.slot(sec, info, 1, 1));                     -- s1: day1 #1
  b2 := app.book_slot(tok[2], tt.slot(sec, info, 2, 1));                     -- s2: day2 #1
  perform tt.expect_err(format('select app.join_waitlist(%L, %L, %L)', tok[2], info, app.course_today() + 2), 'PF422', 'already_booked_on_date');
  r := app.join_waitlist(tok[2], info, app.course_today() + 1);              -- s2 wants day1 (swap)
  perform tt.eq((r ->> 'position')::int, 1, 'swap waiter is first in line');
  update public.swap_waitlist set created_at = now() - interval '2 minutes' where id = (r ->> 'waitlist_id')::uuid;
  r := app.join_waitlist(tok[3], info, null);                                -- s3 has no booking: any date
  update public.swap_waitlist set created_at = now() - interval '1 minute' where id = (r ->> 'waitlist_id')::uuid;
  perform tt.expect_err(format('select app.join_waitlist(%L, %L, null)', tok[3], info), 'PF409', 'already_waiting');
  perform tt.eq(jsonb_array_length(app.my_waitlists(tok[3]) -> 'waitlists'), 1, 'my_waitlists lists waiting entries');
  perform app.cancel_booking(tok[1], (b1 ->> 'booking_id')::uuid);
  perform tt.eq((select slot_id from public.slot_bookings where id = (b2 ->> 'booking_id')::uuid), tt.slot(sec, info, 1, 1), 'the swap waiter moved into the freed slot');
  perform tt.eq((select count(*)::int from public.slot_bookings where student_id = st[3] and status = 'active' and slot_id = tt.slot(sec, info, 2, 1)),
                1, 'the chain continued: the any-date waiter took the swapper''s old slot');
  perform tt.eq((select count(*)::int from public.swap_waitlist where status = 'promoted' and section_id = sec), 2, 'both waiters marked promoted');
  perform tt.eq((select count(*)::int from public.swap_notifications where section_id = sec and kind = 'waitlist_promoted'), 2, 'both waiters were notified');
  perform tt.eq(jsonb_array_length(app.get_notifications(tok[3]) -> 'notifications'), 1, 'student sees the notification');
  perform tt.eq((app.mark_notifications_read(tok[3]) ->> 'updated')::int, 1, 'notifications can be marked read');
  perform tt.eq((select count(*)::int from public.booking_slots where section_id = sec and status = 'booked'), 2, 'slot statuses stay consistent after the chain');

  -- after the deadline nothing moves silently
  insert into public.swap_waitlist (section_id, speech_type_id, student_id, desired_date) values (sec, info, st[4], null) returning id into w;
  update public.slot_booking_config set opens_at = now() - interval '3 days', closes_at = now() - interval '1 hour' where section_id = sec and speech_type_id = info;
  perform app.admin_cancel_booking(u, (select id from public.slot_bookings where student_id = st[3] and status = 'active'));
  perform tt.eq((select status from public.swap_waitlist where id = w), 'waiting', 'no promotion after the booking window closed');
  perform tt.expect_err(format('select app.cancel_booking(%L, %L)', tok[2], (b2 ->> 'booking_id')::uuid), 'PF423', 'booking_closed');
  perform app.job_cleanup_hourly();
  perform tt.eq((select status from public.swap_waitlist where id = w), 'expired', 'the hourly job expires waiters once the window is closed');

  ------------------------------------------------------------------ force swap, admin move
  update public.slot_booking_config set opens_at = now() - interval '1 hour', closes_at = now() + interval '3 days' where section_id = sec and speech_type_id = info;
  b3 := app.admin_book_student(u, st[5], tt.slot(sec, info, 3, 1));
  perform app.admin_force_swap(u, (b2 ->> 'booking_id')::uuid, (b3 #>> '{booking,booking_id}')::uuid);
  perform tt.eq((select slot_id from public.slot_bookings where id = (b2 ->> 'booking_id')::uuid), tt.slot(sec, info, 3, 1), 'force swap exchanged slot A');
  perform tt.eq((select slot_id from public.slot_bookings where id = (b3 #>> '{booking,booking_id}')::uuid), tt.slot(sec, info, 1, 1), 'force swap exchanged slot B');
  perform tt.eq((select count(*)::int from public.booking_slots where id in (tt.slot(sec, info, 3, 1), tt.slot(sec, info, 1, 1)) and status = 'booked'), 2, 'both slots stay booked after a swap');
  perform tt.expect_err(format('select app.admin_force_swap(%L, %L, %L)', u2, (b2 ->> 'booking_id')::uuid, (b3 #>> '{booking,booking_id}')::uuid), 'PF404', 'booking_not_found');
  perform app.admin_move_booking(u, (b3 #>> '{booking,booking_id}')::uuid, tt.slot(sec, info, 4, 1));
  perform tt.eq((select status from public.booking_slots where id = tt.slot(sec, info, 1, 1)), 'available', 'admin move frees the old slot');
  perform tt.expect_err(format('select app.admin_move_booking(%L, %L, %L)', u, (b3 #>> '{booking,booking_id}')::uuid, tt.slot(sec, info, 3, 1)), 'PF409', 'slot_taken');

  ------------------------------------------------------------------ max slots in multi-slot mode, hold budget
  perform tt.cfg(u, sec, spec, jsonb_build_object('allow_multi_slot', true, 'max_slots_per_student', 2));
  perform tt.slots(u, sec, spec, 3, 2);
  perform app.lock_slot(tok[6], tt.slot(sec, spec, 1, 1));
  perform app.lock_slot(tok[6], tt.slot(sec, spec, 1, 2));
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[6], tt.slot(sec, spec, 2, 1)), 'PF409', 'too_many_holds');
  perform app.book_slot(tok[6], tt.slot(sec, spec, 1, 1));
  perform app.book_slot(tok[6], tt.slot(sec, spec, 1, 2));
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[6], tt.slot(sec, spec, 2, 1)), 'PF409', 'max_slots_reached');
  perform tt.expect_err(format('select app.lock_slot(%L, %L)', tok[6], tt.slot(sec, spec, 2, 1)), 'PF409', 'max_slots_reached');   -- 2 booked = the cap: no hold either

  ------------------------------------------------------------------ sequential day lock
  perform tt.cfg(u, sec, pers, jsonb_build_object('sequential_day_lock', true));
  perform tt.slots(u, sec, pers, 3, 2);
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[7], tt.slot(sec, pers, 2, 1)), 'PF409', 'earlier_days_open');
  perform app.admin_book_student(u, st[1], tt.slot(sec, pers, 1, 1));
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[7], tt.slot(sec, pers, 2, 1)), 'PF409', 'earlier_days_open');
  perform app.book_slot(tok[7], tt.slot(sec, pers, 1, 2));
  perform tt.eq(app.get_my_bookings(tok[7]) #>> '{active,0,slot_number}', '2', 'day 1 slot 2 booked once day 1 is the earliest open day');
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[8], tt.slot(sec, pers, 3, 1)), 'PF409', 'earlier_days_open');
  update public.slot_booking_config set sequential_day_lock = false where section_id = sec and speech_type_id = pers;
  perform app.book_slot(tok[8], tt.slot(sec, pers, 3, 1));
  perform tt.ok(true, 'turning the lock off lets a later day be booked');

  ------------------------------------------------------------------ auto-assign after the deadline
  perform tt.expect_err(format('select app.auto_assign_remaining_slots(%L, %L, %L)', u, sec, pers), 'PF409', 'window_still_open');
  update public.slot_booking_config set opens_at = now() - interval '3 days', closes_at = now() - interval '1 hour' where section_id = sec and speech_type_id = pers;
  r := app.get_auto_assign_eligibility(u, sec, pers);
  perform tt.eq((r ->> 'eligible_students')::int, 5, 'eligibility counts students without a booking (8 - 3 booked)');
  perform tt.eq((r ->> 'open_slots')::int, 3, 'eligibility counts open future slots');
  perform tt.eq(r ->> 'window_closed', 'true', 'eligibility reports the window as closed');
  r := app.auto_assign_remaining_slots(u, sec, pers);
  perform tt.eq((r ->> 'assigned')::int, 3, 'auto-assign fills every open slot');
  perform tt.eq((r ->> 'unassigned')::int, 2, 'auto-assign reports who is left');
  perform tt.eq((select count(*)::int from public.slot_bookings where speech_type_id = pers and status = 'active' and booked_by = 'auto_assign'), 3, 'auto-assigned bookings are labelled');
  perform tt.eq((select count(*)::int from public.slot_bookings where speech_type_id = pers and status = 'active'), 6, 'existing bookings were never replaced');
  perform tt.eq((select count(*)::int from public.booking_slots where speech_type_id = pers and status <> 'booked'), 0, 'all slots are booked');
  r := app.auto_assign_remaining_slots(u, sec, pers);
  perform tt.eq((r ->> 'assigned')::int, 0, 'running auto-assign twice assigns nothing more');

  ------------------------------------------------------------------ slots and copy: booked slots are never touched
  perform tt.eq((app.slots_delete_empty(u, sec, pers) ->> 'deleted')::int, 0, 'slots_delete_empty never removes booked slots');
  perform tt.cfg(u2, sec2, info);
  perform tt.eq((app.slots_generate(u2, sec2, info, array[app.course_today() + 1], 3) ->> 'created')::int, 3, 'slots_generate creates slots');
  perform tt.eq((app.slots_generate(u2, sec2, info, array[app.course_today() + 1], 3) ->> 'created')::int, 0, 'slots_generate is idempotent');
  r := app.copy_booking_settings(u, sec, array[sec], null, array['rules']);
  perform tt.eq(r #>> '{results,0,ok}', 'false', 'copy_booking_settings reports a per-target error');
  perform tt.expect_err(format('select app.copy_booking_settings(%L, %L, %L)', u2, sec, array[sec2]), 'PF403', 'forbidden');
  perform tt.expect_err(format('select app.copy_booking_settings(%L, %L, %L)', u, sec, array[sec2]), 'PF403', 'forbidden');
end $$;
rollback;
