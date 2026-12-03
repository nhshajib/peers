-- Deleting a section (or an instructor account) leaves zero child rows anywhere.
begin;
create function pg_temp.counts() returns jsonb language sql as $$
  select jsonb_object_agg(table_name,
           (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int)
    from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' $$;

do $$
declare
  f jsonb; u uuid; sec uuid; st uuid[]; info uuid := tt.stype('Informative'); mk uuid := tt.stype('Make-up Speech'); intro uuid := tt.stype('Introductory');
  base jsonb; after jsonb; t text; tok text[]; r jsonb; code text; b jsonb; i int; v_id uuid; v_left int;
  rat jsonb := '{"preparation":5,"nonverbals":4,"clarity":3,"interest":4,"dynamism":5}';
begin
  for i in 1..2 loop
    if i = 2 then base := pg_temp.counts(); end if;          -- account deletion must also remove the instructor's own rows
    u := tt.instructor('cas' || i);
    perform app.ai_key_put(u, 'gemini', '\x01', 'abcd');
    perform app.backup_codes_generate(u);
    perform app.speech_type_create(u, 'Own Type ' || i);
    if i = 1 then base := pg_temp.counts(); end if;          -- section deletion keeps the instructor's profile, keys and types
    sec := tt.section(u, 'Cascade ' || i);
    st := tt.students(u, sec, 5);
    perform tt.claim_fast(st[1]);
    tok := array(select tt.session(s) from unnest(st) s);
    perform app.import_students(u, sec, jsonb_build_array(jsonb_build_object('first_name', 'Pri', 'last_name', 'Vate',
              'univ_id_hmac', encode(extensions.digest('z', 'sha256'), 'hex'), 'univ_id_ct', 'beef')));
    -- schedule, code, feedback
    perform app.presenters_save(u, sec, jsonb_build_array(jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', app.course_today(), 'presentation_order', 1)));
    perform app.schedule_publish(u, sec);
    select a.code into code from public.access_codes a where a.section_id = sec;
    perform app.submit_feedback(tok[1], code, st[2], rat, 'c');
    perform app.ai_run_record(u, sec, 'gemini', 'm', '{}', '{}');
    -- booking: config, limits, slots, bookings (active + cancelled), waitlist, notifications
    perform tt.cfg(u, sec, info);
    perform tt.cfg(u, sec, mk, jsonb_build_object('makeup_limits', jsonb_build_object(intro::text, 2)));
    perform tt.slots(u, sec, info, 2, 2);
    perform tt.slots(u, sec, mk, 2, 2);
    b := app.book_slot(tok[1], tt.slot(sec, info, 1, 1));
    perform app.cancel_booking(tok[1], (b ->> 'booking_id')::uuid);
    perform app.book_slot(tok[1], tt.slot(sec, info, 1, 2));
    perform app.book_slot(tok[2], tt.slot(sec, info, 2, 1));
    perform app.join_waitlist(tok[2], info, app.course_today() + 1);
    perform app.book_makeup(tok[3], tt.slot(sec, mk, 1, 1), intro);
    perform app.lock_slot(tok[4], tt.slot(sec, info, 2, 2));
    insert into public.swap_notifications (student_id, section_id, kind) values (st[1], sec, 'test');
    perform app.student_message_send(tok[1], 's', 'hello');
    perform app.message_reply(u, (select id from public.student_messages where section_id = sec limit 1), 'hi');
    perform app.request_pin_reset(st[3], 'n', '10.0.0.7');
    perform app.submit_name_correction(sec, 'x y', 'Xx', 'Yy', st[4], 'r', '10.0.0.7');
    insert into public.security_events (actor_kind, event) values ('student', 'noise');
    perform tt.ok((select count(*) from public.slot_bookings where section_id = sec) >= 4 and (select count(*) from public.student_sessions) >= 5, format('fixture %s has data in every child table', i));

    if i = 1 then
      perform app.delete_section(u, sec);
    else
      delete from auth.users where id = u;          -- account deletion cascades through the sections as well
    end if;
    after := pg_temp.counts();
    for t in select jsonb_object_keys(base) loop
      if t in ('security_events', 'allowed_instructors', 'rate_limits') then continue; end if;   -- audit / global state, not tenant data
      if (after -> t) <> (base -> t) then
        raise exception 'FAIL: table % has % rows after delete (baseline %)', t, after -> t, base -> t;
      end if;
    end loop;
    perform tt.ok(true, case i when 1 then 'delete_section leaves every public table at its baseline row count' else 'deleting the auth user leaves every public table at its baseline row count' end);
  end loop;

  -- declarative cascade: every FK pointing at the tenant tables cascades (or nulls) on delete
  select count(*) into v_left from pg_constraint c
   where c.contype = 'f' and c.confrelid in ('public.sections'::regclass, 'public.students_roster'::regclass,
         'public.booking_slots'::regclass, 'public.slot_bookings'::regclass, 'public.slot_booking_config'::regclass,
         'public.student_messages'::regclass, 'auth.users'::regclass)
     and c.confdeltype not in ('c', 'n');
  perform tt.eq(v_left, 0, 'every FK that points at a tenant table cascades (or nulls) on delete');
end $$;
rollback;
