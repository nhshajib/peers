# Soundcheck

**Idea.** A speech class runs on voices. Soundcheck borrows the one visual everyone knows from audio: the level meter. Ratings are given on a five-bar meter that rises as you choose (1 is a short bar, 5 a tall one). Participation shows as ten rising bars, and the brand mark is a small meter too. Everything else stays quiet: deep teal ink on a pale mist background, a warm serif for names and numbers, and a plain humanist sans for the interface.

**Point of view.** Encouraging and academic, never a bank and never a game. The meter is the one bold move. The raspberry "level" color appears only where something is measured or happening now: chosen ratings, counted days, the active tab, the running hold timer.

## Screens

| File | Width | What it shows |
|---|---|---|
| `signin.html` | 390 | Sign-in step 3 of 3: section and name chosen (each with Change), 4-digit PIN entry, help for a forgotten PIN |
| `home.html` | 390 | 6 of 10 days counted, "today not counted yet", quick actions, next speech with confirmation code, recent activity, tab bar |
| `rate.html` | 390 | Presenter queue, five criteria on the meter control (4 of 5 rated), comment, sticky submit bar above the tab bar |
| `book.html` | 390 | Held slot with a draining ring and 3:42 countdown, confirm and release, other dates (open, full with waitlist), auto-assign note |
| `instructor.html` | 1440 | Sidebar, section switcher with "also today" shortcuts, submit code, live count, presenters table, release with undo, booking status |

The meter on `rate.html` works with plain CSS (`:has()`), so you can click and tab through it.

## Color tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#EEF3F2` | `#0B1D20` | Page |
| `--surface` | `#FFFFFF` | `#122B2F` | Raised panels, inputs |
| `--sunk` | `#E1EAE9` | `#08171A` | Tonal groups (quick actions, summaries) |
| `--ink` | `#0E3438` | `#E3F0EF` | Main text |
| `--ink-2` | `#4A6266` | `#9DB6B7` | Secondary text |
| `--line` | `#CCD9D8` | `#24403F` | Dividers (decorative) |
| `--bar-off` | `#C3D1D0` | `#38595B` | Meter bars not reached yet |
| `--edge` | `#6F8789` | `#5F7F81` | Input and quiet-button borders (3:1 or more) |
| `--primary` | `#0E5C61` | `#6FD3CB` | Primary buttons, links |
| `--on-primary` | `#FFFFFF` | `#06201F` | Text on primary |
| `--level` | `#B8195A` | `#FF7EA8` | Meter fill, "now" markers, focus ring |
| `--level-soft` | `#FADDE8` | `#40192A` | Selected rating cell, date badge |
| `--ok` / `--ok-soft` | `#17694A` / `#DCEFE5` | `#6BD6A6` / `#12352A` | Counted, accepted, done |
| `--warn` / `--warn-soft` | `#7D5200` / `#FBEBC6` | `#F3C060` / `#3A2C10` | Not counted yet, flagged, deadlines |

Contrast (checked): body text 11.9:1 light and 14.8:1 dark; secondary text 5.3:1 or more on every surface; primary button 7.7:1 light and 9.6:1 dark; level text 5.6:1 or more; input borders 3.4:1 or more. All pairs meet WCAG 2.2 AA.

## Type

- **Young Serif** (Google Fonts, 400): display only. Greetings, presenter names, big numbers, the submit code. Always set with lining figures (`font-variant-numeric: lining-nums`), because the default old-style figures look uneven in counts and times.
- **Figtree** (400, 500, 600, 700): everything else. Labels are sentence case and bold, never all caps.

| Step | Size | Use |
|---|---|---|
| xs | 13 | Meta, timestamps, chips |
| sm | 15 | Secondary lines, table cells |
| md | 16 | Body (line height 1.5) |
| lg | 18 | Section and criterion names |
| xl | 22 | Countdown digits, date numerals |
| 2xl | 28 | Screen titles (serif) |
| 3xl | 36 | Presenter name, desktop page title (serif) |
| 4xl | 56 | Progress and live counts (serif) |

## Shape, space, depth

- **Radius:** 8 small badges, 12 controls and rating cells, 16 panels, full pill for buttons and chips. Panels are few; most content sits directly on the page, grouped by tone (`--sunk`) and dividers, so the screens do not turn into stacks of identical cards.
- **Spacing:** 4-point scale (4, 8, 12, 16, 20, 24, 32, 40, 48). Phone gutter 20. Touch targets are at least 44 px; main buttons are 52 px.
- **Elevation:** one soft lift (`--lift`) for the single most important panel on a screen (progress on home). Everything else is flat with a 1 px line. Sticky bars use a top line, plus a faint upward shadow on the submit bar.
- **Focus:** 3 px `--level` outline with a 2 px offset on every interactive element; the PIN cell in focus also switches its border to the focus color.

## Motion

- Meter bars fill in 180 ms with an ease-out curve when a rating is picked, so the choice reads as "the level went up".
- The hold ring drains linearly in real time. A polite live region announces the time left each minute, not every second.
- Buttons press down to 98% scale in 150 ms. There are no entrance animations on load.
- `prefers-reduced-motion: reduce` turns every animation and transition off. The countdown digits still update.

## Why it fits the users

- **Students rating on a phone right after a speech:** the meter is a large, five-target control (about 64 × 76 px each) that works with a thumb and can be read at a glance. The sticky bar says exactly what is still missing ("Dynamism left to rate").
- **"Did it count?":** home leads with days counted and a plain status chip ("Today not counted yet"). After a submit, it turns green.
- **Contested booking:** the hold has its own panel with a visible countdown, one main button and a clear next step for a full date (Join waitlist).
- **Instructors with look-alike sections:** the switcher is the first thing on the page, shows section number, meeting time, room and roster size, and links to other sections meeting today. Releases can be undone.
- **Tone:** teal and a serif feel like a university, and the raspberry meter adds warmth without making it look like a game.
