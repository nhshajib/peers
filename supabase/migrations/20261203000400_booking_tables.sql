-- 0400: slot booking.
-- Bookings are soft-cancelled (status). slot_key is non-null only for active bookings, so the
-- deferrable unique constraint allows exactly one active booking per slot (and an atomic swap).

create table public.slot_booking_config (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  speech_type_id uuid not null references public.speech_types (id),
  enabled boolean not null default false,
  opens_at timestamptz,
  closes_at timestamptz,
  max_slots_per_student int not null default 1 check (max_slots_per_student between 1 and 10),
  hold_seconds int not null default 120 check (hold_seconds between 30 and 900),
  allow_multi_slot boolean not null default false,
  sequential_day_lock boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (section_id, speech_type_id),
  check (opens_at is null or closes_at is null or closes_at > opens_at),
  check (not enabled or (opens_at is not null and closes_at is not null))   -- enabled always has a window
);

-- Make-up places per ORIGINAL speech type (FK-checked, rename-safe). A missing row means the
-- original type is NOT offered as a make-up; 0 means closed.
create table public.makeup_capacity_limits (
  config_id uuid not null references public.slot_booking_config (id) on delete cascade,
  original_speech_type_id uuid not null references public.speech_types (id),
  max_bookings int not null check (max_bookings >= 0),
  primary key (config_id, original_speech_type_id)
);

create table public.booking_slots (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  speech_type_id uuid not null references public.speech_types (id),
  slot_date date not null,
  slot_number int not null check (slot_number > 0),
  status text not null default 'available' check (status in ('available', 'locked', 'booked')),
  locked_by_student_id uuid,
  locked_by_session_id uuid,
  locked_at timestamptz,
  lock_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (section_id, speech_type_id, slot_date, slot_number),
  constraint booking_slots_composite_uk unique (id, section_id, speech_type_id),   -- composite-FK target
  check ((status = 'locked') = (lock_expires_at is not null and locked_by_session_id is not null))
);
create index booking_slots_open_idx on public.booking_slots (section_id, speech_type_id, slot_date) where status <> 'booked';
create index booking_slots_lock_expiry_idx on public.booking_slots (lock_expires_at) where status = 'locked';
create index booking_slots_session_idx on public.booking_slots (locked_by_session_id) where status = 'locked';

create table public.slot_bookings (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null,
  section_id uuid not null references public.sections (id) on delete cascade,
  speech_type_id uuid not null references public.speech_types (id),
  student_id uuid not null,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  original_speech_type_id uuid references public.speech_types (id),     -- make-up bookings only
  confirmation_code text not null unique,
  booked_by text not null check (booked_by in ('student', 'instructor', 'auto_assign', 'waitlist')),
  cancelled_at timestamptz,
  slot_key uuid generated always as (case when status = 'active' then slot_id end) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (slot_id, section_id, speech_type_id)
    references public.booking_slots (id, section_id, speech_type_id) on delete cascade,
  foreign key (student_id, section_id) references public.students_roster (id, section_id) on delete cascade,
  constraint slot_bookings_slot_key_uk unique (slot_key) deferrable initially immediate,
  check ((status = 'cancelled') = (cancelled_at is not null))
);
-- a student cannot hold two active make-ups for the same original type (the trigger gives the friendly error first)
create unique index slot_bookings_one_makeup_per_original
  on public.slot_bookings (student_id, speech_type_id, original_speech_type_id)
  where status = 'active' and original_speech_type_id is not null;
create index slot_bookings_student_idx on public.slot_bookings (student_id) where status = 'active';
create index slot_bookings_type_idx on public.slot_bookings (section_id, speech_type_id) where status = 'active';
create index slot_bookings_slot_idx on public.slot_bookings (slot_id);

create table public.swap_waitlist (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  speech_type_id uuid not null references public.speech_types (id),
  student_id uuid not null,
  desired_date date,
  current_booking_id uuid references public.slot_bookings (id) on delete set null,
  status text not null default 'waiting' check (status in ('waiting', 'promoted', 'fulfilled', 'expired', 'left')),
  promoted_slot_id uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (student_id, section_id) references public.students_roster (id, section_id) on delete cascade
);
create unique index swap_waitlist_one_waiting
  on public.swap_waitlist (student_id, speech_type_id, desired_date) nulls not distinct where status = 'waiting';
create index swap_waitlist_mover_idx on public.swap_waitlist (section_id, speech_type_id, created_at, id) where status = 'waiting';

create table public.swap_notifications (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  section_id uuid not null,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (student_id, section_id) references public.students_roster (id, section_id) on delete cascade
);
create index swap_notifications_student_idx on public.swap_notifications (student_id, created_at desc);
