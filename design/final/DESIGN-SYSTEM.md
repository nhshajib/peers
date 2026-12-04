# PeerFeedback design system (final)

Base: the Marginalia direction, with the owner's changes. Parts borrowed from
Timekeeper and Soundcheck are listed at the end. The HTML mockups in this folder use
these tokens directly (`hsl(var(--token))`), so what you see in them is what ships.

## Type decision

**Source Sans 3 for all text, Source Serif 4 (600) for headings and large figures.
No monospace face.** Chosen by the owner after comparing Source Sans, Public Sans and
this pairing on the real screens; IBM Plex (sans plus mono) read as a gaming site.

- Source Sans 3 is a calm humanist sans, widely used by universities and publishers.
  It reads well at 12 px table text on phones and has true tabular figures.
- Source Serif 4 was drawn as Source Sans's companion, so the two share proportions
  and sit together without a jump. Serif headings make the product read as an
  academic tool rather than an app. Always upright, weight 600 only.
- Serif is used for: page titles and H1, section heads (H2 style), the days-counted
  stat on home, and the status-row numbers on the instructor desktop. In the app, `h1`
  is serif automatically; section heads and figures add `font-display`. Small card
  labels ("Submit code", "Rated today") stay sans even when they are headings. The hold countdown
  stays in the sans (tabular) so each second reads crisply.
- Codes and PINs use the sans with `tabular-nums lining-nums` and +0.04em tracking
  (`.mono`), never a monospace face.
- Weights: sans 400, 500, 600; serif 600. No 300, no 700, no italics.
- Shipped self-hosted from `@fontsource/source-sans-3` and `@fontsource/source-serif-4`
  (Latin subset) with measured fallbacks (Arial at 91%, Times New Roman Bold at 108.5%)
  so text does not shift when the fonts arrive.

Google Fonts (mockups only):
`https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@400;500;600&family=Source+Serif+4:opsz,wght@8..60,600&display=swap`

## Principles

1. **Ink does the work.** Text, selections, filled tally days and booked slots are ink.
2. **One red pencil.** `primary` (vermilion) marks only the next action (one filled
   button per screen), the current item (today's tally cell, the presenter you are
   rating, the slot you hold) and the deadline that belongs to the screen (code
   close on Rate, booking close on Book, the instructor status row). If it is red, it
   needs you. Keep it to two red things above the fold: on Home that is the Today
   cell and the Rate button; other deadlines there are `ink-2` text.
3. **Rules, not cards.** Structure comes from hairlines and spacing. Panels appear only
   when something floats (sticky bars, toast) or groups a dense status row.
4. **State is said in words.** Every color signal has a text label and, for errors and
   warnings, an icon. Color is never the only signal.
5. **Specific over clever.** Copy names the exact time, count and next step.

## Color tokens

HSL triplets in shadcn format. Light lives on `:root`, dark under
`@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) }` and again under
`:root[data-theme="dark"]`, so `data-theme` forces either theme. (The mockups also accept
`?theme=dark` or `?theme=light` in the URL for review.)

| Token | Light (HSL) | Light hex | Dark (HSL) | Dark hex |
|---|---|---|---|---|
| `background` | `42.9 28% 95.1%` | #F6F4EF | `40 8.1% 7.3%` | #141311 |
| `foreground` | `40 6.1% 9.6%` | #1A1917 | `40 24% 90.2%` | #ECE8E0 |
| `card` | `0 0% 100%` | #FFFFFF | `45 7.7% 10.2%` | #1C1B18 |
| `card-foreground` | `40 6.1% 9.6%` | #1A1917 | `40 24% 90.2%` | #ECE8E0 |
| `popover` | `0 0% 100%` | #FFFFFF | `48 7.9% 12.4%` | #22211D |
| `popover-foreground` | `40 6.1% 9.6%` | #1A1917 | `40 24% 90.2%` | #ECE8E0 |
| `primary` | `12.6 74.5% 40%` | #B23A1A | `11 68% 57%` | #DC6247 |
| `primary-foreground` | `0 0% 100%` | #FFFFFF | `11 70% 7%` | #1E0A05 |
| `primary-fill` | `12.6 74.5% 40%` | #B23A1A | `11 64% 46%` | #C0462A |
| `primary-fill-foreground` | `0 0% 100%` | #FFFFFF | `0 0% 100%` | #FFFFFF |
| `secondary` | `42 20.8% 90.6%` | #ECE9E2 | `40 8.3% 14.1%` | #272521 |
| `secondary-foreground` | `40 6.1% 9.6%` | #1A1917 | `40 24% 90.2%` | #ECE8E0 |
| `muted` | `42 20.8% 90.6%` | #ECE9E2 | `40 8.3% 14.1%` | #272521 |
| `muted-foreground` | `40 4.8% 36.7%` | #625F59 | `41.2 8.2% 62%` | #A6A196 |
| `accent` | `42.9 23.3% 88.2%` | #E8E4DA | `42.9 8.6% 15.9%` | #2C2A25 |
| `accent-foreground` | `40 6.1% 9.6%` | #1A1917 | `40 24% 90.2%` | #ECE8E0 |
| `destructive` | `350.5 74.3% 36.7%` | #A3182E | `352.4 83.7% 75.9%` | #F58E9B |
| `destructive-foreground` | `0 0% 100%` | #FFFFFF | `348.9 65.9% 8%` | #22070C |
| `success` | `150.4 56.2% 26.9%` | #1E6B45 | `148.3 44.6% 61.8%` | #72C99B |
| `success-foreground` | `0 0% 100%` | #FFFFFF | `146.3 50% 6.3%` | #08180F |
| `warning` | `39.8 100% 23.9%` | #7A5100 | `38.8 70.4% 62.9%` | #E3B45E |
| `warning-foreground` | `0 0% 100%` | #FFFFFF | `40 81.8% 6.5%` | #1E1503 |
| `border` | `41.2 18.6% 83.1%` | #DCD7CC | `42.9 7.2% 19%` | #34322D |
| `input` | `40 6.1% 52%` | #8C877D | `38.6 6.2% 44.3%` | #78736A |
| `ring` | `40 6.1% 9.6%` | #1A1917 | `40 24% 90.2%` | #ECE8E0 |
| `paper-2` | `42 20.8% 90.6%` | #ECE9E2 | `48 8.8% 11.2%` | #1F1E1A |
| `rule-strong` | `40 6.1% 52%` | #8C877D | `38.6 6.2% 44.3%` | #78736A |
| `ink-2` | `42.9 5.3% 25.7%` | #45433E | `40 11.8% 75.1%` | #C7C2B8 |
| `primary-soft` | `20 62.8% 91.6%` | #F7E5DC | `10 42% 11%` | #281410 |
| `success-soft` | `135 26.1% 91%` | #E2EEE5 | `145.3 29.2% 12.7%` | #172A1F |
| `warning-soft` | `42.6 65.5% 88.6%` | #F5EACF | `42.9 43.8% 12.5%` | #2E2612 |
| `destructive-soft` | `354.5 61.1% 92.9%` | #F8E2E4 | `348.8 38.1% 16.5%` | #3A1A20 |

### How the shadcn names are used here

| Token | Job in this system |
|---|---|
| `background` | Warm paper page ground |
| `card`, `popover` | Inputs, rating keys, tab bar, sticky bars, the status row, tables, menus |
| `primary` | The red pencil as text and marks: current item marks, deadline text, your seat in a capacity bar. One crimson everywhere: in the dark theme a lifted crimson (#DC6247, 4.67:1 or more on every dark surface), never salmon or orange |
| `primary-fill` | Filled crimson buttons (one per screen) with white text: the same as `primary` in light, one step deeper in dark (#C0462A, white 5.06:1), also on the ink bands |
| `secondary` | Quiet filled surface (segmented control track). Secondary buttons are outlined, see Buttons |
| `muted` / `muted-foreground` | Disabled fills; meta text, placeholders, timestamps |
| `accent` | Hover and highlight surface. Kept with shadcn's meaning (ghost and menu hover), so it is **not** the red. Do not put the vermilion in `accent`, or every dropdown hover turns red |
| `destructive` | Errors and destructive actions. A cooler crimson than `primary`, always with an icon and a sentence |
| `success`, `warning` | Done, counted, released; held comments, "under 30 seconds" on a hold |
| `border` | Decorative hairlines only (1.3:1 on paper, by design). Never the only edge of a control |
| `input` | Control borders, empty tally and slot cells (3:1 or more) |
| `ring` | Focus outline (ink) |
| Extras: `paper-2` | Sidebar, segmented track, table row hover |
| `rule-strong` | Table header rule (same value as `input`) |
| `ink-2` | Secondary text (one step quieter than `foreground`, louder than `muted-foreground`) |
| `primary-soft`, `success-soft`, `warning-soft`, `destructive-soft` | Backgrounds of callouts and badges; their text uses the strong token |

Tailwind (`tailwind.config.ts`, `theme.extend.colors`): map each name as
`name: "hsl(var(--name) / <alpha-value>)"`, with `DEFAULT`/`foreground` pairs for
`primary`, `secondary`, `muted`, `accent`, `destructive`, `success`, `warning`, `card`,
`popover`, and plain keys for `paper-2`, `rule-strong`, `ink-2` and the `*-soft` tokens.

## Contrast (measured)

Measured with the WCAG 2.x relative-luminance formula on the **rounded HSL triplets
above** (the values that ship), not on the source hex. Script:
`final-work/contrast.mjs` in the scratchpad. In addition, every visible text node on
all 8 screens (10 states, both themes, 1,030 nodes) was checked in Chromium against its
real rendered background: all pass AA, every computed `font-style` is `normal`, and
none is under 12 px.

| Text or UI color | On | Light | Dark | Needs |
|---|---|---|---|---|
| `foreground` | `background` | 15.99:1 | 15.18:1 | 4.5 pass |
| `foreground` | `card` | 17.57:1 | 14.09:1 | 4.5 pass |
| `foreground` | `paper-2` | 14.50:1 | 13.64:1 | 4.5 pass |
| `ink-2` | `background` | 8.99:1 | 10.46:1 | 4.5 pass |
| `ink-2` | `card` | 9.88:1 | 9.71:1 | 4.5 pass |
| `ink-2` | `paper-2` | 8.15:1 | 9.40:1 | 4.5 pass |
| `foreground` | `destructive-soft` | 14.20:1 | 12.74:1 | 4.5 pass |
| `foreground` | `warning-soft` | 14.68:1 | 12.28:1 | 4.5 pass |
| `background` | `foreground` | 15.99:1 | 15.18:1 | 4.5 pass |
| `muted-foreground` | `background` | 5.78:1 | 7.21:1 | 4.5 pass |
| `muted-foreground` | `card` | 6.35:1 | 6.70:1 | 4.5 pass |
| `muted-foreground` | `muted` | 5.24:1 | 5.95:1 | 4.5 pass |
| `card-foreground` | `card` | 17.57:1 | 14.09:1 | 4.5 pass |
| `popover-foreground` | `popover` | 17.57:1 | 13.17:1 | 4.5 pass |
| `primary-foreground` | `primary` | 5.98:1 | 5.34:1 | 4.5 pass |
| `primary-fill-foreground` | `primary-fill` | 5.98:1 | 5.06:1 | 4.5 pass |
| `primary` | `background` | 5.44:1 | 5.20:1 | 4.5 pass |
| `primary` | `card` | 5.98:1 | 4.82:1 | 4.5 pass |
| `primary` | `paper-2` | 4.97:1 | 4.67:1 | 4.5 pass |
| `primary` | `primary-soft` | 4.90:1 | 4.91:1 | 4.5 pass |
| `secondary-foreground` | `secondary` | 14.50:1 | 12.53:1 | 4.5 pass |
| `accent-foreground` | `accent` | 13.83:1 | 11.73:1 | 4.5 pass |
| `destructive-foreground` | `destructive` | 7.69:1 | 8.37:1 | 4.5 pass |
| `destructive` | `background` | 7.00:1 | 8.15:1 | 4.5 pass |
| `destructive` | `card` | 7.69:1 | 7.57:1 | 4.5 pass |
| `destructive` | `destructive-soft` | 6.21:1 | 6.84:1 | 4.5 pass |
| `success-foreground` | `success` | 6.46:1 | 9.18:1 | 4.5 pass |
| `success` | `background` | 5.88:1 | 9.32:1 | 4.5 pass |
| `success` | `card` | 6.46:1 | 8.65:1 | 4.5 pass |
| `success` | `success-soft` | 5.41:1 | 7.62:1 | 4.5 pass |
| `warning-foreground` | `warning` | 7.00:1 | 9.40:1 | 4.5 pass |
| `warning` | `background` | 6.37:1 | 9.67:1 | 4.5 pass |
| `warning` | `card` | 7.00:1 | 8.98:1 | 4.5 pass |
| `warning` | `warning-soft` | 5.85:1 | 7.82:1 | 4.5 pass |
| `foreground` | `primary-soft` | 14.40:1 | 12.39:1 | 4.5 pass |
| `input` | `card` | 3.57:1 | 3.65:1 | 3.0 pass |
| `input` | `background` | 3.25:1 | 3.94:1 | 3.0 pass |
| `ring` | `background` | 15.99:1 | 15.18:1 | 3.0 pass |
| `ring` | `card` | 17.57:1 | 14.09:1 | 3.0 pass |
| `primary-fill` | `background` | 5.44:1 | 3.67:1 | 3.0 pass |

`border` (hairline) is 1.31:1 light by design and never carries meaning on its own.

## Typography

| Style | Size / line height | Weight | Use |
|---|---|---|---|
| Timer | 64 / 64, -0.03em, tabular | 600 | Hold countdown only |
| Stat | 56 / 56, -0.03em, tabular, serif | 600 | Days counted on home |
| Desktop stat | 44 / 48, -0.02em, tabular, serif | 600 | Status row numbers; the submit code stays sans, +0.08em |
| Page title (desktop) | 28 / 36, -0.015em, serif | 600 | One per page |
| H1 (phone) | 24 / 32, -0.01em, serif | 600 | One per screen |
| Presenter name | 22 / 28, -0.01em | 600 | Rate screen only |
| H2 | 18 / 24, serif | 600 | Section heads |
| H3 | 16 / 22 | 600 | Row titles, criteria, names in lists |
| Body | 16 / 24 | 400 | Body text; 16 px minimum in inputs (no iOS zoom) |
| Small | 14 / 20 | 400 or 500 | Meta, helper text, table cells, status labels |
| Label | 13 / 18 | 500, `ink-2` | Table headers, field meta, "Step 1 of 3". Sentence case |
| Caption | 12 / 16 | 500 or 600 | Tab labels, badges. Nothing smaller than 12 px |

Rules: sentence case everywhere; no uppercase or letter-spaced labels; no slanted styles
(`font-style` is always `normal`, and `font-synthesis: none` stops the browser from
faking one); emphasis is weight 600 in the same color, never a colored or slanted word
in a headline. Line length stays
under 75 characters.

## Space, radius, borders, elevation

- **Spacing (4 pt):** 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. Phone gutter 20. Phone
  sections 28 to 36 apart. Desktop page padding 28 / 40, columns 40 apart.
- **Radius:** `--radius-sm` 4 px (badges, tally cells, segment thumbs), `--radius` 6 px
  (buttons, inputs, rating keys, callouts), `--radius-lg` 8 px (status row, table
  frame, toast). The switch and avatar are the only round shapes. No pills.
- **Borders:** 1 px `border` hairlines between rows; 1 px `input` on controls; 1 px
  `rule-strong` under table headers; a 1 px `foreground` rule opens a major block on
  the feedback screen. A 2 px vermilion bar marks the current item (presenter tab,
  held date).
- **Elevation:** flat by default. Two shadows only, both neutral (ink at low alpha,
  never colored): `--elev-sticky` for the sticky submit bar and hold card above the
  tab bar, `--elev-overlay` for toast, menus and dialogs.
- **Touch:** primary phone actions 48 px, rating keys 48 px, tabs 56 px, list rows 56
  to 68 px; desktop controls 36 px minimum.

## Focus

`:focus-visible` draws a 2 px `ring` (ink) outline with a 2 px offset on every
interactive element; inputs use a 1 px offset. Rating keys and segmented options put
the ring on the visible key. The PIN input is transparent over its four cells, so focus
is drawn on the active cell (2 px ring border plus a 3 px ring halo at 12 % and a
blinking caret).

## Motion

One curve, three durations, transform and opacity only.

| Token | Value | Use |
|---|---|---|
| `--dur-1` | 120 ms | Hover, press, color changes |
| `--dur-2` | 200 ms | Seat lift, notes appearing, dialogs on desktop |
| `--dur-3` | 280 ms | Step slides, sheet rise, ticket in, stub tear, stagger items |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | Everything that moves. No bounce, no overshoot, no springs |
| `--ease-in` | `cubic-bezier(.4,0,1,1)` | Exits only (0.7x the entrance) |

Rules:

- Motion answers something: a person's action (hold, confirm, step), a live change by
  someone else, or one orchestrated moment per page (the home hero moment, the
  dashboard ring). No decorative loops; the only loop is the live-connection dot.
- Never `transition: all`; never animate width, height, top or left.
- Booking (the reference set):
  - A seat changed by a classmate flips over on its top edge: `rotateX(-80deg)` to 0,
    240 ms, ease-out (WAAPI, after it renders in its new state), plus one line in the
    polite status area ("Slot 1 taken just now"). The student's own hold, booking,
    move and cancel never flip a seat and never produce that line.
  - The tapped (held) seat lifts: `translateY(-2px)` and a drop shadow that follows the
    notched shape, 200 ms.
  - Confirm: the "Your hold" stub tears off the seat (translate and a 5 degree turn,
    fading, 280 ms) as the ticket rises in (16 px and opacity, 280 ms).
  - The checkout sheet rises from below (280 ms); the drain bar moves linearly, 1 s per tick.
- Pages: stagger-in on load (12 px rise and fade, 50 ms apart); route changes use View
  Transitions (fade out 120 ms, rise in 200 ms). Home (`/`, one screen): the hero
  moment plays once in about 3.4 s (under 5 s, so no pause control): the rating card
  fills one criterion per 240 ms, then the slot ticket feeds out from under the ink band
  in three 280 ms steps. Sign-in steps slide in from the side they come from (280 ms).
- `prefers-reduced-motion: reduce`: movement becomes a crossfade (seat flips, the tear)
  or nothing; the home hero moment shows its finished frame and never plays by itself; the
  ring and counts show their final values. The countdown digits and labels still update.
- Rating success is shown in under 100 ms (optimistic), per blueprint 7.2.

## Components

### Buttons

| Variant | Look | When |
|---|---|---|
| Primary | `primary` fill, `primary-foreground` text | The single next action on a screen: Continue, Sign in, Rate today's presenters, Submit rating, Confirm booking, Release to 2 presenters |
| Secondary | `card` fill, 1 px `input` border, ink text | Everything else that is a button: Hold, Join waitlist, Request a PIN reset, Import from CSV |
| Ghost | No fill; `accent` on hover | Low-weight tools in dense rows: New code, row menus |
| Destructive | `destructive` fill | Delete student, Remove booking. Always behind a dialog or with an undo toast |
| Link | Underlined text, 44 px hit area | Release hold, Change, Review |

Sizes: `lg` 48 px (every phone primary), `md` 44 px (every other phone button,
including inline row actions such as Hold, Join waitlist, Book a slot and Report),
`sm` 36 px (**desktop only**: toolbars, table rows, Reset PIN). Never use `sm` on a
phone screen. Label is a verb plus object, 15 to 16 px, weight
600. Disabled uses `muted` fill and `muted-foreground` text. While a request runs, the
button keeps its width, shows "Submitting…" and is disabled until it settles.
Loading and progress copy always ends with the ellipsis character "…", never three dots.

### Inputs

44 px high, 1 px `input` border, `card` fill, 6 px radius, 16 px text. A visible label
above (14/20, 600) and a hint below (14/20, `muted-foreground`). Invalid: border turns
`destructive`, `aria-invalid="true"`, and an error line follows with an alert icon and a
sentence that says what to do (`role="alert"` for blocking errors).

**PIN:** one real input (`type="password"`, `inputmode="numeric"`, `pattern="[0-9]*"`,
`maxlength="4"`, `autocomplete="current-password"`; use `autocomplete="one-time-code"`
on the claim step) laid over four visual cells marked `aria-hidden`. A Show toggle
(`aria-pressed`) switches it to `type="text"`. A wrong PIN clears the input, keeps the
error until the next keystroke, and states the tries left inline ("4 tries left before
your account locks for 24 hours").

### Rating keys

Each criterion is a `fieldset` with a `legend` and five real radio inputs (labelled
"4, Strong"). Selected key is ink-filled. The value and its word show beside the
criterion name ("4 Strong"). An unrated criterion shows "Needs a rating" in `warning`
with an alert icon beside the name: text, not an outline, so it is never mistaken for
focus. The sticky submit bar shows five 4 px segments (one per criterion), "4 of 5
rated. Dynamism still needs a rating." (or "X and Y still need a rating.") and the
Submit button (`lg`, 48 px); submitting with gaps moves focus to the
first unrated criterion.

Words: 1 Needs work, 2 Developing, 3 Solid, 4 Strong, 5 Excellent.

### Table

14/20 cells, 12 px padding, hairline row rules, `rule-strong` under the header,
header text 13 px `ink-2` in sentence case. Numbers right-aligned and tabular. A
checkbox column (44 px) for bulk actions; a bulk bar appears above the header when any
row is selected ("2 selected", Set inactive, Export). Row actions are a 36 px ghost
icon button named for the row ("More actions for Ethan Cole"). Inactive rows use
`muted-foreground` text. Pagination below: "Showing 1 to 10 of 25 students", previous,
page numbers (current outlined in ink), next; the page lives in the URL (`?page=2`).
Every table sits in the same frame: `card` fill, 1 px `border`, 8 px radius, with its
footer (pagination, or the release bar) inside the frame above a hairline. Below 1024
px the table scrolls inside its frame, never the page.

### Tab bar, tabs, segmented control

- **Student tab bar:** four tabs (Home, Rate, Book, Feedback), 56 px, icon
  plus 12 px label. Current tab: ink label, weight 600, 2 px ink bar on top. Unread
  count: 18 px ink circle with a 12 px number and a hidden ", 1 unread" for screen
  readers. Sticky bars sit directly above the tab bar. Sidebar counts carry their noun
  ("3 unread", "2 held"), never a bare number.
- **Filter tabs (desktop):** 36 px text buttons; current one gets a `card` fill and a
  hairline ring; counts in `muted-foreground`.
- **Segmented control (phone):** radio group in a `paper-2` track, 44 px options;
  checked option on `card` with a hairline ring (dark theme: `accent` fill with a 1 px
  `input` ring, so it reads lighter than the track). Used for "Filter by speech".
- **Presenter queue:** order number above first name; the presenter being rated gets a
  2 px vermilion underline (current item); rated ones get a check and "rated" for
  screen readers.

### Status labels and badges

Default to a **status label**: 14 px, weight 500, icon plus words in the semantic color
("Released Dec 1", "Code accepted for Informative Speech", "Closes at 11:00 AM").
A request that needs action is a status label too: "Reset requested today" in
`warning` with a key icon, next to its Reset PIN button.
Use a **badge** (22 px, 4 px radius, `badge-neutral`) only for the "new" marker, at most
one per row: "2 new" beside a speech on Home, "New" at the top of a new comment on
Feedback.
No pill badges, no dots.

### Callout

Icon plus one or two sentences on a soft background, 6 px radius, with at most one
inline action: "2 comments on Daniel Reyes are held by the filter and stay hidden until
you review them. Review".

### Toast with undo

Bottom right on desktop (bottom, full width minus gutters, above the tab bar on phone).
Ink fill, background-colored text, `--elev-overlay`, `role="status"`. Past tense of the
action that ran plus the count, and one Undo button: "Released Monday's feedback to 4
presenters. Undo". Stays 8 s, pauses while hovered or focused, never auto-dismisses
while focus is inside it. Releases, deactivations and booking moves get an undo toast;
irreversible deletes get a dialog instead.

### Dialog

Centered, 480 px max on desktop; bottom sheet on phone. `popover` surface, 8 px radius,
`--elev-overlay`, scrim of `foreground` at 40 %. Title states the action ("Delete Mateo
Diaz from Section 004?"), one sentence on the consequence ("Their ratings and bookings
are deleted too. This cannot be undone."), then Cancel (secondary) and the action
(destructive or primary, named with the same verb as the title). Focus moves to the
title on open, is trapped, Escape closes, and focus returns to the trigger.

### Hold card (booking)

Sticky above the tab bar, in the thumb zone. Top row: stage label with icon, and Release
hold (link) on the right. Then the countdown (40 px tabular, always `foreground`) with
date and slot under it, next to Confirm booking (primary, 48 px); then the 4 px drain
bar. "No one else can take this slot until the timer ends." is said to screen readers
only. The digits never change color; the stage color goes only on the stage
label, its icon and the drain bar. Stages, each with color **and** words:

| Time left | Label, icon and bar color | Label and icon |
|---|---|---|
| Over 0:30 | `foreground` | Held for you, clock |
| 0:30 to 0:01 | `warning` (amber) | Under 30 seconds left, warning triangle |
| 0:00 | `destructive` | Hold ended; button becomes "Hold again" |

The sheet is compact (about 150 px on a phone: stage label and Release hold, the
countdown next to Confirm booking, the drain bar), so the held seat stays in view above
it; the page scrolls the held seat into view when the hold starts.

The visible timer is `role="timer"` with `aria-live="off"`. A separate visually hidden
`aria-live="polite"` region speaks once a minute ("3 minutes left on your hold for Wed,
Dec 9.") and at each stage change, never every second. Server time decides expiry
(blueprint rule 2).

### Empty, loading and error states

- **Empty:** say why it is empty and what to do, in the screen's voice. "Nothing
  released yet. You have not booked this speech. Booking closes Fri, Dec 4 at 11:59 PM."
  plus Book a slot. Search: "No students match "zz". Check the spelling or clear the
  search."
- **Loading:** keep the layout; rows render as `paper-2` blocks at the final row height
  with `aria-busy="true"` on the region and a hidden "Loading students" status. No
  spinners on full pages; a button that is working says "Submitting…".
- **Error:** icon plus a sentence naming what failed and a way out. "Couldn't load
  today's presenters. Check your connection and try again. [Try again]". Booking keeps
  the last good data visible with the retry (blueprint section 8). A 401 sends the
  student back to the PIN step with "Your session ended at midnight. Enter your PIN to
  continue."

### Switch

36 x 20, the only pill shape; inside a 44 x 36 hit area. On: ink track. Named for the
row ("Active: Ethan Cole"); the change is announced ("Hannah Fischer is inactive. They
can no longer sign in.") and can be undone from a toast.

## Page chrome

- `<meta name="color-scheme" content="light dark">`, plus two
  `<meta name="theme-color">` tags with `media="(prefers-color-scheme: light|dark)"`
  set to `background` (#F6F4EF and #141311). `color-scheme` is also set on `:root` per
  theme.
- A skip link ("Skip to main content") is the first focusable element, hidden until
  focused, and targets `<main id="main" tabindex="-1">`.
- `touch-action: manipulation` and `-webkit-tap-highlight-color: transparent` on links,
  buttons, inputs, labels and summaries; the `:focus-visible` and `:active` states
  carry the feedback instead.
- `text-wrap: balance` on `h1` and `h2`, and on short meta lines that wrap (speech rows
  on Home, the collapsed speech on Feedback).

### Home tally

Counted days: ink fill, background-colored date (dark theme: `accent` fill,
`foreground` text, 1 px `input` border, so they do not outshine the page). Today: 2 px
solid `primary` border with "Today" in `primary`. Future days: hairline border with
the day number in `muted-foreground`.

## Copy rules

- Sentence case for everything, including buttons, headings and table headers.
- No em dashes. Use a period or a comma. No middle-dot separators between items;
  write a sentence or use a comma.
- Specific times and counts: "before the code closes at 11:00 AM", "Booking closes Fri,
  Dec 4 at 11:59 PM", "4 tries left", "Release to 2 presenters". Dates as "Wed, Dec 9";
  times as "9:05 AM" (course time zone, America/New_York).
- Buttons are verb plus object and keep the same verb through the flow: Release, then
  "Released … Undo".
- No greetings, no exclamation marks, no filler ("Let's get started", "Oops"). Errors do
  not apologize; they say what happened and what to do.
- Name things the way students do: "code", "slot", "PIN", "days counted".
- Numbers as digits, with tabular figures. Counts are written "17 of 24 rated", "4 of 6
  booked", never with a slash.
- Use the ellipsis character "…" for loading and truncation, never three periods.
- The app bar subtitle is "COMM 1100" before sign-in and "Section 004" (the student's
  section) after it.
- Steps in a sequence are named directly above the H1 ("Step 1 of 3", 13/18, `ink-2`).

## Screens

| File | Width | Shows |
|---|---|---|
| `landing.html` | 390 | `/`: "Step 1 of 3" above the H1 "Choose your section", one line on what the site is for, section picker (number, days, time, room), Continue, small instructor sign-in link |
| `signin.html` | 390 | "Step 3 of 3" above the H1: section and name done with Change links, one PIN input over 4 cells, wrong-PIN state with icon and "4 tries left", Show toggle, session note, PIN reset request |
| `home.html` | 390 | "6 of 10 days counted", ten tally cells (counted show their date, today says "Today"), deadline note, Rate today's presenters, your speeches (booking state per type), recent activity, four-tab bar |
| `rate.html` | 390 | Code accepted and code deadline, presenter queue, five criteria with word labels and a "Needs a rating" marker, comment, sticky bar with 5-segment progress |
| `book.html` | 390 | Speech type, booking deadline, per-date availability (open, full with waitlist, held), hold card with timer stages. Try `?t=95` (under 2:00) and `?t=24` (under 0:30) |
| `feedback.html` | 390 | Released feedback filtered by speech type: criteria averages with words, comments with Report, an older speech collapsed, an empty state for an unreleased type |
| `instructor.html` | 1440 | H1 "Class day". Sidebar with section switcher (meeting time, room, roster size), status row (submit code, "17 of 24 rated" with per-presenter counts, "21 of 24 booked"), framed checkbox release table with held-comments callout, booking by day with capacity, undo toast |
| `roster.html` | 1440 | Students table: filters with counts, search, Add student, Import from CSV, "Reset requested today" status label with Reset PIN, active switches, inactive row, bulk bar, pagination |

## What changed from Marginalia

- Slanted emphasis removed. Type later changed to Source Sans 3 with Source Serif 4 headings (owner decision).
- Mono uppercase eyebrows removed; labels are 13 px sentence case.
- "Good morning, Maya." greeting removed; home opens with the progress itself.
- The decorative submissions sparkline on the instructor screen removed; replaced by
  per-presenter counts that answer "who still needs ratings".
- Vermilion moved from the wordmark and chips to next action, current item and
  deadlines only. Errors moved to their own `destructive` token.
- Instant release toggles replaced by checkboxes and a counted Release button.
- Chips with dots replaced by icon status labels; the badge is kept only for "new".

## Borrowed

- Timekeeper: hold card in the thumb zone with 64 px countdown, Confirm under it and
  Release hold link; staged states at 2:00 and 0:30 with color and words; tally cells
  with dates and "Today"; instructor status row (code, rated N/24, booking N/24);
  rating submit bar with 5 segments and "Needs a rating"; specific deadline copy and
  inline "4 tries left".
- Soundcheck: section switcher with meeting time, room and roster size; per-presenter
  rating counts under the live total; checkbox release with a count and the held
  comments callout; word labels on ratings; hold copy ("No one else can take this slot
  until the timer ends", "Holding another date releases this one"); booking strip with
  per-day capacity.

## Left out on purpose

Speaking-now timer, Mark absent, Remind unbooked students, other-sections-today
shortcuts (not approved), and anything not in the blueprint.
