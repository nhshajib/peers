-- Section 8.2: the make-up limit holds through EVERY writer path.
begin;
do $$
declare
  f jsonb := tt.makeup_fixture(3, 9);
  u uuid := (f ->> 'user')::uuid; sec uuid := (f ->> 'section')::uuid;
  mk uuid := (f ->> 'makeup')::uuid; intro uuid := (f ->> 'intro')::uuid; info uuid := (f ->> 'info')::uuid;
  pers uuid := tt.stype('Persuasive');
  st uuid[] := array(select jsonb_array_elements_text(f -> 'students')::uuid);
  tok text[]; i int; b jsonb; b1 uuid; b_info uuid; v_n int; sec2 uuid; w uuid; dummy jsonb;
  v_a uuid; v_b uuid;
begin
  for i in 1..9 loop tok[i] := tt.session(st[i]); end loop;

  -- fill the 3 places: one student path, one admin path, one more student path
  b := app.book_makeup(tok[1], tt.slot(sec, mk, 1, 1), intro);
  b1 := (b ->> 'booking_id')::uuid;
  perform tt.eq(b #>> '{booking,missed_speech_types,0}', 'Introductory', 'student make-up returns missed_speech_types as a name');
  perform app.admin_book_student(u, st[2], tt.slot(sec, mk, 1, 2), intro);
  perform app.book_makeup(tok[3], tt.slot(sec, mk, 1, 3), intro);
  select count(*) into v_n from public.slot_bookings where status = 'active' and original_speech_type_id = intro;
  perform tt.eq(v_n, 3, 'three make-up places taken');

  -- path 1: student book_makeup
  perform tt.expect_err(format('select app.book_makeup(%L, %L, %L)', tok[4], tt.slot(sec, mk, 2, 1), intro), 'PF409', 'makeup_capacity_full');
  -- path 1b: student book_slot with the original type (same RPC family)
  perform tt.expect_err(format('select app.book_slot(%L, %L, %L)', tok[4], tt.slot(sec, mk, 2, 1), intro), 'PF409', 'makeup_capacity_full');
  -- path 2: admin_book_student
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L, %L)', u, st[4], tt.slot(sec, mk, 2, 1), intro), 'PF409', 'makeup_capacity_full');

  -- path 3: move. A make-up for another original type is moved/changed into the full type
  b := app.admin_book_student(u, st[5], tt.slot(sec, mk, 2, 2), info);
  b_info := (b #>> '{booking,booking_id}')::uuid;
  perform tt.expect_err(format('select app.admin_move_booking(%L, %L, %L, %L)', u, b_info, tt.slot(sec, mk, 2, 3), intro), 'PF409', 'makeup_capacity_full');
  -- moving a booking inside its own type must still work (a booking does not count against itself)
  perform app.admin_move_booking(u, b1, tt.slot(sec, mk, 3, 1));
  perform tt.eq((select status from public.booking_slots where id = tt.slot(sec, mk, 1, 1)), 'available', 'old slot freed by move');
  perform tt.eq((select status from public.booking_slots where id = tt.slot(sec, mk, 3, 1)), 'booked', 'new slot booked by move');
  perform app.reschedule_booking(tok[1], b1, tt.slot(sec, mk, 3, 2));
  perform tt.ok(true, 'student reschedule inside the full make-up type succeeds');
  -- raw update that changes the original type into the full one
  perform tt.expect_err(format('update public.slot_bookings set original_speech_type_id = %L where id = %L', intro, b_info), 'PF409', 'makeup_capacity_full');
  -- ... and into a type that is not offered at all
  perform tt.expect_err(format('update public.slot_bookings set original_speech_type_id = %L where id = %L', pers, b_info), 'PF409', 'makeup_type_not_offered');

  -- path 4: waitlist. Joining is refused for make-up types
  perform tt.expect_err(format('select app.join_waitlist(%L, %L, null)', tok[6], mk), 'PF422', 'waitlist_not_for_makeup');
  -- a raw waitlist row must not get around the trigger: cancelling frees a slot AND a place, but the waiter is dropped
  insert into public.swap_waitlist (section_id, speech_type_id, student_id) values (sec, mk, st[6]) returning id into w;
  perform app.admin_cancel_booking(u, (select id from public.slot_bookings where student_id = st[3] and status = 'active'));
  perform tt.eq((select status from public.swap_waitlist where id = w), 'expired', 'make-up waitlist entry is never promoted');
  perform tt.eq((select count(*)::int from public.slot_bookings where student_id = st[6]), 0, 'no booking created by the waitlist for make-up');
  select count(*) into v_n from public.slot_bookings where status = 'active' and original_speech_type_id = intro;
  perform tt.eq(v_n, 2, 'a cancelled make-up frees exactly one place');
  -- refill so the type is full again
  perform app.admin_book_student(u, st[7], tt.slot(sec, mk, 2, 3), intro);

  -- path 5: auto-assign refuses make-up types outright
  perform tt.expect_err(format('select app.auto_assign_remaining_slots(%L, %L, %L)', u, sec, mk), 'PF422', 'makeup_not_auto_assignable');
  -- ... and book_core with the auto_assign source still hits the trigger
  perform tt.expect_err(format('select app.book_core(%L, %L, %L, %L)', st[8], tt.slot(sec, mk, 4, 1), intro, 'auto_assign'), 'PF409', 'makeup_capacity_full');

  -- path 6: raw SQL as postgres and as service_role
  perform tt.expect_err(format($q$insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, original_speech_type_id, confirmation_code, booked_by)
                                  values (%L, %L, %L, %L, %L, 'RAWINSRT', 'instructor')$q$, tt.slot(sec, mk, 4, 2), sec, mk, st[8], intro), 'PF409', 'makeup_capacity_full');
  v_a := tt.slot(sec, mk, 4, 3); v_b := tt.slot(sec, mk, 5, 3);
  set local role service_role;
  perform tt.expect_err(format($q$insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, original_speech_type_id, confirmation_code, booked_by)
                                  values (%L, %L, %L, %L, %L, 'RAWSRVRL', 'instructor')$q$, v_a, sec, mk, st[8], intro), 'PF409', 'makeup_capacity_full');
  reset role;
  -- raw insert with no original type, and with the make-up type as its own original
  perform tt.expect_err(format($q$insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, confirmation_code, booked_by)
                                  values (%L, %L, %L, %L, 'RAWNOORG', 'instructor')$q$, tt.slot(sec, mk, 4, 2), sec, mk, st[8]), 'PF422', 'makeup_requires_one_original_type');
  perform tt.expect_err(format($q$insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, original_speech_type_id, confirmation_code, booked_by)
                                  values (%L, %L, %L, %L, %L, 'RAWSELF1', 'instructor')$q$, tt.slot(sec, mk, 4, 2), sec, mk, st[8], mk), 'PF422', 'invalid_original_type');

  -- path 7: reactivation of a cancelled booking while the type is full
  select id into b1 from public.slot_bookings where student_id = st[3] and status = 'cancelled';
  perform tt.expect_err(format('update public.slot_bookings set status = %L, cancelled_at = null where id = %L', 'active', b1), 'PF409', 'makeup_capacity_full');

  -- path 8: copy_booking_settings with LOWER limits keeps existing bookings, but new ones fail
  sec2 := tt.section(u, 'Sec C');
  perform app.booking_config_set(u, sec2, mk, jsonb_build_object('enabled', true, 'opens_at', now() - interval '1 hour',
            'closes_at', now() + interval '1 day', 'makeup_limits', jsonb_build_object(intro::text, 1)));
  select count(*) into v_n from public.slot_bookings where status = 'active' and section_id = sec and original_speech_type_id = intro;
  dummy := app.copy_booking_settings(u, sec2, array[sec], null, array['makeup']);
  perform tt.eq((dummy #>> '{results,0,ok}')::boolean, true, 'copy_booking_settings reports success per target');
  perform tt.eq((select count(*)::int from public.slot_bookings where status = 'active' and section_id = sec and original_speech_type_id = intro), v_n,
                'copy with lower limits keeps existing make-up bookings');
  perform tt.eq((select max_bookings from public.makeup_capacity_limits l join public.slot_booking_config g on g.id = l.config_id
                  where g.section_id = sec and l.original_speech_type_id = intro), 1, 'lower limit copied');
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L, %L)', u, st[9], tt.slot(sec, mk, 5, 1), intro), 'PF409', 'makeup_capacity_full');

  -- duplicate and malformed originals
  perform app.booking_config_set(u, sec, mk, jsonb_build_object('makeup_limits', jsonb_build_object(intro::text, 3, info::text, 5)));
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L, %L)', u, st[5], tt.slot(sec, mk, 5, 1), info), 'PF409', 'makeup_duplicate_original_type');
  perform tt.expect_err(format('select app.book_slot(%L, %L)', tok[9], tt.slot(sec, mk, 5, 1)), 'PF422', 'makeup_requires_one_original_type');
  perform tt.expect_err(format('select app.book_makeup(%L, %L, null)', tok[9], tt.slot(sec, mk, 5, 1)), 'PF422', 'makeup_requires_one_original_type');
  -- original type on a regular slot is rejected
  perform tt.cfg(u, sec, intro);
  perform tt.slots(u, sec, intro, 2, 2);
  perform tt.expect_err(format('select app.book_slot(%L, %L, %L)', tok[9], tt.slot(sec, intro, 1, 1), info), 'PF422', 'original_type_only_for_makeup');

  -- limit 0 closes an original type; an absent key means "not offered"
  perform app.booking_config_set(u, sec, mk, jsonb_build_object('makeup_limits', jsonb_build_object(info::text, 0)));
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L, %L)', u, st[9], tt.slot(sec, mk, 5, 2), info), 'PF409', 'makeup_capacity_full');
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L, %L)', u, st[9], tt.slot(sec, mk, 5, 2), intro), 'PF409', 'makeup_type_not_offered');
  perform tt.expect_err(format('select app.admin_book_student(%L, %L, %L, %L)', u, st[9], tt.slot(sec, mk, 5, 2), pers), 'PF409', 'makeup_type_not_offered');

  -- PostgREST roles cannot write at all
  set local role authenticated;
  perform tt.expect_err(format($q$insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, original_speech_type_id, confirmation_code, booked_by)
                                  values (%L, %L, %L, %L, %L, 'RAWAUTHN', 'instructor')$q$, v_b, sec, mk, st[9], intro), '42501');
  reset role;
  set local role anon;
  perform tt.expect_err(format($q$insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, original_speech_type_id, confirmation_code, booked_by)
                                  values (%L, %L, %L, %L, %L, 'RAWANON1', 'instructor')$q$, v_b, sec, mk, st[9], intro), '42501');
  reset role;

  -- static: the trigger exists and is enabled
  perform tt.ok(exists (select 1 from pg_trigger where tgrelid = 'public.slot_bookings'::regclass
                         and tgname = 'trg_enforce_makeup_capacity' and tgenabled = 'O'), 'make-up capacity trigger exists and is enabled');
end $$;
rollback;
