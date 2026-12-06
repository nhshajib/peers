# PeerFeedback DESIGN.md

The visual language of PeerFeedback, in the 9-section DESIGN.md format
(method: VoltAgent/awesome-claude-design). Token, rule and rationale sit together.
Every UI change follows this file; every audit checks screens against it. Token values
live in `src/index.css` and `tailwind.config.ts`; the decision history and measured
contrast table live in `design/final/DESIGN-SYSTEM.md`.

Items marked **(target)** are agreed rules the code does not fully meet yet (from the
DESIGN.md audit, 2026-12-04); new and rebuilt screens must meet them.

## 1. Visual theme and atmosphere

A marked-up course handout on a desk in good daylight: warm paper, ink type, one red
pencil, and at most one ink band per page. The product is a class tool students open on
a phone between speeches, so it is calm, plain-spoken and quick; confidence comes from
type, rhythm and precise motion, never from decoration.

Key characteristics:
- Warm paper canvas `background` (#F6F4EF), never clinical white for full pages; white
  `card` only for raised objects and fields.
- Ink `foreground` (#1A1917) text in two faces: Source Serif 4 for titles and figures,
  Source Sans 3 for everything a person reads or acts on.
- Exactly one structural accent, crimson `primary` (#B23A1A), meaning "needs you now".
- Structure by hairline rules and whitespace; one raised object per screen at most.
- One ink band (`surface-band`) per page, for the single most important status (home
  hero, dashboard header).
- Live, physical motion only where something real happens (a seat taken, a ticket
  printed, a day counted).

## 2. Color palette and roles

Light / dark hex. Full HSL table and measured contrast: `design/final/DESIGN-SYSTEM.md`.

| Role | Token | Light | Dark | Used for | Never for |
|---|---|---|---|---|---|
| Page | `background` | #F6F4EF | #131210 (7 %) | The canvas | Cards, inputs |
| Sunken | `paper-2` / `muted` / `secondary` | #ECE9E2 | #191815 (9 %) | Panels, skeletons, secondary buttons | Raised objects |
| Raised | `card` | #FFFFFF | #1E1D1A (11 %) | The one raised object, inputs | Page background |
| Overlay | `popover` | #FFFFFF | #292823 (15 %) | Dialogs, sheets, menus, toast | Inline content |
| Band | `surface-band` (class `bg-band`) | #1A1917-family ink | #24221F (13 %) with a hairline top and bottom | One hero status band per page | Repeated bands, buttons |
| Text strong | `foreground` | #1A1917 | #ECE8E0 | Titles, body | |
| Text body 2 | `ink-2` | #45433E | #C7C2B8 | Labels, step names | Disabled text |
| Text quiet | `muted-foreground` | #625F59 | #A6A196 | Meta, hints | Anything a person must read to act |
| Action | `primary` (text) / `primary-fill` (fills) | #B23A1A | #DF7158 / #C0462A | Primary button, your hold, urgent deadline, current-item bar | Confirmed bookings, decoration, a second CTA on the screen |
| Action soft | `primary-soft` | #F7E5DC | #281410 | Your hold background | |
| Destructive | `destructive` | #A3182E | #F58E9B | Cancel, delete, errors (always with an icon) | Anything that could read as the primary action |
| Success | `success` / `success-soft` | #1E6B45 | #72C99B | Done, counted, booked confirmation check | Buttons |
| Warning | `warning` / `warning-soft` | #7A5100 | #E3B45E | Closing soon, attention | |
| Hairline | `border` | #DCD7CC | #34322D | Rules between rows, raised edges | |
| Control edge | `input` / `rule-strong` | #8C877D | #78736A | Input borders, table header rule | |
| Focus | `ring` | ink | paper | 2 px focus outline | |

State rule: booked = ink, held by you = crimson, held by others = dotted, taken = hatched,
error = destructive + icon, done = success check.

## 3. Typography rules

Source Sans 3 (UI) and Source Serif 4 (display), self-hosted and preloaded. Weights 400
and 600. Tabular figures for every number.

| Step | Size / line | Tracking | Face, weight | Use |
|---|---|---|---|---|
| display-xl | 68 / 72 | -0.03em | Serif 600 | Home hero headline (desktop) |
| display-l / m / s | 48 / 38 / 30 | -0.02em | Serif 600 | Home hero at smaller widths |
| Timer | 64 / 64 | -0.03em | Sans 600 tabular | Hold countdown only |
| Stat | 56 / 56 | -0.03em | Serif 600 tabular | Days counted |
| Title | 28 / 36 | -0.015em | Serif 600 | Page title, desktop (one per page) |
| H1 | 24 / 32 | -0.01em | Serif 600 | Page title, phone |
| Presenter | 22 / 28 | -0.01em | Sans 600 | Rate screen name |
| lead | 19 / 30 | 0 | Sans 400 | Hero paragraph |
| H2 | 18 / 24 | 0 | Serif 600 | Section heads |
| H3 | 16 / 22 | 0 | Sans 600 | Row titles, names in lists |
| Body | 16 / 24 | 0 | Sans 400 | Text, inputs (16 px minimum, no iOS zoom) |
| Small | 14 / 20 | 0 | Sans 400/500 | Meta, helper text, status labels |
| Label | 13 / 18 | 0 | Sans 500, `ink-2` | Field meta, "Step 1 of 3" |
| Caption | 12 / 16 | 0 | Sans 500/600 | Tab labels, badges. Nothing smaller |

Boundary rule: serif only for the page title, `h2` section heads and big figures; sans for
every label that sits next to a control. Sentence case everywhere; no italics
(`font-synthesis: none`), no uppercase or letter-spaced labels; emphasis is weight 600 in
the same color. Lines under 75 characters.

## 4. Component stylings

Every component comes from `src/components/ui/*`; pages do not restyle them.

- **Button**: primary (`primary-fill`, white text), secondary (`paper-2` fill, ink text),
  outline (1 px `input`), ghost, link, destructive (`destructive` fill + icon). Heights:
  48 phone primary, 44 default, 36 desktop compact. Radius `--radius` 6. States: hover
  darkens 6 % (120 ms), pressed scales to 0.98, focus 2 px `ring` with 2 px offset,
  disabled 45 % opacity and no pointer, busy shows a spinner and keeps the width.
- **Input**: `card` fill, 1 px `input`, radius 6, 48 high on phone; error = 1 px
  `destructive` + message with icon below; never pill-shaped.
- **Rating keys**: 48 px squares 1 to 5; selected = `foreground` fill, `background`
  text, applied instantly (animation is a press scale only).
- **PIN cells**: 4 cells, active cell ink border + caret; error state = all cells
  destructive border + shake 280 ms (crossfade under reduced motion).
- **Page header**: optional step label, serif title, one-line `ink-2` lede,
  optional single action (right on desktop, below on phone). Same on student,
  instructor and legal pages.
- **Booking ticket (target, one component)**: speech type label, date (short, serif),
  "Slot N of M", perforation rule, footer with the deadline line and actions
  "Change slot" (secondary) and "Cancel booking" (destructive link). States: fresh
  (ticket-in), moving (ink ring), cancelled (struck through, `muted-foreground`). No
  confirmation codes exist.
- **Seat**: notched tile; open (card + border), held by you (crimson outline,
  `primary-soft`), held by others (dotted), taken (hatched), yours (ink fill).
- **Speech / status row**: state mark (open ring or success check) + H3 title + one
  meta line + exactly one trailing control of one kind.
- **Dialog / sheet**: `popover`, radius xl 12, `--elev-overlay`, focus
  trap, Esc closes, focus returns to the opener. Confirm dialogs name the object and the
  consequence ("Cancel your Persuasive speech on Wed, Dec 9, slot 3? The slot goes to the
  next student."). Bottom sheet on phone, centred dialog from 640 px.
- **Toast**: bottom, above the tab bar, `--elev-overlay`, past-tense result + optional
  Undo, 5 s, polite live region.
- **Success pattern**: success check + past tense + specifics, then the next action as a
  secondary button (primary only if it is truly the next task).
- **Empty / loading / error**: skeletons at final geometry (never a blank page); empty
  and error share one layout (20 px icon column, text, action aligned with the text).

## 5. Layout principles

- Spacing scale (4 pt): 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.
- Phone gutter 20; sections 28 to 36 apart. Desktop page padding 28 / 40; columns 40 apart.
- Content widths (`max-w-measure`, `max-w-content`; instructor pages still target): `measure` 680 px for reading pages (legal, feedback text),
  `content` 936 px for app pages, `wide` for the instructor tables. Each page declares one.
- Whitespace does the grouping: hairline rules between rows, not boxes around them.
  A raised card is a signal ("this is the object"), so there is at most one per screen.

## 6. Depth and elevation

| Level | Surface | Treatment | Use |
|---|---|---|---|
| L0 | `background` | flat | Page |
| L1 | `paper-2` | flat | Sunken panels, skeletons |
| L2 | `card` | 1 px `border` + soft raise (`--elev-raised`) | The one raised object: ticket, hold card, sign-in card |
| L3 | `card` | `--elev-sticky` | Sticky submit bar, hold sheet above the tab bar |
| L4 | `popover` | `--elev-overlay` | Dialogs, sheets, menus, toast |
| Band | `surface-band` | flat ink | One hero band per page |

Shadows are neutral ink at low alpha, never colored, never glows. Dark mode: every
raised surface keeps a 1 px border; levels step up in lightness (page 7 %, sunken 9 %,
raised 11 %, band 13 %, overlay 15 %). Radius: 4 (badges, cells), 6 (buttons,
inputs, keys), 8 (status rows, tables, toast), 12 (sheets, dialogs, the band).
`tailwind.config.ts` replaces (does not extend) the radius and shadow scales, so `rounded-2xl`
or `shadow-md` do not exist. No other radius values, no pills; avatar and switch are the only round shapes.

## 7. Do's and don'ts

Do:
- Keep crimson for what needs the person now: the primary action, their hold, an
  urgent deadline.
- Give every screen one clear next action; secondary actions are quieter.
- Ask before anything destructive or hard to undo, and confirm success in words with the
  specifics (speech, date, slot).
- Write dates one way: short "Wed, Dec 9", long "Wednesday, December 9, 2026", times
  "9:05 AM", course time zone America/New_York.
- Show skeletons at the final layout while loading.
- Animate transform and opacity on top of a state that is already correct.
- Respect `prefers-reduced-motion` everywhere.

Don't:
- Use a second accent color, gradients, glows, blobs, glassmorphism or emoji.
- Put crimson on a confirmed booking or on decoration.
- Use italics, uppercase tracked labels, em dashes or middle-dot separators.
- Use arbitrary radii (`rounded-[10px]`) or shadows outside the tokens.
- Show the same data in two places with different words or actions.
- Repeat ink bands, or stack more than one raised card on a screen.
- Make a final state wait for an animation (a rating key, a ticket, a count).

## 8. Responsive behavior

| Breakpoint | Width | Key changes |
|---|---|---|
| base | < 640 | One column, 20 px gutter, bottom tab bar (Home, Rate, Book, Feedback), sheets from the bottom, ink band full-bleed |
| sm | 640 | Dialogs centred instead of sheets |
| lg | 1024 | Student: tab bar becomes a sidebar; instructor: menu sheet becomes a fixed 264 px sidebar; band gets radius 12; 2 columns where useful |
| xl | 1280 | Wider gutters; content stays within its declared width |

Touch targets: primary phone actions 48 px, rating keys 48 px, tabs 56 px, list rows 56
to 68 px, nothing interactive under 44 px on phone (inline text links excepted); desktop
controls 36 px minimum. Test every screen at 390 x 844 and 1440 x 900, light and dark.

## 9. Agent prompt guide

When building or changing a screen:
1. Read this file and `design/final/DESIGN-SYSTEM.md` (copy rules, contrast).
2. Use only tokens and `src/components/ui/*`; no inline hex, no arbitrary radius or
   shadow. If a component is missing, add it to `ui/` with its states.
3. Decide the one next action for each state of the screen before laying it out.
4. Build loading (skeleton), empty, error and success states, plus confirm dialogs for
   destructive actions.
5. Check in a real browser at 390 and 1440, light and dark, reduced motion on and off;
   0 console errors, no horizontal overflow, CLS < 0.02.

Ready prompts:
- "Add an empty state for <screen> following DESIGN.md section 4 (empty/error layout),
  with one secondary action that leads to <next task>."
- "Add a confirm dialog before <action>: name the object and the consequence, destructive
  variant if it removes something, then a success toast in past tense."
- "Build <page> with the Page header pattern, `content` width, rows in the speech/status
  row pattern, and skeletons at final geometry."

Budgets: entry chunk < 90 KB gzip, each route < 25 KB gzip, LCP < 1.5 s, CLS < 0.02.
