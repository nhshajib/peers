# PeerFeedback (COMM 1100): Architecture Blueprint for Rebuilding the Site

This guide describes only what is live today. Removed features such as device locks, device fingerprints, the "remember this device" PIN skip, the old feedback table and the legacy student dashboard are left out on purpose. Do not rebuild them.

---

## 1. What the product does

PeerFeedback is a peer-review site for a public speaking course.
- **Students** sign in with their name and a 4-digit PIN. They rate classmates' speeches, see feedback the instructor has released to them, track their participation grade, book presentation slots and message the instructor.
- **Instructors** are invite-only. They sign in with email and password, then manage sections, rosters, schedules, booking rules, access codes, moderation, grade export, AI coaching insights and legal pages.
- **Super admin** is an instructor flagged as super admin. Only this account can invite instructors, publish legal versions and view legal history.

---

## 2. Technology skeleton

| Layer | Choice | Why |
|---|---|---|
| UI | React 18, Vite 5, TypeScript, Tailwind v3 and shadcn/ui | Fast single-page app |
| Data fetching | TanStack React Query, with a shared query client in `lib/queryClient.ts` | Caching, retries and shared keys |
| Routing | React Router v6 with every page lazy-loaded | Small first download |
| Backend | Supabase: Postgres, Auth, Edge Functions (Deno) and Realtime | Managed backend |
| Hosting | Vercel SPA (all routes rewrite to `/index.html`), no-cache headers on HTML, `robots.txt` set to disallow | Private course tool |
| AI | Gemini, then OpenRouter, then Groq, using keys saved per instructor | The instructor pays for their own AI use |

### Rules that keep the site stable
1. **Timezone.** The course calendar always uses `America/New_York`. Use `courseDateOnly()` and `calendarDaysUntil()` for date logic. When parsing a date-only string, append `T12:00:00`.
2. **Server time.** Hold expiry and booking windows are compared against `serverNow()` (the server clock offset), never the device clock.
3. **Timers.** Never call `setTimeout` with a delay over 24 days, because it overflows and fires immediately. Use `armBookingCloseTimer` and `isHoldExpired` instead.
4. **Slot locks.** Edge functions read and write the slot lock columns with direct Postgres (`postgres-js` over `SUPABASE_DB_URL`, with `prepare:false`), never through PostgREST. This fixed recurring 500 errors.
5. **No manual vendor chunking** in Vite. It broke the production build and caused a blank page. Splitting at the route level is enough.
6. **Error boundary** around the app, so the site never shows a blank page.
7. **No route-key remounting** of the outlet. Forms and tabs keep their state when you switch between them.

---

## 3. Folder skeleton

```
src/
  App.tsx                 routes, providers, ErrorBoundary, ScrollToTop
  main.tsx                mount and clearLegacyDeviceData()
  contexts/
    StudentContext.tsx    student session (name, section, ids, pinHash, expiry)
    InstructorContext.tsx selected section and semester for the instructor
    ChimeThemeContext, AccessibilityModeContext, CommandPaletteContext
  pages/
    Index.tsx             landing page and student sign-in wizard
    SubmitFeedback.tsx    rating form
    student/              StudentLayout, DashboardHome, MyFeedbackPage, BookSlotPage,
                          ManageBookingsPage, StudentProfilePage, StudentSettingsPage
    instructor/           InstructorLayout, Dashboard, SectionsPage, SectionDetailPage,
                          StudentsPage, SchedulePage, FeedbackPage
    InstructorProfilePage, InstructorLegalPage, ResetPasswordPage, EmailVerifiedPage,
    AccountDeletedPage, PrivacyPolicy, CryptoInvitePage (hidden admin vault), NotFound
  components/
    admin/                SectionManager, StudentRosterManager, SpeechTypeManager,
                          SlotBookingSettings, CopyBookingSettingsDialog,
                          WaitlistManagementCard, SettingsManager, StudentViewCardFieldsSettings
    student/              SlotBooking, SlotCard, MyBookings, SwapWaitlistPanel,
                          NotificationBell, desktop/ mobile/ shared/ chime/
    InlinePinInput, CompactPinInput, CompactPinAuthFlow, PinAuthFlow, CookieNoticeBanner
  hooks/                  useInstructorAuth, useFeedbackSubmission, useAIInsights,
                          useKeyboardInset, useStudentsQuery, usePendingPinResets, ...
  lib/                    dayBasedGrade, makeupCapacity, dateOnly, serverClock,
                          bookingWindowTimer, pinCrypto, profanityFilter, smartShuffle, ics
supabase/
  functions/              28 edge functions (section 6)
  migrations/             schema, RLS, RPCs, triggers
```

---

## 4. Routes

| Path | Access | Purpose |
|---|---|---|
| `/` | Public | Landing page and student sign-in wizard (section, then name, then PIN) |
| `/dashboard` | Student session | Home: progress, quick actions, recent activity |
| `/dashboard/submit-feedback` | Student plus a submit access code | Rate presenters |
| `/dashboard/feedback` | Student | Feedback received, filterable by speech type |
| `/dashboard/book-slot` | Student | Speech-type picker, then slot booking |
| `/dashboard/manage-bookings` | Student | My bookings, "Book a new slot" card, waitlists |
| `/dashboard/profile`, `/settings` | Student | Stats ring, PIN change, preferences |
| `/instructor` | Public | Instructor login (Proton style) |
| `/instructor/*` (dashboard, sections, sections/:id, students, schedule, feedback, profile) | Instructor JWT | Command center |
| `/instructor/legal` | Instructor | Legal editor (super admin publishes) |
| `/instructor/reset-password`, `/email-verified`, `/account-deleted` | Public | Auth flows |
| `/privacy` | Public | Privacy policy |
| Legacy paths (`/submit-feedback`, `/view-feedback`, `/login`, `/privacy-policy`, `/instructor/locked-students`) | | Redirects only |

---

## 5. Database skeleton

### Core entities
```
semesters (one has is_current = true)
sections (instructor_id -> auth.users)
  students_roster (section_id, semester_id, first/last name, access_pin_hash, is_claimed, is_active)
  presenter_schedule (section, presenter_name, scheduled_date, presentation_order)
  access_codes (code, code_type='submit', section, speech_type, expires_at, active)
  peer_feedback (student_name, presenter_name, section, speech_type, 5 ratings,
                 comments, feedback_released, flagged, reported)
  section_feedback_config (rating labels and criteria per section)
  slot_booking_config (per section and speech type: enabled, open/close times,
                       max slots, hold seconds, multi-slot, sequential lock,
                       makeup_capacity_limits jsonb)
  booking_slots (date, slot_number, status available|locked|booked, lock columns)
  slot_bookings (slot, student, confirmation_code, missed_speech_types[])
  swap_waitlist, swap_notifications
  student_messages, pin_reset_requests, name_correction_requests
speech_types (Introductory, Informative, Persuasive, Make-up Speech, ...)
instructor_profiles (display name, time zone, AI keys/models/provider order)
allowed_instructors (email whitelist, is_super_admin)
site_legal_current, site_legal_versions
rate-limit tables: pin_verification_attempts, instructor_auth_rate_limits,
                   instructor_login_attempts, access_code_verification_attempts
admin_vault_credentials (super-admin recovery vault)
```

### Security model
- RLS is enabled on every table. Students never touch tables directly. Every student action goes through an edge function that re-verifies `student_id` plus `pin_hash`.
- Instructors read their own sections through RLS (`is_section_owner`). Every write goes through `instructor-admin`, which checks the JWT and that the section belongs to that instructor.
- `is_super_admin()` controls invites and legal history.
- The signup hook `hook_instructor_whitelist` rejects any email that is not on `allowed_instructors`.
- University IDs are stored hashed (SHA-256) and encrypted (AES-256 with pgcrypto). The key lives only in edge secrets.

### Rules enforced by triggers (every writer path)
- `enforce_makeup_booking_capacity`. A booking must match its slot's section and speech type. A make-up booking must name exactly one original speech type. A student cannot book the same original type twice. The count is checked against `makeup_capacity_limits[type]` with the config row locked (`FOR UPDATE`).
- `cascade_delete_section_data`. Deleting a section deletes its feedback, schedule, codes and roster.
- `update_updated_at_column` and `cleanup_*` jobs: expired holds, stale locks, old attempts, expired codes.

---

## 6. Edge functions (the backend API)

All functions are POST with `{ action, ... }`. Inputs are validated with Zod and secrets are read from the environment.

| Function | Who calls it | Actions / role |
|---|---|---|
| `get-roster-names` | Sign-in wizard, before sign-in | Section student names (public on purpose) |
| `claim-student-account` | First sign-in | Sets the PIN hash on an unclaimed roster row |
| `verify-student-pin` | Sign-in, session checks | Verifies the PIN (5 misses gives a 24-hour lockout), `get_profile`, `change_pin` |
| `request-pin-reset`, `reset-student-pin` | Student, instructor | Forgotten-PIN workflow |
| `validate-student-name`, `submit-name-correction` | Student | Name checks and correction requests |
| `verify-submit-access` | Rating page | Validates the submit code for the section and today, with rate limits |
| `submit-peer-feedback` | Rating page | Inserts feedback, profanity filter, duplicate guard; `list_completed`, `career_stats` |
| `student-feedback` | Dashboard, history, profile | `get_student_feedback` (released items, submissionCount, daysSubmitted), `get_section_roster`, `list_sections` |
| `student-slot-booking` | Booking pages | `get_slots`, `lock_slot`, `unlock_slot`, `unlock_all_session`, `book`, `book_makeup`, `cancel`, `reschedule`, `get_my_bookings`, `lookup`, `join_waitlist`, `leave_waitlist`, `my_waitlists`, `get_notifications`, `mark_notifications_read` |
| `student-messages` | Student and instructor | `send`, `list_mine`, `list_section`, `reply`, `mark_read` |
| `instructor-admin` | Instructor dashboard | About 70 actions: `batch_init`, sections, semesters, speech types, students (add, bulk import, toggle, delete), presenters and schedule publishing, submit-code generation, booking admin (`admin_book_student`, `admin_move_booking`, `admin_cancel_booking`, `admin_force_swap`, `auto_assign_remaining_slots`, `get_auto_assign_eligibility`), PIN resets, `export_grades`, stats, legal, `delete_account` |
| `instructor-login-attempt`, `instructor-auth-rate-limit` | Login | Lockouts by IP and email (7-day IP block) |
| `instructor-get-feedback`, `-moderate-feedback`, `-flag-feedback`, `-reassign-feedback`, `-clear-report`, `report-feedback` | Moderation | Moderation tools |
| `instructor-manage-codes`, `instructor-manage-presenters`, `instructor-name-corrections` | Instructor | Specialized managers |
| `generate-ai-insights`, `fetch-ai-models` | Instructor | Coaching insights with provider fallback |
| `admin-invite` | Super admin | Adds whitelist emails and sends invites |

**Required secrets:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, the university-ID encryption key, and email provider keys for invites.

---

## 7. Core algorithms

### 7.1 Student sign-in and session
```
1. Pick a section, then call get-roster-names and show a searchable list.
2. Pick a name.
   If the account is unclaimed: create a 4-digit PIN, confirm it,
     hash it with SHA-256 on the client, then call claim-student-account.
   Otherwise: enter the PIN, then call verify-student-pin.
     On failure: attempt_count += 1. At 5 failures, set locked_until = now + 24h.
3. On success, StudentContext.login({studentName, sectionName, sectionId, studentId, pinHash}).
   Name and ids go to localStorage, the pinHash goes to sessionStorage plus the
   session record, and expiresAt = min(now + 12h, next New York midnight).
4. A validator runs on load, when the tab regains focus, every 1 min (expiry check)
   and every 5 min (get_profile with pin_hash).
   If the pinHash is invalid or missing, or the session has expired: expire() and
   send the student back to the PIN screen. Any 401 from booking does the same.
5. A PIN change calls login() again with the new hash, so the session stays valid.
```
There is no PIN skip and no device binding.

### 7.2 Submitting feedback
```
1. The student enters the submit code. verify-submit-access checks the code
   (active, not expired, matching section) and returns the speech type.
2. Load today's presenters (presenter_schedule rows for today's New York date)
   minus the ones this student has already rated today (list_completed).
3. Fill in the form: 5 ratings (preparation, nonverbals, clarity, interest,
   dynamism; labels come from section_feedback_config) plus optional comments.
4. Optimistic UI: show success in under 100 ms, then submit-peer-feedback
   applies the profanity filter and duplicate check and inserts the row
   (feedback_released = false).
5. Invalidate ["student-feedback", section, name] so the counts refresh.
```
There is no congratulations popup. Results unlock after one submission.

### 7.3 Participation grade (`lib/dayBasedGrade.ts`)
```
daysSubmitted = count of distinct New York dates with at least 1 feedback
score = min(10, daysSubmitted) points (1 point per day; 11 days offered, 10 required)
```
Examples: 11 or 10 days gives 10, 9 days gives 9, 8 days gives 8. The number of feedbacks in a day does not matter. Student and instructor views both use this one module.

### 7.4 Slot booking
```
get_slots(section, speech_type)
  The config window must be open (compare against serverNow).
  Hide past dates (courseDateOnly). Return status and capacity info.

Picker: show every enabled speech type as a card (open, upcoming, closed, full,
  already booked). A regular type is disabled after booking; Make-up stays open.

lock_slot -> direct Postgres:
  UPDATE booking_slots SET status='locked', locked_by_session_id, lock_expires_at = now + hold
  WHERE id = $1 AND status = 'available' (atomic)

book / book_makeup -> transaction:
  check the window, max_slots_per_student, sequential_day_lock and that no
  regular booking exists; the makeup trigger enforces capacity and duplicates;
  insert slot_bookings with a confirmation_code; mark the slot 'booked'.

cancel / reschedule: free the slot, then run the shared transactional waitlist mover.
Waitlist: join_waitlist(desired_date); the mover promotes the first position
  when a slot frees up and writes a swap_notification.
Hold expiry: the client uses isHoldExpired(serverNow); the server cleanup resets stale locks.
```

### 7.5 Makeup capacities
The instructor sets limits such as `{ "Introductory Speech": 3, "Informative Speech": 4 }` in Slot Booking Settings for the Make-up type. Students see the remaining places for each original type. The trigger enforces the limit for every writer: student, instructor, move and auto-assign.

### 7.6 Copy booking settings
Choose a source section, either all speech types or only the current one, which parts to copy (rules, windows, makeup limits, dates and slots) and the target sections. The copy upserts the config rows and adds missing dates and slots without deleting any booked slots. If the schedule is enabled, it also generates submit codes. Results are reported section by section.

### 7.7 Auto-assign after the deadline
```
eligible = active students in the section who have no booking for this speech type
open = available future slots for this speech type
shuffle the eligible students, then fill open slots one to one (never replace a booking)
-> insert the bookings, after which the schedule can be exported as JPG/PDF/CSV
```

### 7.8 Schedule and submit codes
The instructor builds the presenter order with the smart shuffle (6 strategies, 20 undo steps) and drag and drop. After the instructor publishes, `presentation_order` is saved and `generate_submit_codes_from_schedule` creates one submit code per presentation date.

### 7.9 Instructor authentication
```
Sign up (whitelist hook) -> email verification page -> login:
  instructor-login-attempt checks lockouts -> supabase.auth.signInWithPassword
  (passwords are at least 12 characters) -> JWT. Every instructor-admin action
  verifies the JWT and section ownership.
Backup codes, password reset, and account deletion (cascading cleanup and
whitelist revocation).
```

### 7.10 Feedback release and moderation
Feedback stays hidden until the instructor releases it (`release_feedback` for a presenter, a section or everything). The instructor can flag, reassign, moderate or clear reports. Students can report feedback they received.

### 7.11 AI insights
The instructor chooses a provider order. The function tries each saved key in turn (Gemini, then OpenRouter, then Groq) and returns coaching tips and a 5-minute exercise. If every provider fails, local fallback insights are generated (`generateFallbackInsights.ts`).

---

## 8. Front-end state map

| State | Lives in | Notes |
|---|---|---|
| Student session | StudentContext, plus local and session storage | Expires after 12 hours or at New York midnight |
| Student feedback | React Query `["student-feedback", section, name, null]` | Shared by home, history and profile |
| Bookings | Query plus Realtime and polling in ManageBookings | Keeps the last good data and shows a retry option on error |
| Instructor section and semester | InstructorContext | One section dropdown in the sidebar |
| Pagination | URL query parameters | Survives a page refresh |

---

## 9. Design system
- Fintech, Chime-style look: Academic Blue `#2563EB`, `bg-slate-50` page, white cards, `shadow-soft`, `rounded-3xl` and full rounding.
- All colors are semantic tokens in `index.css` (light and dark). Mobile login always stays light.
- Mobile: bottom tab bar, sticky confirm bar placed above the tabs, `100dvh`, keyboard-aware PIN input (`useKeyboardInset`), 44 px touch targets.
- Desktop: centered `max-w-5xl` content with a sidebar. Sign-in gates fit on screen without scrolling.

---

## 10. Rebuild order (step by step)
1. Create the Supabase project. Run the schema, RLS, RPC and trigger migrations, seed `speech_types` and the current semester, and add the super-admin email to `allowed_instructors`. Enable the whitelist auth hook.
2. Add the edge secrets, then deploy the 28 functions. Test each action with curl.
3. Set up the Vite app with Tailwind tokens, shadcn, React Query, the router with lazy pages, the ErrorBoundary and ScrollToTop.
4. Build the instructor login and dashboard shell, then sections, roster import, speech types and the current semester.
5. Build the schedule builder and submit-code generation.
6. Build the student sign-in wizard, PIN claim and verify, and StudentContext with its expiry rules.
7. Build the rating page and submit flow, then the dashboard home with grade progress.
8. Build feedback release and history, then moderation.
9. Add slot booking settings, the speech-type picker, locks, booking, makeup capacity, waitlist, the copy dialog, auto-assign and exports.
10. Add messages, PIN reset requests, name corrections and notifications.
11. Add AI insights, the legal editor, privacy page and cookie notice.
12. Deploy to Vercel with the rewrite, no-cache HTML headers and `robots.txt` disallow.
13. Run the tests (`dayBasedGrade`, `makeupCapacity`, `dateOnly`, `bookingWindowTimer`) and do a signed-in check on mobile and desktop.

---

## 11. Acceptance checklist
- A student signs in, rates a presenter and sees the day count rise. 10 days gives 10/10.
- A wrong PIN 5 times locks the account for 24 hours. A session saved yesterday asks for the PIN again instead of failing during booking.
- Two students lock the same slot at the same moment: only one gets it.
- Make-up limit of 3 for Introductory: the 4th booking is refused whatever path it comes from.
- After the booking deadline, auto-assign fills only the open slots and the JPG export shows the full schedule.
- The published build loads with no blank page and no console errors.
