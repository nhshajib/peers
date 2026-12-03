-- 0200: core tables. Secrets (PIN hashes, university ids) live in their own tables
-- that have RLS on and no policies, so a forgotten column grant can never leak them.
-- All child tables cascade from sections / students_roster.

create table public.semesters (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 1 and 80),
  starts_on date not null,
  ends_on date not null,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create unique index semesters_one_current on public.semesters ((true)) where is_current;

create table public.speech_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  is_makeup boolean not null default false,
  sort_order int not null default 0,
  is_active boolean not null default true,
  owner_id uuid references auth.users (id) on delete cascade,   -- null = global seed
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint speech_types_owner_name_uk unique nulls not distinct (owner_id, name)
);

create table public.allowed_instructors (
  email text primary key check (email = lower(email) and length(email) between 3 and 320),
  is_super_admin boolean not null default false,
  invited_by uuid,
  invited_at timestamptz not null default now(),
  accepted_user_id uuid unique references auth.users (id) on delete set null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.instructor_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 1 and 120),
  time_zone text not null default 'America/New_York',
  ai_provider_order text[] not null default '{gemini,openrouter,groq}',
  ai_models jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ai_provider_order <@ array['gemini', 'openrouter', 'groq']::text[])
);

create table public.sections (
  id uuid primary key default gen_random_uuid(),
  instructor_id uuid not null references auth.users (id) on delete cascade,
  semester_id uuid not null references public.semesters (id),
  name text not null check (length(btrim(name)) between 1 and 120),
  student_view_fields jsonb not null default '{}'::jsonb,
  require_claim_code boolean not null default false,
  sign_in_enabled boolean not null default true,
  schedule_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (instructor_id, semester_id, name)
);
create index sections_instructor_idx on public.sections (instructor_id);
create index sections_semester_idx on public.sections (semester_id);

create table public.students_roster (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  first_name text not null check (length(btrim(first_name)) between 1 and 80),
  last_name text not null check (length(btrim(last_name)) between 1 and 80),
  display_name text generated always as (btrim(first_name) || ' ' || btrim(last_name)) stored,
  name_key text generated always as (lower(regexp_replace(btrim(first_name) || ' ' || btrim(last_name), '\s+', ' ', 'g'))) stored,
  is_active boolean not null default true,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint students_roster_name_uk unique (section_id, name_key),
  constraint students_roster_id_section_uk unique (id, section_id)      -- composite-FK target
);
create index students_roster_name_trgm on public.students_roster using gin (name_key extensions.gin_trgm_ops);

create table public.student_credentials (
  student_id uuid primary key references public.students_roster (id) on delete cascade,
  pin_hash text,                              -- bcrypt of the peppered HMAC proof; null = unclaimed
  pin_version int not null default 0,
  failed_count smallint not null default 0,
  last_failed_at timestamptz,
  locked_until timestamptz,
  claim_code_hash text,
  claim_code_expires_at timestamptz
);

create table public.roster_private (
  student_id uuid primary key,
  section_id uuid not null,
  univ_id_hmac bytea not null,
  univ_id_ct bytea not null,
  key_version int not null default 1,
  foreign key (student_id, section_id) references public.students_roster (id, section_id) on delete cascade,
  unique (section_id, univ_id_hmac)
);
