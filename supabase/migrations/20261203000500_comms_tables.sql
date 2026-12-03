-- 0500: messages and student requests.

create table public.student_messages (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null,
  student_id uuid not null,
  sender_role text not null check (sender_role in ('student', 'instructor')),
  parent_id uuid references public.student_messages (id) on delete cascade,
  subject text check (length(subject) <= 200),
  body text not null check (length(body) between 1 and 4000),
  read_at timestamptz,                      -- read by the recipient
  created_at timestamptz not null default now(),
  foreign key (student_id, section_id) references public.students_roster (id, section_id) on delete cascade
);
create index student_messages_section_idx on public.student_messages (section_id, created_at desc);
create index student_messages_student_idx on public.student_messages (student_id, created_at desc);

create table public.pin_reset_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  section_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'completed', 'rejected')),
  note text check (length(note) <= 500),
  handled_by uuid,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (student_id, section_id) references public.students_roster (id, section_id) on delete cascade
);
create unique index pin_reset_requests_one_pending on public.pin_reset_requests (student_id) where status = 'pending';
create index pin_reset_requests_section_idx on public.pin_reset_requests (section_id, status);

create table public.name_correction_requests (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  student_id uuid,
  typed_name text check (length(typed_name) <= 200),
  requested_first text not null check (length(btrim(requested_first)) between 1 and 80),
  requested_last text not null check (length(btrim(requested_last)) between 1 and 80),
  reason text check (length(reason) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  handled_by uuid,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (student_id, section_id) references public.students_roster (id, section_id) on delete cascade
);
create index name_correction_requests_section_idx on public.name_correction_requests (section_id, status);
