-- 0600: sessions, rate limits, audit, secrets stores, legal, AI runs.

create table public.student_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students_roster (id) on delete cascade,
  token_hash bytea not null unique,                 -- sha256 of the 256-bit token; the token itself is never stored
  pin_version int not null,
  expires_at timestamptz not null,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now()
);
create index student_sessions_student_idx on public.student_sessions (student_id);
create index student_sessions_expiry_idx on public.student_sessions (expires_at);

create table public.rate_limits (
  scope text not null,
  key text not null,
  window_start timestamptz not null default now(),
  hits int not null default 0,
  blocked_until timestamptz,
  primary key (scope, key)
);
create index rate_limits_window_idx on public.rate_limits (window_start);

create table public.security_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_kind text not null,
  actor_id uuid,
  event text not null,
  ip inet,
  meta jsonb not null default '{}'::jsonb
);
create index security_events_event_idx on public.security_events (event, at desc);

create table public.instructor_ai_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('gemini', 'openrouter', 'groq')),
  ciphertext bytea not null,
  key_hint text check (length(key_hint) <= 8),
  key_version int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

create table public.instructor_backup_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,                          -- bcrypt
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index instructor_backup_codes_user_idx on public.instructor_backup_codes (user_id) where used_at is null;

create table public.admin_vault_credentials (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (length(label) between 1 and 120),
  ciphertext bytea not null,
  nonce bytea not null,
  key_version int not null default 1,
  created_by uuid,
  last_revealed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.site_legal_versions (
  id uuid primary key default gen_random_uuid(),
  doc_type text not null check (doc_type in ('privacy', 'terms', 'cookies')),
  version int not null check (version > 0),
  body_md text not null,
  published_by uuid,
  published_at timestamptz not null default now(),
  unique (doc_type, version)
);

create table public.site_legal_current (
  doc_type text primary key check (doc_type in ('privacy', 'terms', 'cookies')),
  version_id uuid not null references public.site_legal_versions (id)
);

create table public.ai_insight_runs (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  requested_by uuid,
  provider text,
  model text,
  scope jsonb not null default '{}'::jsonb,
  result jsonb,
  created_at timestamptz not null default now()
);
create index ai_insight_runs_section_idx on public.ai_insight_runs (section_id, created_at desc);
