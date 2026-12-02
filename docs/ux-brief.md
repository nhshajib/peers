# UX brief (input for the design directions)

Proto-personas built from the blueprint, not from interviews. Treat them as
assumptions to check with real students and the instructor.

## Who uses it, and where

**Student (about 25 per section, several sections).**
- Mostly on a phone, often in the classroom right after a classmate speaks, with
  little time and sometimes poor signal.
- Main jobs, in order of frequency: rate today's presenters; check participation
  progress (days counted toward 10); book or change a presentation slot when the
  booking window opens (busy, competitive moment); read released feedback; message
  the instructor.
- Pain points to design for: forgetting the PIN, the session expiring mid-task,
  losing a slot to another student during booking, not knowing whether a
  submission counted.

**Instructor (invite-only, a few people).**
- Desktop, longer sessions, managing several sections over a semester.
- Main jobs: set up sections and rosters; build the presenter schedule and publish
  submit codes; watch booking and auto-assign after the deadline; release and
  moderate feedback; export grades; AI coaching insights.
- Pain points: many sections that look alike (must always know which section is
  selected); bulk actions; mistakes that affect students' grades.

## Journeys the design must make fast

1. **Rate a presenter (student, phone, under 60 seconds):** open site, section, name,
   PIN, enter submit code, pick presenter, five ratings, optional comment, submit,
   clear confirmation that today counted.
2. **Book a slot (student, phone, contested):** pick speech type, see open dates,
   hold a slot (visible countdown), confirm, get a confirmation code. If the slot
   is taken, a clear next step (another slot or the waitlist).
3. **Check progress (student):** days counted out of 10 at a glance, released
   feedback, upcoming booking.
4. **Run a class day (instructor, desktop):** pick section, see today's presenters
   and submit code, watch submissions arrive, release feedback afterward.

## Design implications

- Student side is mobile-first: one main action per screen, thumb-reachable
  primary buttons, 44 px targets, keyboard-aware PIN entry, bottom tab bar.
- Instructor side is desktop-first: dense but calm tables, a persistent section
  switcher, bulk actions, undo where possible.
- Trust and clarity over decoration: every submit and booking ends in a clear
  success state; time-sensitive things (holds, windows, session) show their
  remaining time.
- Accessible by default: WCAG 2.2 AA contrast, full keyboard use, screen-reader
  labels on ratings and the PIN input, reduced-motion support.
- Tone: an academic tool that feels modern and encouraging, not a bank or a game.
