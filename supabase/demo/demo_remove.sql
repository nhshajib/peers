-- Removes everything demo_seed.sql added (sections cascade to students, feedback, bookings, codes).
do $$
declare u uuid := (select id from auth.users where email = 'demo-instructor' || chr(64) || 'peerfeedback.invalid');
begin
  if u is not null then
    delete from public.sections where instructor_id = u;
    delete from auth.users where id = u;
  end if;
  delete from public.allowed_instructors where email = 'demo-instructor' || chr(64) || 'peerfeedback.invalid';
end $$;
