# Marginalia: a design direction for PeerFeedback

## The idea

Peer feedback is annotation. A classmate gives a speech, and the rest of the room
writes in its margins. Marginalia makes the app look like a well-set course reader:
warm paper, black ink, hairline rules, numbered entries. One red editor's pencil
marks whatever needs your attention next.

The point of view, in four rules:

1. **Ink does the work, red points the way.** Almost everything is ink on paper.
   Vermilion appears only for the next action (Rate presenters, Confirm booking),
   the current item (today's tally cell, the presenter speaking now) and anything
   time-sensitive (the hold timer). If red is everywhere, it stops meaning anything.
2. **Rules, not cards.** Structure comes from hairline rules and one heavier ink
   rule per section, the way a printed evaluation sheet is laid out. There are no
   floating white cards, so we don't fall back into the old Chime look.
3. **Numbers are set like data.** PINs, codes, timers, counts and times use a
   tabular monospace. Big counts (6 of 10 days, 17 of 24 students) use a light
   display serif, so progress feels like an achievement and not like a bank balance.
4. **The serif is for people.** Names, speech titles and greetings use the serif
   (Jordan Reyes, *"How cities keep the lights on"*). The sans is used for controls
   and instructions. You always know what is content and what is the tool.

## Type

| Role | Family | Use |
|---|---|---|
| Display | **Newsreader** (opsz 6–72, 300–600, italic) | Headlines, names, big numerals, section numbers |
| UI / body | **Instrument Sans** (400–700) | Buttons, body text, labels, tables |
| Data | **JetBrains Mono** (400–600, `zero` + `tnum`) | PIN, submit code, timers, counts, micro-labels |

Google Fonts URL:
`https://fonts.googleapis.com/css2?family=Instrument+Sans:wdth,wght@75..100,400..700&family=JetBrains+Mono:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,300..600;1,6..72,300..500&display=swap`

Scale (phone; desktop headline goes up to 44 px, big stats to 72 px):

| Token | Size / line-height | Font | Notes |
|---|---|---|---|
| `display` | 44 / 1.02, −0.025em | Newsreader 400 | Landing headline only |
| `h1` | 32 / 1.08, −0.02em | Newsreader 400 | One per screen. Italic for the name ("Maya.") |
| `h2` | 22 / 1.2, −0.01em | Newsreader 500 | Section heads, criteria names (20) |
| `stat` | 72–76 / 0.9, −0.04em | Newsreader 300 | Participation count, live submissions |
| `h3` | 16 / 1.35 | Instrument Sans 600 | Row titles, top-bar titles |
| `body` | 16 / 1.55 | Instrument Sans 400 | 16 px minimum on inputs (no iOS zoom) |
| `small` | 14 / 1.45 | Instrument Sans 400 | Helper text, meta |
| `label` | 11.5 / 1.3, +0.08em, uppercase | JetBrains Mono 500 | Eyebrows, column heads |
| `data` | 13–52 | JetBrains Mono 500 | Codes (52 px, +0.14em), PIN cells (34 px), timer (24 px) |

## Color tokens

All pairs were checked against WCAG 2.2 AA. The numbers are contrast ratios on `paper` / `surface`.

| Token | Light | Dark | Role | Contrast L / D |
|---|---|---|---|---|
| `paper` | `#F5F3EE` | `#121214` | Page ground | n/a |
| `surface` | `#FFFFFF` | `#1B1B1F` | Inputs, tab bar, sidebar | n/a |
| `sunk` | `#ECE9E1` | `#0C0C0E` | Hover, disabled fill, avatar | n/a |
| `ink` | `#17171A` | `#EDEAE3` | Text, primary buttons, selected ratings | 16.1 / 15.6 |
| `ink-2` | `#45454C` | `#BDBAB2` | Secondary text | 8.6 / 9.7 |
| `ink-3` | `#66656B` | `#9A978F` | Meta, labels, placeholders | 5.2 / 6.4 |
| `rule` | `#D9D5CB` | `#2F2E33` | Hairlines (decorative) | n/a |
| `rule-strong` | `#8E8A80` | `#6E6B66` | Input and control borders (non-text, ≥ 3:1) | 3.1 / 3.5 |
| `accent` | `#B5361B` | `#F07A5B` | Editor's pencil: next action, current item, timers | 5.4 / 6.8 |
| `accent-ink` | `#FFFFFF` | `#1A0905` | Text on accent | 6.0 / 7.0 |
| `accent-soft` | `#F7E4DC` | `#3A1D15` | Hold banner, current table row | accent on it: 4.9 / 5.6 |
| `ok` | `#1D6A43` | `#6FC898` | Counted, confirmed, live | 5.9 / 9.3 |
| `ok-soft` | `#E2EFE6` | `#16291F` | Success chips | 5.6 / 7.6 |
| `warn` | `#7E5300` | `#E4B35C` | Few left, flagged, waitlist | 6.1 / 9.7 |
| `warn-soft` | `#F5EAD0` | `#2D2413` | Warning chips | 5.6 / 7.9 |

Errors use `accent` with an icon and a sentence, so the meaning never relies on color
alone. Dark mode follows `prefers-color-scheme` and can be forced with `data-theme`.
The student sign-in screens can stay pinned to light if we keep the rule that
"mobile login always stays light".

## Shape, space, elevation

- **Radius:** `4px` for chips, tally cells and the date tile; `8px` for buttons,
  inputs, rating keys and slot cells; `14px` only for the instructor's submit-code
  slab. No pills except the toggle and avatar. No `rounded-3xl`.
- **Spacing:** 4-pt scale `4 8 12 16 24 32 48 64`. Phone gutter is 20 px. Sections
  are 24–32 px apart, and the gap is closed off by a 1 px ink rule, not by a box.
- **Elevation:** flat by default. The only shadow (`shadow-1`) is on the sticky
  submit and confirm bars, which sit above the tab bar, so you can see they float
  over the content. Everything else is separated by hairlines.
- **Touch:** phone targets are ≥ 44 px (rating keys 52 px, slot cells 52 px, primary
  buttons 48 px, tabs 52 px). Thumb-zone primaries sit in the sticky bar.
- **Focus:** 2 px ink outline with a 2 px offset plus a paper-coloured halo, so it
  shows on any surface (on the dark code slab the colours are reversed).

## Motion

The motion is like a pencil mark: quick to land, then it settles. Nothing bounces
and nothing slides in on scroll.

- Easing: `--ease-out: cubic-bezier(.22,1,.36,1)` for most motion and
  `--ease-mark: cubic-bezier(.65,0,.35,1)` for marks. Durations are `120ms` (press,
  hover), `220ms` (selection, PIN dot), and `420ms` (progress fill, hold pulse).
- Signature moments:
  - Participation tally cells fill bottom-up, staggered 40 ms apart.
  - A rating key compresses to 94% and releases when you pick it.
  - A PIN digit drops in as an ink dot.
  - The hold timer bar drains linearly, in real time.
  - The live pip pulses on the instructor screen.
- Success happens immediately (under 100 ms) and the server confirms in the
  background, as in blueprint 7.2.
- `prefers-reduced-motion: reduce` turns off all animation. The countdown still
  shows the time as text.

## Screens

| File | Width | Shows |
|---|---|---|
| `landing.html` | 390 | `/`: editorial headline, 3-step strip, section ledger, small instructor link |
| `signin.html` | 390 | PIN step: section and name are done and can be changed, 4-cell PIN over one real numeric input, lockout hint, forgot-PIN aside |
| `home.html` | 390 | 6/10 tally with today's open cell, "today isn't counted yet" note, quick actions, next booking with confirmation code, recent activity, tab bar |
| `rate.html` | 390 | Presenter queue, five 1–5 scales (radio groups), optional note, sticky submit bar above the tabs |
| `book.html` | 390 | Sticky hold banner with a 4:37 countdown, slots shown per date (open, taken, held), full day leads to the waitlist, sticky confirm bar |
| `instructor.html` | 1440 | Sidebar with a section switcher that's always visible (⌘K), submit-code slab, presenters table with the current speaker marked, live count, release toggles with undo, booking meter and auto-assign note |

## Why it fits these users

- **Students on phones, in a hurry:** each screen has one red action, and it sits in
  the thumb zone. Numbers and codes are monospaced and large. Time pressure is
  always shown as text: the hold countdown, "before midnight", "until Fri".
- **Pain points:**
  - Forgot PIN: there's a reset aside right on the PIN step.
  - Session expiry: the PIN step says "signed in until midnight".
  - Losing a slot: the held slot is red and the timer is sticky.
  - "Did it count?": the tally has a dashed today cell, and there's an explicit
    "Today isn't counted yet" note.
- **Instructor with look-alike sections:** the section number is the biggest thing in
  the sidebar and is repeated in the H1. Releases have a visible undo, because
  releases affect grades.
- **Tone:** it looks like an academic document, not a bank or a game. It's calm and
  encouraging, and the craft shows in the typography rather than in decoration.
