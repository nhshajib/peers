-- 2100: seed data. No email addresses here: the first super admin is inserted by hand, e.g.
--   insert into public.allowed_instructors (email, is_super_admin) values ('<super admin email, lower case>', true);

insert into public.speech_types (name, is_makeup, sort_order, owner_id) values
  ('Introductory', false, 1, null),
  ('Informative', false, 2, null),
  ('Persuasive', false, 3, null),
  ('Special Occasion', false, 4, null),
  ('Make-up Speech', true, 5, null)
on conflict do nothing;

insert into public.semesters (name, starts_on, ends_on, is_current)
values ('Spring 2027', date '2027-01-20', date '2027-05-10', true)
on conflict (name) do nothing;
