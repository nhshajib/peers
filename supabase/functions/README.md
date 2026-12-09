# PeerFeedback edge functions (Supabase, Deno)

Seven thin functions. They validate input (strict Zod per action), do the crypto that needs edge secrets, and call exactly one
`app.*` Postgres function through the least-privilege role: every call is `begin; set local role app_edge; set local statement_timeout = '10s'; select app.<fn>(...); commit`
(`_shared/db.ts`, `_shared/rpc.ts`). The rules live in SQL (`supabase/migrations/`). Nothing here has been deployed.

Dependencies are `npm:` specifiers pinned in `_shared/deps.ts` (postgres 3.4.5, zod 3.23.8, supabase-js 2.45.4).

## Layout

```
_shared/  db.ts rpc.ts errors.ts cors.ts http.ts auth.ts crypto.ts weak_pins.ts pin.ts profanity.ts validate.ts builders.ts deps.ts  (+ *_test.ts)
student-auth  student-api  student-booking  instructor-auth  instructor-api  ai-insights  super-admin   (index.ts + actions.ts each)
tests/        run.sh  integration.ts  seed.sql  registry_test.ts
../config.toml   verify_jwt per function
```

## Secrets

Injected by Supabase automatically: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`.
The migration `20261203002200_edge_role_membership.sql` (`grant app_edge to postgres`) is required so `set local role app_edge` works.
Set these yourself (`supabase secrets set NAME=value`, never commit them):

| Secret | Generate | Used for |
|---|---|---|
| `PIN_PEPPER` | `openssl rand -base64 32` (any string of 32+ chars) | student PIN proof = hex HMAC-SHA256(pepper, `student_id:pin`). Rotating it forces every student to re-claim. |
| `UNIV_ID_KEY` | `openssl rand -base64 32` (32-byte base64) | AES-256-GCM of university ids |
| `UNIV_ID_HMAC_KEY` | `openssl rand -base64 32` | keyed HMAC of university ids (lookup/duplicates) |
| `AI_KEY_SECRET` | `openssl rand -base64 32` | AES-256-GCM of instructors' AI provider keys |
| `VAULT_KEY` | `openssl rand -base64 32` | AES-256-GCM of the super-admin vault |
| `ALLOWED_ORIGINS` | comma separated exact origins, e.g. `https://app.example.com,https://www.example.com` | CORS allow-list. Empty = every browser origin is refused. |
| `SITE_URL` | e.g. `https://app.example.com` | invitation redirect `${SITE_URL}/instructor/email-verified` |

Key rotation for the three AES keys: set the retired key as `<NAME>_V<old>`, put the new key in `<NAME>`, set `<NAME>_VERSION=<old+1>`
(default version is 1). Rows keep the version they were written with and stay readable.
Auth settings (dashboard): minimum password length 12, confirm email on, invitation-only hook (see `supabase/README.md`).
`newPassword` in `_shared/validate.ts` (min 12) is the Zod rule for any password-setting flow; login accepts any non-empty password.

## Protocol

`POST https://<project>.supabase.co/functions/v1/<function>` with `Content-Type: application/json` and body `{"action": "...", ...fields}`.
Only POST (and OPTIONS preflight). Body limit 64 KB (413). Unknown fields are rejected (422). Browser origins must be in `ALLOWED_ORIGINS` (else 403).

Headers: students send `x-student-session: <token>` (64 hex chars from claim/login). Instructors send `Authorization: Bearer <access_token>`.
Supabase's gateway also wants `apikey: <anon key>` on every call; the student functions ignore its value.

Success: `200 {"ok":true,"data":<action result>,"server_now":"<ISO>"}` (`server_now` = the RPC's own value when it has one).
Failure: `{"ok":false,"error":{"code":"<machine_code>","message":"...","request_id":"...", ...extras}}`. No stack traces, ever.

Client IP (used by every per-IP limit): `cf-connecting-ip`, else `x-real-ip` (both written by the platform in front of the
function), else the LAST `x-forwarded-for` hop (the address the proxy appended). The first hop is never used: the client writes it,
so trusting it would let anyone pick a fresh IP per request. Many students share one address (a classroom behind a NAT), so the
per-IP student limits count FAILED attempts only and never refuse a correct PIN (see `student-auth`).

| HTTP | Meaning / typical codes |
|---|---|
| 400 | `invalid_json`, other returned failures |
| 401 | `session_invalid` (student token missing/expired/revoked), `unauthorized` (JWT), `invalid_credentials` (extra `attempts_left` on student login) |
| 403 | `forbidden`, `origin_not_allowed`, `invalid_code` (submit code / backup code), `claim_code_invalid`, `mfa_required` |
| 404 | `unknown_action`, `*_not_found` |
| 405 / 413 / 415 | method, body size, content type |
| 409 | `already_claimed`, `already_submitted`, `slot_taken`-style conflicts, `student_exists` ... |
| 410 | expired/gone |
| 422 | `invalid_input` (Zod; message lists field paths), `weak_pin`, SQL validation codes (`invalid_rating`, `cannot_rate_self`, ...) |
| 423 | `locked` (extra `locked_until`), `sign_in_disabled`, `booking_closed` |
| 429 | `rate_limited`, `ip_throttled`, `ip_blocked` |
| 500 / 502 / 503 / 504 | `internal_error`, `auth_unavailable` / `invite_email_failed` / `provider_unavailable`, `busy` (retry), `timeout` |

SQL `PFxxx` errors map to HTTP xxx with the SQL message as `code`. Deadlocks and serialization failures are retried once in the edge.
Ids are UUIDs, dates are `YYYY-MM-DD` (New York course calendar), timestamps ISO 8601. "RPC result" below means the jsonb the
SQL function returns, passed through unchanged (see the migration for every field).

---

## student-auth (no auth; `verify_jwt = false`)

| Action | Input | Result (`data`) |
|---|---|---|
| `list_sections` | - | `{sections:[{id,name}], server_now}` (current semester, sign-in enabled). IP limit 300/min, 1 minute block |
| `get_roster_names` | `section_id` | `{students:[{id,display_name,is_claimed}], server_now}`. IP limit 300/min, 1 minute block |
| `validate_name` | `section_id, first, last` | exact match and up to 3 trigram suggestions `{id,display_name,is_claimed}`. IP limit 240/min, 1 minute block (classroom scale: the limits stop scripts, not a lecture hall) |
| `claim` | `student_id, pin` (4 digits, not weak), `claim_code?` | `{token, expires_at, server_now, student:{id,first_name,last_name,display_name,section_id,section_name}}`. Errors: 422 `weak_pin`; 409 `already_claimed`; 403 `claim_code_invalid` (needed after a PIN reset or when the section requires it); 429 `ip_throttled`; 423 `sign_in_disabled`; 401 `invalid_credentials` (unknown/inactive). Only FAILED claims (unknown student, already claimed, bad claim code) count toward the IP limit of 100 per 15 minutes; a successful claim is never refused by it |
| `login` | `student_id, pin` | same shape as `claim`. Errors: 401 `invalid_credentials` with `error.attempts_left`; 423 `locked` with `error.locked_until` (5 misses = 24 h; blocks PIN entry only); 429 `ip_throttled`; 423 `sign_in_disabled`. The per-IP limit (100 FAILED logins per 15 minutes) only changes the answer to a failure (`ip_throttled` instead of `invalid_credentials`): a correct PIN is never refused because of the IP, while every wrong PIN still counts toward the student's own 5-miss lock |
| `logout` | - (needs `x-student-session`) | `{ok:true}` |
| `request_pin_reset` | `student_id, note?` | `{ok:true, already_pending?}` (same answer for unknown ids); 429 `rate_limited` |
| `submit_name_correction` | `section_id, typed_name, requested_first, requested_last, student_id?, reason?` | RPC result; 429 `rate_limited` |
| `get_legal_current` | `doc_type` (`privacy`/`terms`/`cookies`) | `{doc_type, version, body_md, published_at?}` (version 0 = nothing published) |
| `server_time` | - | `{server_now, course_today}` |

Weak PINs refused at claim and change: all same digit, ascending/descending runs, `abab`, `aabb`, and a list (1234, 4321, 0000, 1111, 1212, 1122, 2580, 1004, 6969, ...).
Session lifetime: min(12 h, next New York midnight); any 401 `session_invalid` means sign in again.

## student-api (header `x-student-session`; `verify_jwt = false`)

| Action | Input | Result |
|---|---|---|
| `session_check` | - | `{ok, student, expires_at, days_submitted, participation_score, server_now}` (replaces the 5-minute poll) |
| `change_pin` | `old_pin, new_pin` | `{ok:true}`; 422 `weak_pin`; wrong old PIN: 401 `invalid_credentials` / 423 `locked`. Other sessions are revoked, this one stays valid |
| `verify_submit_access` | `code` (submit code, case-insensitive) | `{ok, speech_type:{id,name}, speech_type_id, valid_on, expires_at, access_code_id, server_now}`; 403 `invalid_code` (misses are counted); 410 `checkin_closed` when the class check-in window is closed and the student has not checked in. Checks the student in; sends IP, user agent and the `x-device-id` header (a per-browser UUID) for the instructor's flags |
| `checkin_status` | — | `{checked_in:false}` or `{checked_in:true, …same payload}` for today's check-in, so a revisit skips the code step. Every rating action returns 403 `not_checked_in` without a check-in |
| `today_presenters` | `code` | `{ok, speech_type_id, presenters:[{presenter_id,display_name,presentation_order}]}` (today, minus already rated, minus self) |
| `list_completed` | `code` | `{ok, presenter_ids:[...]}` rated today |
| `submit_feedback` | `code, presenter_id, ratings:{preparation,nonverbals,clarity,interest,dynamism}` (ints 1-5), `comments?` (<= 2000) | `{ok, feedback_id, days_submitted, server_now}`. Profanity is masked in the edge (`f***`) and flagged. 409 `already_submitted`; 422 `cannot_rate_self`, `presenter_not_scheduled`, `invalid_rating` |
| `career_stats` | - | `{days_submitted, participation_score, counted_today, rated_today, submission_count, received_released, ...}` |
| `get_student_feedback` | `speech_type_id?` | `{locked, submission_count, days_submitted, participation_score, items:[{id,speech_type_id,speech_type,ratings,comments,released_at,reported}], server_now}` (released, non-hidden, no rater identity; `locked` until the first submission) |
| `get_section_roster` | - | `{students:[{id,display_name}]}` |
| `list_sections` | - | `{sections:[{id,name,student_view_fields}]}` |
| `report_feedback` | `feedback_id, reason?` | RPC result (only feedback addressed to you and released) |
| `get_notifications` | `limit?` (1-100) | `{notifications:[{id,kind,payload,read_at,created_at}], unread_count, server_now}` |
| `mark_notifications_read` | `ids?` | `{ok, updated}` |

## student-booking (header `x-student-session`; `verify_jwt = false`)

| Action | Input | Result |
|---|---|---|
| `get_picker` | - | `{types:[{speech_type_id,name,is_makeup,state(open/upcoming/closed/full/booked),opens_at,closes_at,open_slots,my_bookings,max_slots_per_student,allow_multi_slot,hold_seconds,sequential_day_lock,makeup_remaining:[{original_speech_type_id,name,limit,used,remaining}]}], server_now}` |
| `get_slots` | `speech_type_id` | `{speech_type_id,speech_type,is_makeup,config,slots:[{id,slot_date,slot_number,status,held_by_me,lock_expires_at,booked_by_me}], ...}`; 423 `booking_closed` |
| `lock_slot` | `slot_id` | `{ok, slot_id, lock_expires_at, server_now}` (hold = `hold_seconds`). 409: `slot_taken`; `max_slots_reached` (already booked the maximum of this type); `too_many_holds`; `earlier_days_open` (sequential day lock, checked at hold time too); `hold_limit_reached` (a continuous hold can be refreshed, but never beyond 2 x `hold_seconds` from its start). Moving a single-slot hold releases the previous slot and promotes its waitlist |
| `unlock_slot` | `slot_id` | `{ok, released}` |
| `unlock_all_session` | - | `{ok, released}` |
| `book` | `slot_id` | `{ok, booking:{booking_id,status,speech_type_id,speech_type,slot_id,slot_date,slot_number,original_speech_type_id,missed_speech_types:[name],...}, booking_id, server_now}` |
| `book_makeup` | `slot_id, original_speech_type_id` | same as `book` (limits per original type enforced in SQL). 409 `has_regular_booking` while the student still holds an active regular booking of the original type (blueprint 7.4; also enforced for instructor bookings); an existing make-up can always be moved or swapped even if the limit was lowered below the booked count |
| `cancel` | `booking_id` | `{ok}` (only while the window is open; promotes the waitlist) |
| `reschedule` | `booking_id, new_slot_id` | `{ok, booking}`. Atomic move; no hold is needed (409 `slot_taken` if someone else got the slot). A student who already holds the per-type maximum of bookings cannot hold further slots with `lock_slot`, so do not lock the target first |
| `get_my_bookings` | - | RPC result (bookings of the caller) |
| `join_waitlist` | `speech_type_id, desired_date` | `{ok, waitlist_id, ...}` |
| `leave_waitlist` | `waitlist_id` | `{ok}` |
| `my_waitlists` | - | `{waitlists:[...]}` |

## instructor-auth (`verify_jwt = false`; handler verifies)

| Action | Auth | Input | Result |
|---|---|---|---|
| `login` | none | `email, password` | `{session:{access_token,refresh_token,expires_at,expires_in,token_type}, user:{id,email}}`. Order: atomic reservation of an attempt in SQL (`instructor_login_reserve`: IP and email limits, so parallel requests cannot all slip past), server-side `signInWithPassword` (anon key), settle the reservation (`instructor_login_finish`: success clears it, a wrong password keeps it, an Auth outage / unconfirmed email / upstream 429 gives it back). Errors: 401 `invalid_credentials`; 423 `locked` (5 misses / 15 min); 429 `ip_blocked` (30 failures / 24 h = 7-day block); 403 `email_not_confirmed`; 502 `auth_unavailable` (not counted). Client then calls `supabase.auth.setSession(...)` |
| `backup_codes.generate` | JWT | - | `{codes:[10 strings]}` (shown once) |
| `backup_codes.redeem` | none | `email, code` | `{ok, factors_removed}`: a valid one-time code (verified, not yet burned) removes the TOTP factor(s) via the admin API, and only then is the code marked used; if removing a factor fails (502) the code stays valid and can be retried. 403 `invalid_code`; 429 `rate_limited` (5/h) |

## instructor-api (`verify_jwt = true` plus `auth.getUser` in the handler; `p_user` = the verified user id, never client input)

Ownership is re-checked in SQL on every call (403/404 for other people's ids). Results are the RPC jsonb unless noted.

| Group | Actions and inputs |
|---|---|
| Init, profile | `whoami`; `batch_init` -> `{profile, is_super_admin, semesters, sections, speech_types, pending:{pin_resets,name_corrections,reported_feedback}, server_now, course_today}`; `get_profile` -> `{user_id,display_name,time_zone,ai_provider_order,ai_models,email,is_super_admin,ai_keys:[{provider,key_hint}]}`; `update_profile {display_name?, time_zone?, ai_provider_order?: (gemini/openrouter/groq)[], ai_models?: {provider: model}}`; `delete_account {confirm:true}` (RPC, then `auth.admin.deleteUser`) |
| Semesters, types | `semester_create {name,starts_on,ends_on}`; `semester_update {semester_id,name?,starts_on?,ends_on?}`; `semester_set_current {semester_id}`; `speech_type_create {name,is_makeup?,sort_order?,global?}`; `speech_type_update {speech_type_id,name?,sort_order?,is_active?}`; `speech_type_delete {speech_type_id}`; `speech_type_reorder {ids[]}` |
| Sections | `section_create {name,semester_id?}`; `section_update {section_id,name?,student_view_fields?:{k:bool},require_claim_code?,sign_in_enabled?,schedule_enabled?}`; `section_delete {section_id}`; `feedback_config_get {section_id}`; `feedback_config_set {section_id, criteria:[5 x {key,label,description?}]}` |
| Roster | `students_list {section_id}`; `student_add {section_id,first_name,last_name,university_id?}`; `students_bulk_import {section_id, rows:[{first_name,last_name,university_id?}] (1-500)}` -> `{inserted,duplicates,errors}`; `student_set_university_id {student_id,university_id}`; `student_update {student_id,first_name?,last_name?}`; `student_toggle_active {student_id,active}`; `student_delete {student_id}` (409 `student_has_feedback` while any feedback references the student as rater or presenter: deactivate with `student_toggle_active` instead; deleting a whole section still deletes its feedback on purpose); `student_unlock {student_id}`; `student_issue_claim_code {student_id}` (one-time code to hand to the student). University ids are HMACed and AES-GCM encrypted in the edge and never returned |
| Schedule, codes | `presenters_list {section_id,from?,to?}`; `presenters_save {section_id, rows:[{student_id,speech_type_id,scheduled_date,presentation_order}]}` (a (type, date) lineup that was already published stays published after a save; deactivated students are refused with 422 `student_inactive`); `schedule_publish {section_id,speech_type_id?}` (creates the day's submit codes); `presenters_delete {section_id,ids[]}`; `generate_submit_codes_from_schedule {section_id}`; `codes_list {section_id}`; `codes_generate {section_id,speech_type_id,valid_on}` (reactivates a deactivated code for that day with a fresh value; 409 `code_exists` only while one is active); `codes_regenerate {code_id}`; `codes_deactivate {code_id}`; class check-in: `checkin_open {code_id, minutes?}` (5–240, default 90, today's code only, else 422 `code_not_today`; records the instructor's network as the room's), `checkin_close {code_id}`, `checkins_list {code_id}` (window, count, whole roster with `flags`: `different_network`, `shared_phone`, `late`), `checkin_add {code_id, student_id}` (mark present), `checkin_remove {code_id, student_id}` (also deletes that student's ratings for the class; 404 `checkin_not_found`) |
| Live class | `class_start {code_id, minutes?}` (opens check-in and calls the first presenter; again = resume), `class_end {code_id}`, `class_state {code_id}` (code, window, `current`, `presenters[{student_id, display_name, order, status: current/called/upcoming, ratings}]`), `class_call {code_id, student_id}`, `class_next {code_id, after}` (`after` = the current presenter the screen showed; a stale value moves nothing and returns `stale: true`; `done: true` after the last), `class_uncall {code_id, student_id}` (409 `presenter_has_ratings`), `code_presenters_add/remove {code_id, student_id}` (remove: 409 `presenter_has_ratings`), `code_presenters_reorder {code_id, order[]}` (422 `invalid_order`). Every action returns the class state. 409 `class_not_started` / `class_ended`, 422 `code_not_today`. Students: `today_presenters` lists the whole lineup with `status`, `rated`, `current_presenter_id`, `class`; `submit_feedback` answers 423 `presenter_not_called` for a presenter not called yet |
| Moderation | `feedback_list {section_id,speech_type_id?,presenter_id?,status?(all/flagged/reported/hidden/unreleased/released),page?,page_size?(<=200)}`; `feedback_release {scope:(presenter/section/all),section_id?,presenter_id?,speech_type_id?,release?}` (scope `presenter` and `section` need `section_id`, `presenter` also `presenter_id`: otherwise 422 `invalid_input`); `feedback_moderate {feedback_id,hidden?,comments?}`; `feedback_flag {feedback_id,flagged,reason?}`; `feedback_reassign {feedback_id,new_presenter_id}`; `feedback_clear_report {feedback_id}` |
| Booking admin | `booking_config_get {section_id}`; `booking_config_set {section_id,speech_type_id,config:{enabled?,opens_at?,closes_at?,max_slots_per_student? (1-10),hold_seconds?,allow_multi_slot?,sequential_day_lock?,makeup_limits?:{original_type_id:int}}}`; `slots_generate {section_id,speech_type_id,dates[],slots_per_day (1-50)}`; `slots_delete_empty {section_id,speech_type_id,dates?[]}`; `copy_booking_settings {source_section_id,target_section_ids[],speech_type_ids?[],parts?:(rules/windows/makeup/dates_slots)[]}` (dates and slots in the past are not copied); `slots_list {section_id,speech_type_id}` (every slot, empty ones included, for the grid); `bookings_list {section_id,speech_type_id?,status?(active/cancelled/all)}`; `admin_book_student {student_id,slot_id,original_speech_type_id?}` (409 `max_slots_reached` beyond `max_slots_per_student` for regular types; 409 `has_regular_booking` for a make-up); `admin_move_booking {booking_id,new_slot_id,original_speech_type_id?}`; `admin_cancel_booking {booking_id}`; `admin_force_swap {booking_a_id,booking_b_id}`; `get_auto_assign_eligibility {section_id,speech_type_id}`; `auto_assign_remaining_slots {section_id,speech_type_id}` (only slots after today; eligibility counts the same); `waitlist_list {section_id,speech_type_id?}`; `waitlist_remove {waitlist_id}` |
| Requests | `pin_resets_list {section_id,status?(pending/completed/rejected)}`; `reset_student_pin {request_id? | student_id?}` (returns the one-time claim code); `pin_reset_reject {request_id}`; `name_corrections_list {section_id,status?(pending/approved/rejected)}`; `name_correction_approve {request_id}`; `name_correction_reject {request_id}` |
| Reports | `stats {section_id}`; `export_grades {section_id}` -> `{rows:[{student_id,name,is_active,days_submitted,score}]}`; `legal_get_current {doc_type}` |

## ai-insights (`verify_jwt = true`)

| Action | Input | Result |
|---|---|---|
| `generate` | `section_id, presenter_id?, speech_type_id?` | `{fallback:false, provider, model, tried, insights:{summary,strengths[],improvements[],coaching_tips[],five_minute_exercise}}`, or `{fallback:true, reason:(no_feedback/no_keys/providers_failed), tried?, aggregates:{criteria,count,averages,comments[]}}` when nothing worked (client runs `generateFallbackInsights`). Providers in the instructor's `ai_provider_order`, 15 s timeout each, fixed hosts (generativelanguage.googleapis.com, openrouter.ai, api.groq.com); only aggregates and comments with roster names/emails/long numbers replaced are sent. 20 per hour |
| `fetch_models` | `provider, key?` | `{provider, models:[{id,name}]}` using the saved key (or the `key` given, not stored); 404 `no_key`; 502 `provider_unavailable` |
| `save_key` | `provider, key` | `{ok, provider, key_hint}` (only the hint `*abcd` is ever returned) |
| `delete_key` | `provider` | `{ok}` |

## super-admin (`verify_jwt = true`; `is_super_admin` enforced in SQL)

| Action | Input | Result |
|---|---|---|
| `invite` | `email, is_super_admin?` | `{ok,email,status,accepted_user_id,invited:true}`: `sa_invite_add`, then by `status`: `invited` sends `auth.admin.inviteUserByEmail` (redirect `${SITE_URL}/instructor/email-verified`); `reactivated` (a revoked instructor whose Auth user still exists) lifts the sign-in ban (`ban_duration: none`) and sends a password-recovery link; `already_active` is 409 `already_active`. 502 `invite_email_failed` (row saved; retry) |
| `revoke` | `email` | `{ok, accepted_user_id}` (also bans the Auth user; the last super admin cannot be revoked: 409, and concurrent revocations / account deletions are serialised so the count can never reach zero) |
| `list_instructors` | - | `{instructors:[{email,is_super_admin,invited_at,accepted,accepted_user_id,accepted_at,revoked_at,section_count}]}` |
| `legal.publish` | `doc_type, body_md` | `{ok, version, id}` |
| `legal.history` | `doc_type` | `{versions:[{id,version,body_md,published_by,published_at,is_current}]}` |
| `vault.list` | - | `{labels:[{label,created_at,last_revealed_at}]}` |
| `vault.put` | `label, secret` | `{ok}` (AES-256-GCM, `VAULT_KEY`) |
| `vault.reveal` | `label, password` | `{label, secret}`. Needs a fresh password check, an `aal2` session when the account has MFA (403 `mfa_required`), 5 attempts / 15 min; audited in SQL |
| `vault.delete` | `label` | `{ok}` |

## Tests

```bash
supabase/functions/tests/run.sh      # deno check, unit tests, local-Postgres integration (separate db pf_edge_it)
```
`deno` is taken from `DENO` or `PATH`. Unit tests: `_shared/*_test.ts`, `ai-insights/ai_test.ts`, `tests/registry_test.ts`
(every action has a strict schema and an existing, granted `app.*` function; every edge-callable function is exposed; later migrations mark internal helpers with a `-- @internal:` line and drop replaced entry points), `tests/review_fixes_test.ts` (classroom limits, Zod bounds, feedback_release refine, login settlement, backup-code order, re-invite).
Integration serves the real `index.ts` of student-auth, student-api and student-booking against the local database.
The instructor functions need Supabase Auth, so they are covered only at the registry/RPC-mapping level.
