-- get_slots returns per-date waitlist counts for full dates (counts only).
begin;
do $$
declare
  f jsonb := tt.makeup_fixture(3, 6, 'wl'); u uuid := (f ->> 'user')::uuid; sec uuid := (f ->> 'section')::uuid;
  intro uuid := (f ->> 'intro')::uuid;
  st uuid[] := array(select jsonb_array_elements_text(f -> 'students')::uuid); tok text[]; i int; r jsonb; d text;
begin
  for i in 1..6 loop tok[i] := tt.session(st[i]); end loop;
  perform tt.cfg(u, sec, intro); perform tt.slots(u, sec, intro, 2, 2);
  -- day 1 full (students 1, 2); students 3 and 4 book day 2 and wait for day 1
  perform app.book_slot(tok[1], tt.slot(sec, intro, 1, 1));
  perform app.book_slot(tok[2], tt.slot(sec, intro, 1, 2));
  perform app.book_slot(tok[3], tt.slot(sec, intro, 2, 1));
  perform app.book_slot(tok[4], tt.slot(sec, intro, 2, 2));
  d := (app.course_today() + 1)::text;
  perform app.join_waitlist(tok[3], intro, app.course_today() + 1);
  perform app.join_waitlist(tok[4], intro, app.course_today() + 1);
  r := app.get_slots(tok[5], intro);
  perform tt.eq((r -> 'waitlist_counts' ->> d)::int, 2, 'get_slots counts two students waiting for the full date');
  perform tt.ok(not (r -> 'waitlist_counts') ? (app.course_today() + 2)::text, 'dates nobody waits for are left out');
  perform tt.ok(r::text !~ st[3]::text, 'waitlist counts carry no student ids');
end $$;
rollback;
