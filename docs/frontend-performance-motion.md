# Frontend: performance budget and motion system

Owner's requirement: very fast, butter-smooth transitions and animations, a premium feel.
Premium here means calm and precise: motion that explains what changed, never decoration.
This extends the Motion section of `design/final/DESIGN-SYSTEM.md`.

## Performance budget (checked in CI-style script before launch)

| Metric | Target | How |
|---|---|---|
| First load JS (gzip), student entry | under 90 KB | React + router + query only in the entry; every page lazy |
| Route chunk (gzip) | under 25 KB each | No heavy libraries in student pages |
| LCP, mid phone on 4G | under 1.5 s | Self-hosted, subset fonts preloaded; no render-blocking requests |
| INP | under 100 ms | Optimistic UI on rating and hold; no layout reads during render |
| CLS | under 0.02 | Skeletons at final size; fonts with matched fallback metrics |
| Frames during transitions | 60 fps (120 on ProMotion) | Animate `transform` and `opacity` only |

Techniques:
- **Route prefetch:** each tab and nav link prefetches its route chunk on hover, focus or
  touchstart, and the likely next routes are prefetched when the browser is idle.
- **Data prefetch:** React Query `prefetchQuery` for the next screen's data on the same
  triggers (home prefetches today's presenters and the booking picker).
- **Fonts:** `@fontsource` Source Sans 3 400/500/600 and Source Serif 4 600, Latin subset,
  `font-display: swap`, the 400 and 600 files preloaded, fallback with `size-adjust` so
  text does not jump when the font arrives.
- **No vendor chunking** (blueprint rule 5). Route-level splitting only.
- **Server time and holds** never wait on the network to tick (local tick, server truth).
- **Lists over 50 rows** (roster, feedback list) use `content-visibility: auto`.

## Motion system

Tokens (CSS variables, mirrored in Tailwind):

| Token | Value | Use |
|---|---|---|
| `--dur-1` | 120 ms | Hover, press, color |
| `--dur-2` | 200 ms | Small movement: tab indicator, switch, disclosure, toast in |
| `--dur-3` | 280 ms | Page and sheet transitions |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | Entrances, default |
| `--ease-in` | `cubic-bezier(.4,0,1,1)` | Exits (shorter: 0.7x duration) |
| `--ease-in-out` | `cubic-bezier(.65,0,.35,1)` | Moving between two places |

What moves, and how:
1. **Page changes:** View Transitions API when available (Chrome, Edge, Safari 18+):
   old page fades out in 120 ms, new page fades in and rises 8 px in 200 ms. Fallback:
   the incoming page alone fades and rises. Back navigation reverses direction (falls 8 px).
   The tab bar and app bar stay still (they are outside the transition).
2. **Tab bar:** the 2 px current-tab bar slides to the new tab (`transform`, 200 ms).
3. **Press feedback:** buttons and rows scale to 0.98 on press (120 ms), back on release.
4. **Sheets and dialogs:** phone sheet rises from the bottom (280 ms ease-out), scrim fades;
   desktop dialog fades and scales from 0.98. Exit is 0.7x faster.
5. **Toast:** rises 12 px and fades in (200 ms), leaves by fading (140 ms).
6. **Rating keys:** the ink fill crossfades (120 ms); the submit bar segment fills with a
   `scaleX` transition.
7. **Counts that change** (days counted, live submissions): the number crossfades and the
   tally cell fills with a 200 ms color transition. No counting-up animation.
8. **Hold card:** enters by rising from below the tab bar (280 ms); drain bar is a
   `scaleX` transform updated each second with a linear 1 s transition; stage changes
   crossfade colors in 320 ms.
9. **Skeleton to content:** content fades in over 160 ms in place (same size, no shift).
   No shimmer sweep (it reads as cheap); skeleton blocks are static `paper-2`.
10. **Nothing** bounces, overshoots, parallaxes, or animates on scroll.

Reduced motion: all movement becomes an instant change or a plain 120 ms fade; the hold
countdown and its live region still update.
