-- 0300: schedule, access codes, feedback.

create table public.presenter_schedule (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  student_id uuid not null,
  speech_type_id uuid not null references public.speech_types (id),
  scheduled_date date not null,
  presentation_order int not null check (presentation_order > 0),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (student_id, section_id) references public.students_roster (id, section_id) on delete cascade,
  unique (section_id, speech_type_id, scheduled_date, student_id),
  constraint presenter_schedule_order_uk
    unique (section_id, speech_type_id, scheduled_date, presentation_order) deferrable initially deferred
);
create index presenter_schedule_date_idx on public.presenter_schedule (section_id, scheduled_date);

create table public.access_codes (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  code_type text not null default 'submit' check (code_type = 'submit'),
  code text not null check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  speech_type_id uuid not null references public.speech_types (id),
  valid_on date not null,
  expires_at timestamptz not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (section_id, code_type, valid_on, speech_type_id),
  unique (section_id, code)
);
create index access_codes_expiry_idx on public.access_codes (expires_at) where active;

create table public.section_feedback_config (
  section_id uuid primary key references public.sections (id) on delete cascade,
  criteria jsonb not null check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) = 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.peer_feedback (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  speech_type_id uuid not null references public.speech_types (id),
  reviewer_id uuid not null,
  presenter_id uuid not null,
  feedback_date date not null default ((now() at time zone 'America/New_York')::date),
  preparation smallint not null check (preparation between 1 and 5),
  nonverbals smallint not null check (nonverbals between 1 and 5),
  clarity smallint not null check (clarity between 1 and 5),
  interest smallint not null check (interest between 1 and 5),
  dynamism smallint not null check (dynamism between 1 and 5),
  comments text check (length(comments) <= 2000),
  comments_original text,                       -- kept when an instructor edits a comment
  comments_filtered boolean not null default false,
  feedback_released boolean not null default false,
  released_at timestamptz,
  hidden boolean not null default false,
  flagged boolean not null default false,
  flag_reason text check (length(flag_reason) <= 500),
  reported boolean not null default false,
  report_reason text check (length(report_reason) <= 500),
  reported_by uuid,
  moderated_by uuid,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (reviewer_id, section_id) references public.students_roster (id, section_id) on delete cascade,
  foreign key (presenter_id, section_id) references public.students_roster (id, section_id) on delete cascade,
  check (reviewer_id <> presenter_id),
  -- "already rated today": one rating per reviewer, presenter, speech type and New York day
  constraint peer_feedback_dup_guard unique (reviewer_id, presenter_id, speech_type_id, feedback_date)
);
create index peer_feedback_reviewer_day_idx on public.peer_feedback (reviewer_id, feedback_date);
create index peer_feedback_presenter_idx on public.peer_feedback (presenter_id) where feedback_released and not hidden;
create index peer_feedback_moderation_idx on public.peer_feedback (section_id) where flagged or reported;
create index peer_feedback_section_idx on public.peer_feedback (section_id, created_at desc);
