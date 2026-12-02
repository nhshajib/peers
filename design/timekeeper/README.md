# Timekeeper

**Idea.** In every public-speaking class someone keeps time with green, yellow and red cards. Timekeeper makes those cards the whole color system. Green means open, done or counted. Amber means time is running or something needs you. Red means full, closed or expired. Everything else is graphite on light gray, so color always carries meaning. Type comes from one family, Archivo, used at different widths: extra-wide and heavy for numbers you read from across a room, normal width for reading.

**Point of view.** Clear signals, high contrast, no decoration. The most memorable moment is the booking hold: the whole panel is the timing card, with large countdown digits, and it changes from green to amber to red as the hold runs out.

## Screens

| File | Width | What it shows |
|---|---|---|
| `signin.html` | 390 | Step tiles (1 Section, 2 Name done, 3 PIN now), 4 PIN cells, a wrong-PIN warning with tries left, reset help |
| `home.html` | 390 | "6/10 days counted" with ten day tiles (six green with dates, today amber), quick actions, booked speech, activity |
| `rate.html` | 390 | Presenter tiles in speaking order, five criteria as 1 to 5 segmented controls, the unrated one ringed in amber, sticky submit bar |
| `book.html` | 390 | Amber hold card with 1:48 left and a draining bar, the green/amber/red key, other dates with open (green) or full (red) markers |
| `instructor.html` | 1440 | Dark sidebar with a large section switcher, a scoreboard row (submit code, live count, speaker timer, booking), presenters, release with undo, booking grid |

The segmented ratings on `rate.html` are real radio inputs and work with the keyboard.

## Color tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#EDEDE8` | `#121416` | Page |
| `--surface` | `#FFFFFF` | `#1C1F22` | Inputs, list rows, panels |
| `--ink` | `#1E2124` | `#EDEEEA` | Text, borders, primary buttons |
| `--ink-2` | `#50555B` | `#A9AEB3` | Secondary text |
| `--hair` | `#C9CBC5` | `#33383D` | Dividers, empty tiles (decorative) |
| `--edge` | `#7C8086` | `#7D838A` | Input borders and empty slots (3:1 or more) |
| `--primary` / `--on-primary` | `#1E2124` / `#FFFFFF` | `#EDEEEA` / `#121416` | Main actions |
| `--go` / `--on-go` | `#0A7A4A` / `#FFFFFF` | `#3DD68C` / `#0B1A12` | Counted days, open dates, live |
| `--go-tint` / `--go-text` | `#D7EEDF` / `#086B41` | `#163626` / `#5BE09F` | Done chips, completed steps |
| `--wait` / `--on-wait` | `#F2B600` / `#1E2124` | `#FFC933` / `#1E2124` | Running holds, today pending, speaking now |
| `--wait-tint` / `--wait-text` | `#FBEFC4` / `#7A5600` | `#3B3112` / `#FFC933` | Warnings, flagged comments |
| `--stop` / `--on-stop` | `#C42D2D` / `#FFFFFF` | `#FF6F61` / `#1E0907` | Full, closed, expired |
| `--stop-tint` / `--stop-text` | `#F7DCD8` / `#AE2626` | `#3E1B19` / `#FF8A7E` | Error and full labels |
| `--focus-halo` | `#F2B600` | `#FFC933` | Second ring around the focus outline |

The instructor sidebar uses a fixed graphite (`#1E2124`, `#08090A` in dark mode) so it stays dark in both themes.

Contrast (checked): text 13.8:1 light and 15.8:1 dark; secondary text 6.4:1 or more; every status color passes 4.5:1 with its text partner (lowest is 5.2:1); green and red markers pass 3:1 against the page; input borders pass 3:1. Color is never the only signal: each state also has a word ("Full, 3 waiting", "Needs a rating", "Done").

## Type

One family, **Archivo** (Google Fonts variable, width 62 to 125, weight 400 to 900):

- **Wide** (`font-stretch: 125%`, weight 800): big numbers, the PIN digits, the countdown, screen titles.
- **Semi** (`112%`, weight 700): buttons, names, labels, chips.
- **Text** (`100%`, weight 400 or 600): body and meta. Tabular figures for every count and time.

| Step | Size | Use |
|---|---|---|
| xs | 13 | Meta, chips, tab labels (12) |
| sm | 14 | Secondary lines, table cells |
| md | 16 | Body (line height 1.5) |
| lg | 18 | Names, quick actions |
| xl | 22 | Rating digits, section headings (wide) |
| 2xl | 28 | Booking stats |
| 3xl | 40 | Screen titles, presenter name |
| 4xl | 64 | Desktop scoreboard numbers |
| 5xl | 96 | "6/10", the hold countdown |

## Shape, space, depth

- **Radius:** 6 for chips, 10 for controls and tiles, 14 for cards. Buttons are squared-off rectangles, not pills, like a held card.
- **Borders over shadows:** interactive things get a 2 px graphite border; status surfaces are filled flat with their color. There are no drop shadows. Sticky bars and the tab bar sit on a 2 px graphite rule.
- **Spacing:** 4-point scale (4, 8, 12, 16, 20, 24, 32, 40, 48). Phone gutter 20. Every phone target is at least 44 px; main buttons are 52 px, rating segments 52 px tall.
- **Focus:** 3 px graphite outline plus a 6 px amber halo, visible on any background. On the amber hold card the halo turns white.

## Motion

- The hold bar drains linearly in real time. The card crossfades its color (300 ms) at 2:00 (green to amber) and 0:30 (amber to red). Screen readers hear a polite update at each change, not every second.
- On a successful rating, the next empty day tile snaps from amber to green (120 ms scale from 0.9). This is the single "it counted" moment.
- The "Live" marker on the instructor screen blinks in two steps, not a smooth pulse, like a recording light.
- `prefers-reduced-motion: reduce` removes every animation and transition; colors and numbers still update.

## Why it fits the users

- **Students already know the code.** Green, amber and red are what they see from the timekeeper during their own speeches, so a full date or a running hold needs no explanation.
- **Phone, in a hurry, poor conditions:** wide, heavy numbers and 2 px borders stay legible in a bright classroom and on a cracked screen. The amber ring around an unrated criterion shows what is missing without scrolling back up.
- **"Did it count?":** the ten day tiles are the progress itself: green with the date when counted, amber for today until you submit.
- **Contested booking:** the timer is the largest thing on the screen, and the confirm button sits right under it.
- **Instructors:** the section number is the biggest text in the sidebar and the page title repeats it, so a look-alike section is hard to mistake. The scoreboard row shows everything needed during class (code, live count, speaker time, booking) without scrolling. Releases can be undone.
- **Tone:** graphite and one well-built sans read as a serious tool. The signal colors are the only bright notes, and each one means something.
