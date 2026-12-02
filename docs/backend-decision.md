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

## Test bed

Migrations are tested on a local Postgres 16 with a small Supabase shim
(`supabase/tests/shim.sql`: `auth.users`, `auth.uid()`, roles, `realtime.send`, `cron.schedule`
stubs) before they are applied to the real project.
