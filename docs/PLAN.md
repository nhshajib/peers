# PeerFeedback rebuild: plan

Source: `PeerFeedback_Architecture_Blueprint.md` (the live site's features and functions).
Kept: every feature, route, data rule, algorithm and stability rule in the blueprint.
Replaced: the visual design (brand-new), plus any internal structure the backend
comparison shows can be simpler without losing behaviour.
Not migrated: data from the old site. This starts empty.

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 18, Vite, TypeScript, Tailwind, shadcn/ui, TanStack Query, React Router (lazy pages) |
| Backend | Supabase project `PeerFeedback` (ref `aaomsfdnwbzeiadmendz`, us-east-1): Postgres, Auth, Edge Functions, Realtime |
| Hosting | Vercel (SPA rewrite, no-cache HTML, `robots.txt` disallow) |
| AI | Gemini, then OpenRouter, then Groq, with keys saved per instructor |

## How each phase uses the skills and agents (see CLAUDE.md)

| Phase | Builds | Compared / audited with |
|---|---|---|
| 1. Backend design | Schema, RLS, triggers, RPCs, edge-function API | `backend-architect` and `senior-backend` each produce a design; best one (or merge) wins |
| 2. Backend build | Migrations applied to Supabase, edge functions deployed, each action tested | `backend-developer` builds; `code-reviewer`, `test-engineer` check |
| 3. Design direction | 2-3 directions, each shown as real screens: sign-in wizard, student home, rating form, instructor dashboard, phone and desktop | `frontend-design`, `premium-web-design` (landing page), `ux-researcher-designer`, `ui-ux-designer`; **you pick the direction** |
| 4. Frontend build | All pages in blueprint order (section 10, steps 3-11) | `senior-frontend`, `frontend-developer`, `fullstack-developer` on key pages; single pass on follow-ups |
| 5. UI/UX audit | Every page, desktop and phone, signed in as student and instructor | `web-design-guidelines`, `ui-ux-designer`, `ux-researcher-designer`, `test-engineer`, real browser |
| 6. Security pass (only after everything is built) | Fixes for what it finds | `vulnerability-scanner`, `security-engineer` |
| 7. Launch | Vercel deploy, acceptance checklist (blueprint section 11) | real browser on the live URL |

`scroll-experience` is left out: scroll storytelling does not suit a sign-in-only course tool.

## Build order

1. Database: semesters, sections, roster, speech types, schedule, codes, feedback, config,
   booking slots and bookings, waitlist, messages, requests, profiles, whitelist, legal,
   rate-limit tables. RLS on everything. Triggers: makeup capacity, cascade delete,
   updated_at, cleanup jobs. Seed speech types, current semester, super-admin email.
2. Edge functions: student auth (roster names, claim, verify PIN, reset, name checks),
   feedback (submit access, submit, student feedback), booking, messages, instructor admin,
   moderation, codes, presenters, AI insights, admin invite, login rate limits.
3. App shell: tokens, router, ErrorBoundary, ScrollToTop, query client, server clock, date utils.
4. Instructor login and dashboard shell; sections, roster import, speech types, semester.
5. Schedule builder (smart shuffle, undo, drag and drop) and submit-code generation.
6. Student sign-in wizard, PIN claim and verify, session expiry rules.
7. Rating page and submit flow; student home with participation grade.
8. Feedback release, history, moderation.
9. Slot booking: settings, picker, locks, booking, makeup capacity, waitlist,
   copy settings, auto-assign, JPG/PDF/CSV export.
10. Messages, PIN reset requests, name corrections, notifications.
11. AI insights, legal editor, privacy page, cookie notice.
12. Tests: dayBasedGrade, makeupCapacity, dateOnly, bookingWindowTimer, plus booking race
    and makeup-limit tests against the database.

## Needed from the owner

- Super-admin email (first row in `allowed_instructors`).
- Email provider for instructor invites and password resets (e.g. Resend), key entered in the Supabase dashboard.
- University-ID encryption key, entered in the Supabase dashboard.
- Vercel: import the GitHub repo in your Vercel account (or provide a token) when we reach launch.
