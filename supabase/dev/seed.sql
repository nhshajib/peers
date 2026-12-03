-- Local development seed. NEVER applied to the Supabase project.
-- Loaded by scripts/dev-backend.sh after the migrations and supabase/tests/_lib.sql.
-- Expects: set pf.pepper = '<PIN_PEPPER used by the local edge functions>';
--
-- Signs in as: section "Section 004", student "Maya Okafor", PIN 4827.
-- Also claimed with PIN 4827: Daniel Reyes, Priya Natarajan. Everyone else is unclaimed.

create table if not exists public.dev_seed (j jsonb);
truncate public.dev_seed;

do $$
declare
  u uuid := tt.instructor('devinstructor');
  sec uuid := tt.section(u, 'Section 004');
  sec2 uuid := tt.section(u, 'Section 011');
  intro uuid := tt.stype('Introductory');
  info uuid := tt.stype('Informative');
  pers uuid := tt.stype('Persuasive');
  today date := app.course_today();
  names text[][] := array[
    ['Maya','Okafor'],['Daniel','Reyes'],['Priya','Natarajan'],['Jonah','Whitfield'],['Sofia','Marchetti'],
    ['Ethan','Brooks'],['Amara','Diallo'],['Lucas','Ferreira'],['Hannah','Kim'],['Omar','Haddad'],
    ['Grace','Liu'],['Noah','Bennett'],['Isabel','Ortiz'],['Samuel','Adeyemi'],['Chloe','Martin'],
    ['Leo','Novak'],['Zara','Hussain'],['Owen','Gallagher'],['Mei','Tanaka'],['Ruby','Clarke'],
    ['Mateo','Silva'],['Ava','Lindqvist'],['Kofi','Mensah'],['Elena','Petrova']];
  st uuid[] := '{}';
  i int; d int; p int; code text; pepper text := current_setting('pf.pepper');
  past date[];
begin
  for i in 1..array_length(names, 1) loop
    st := st || (app.student_add(u, sec, names[i][1], names[i][2]) ->> 'id')::uuid;
  end loop;
  perform app.student_add(u, sec2, 'Test', 'Student');

  -- real PIN proofs (same HMAC the edge computes), bcrypt cost 4 to keep the seed fast
  for i in 1..3 loop
    update public.student_credentials
       set pin_hash = extensions.crypt(
             encode(extensions.hmac(convert_to(st[i]::text || ':4827', 'utf8'), convert_to(pepper, 'utf8'), 'sha256'), 'hex'),
             extensions.gen_salt('bf', 4)),
           pin_version = pin_version + 1
     where student_id = st[i];
    update public.students_roster set claimed_at = now() - interval '60 days' where id = st[i];
  end loop;

  -- today: 4 Informative presenters, published, with a submit code
  perform app.presenters_save(u, sec, (
    select jsonb_agg(jsonb_build_object('student_id', st[x.n], 'speech_type_id', info,
                                        'scheduled_date', today, 'presentation_order', x.o))
      from (values (3, 1), (2, 2), (4, 3), (5, 4)) x(n, o)));
  perform app.schedule_publish(u, sec);
  select c.code into code from public.access_codes c where c.section_id = sec and c.valid_on = today and c.active;

  -- six past class days on which Maya rated someone (participation 6 of 10)
  past := array[today - 79, today - 65, today - 51, today - 37, today - 23, today - 2];
  for d in 1..6 loop
    insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, feedback_date,
                                      preparation, nonverbals, clarity, interest, dynamism, comments,
                                      feedback_released, released_at, created_at)
    values (sec, case when d <= 2 then intro else info end, st[1], st[6 + d], past[d],
            4, 3, 4, 4, 3, 'Clear structure and good eye contact.', true, now() - interval '1 day', past[d]::timestamptz + interval '10 hours');
  end loop;

  -- feedback Maya received: Introductory (released), Informative two days ago (released, 2 new)
  for p in 2..10 loop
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
  for p in 11..20 loop
    insert into public.peer_feedback (section_id, speech_type_id, reviewer_id, presenter_id, feedback_date,
                                      preparation, nonverbals, clarity, interest, dynamism, comments,
                                      feedback_released, released_at, created_at)
    values (sec, info, st[p], st[1], today - 2, 4 + (p % 2), 4, 3 + (p % 3), 4, 3 + (p % 2),
            case p % 3 when 0 then 'Strong sources, and the chart on slide 3 helped a lot.'
                       when 1 then 'Clear and well paced. Try fewer notes next time.'
                       else null end,
            true, (today - 1)::timestamptz + interval '9 hours', (today - 2)::timestamptz + interval '10 hours');
  end loop;

  -- Persuasive booking: open now, closes in 2 days; 5 days x 6 slots, some taken by classmates
  perform tt.cfg(u, sec, pers, jsonb_build_object('closes_at', ((today + 2)::timestamp + interval '23 hours 59 minutes') at time zone 'America/New_York',
                                                   'hold_seconds', 120, 'max_slots_per_student', 1));
  perform tt.slots(u, sec, pers, 5, 6);
  for i in 6..20 loop
    perform app.admin_book_student(u, st[i], (
      select s.id from public.booking_slots s
       where s.section_id = sec and s.speech_type_id = pers and s.status = 'available'
       order by s.slot_date, s.slot_number limit 1));
  end loop;

  insert into public.dev_seed values (jsonb_build_object(
    'section_id', sec, 'section_name', 'Section 004', 'student', st[1], 'student_name', 'Maya Okafor',
    'pin', '4827', 'submit_code', code, 'instructor_user', u));
end $$;

select j from public.dev_seed;
