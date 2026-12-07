# PeerFeedback database (Supabase)

Rules live in Postgres `app.*` functions (SECURITY DEFINER, `search_path = ''`). Edge functions are thin: they validate input,
do the crypto with edge secrets, and call exactly one `app.*` function through the `app_edge` role. Nothing here has been
applied to a remote project. See `docs/backend-decision.md` for the design choices.

## Migration order (`supabase/migrations/`)

| File | Content |
|---|---|
| `20261203000100_extensions_schemas_roles` | extensions, schemas `app` and `authz`, role `app_edge` (NOLOGIN) |
| `..000200_core_tables` | semesters, speech types, whitelist, profiles, sections, roster, credentials, private roster |
| `..000300_feedback_tables` | schedule, access codes, feedback config, peer feedback |
| `..000400_booking_tables` | booking config, make-up limits, slots, bookings (soft cancel), waitlist, notifications |
| `..000500_comms_tables` | messages, PIN reset and name correction requests |
| `..000600_security_tables` | sessions, rate limits, audit, key stores, legal, AI runs |
| `..000700_helpers` | errors, time, rate limiter, session and ownership helpers, `authz.*` |
| `..000800_privileges_rls` | revokes, RLS on every table, SELECT-only policies |
| `..000900_triggers` | make-up capacity, slot status sync, broadcast, section-delete audit, `updated_at` |
| `..001000` to `..001200` | RPCs: student auth, student feedback and messages, student booking |
| `..001300` to `..001500` | RPCs: instructor (core, moderation and reports, booking admin) |
| `..001600_rpc_super_admin` | invites, legal, vault, account deletion |
| `..001700_auth_hooks` | `hook_instructor_whitelist`, `on_auth_user_created`, `hook_password_verification` |
| `..001800_realtime` | publication for the instructor tables |
| `..001900_cron` | `pg_cron` jobs |
| `..002000_grants_app_edge` | explicit EXECUTE grants (entry points only) |
| `..002100_seed` | speech types and the current semester (Spring 2027) |

Apply with `supabase db push` (or paste each file in order). The first super admin is inserted by hand, never committed:

```sql
insert into public.allowed_instructors (email, is_super_admin) values ('<super admin email, lower case>', true);
```

Then set the edge role password out of band: `alter role app_edge login password '...';` and use that connection string
(pooler, port 6543, `prepare: false`) as `APP_DB_URL`. No legal text is seeded; the super admin publishes it (`app.legal_publish`).

## Tests (local Postgres only)

```bash
supabase/tests/run.sh
```

It refuses non-local hosts, starts a throw-away cluster in `PGDIR` (default `/var/tmp/pf-pg`, port `PGPORT` 54329) when nothing
answers there, creates a fresh database, applies `tests/shim.sql` (Supabase stand-ins) and every migration in a transaction,
then runs `tests/[0-9]*.sql` (plain SQL, DO-block assertions that RAISE) and `tests/concurrency.mjs`
(needs `npm install`; uses the `postgres` package). `SKIP_CONCURRENCY=1` skips the node script. When run as root the
cluster is started as the `postgres` OS user.

## Dashboard settings to enable

- Authentication > Hooks > **Before User Created** -> `app.hook_instructor_whitelist` (invitation-only sign-up).
- Authentication > Sign In / Providers: **Allow new users to sign up: off** (`disable_signup`). Instructors arrive only by
  invitation (`super-admin` uses the admin invite API, which still works). With sign-up open, anyone who knew an invited
  address could register it first and tie up the invitation. Set live 2026-12-07.
- Authentication > Providers > Email: **confirm email** on. Disable anonymous sign-ins and every other provider.
- Authentication > Policies: **minimum password length 12** (set live 2026-12-07; the app asks for 12 too, and
  supabase-js `updateUser` would otherwise accept 6). Leaked-password protection if the plan has it. Enable TOTP MFA.
- Optional (paid plan): Hooks > **Password Verification** -> `app.hook_password_verification` (refused on the current plan:
  `entitlement_required`). Without it, the lockout in `instructor-auth` (`app.instructor_login_reserve` / `_finish`)
  covers the app's sign-in form only: Supabase Auth's own `/auth/v1/token` endpoint also accepts a password with the
  public anon key and is limited only by Supabase's per-IP rate limit. Two-step sign-in is the protection that holds there.
- Two-step sign-in reaches direct reads too: every table `authenticated` can SELECT (except `site_legal_current`) has a
  RESTRICTIVE policy `<table>_require_mfa` (`authz.mfa_ok()`): an account with a verified authenticator needs an aal2 token
  (migration `20261207000300_rls_require_mfa.sql`, test `tests/80_mfa_rls.sql`). New readable tables need the same policy.
- Settings > API > Exposed schemas: **`app` and `authz` must NOT be listed** (keep `public` only). Nothing in `app` is reachable
  from the browser; instructors read their own rows through PostgREST under RLS and write only through the edge functions.
- Realtime: students use broadcast (`realtime.send` from triggers, topics `section:<section>:<type>` and `student:<id>`);
  instructors use `postgres_changes` on `slot_bookings`, `booking_slots`, `pin_reset_requests`.
