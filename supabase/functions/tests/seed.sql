-- Integration seed (local test database only; needs supabase/tests/_lib.sql for the tt.* helpers).
create table public.it_seed (j jsonb);
do $$
declare
  u uuid := tt.instructor('edgeit'); sec uuid := tt.section(u, 'Edge IT');
  st uuid[] := tt.students(u, sec, 6, 'E');
  info uuid := tt.stype('Informative'); code text; today date := app.course_today();
begin
  perform tt.cfg(u, sec, info);
  perform tt.slots(u, sec, info, 3, 2);
  perform app.presenters_save(u, sec, jsonb_build_array(
    jsonb_build_object('student_id', st[2], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 1),
    jsonb_build_object('student_id', st[3], 'speech_type_id', info, 'scheduled_date', today, 'presentation_order', 2)));
  perform app.schedule_publish(u, sec);
  select c.code into code from public.access_codes c where c.section_id = sec;
  insert into public.it_seed values (jsonb_build_object('section_id', sec, 'students', to_jsonb(st), 'info_type', info, 'code', code,
    'slot_1', tt.slot(sec, info, 1, 1), 'slot_2', tt.slot(sec, info, 1, 2), 'slot_3', tt.slot(sec, info, 2, 1)));
end $$;
