-- Demo data for the hosted preview: four sections, ten students each. Safe to run on the Supabase
-- project; remove everything it adds with demo_remove.sql. Run as one statement (execute_sql).
--
-- Owner: a demo instructor account (demo-instructor at peerfeedback.invalid) with no password (nobody can sign in as it).
-- Students start unclaimed: each picks a 4-digit PIN on first sign-in.
-- In every section: today's 4 Informative presenters (students 2-5) with a rating code; student 1 has
-- rated on 6 earlier class days and has released feedback; Persuasive booking open until
-- 11:59 PM New York time two days from today, 5 days x 4 slots, students 6-10 already booked.

do $$
declare
  v_email text := 'demo-instructor' || chr(64) || 'peerfeedback.invalid';
  u uuid;
  intro uuid := (select id from public.speech_types where name = 'Introductory' and owner_id is null);
  info  uuid := (select id from public.speech_types where name = 'Informative'  and owner_id is null);
  pers  uuid := (select id from public.speech_types where name = 'Persuasive'   and owner_id is null);
  today date := app.course_today();
  names text[][] := array[
    ['Maya','Okafor'],['Daniel','Reyes'],['Priya','Natarajan'],['Jonah','Whitfield'],['Sofia','Marchetti'],
    ['Ethan','Brooks'],['Amara','Diallo'],['Lucas','Ferreira'],['Hannah','Kim'],['Omar','Haddad'],
    ['Grace','Liu'],['Noah','Bennett'],['Isabel','Ortiz'],['Samuel','Adeyemi'],['Chloe','Martin'],
    ['Leo','Novak'],['Zara','Hussain'],['Owen','Gallagher'],['Mei','Tanaka'],['Ruby','Clarke'],
    ['Mateo','Silva'],['Ava','Lindqvist'],['Kofi','Mensah'],['Elena','Petrova'],['Jack','Turner'],
    ['Layla','Rahman'],['Felix','Wagner'],['Nora','Byrne'],['Diego','Castillo'],['Iris','Johansson'],
    ['Ben','Okoro'],['Lucia','Romano'],['Theo','Laurent'],['Aisha','Bello'],['Max','Schneider'],
    ['Clara','Moreau'],['Ryan','Patel'],['Yuki','Sato'],['Adam','Kowalski'],['Lena','Fischer']];
  sec uuid; st uuid[]; s int; i int; d int; p int;
  past date[] := array[today - 79, today - 65, today - 51, today - 37, today - 23, today - 2];
begin
  if exists (select 1 from public.allowed_instructors where email = v_email) then
    raise exception 'demo data already present; run demo_remove.sql first';
  end if;

  insert into public.allowed_instructors (email, is_super_admin) values (v_email, false);
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', v_email,
          now(), now(), now(), '{"provider":"email","providers":["email"]}', '{"display_name":"Demo Instructor"}')
  returning id into u;

  for s in 1..4 loop
    sec := (app.section_create(u, 'Demo Section ' || s) ->> 'id')::uuid;
    st := '{}';
    for i in 1..10 loop
      st := st || (app.student_add(u, sec, names[(s - 1) * 10 + i][1], names[(s - 1) * 10 + i][2]) ->> 'id')::uuid;
    end loop;

    -- today: 4 Informative presenters, published (creates today's rating code)
    perform app.presenters_save(u, sec, (
      select jsonb_agg(jsonb_build_object('student_id', st[x.n], 'speech_type_id', info,
                                          'scheduled_date', today, 'presentation_order', x.o))
        from (values (3, 1), (2, 2), (4, 3), (5, 4)) x(n, o)));
    perform app.schedule_publish(u, sec);

    -- student 1 rated on six earlier class days (6 of 10 days counted)
    for d in 1..6 loop
      insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, feedback_date,
                                        preparation, nonverbals, clarity, interest, dynamism, comments,
                                        feedback_released, released_at, created_at)
      values (sec, case when d <= 2 then intro else info end, st[1], st[4 + d], past[d],
              4, 3, 4, 4, 3, 'Clear structure and good eye contact.', true, now() - interval '1 day',
              past[d]::timestamptz + interval '10 hours');
    end loop;

    -- feedback student 1 received: Introductory (5 ratings) and Informative (4 ratings), released
    for p in 2..6 loop
      insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, feedback_date,
                                        preparation, nonverbals, clarity, interest, dynamism, comments,
                                        feedback_released, released_at, created_at)
      values (sec, intro, st[p], st[1], today - 72, 3 + (p % 3), 3 + (p % 2), 4, 3 + (p % 3), 3,
              case p % 4 when 0 then 'Your opening story pulled everyone in.'
                         when 1 then 'Slow down a little in the middle section.'
                         when 2 then 'Great energy. The ending felt rushed.'
                         else null end,
              true, (today - 70)::timestamptz + interval '12 hours', (today - 72)::timestamptz + interval '10 hours');
    end loop;
    for p in 7..10 loop
      insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, feedback_date,
                                        preparation, nonverbals, clarity, interest, dynamism, comments,
                                        feedback_released, released_at, created_at)
      values (sec, info, st[p], st[1], today - 2, 4 + (p % 2), 4, 3 + (p % 3), 4, 3 + (p % 2),
              case p % 3 when 0 then 'Strong sources, and the chart on slide 3 helped a lot.'
                         when 1 then 'Clear and well paced. Try fewer notes next time.'
                         else null end,
              true, (today - 1)::timestamptz + interval '9 hours', (today - 2)::timestamptz + interval '10 hours');
    end loop;

    -- Persuasive booking open now, closes 11:59 PM New York time two days from today
    perform app.booking_config_set(u, sec, pers, jsonb_build_object(
      'enabled', true, 'opens_at', now() - interval '1 hour',
      'closes_at', ((today + 2)::timestamp + interval '23 hours 59 minutes') at time zone 'America/New_York',
      'hold_seconds', 120, 'max_slots_per_student', 1));
    perform app.slots_generate(u, sec, pers, (select array_agg(today + g) from generate_series(1, 5) g), 4);
    for i in 6..10 loop
      perform app.admin_book_student(u, st[i], (
        select b.id from public.booking_slots b
         where b.section_id = sec and b.speech_type_id = pers and b.status = 'available'
         order by b.slot_date, b.slot_number limit 1));
    end loop;
  end loop;
end $$;

-- today's rating code per demo section
select s.name, c.code
  from public.sections s join public.access_codes c on c.section_id = s.id and c.valid_on = app.course_today() and c.active
 where s.name like 'Demo Section %' order by s.name;
