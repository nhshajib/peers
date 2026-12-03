# Backend: comparison of designs A and B, and the merged design to build

A = `backend-design-A.md` (backend-architect agent). B = `backend-design-B.md` (senior-backend skill).
Both reached the same core: rules in Postgres `app.*` functions, 7 thin edge functions over
direct Postgres as a least-privilege role, server-issued student session tokens, peppered
bcrypt PINs, FK cascades, broadcast realtime for students. The build follows that core and
takes the stronger choice wherever they differ.

## Decisions where they differed

| Topic | A | B | Built | Why |
|---|---|---|---|---|
| Where PIN hashes and university IDs live | Columns on `students_roster`, hidden with column grants and a view | Separate tables with no policies (`student_credentials`, `roster_private`) | **B** | RLS is per row, not per column; a separate table can never leak through a forgotten grant. |
| Makeup limits | Table keyed by speech type id; missing = not offered | jsonb keyed by slug; missing = unlimited | **A** | FK-checked, rename-safe. "Missing = unlimited" would open make-ups for every type by default. |
| Original type on a make-up booking | Scalar FK column | `text[]` of slugs | **A** | Exactly one value is required, so a scalar FK is simpler and checked. API still returns `missed_speech_types: [name]`. |
| Cancelled bookings | Deleted | Soft-cancelled (`status`), unique index only on active ones | **B** | Keeps history and confirmation codes for lookups and disputes. |
| Slot status | Derived by trigger from bookings (every writer) | Set by hand in each function, plus nightly drift repair | **A** | One trigger can't be forgotten by a future code path. Adapted to B's soft-cancel. |
| Composite FKs `(id, section_id)` | No | Yes | **B** | Cross-section rows become impossible without trigger code. |
| Duplicate feedback guard | Rater + presenter + type + **date** | Rater + presenter + type | **A** | Matches the blueprint ("already rated today"). |
| Rate limits | 2 tables | 1 table + `rl_hit()` | **B** | One mechanism to test. |
| Instructor calls into SQL | Sets JWT claims in the transaction | Passes `p_user` explicitly | **B** | Explicit and easy to test. |
| Lockout and live sessions | Lockout kills sessions | Lockout blocks PIN entry only | **B** | Otherwise anyone who knows a name can kick a classmate out mid-task. |
| PIN reset | Instructor reset clears the PIN | Reset also issues a one-time claim code | **B** | Stops a classmate claiming the account in the gap after a reset. Small UX addition: the instructor gives the student the code. |
| Weak PINs (0000, 1234) | Allowed | Rejected | **B** | Cheap, big gain for 4-digit PINs. |
| Instructor login lockout | Login proxy only | Proxy + password-verification hook | **A now, B if the plan allows** | The hook needs a paid Supabase plan; the proxy works everywhere. |
| Waitlist promotion after the deadline | Always | Only while the window is open | **B** | After the deadline, auto-assign takes over; nothing moves students silently. |
| Edge function grouping | `public-api`, `student-auth`, `student-api`, ... | `student-auth`, `student-api`, `student-booking`, ... | **B** | Booking is the hot path; its own function keeps it small and fast. |

## To confirm with the owner (defaults chosen)

1. `sequential_day_lock`: an earlier date must be full before a later date can be booked (both designs).
2. Make-up places: a type with no limit set is not offered as a make-up.
3. Students can cancel or reschedule only while the booking window is open.
4. Waitlist promotion only while the booking window is open.
5. After a PIN reset, the student needs a one-time code from the instructor to set a new PIN.

## Review fixes (migrations 2500 to 2800)

A review of the first build found the issues below. Each fix has a regression test (`supabase/tests/70` to `76`,
`concurrency.mjs`, `functions/tests/review_fixes_test.ts`) that fails without the migration.

| Topic | Decision | Why |
|---|---|---|
| Per-IP student throttles | Only FAILED attempts count against an IP (100 per 15 minutes for login and claim); the limiter is consulted only after a failure and only changes the answer (`ip_throttled`). A correct PIN is never refused by the IP. The per-student 5-miss / 24 h lock is unchanged and still counts every wrong PIN, even from a throttled IP. | A class shares one NAT address: 20 typos used to lock everybody out. Per-account guessing stays bounded by the per-student lock; the IP limiter only slows roster spraying. Public wizard limits are 240 to 300 per minute with a one minute block. |
| Deleting a student | `student_delete` refuses with 409 `student_has_feedback` while any feedback row references the student as rater or presenter; the instructor deactivates instead. The alternative (nullable `presenter_id` with `on delete set null`) was rejected: the composite FK `(presenter_id, section_id)` would have to become a partial or trigger-based check, and it would keep ratings of nobody. Deleting a whole section (or an instructor account) still deletes its feedback: the grades belong to the section, and this is tested. | Participation (`days_submitted`) must never depend on the presenter row surviving. |
| Super admins | Revocation and account deletion take one advisory lock before counting. | Two concurrent revocations both counted two super admins. |
| Published lineups | `presenters_save` carries `published_at` over for a (type, date) pair that was already published. | Reordering must not hide today's list or invalidate the code. |
| Make-ups | A make-up needs no active regular booking of its original type, for every writer (trigger). Moves and swaps of an existing make-up skip the capacity check. | Blueprint 7.4; a lowered limit must not freeze existing bookings. |
| Waitlist locking | The mover takes the waiter's booking with `skip locked` (slot first, booking second was the reverse of every other writer). A swap promotion fulfils the student's other entries for the same booking. | Deadlock with the waiter's own reschedule or an admin force swap. |
| Holds | `lock_slot` applies the per-type cap, the sequential day lock and a 2 x `hold_seconds` ceiling on refreshing a hold; moving a single hold promotes the waitlist for the released slot. | A student could hold slots they could not book, or hold one forever. |
| Instructor login | The attempt is reserved atomically before the password check and settled afterwards. | Parallel requests could all pass a check that only later learned about failures. |
| Backup codes | Verify, remove the MFA factors, then burn the code. | A failed factor removal used to burn the code. |
| Re-invite | A revoked instructor who is invited again gets the Auth ban lifted and a recovery link. | `inviteUserByEmail` fails for an existing user. |

## Test bed

Migrations are tested on a local Postgres 16 with a small Supabase shim
(`supabase/tests/shim.sql`: `auth.users`, `auth.uid()`, roles, `realtime.send`, `cron.schedule`
stubs) before they are applied to the real project.
