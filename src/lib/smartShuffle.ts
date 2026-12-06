/**
 * Smart shuffle for running orders (BLUEPRINT 7.x): six strategies, a compound shuffle that
 * chains two of them, an even split of a roster across days, and a bounded undo history.
 * Pure and seedable so tests are deterministic.
 */

export type ShuffleStrategy = "fisher-yates" | "reverse-fisher" | "riffle" | "overhand" | "random-partition" | "weighted-random";

export const STRATEGIES: readonly ShuffleStrategy[] = [
  "fisher-yates",
  "reverse-fisher",
  "riffle",
  "overhand",
  "random-partition",
  "weighted-random",
];

export const STRATEGY_LABEL: Record<ShuffleStrategy, string> = {
  "fisher-yates": "Classic random",
  "reverse-fisher": "Reverse random",
  riffle: "Card riffle",
  overhand: "Overhand",
  "random-partition": "Groups, then combined",
  "weighted-random": "Weighted",
};

export type Rng = () => number;

/** Small deterministic generator for tests (LCG). */
export function seeded(seed: number): Rng {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return s / 4294967296;
  };
}

function fisherYates<T>(a: readonly T[], r: Rng): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function reverseFisher<T>(a: readonly T[], r: Rng): T[] {
  const out = [...a];
  for (let i = 0; i < out.length - 1; i++) {
    const j = i + Math.floor(r() * (out.length - i));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function riffle<T>(a: readonly T[], r: Rng, rounds = 3): T[] {
  let out = [...a];
  for (let k = 0; k < rounds; k++) {
    const mid = Math.max(0, Math.min(out.length, Math.floor(out.length / 2) + Math.floor(r() * 3) - 1));
    const left = out.slice(0, mid);
    const right = out.slice(mid);
    out = [];
    let li = 0;
    let ri = 0;
    while (li < left.length || ri < right.length) {
      const fromLeft = li < left.length && (ri >= right.length || r() < 0.5);
      const src = fromLeft ? left : right;
      let i = fromLeft ? li : ri;
      const take = Math.min(1 + Math.floor(r() * 2), src.length - i);
      for (let t = 0; t < take; t++) out.push(src[i++]);
      if (fromLeft) li = i;
      else ri = i;
    }
  }
  return out;
}

function overhand<T>(a: readonly T[], r: Rng, rounds = 5): T[] {
  let out = [...a];
  for (let k = 0; k < rounds; k++) {
    const rest = [...out];
    const next: T[] = [];
    while (rest.length) next.unshift(...rest.splice(0, Math.min(1 + Math.floor(r() * 4), rest.length)));
    out = next;
  }
  return out;
}

function randomPartition<T>(a: readonly T[], r: Rng): T[] {
  if (a.length <= 3) return fisherYates(a, r);
  const n = 2 + Math.floor(r() * 3);
  const parts: T[][] = Array.from({ length: n }, () => []);
  for (const x of a) parts[Math.floor(r() * n)].push(x);
  return fisherYates(parts, r).flatMap((p) => fisherYates(p, r));
}

function weighted<T>(a: readonly T[], r: Rng): T[] {
  const out = a
    .map((item) => ({ item, w: r() * r() }))
    .sort((x, y) => x.w - y.w)
    .map((x) => x.item);
  for (let i = 0; i < Math.floor(a.length / 4); i++) {
    const x = Math.floor(r() * out.length);
    const y = Math.floor(r() * out.length);
    [out[x], out[y]] = [out[y], out[x]];
  }
  return out;
}

export function shuffleWith<T>(a: readonly T[], strategy: ShuffleStrategy, r: Rng = Math.random): T[] {
  switch (strategy) {
    case "fisher-yates":
      return fisherYates(a, r);
    case "reverse-fisher":
      return reverseFisher(a, r);
    case "riffle":
      return riffle(a, r);
    case "overhand":
      return overhand(a, r);
    case "random-partition":
      return randomPartition(a, r);
    case "weighted-random":
      return weighted(a, r);
  }
}

/**
 * Chains two different strategies, and never repeats the previous pair's first strategy,
 * so pressing Shuffle again always feels different.
 */
export function compoundShuffle<T>(
  a: readonly T[],
  r: Rng = Math.random,
  avoid?: ShuffleStrategy,
): { result: T[]; used: ShuffleStrategy[] } {
  const pool = STRATEGIES.filter((s) => s !== avoid);
  const first = pool[Math.floor(r() * pool.length)];
  const rest = STRATEGIES.filter((s) => s !== first);
  const second = rest[Math.floor(r() * rest.length)];
  return { result: shuffleWith(shuffleWith(a, first, r), second, r), used: [first, second] };
}

/** Even split: 10 students over 3 days is [4, 3, 3]. */
export function evenSplit(total: number, days: number): number[] {
  if (days <= 0) return [];
  const base = Math.floor(Math.max(0, total) / days);
  const extra = Math.max(0, total) % days;
  return Array.from({ length: days }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * Cuts an ordered list into days by the given counts. Students beyond the counts are
 * returned in `left` so the page can say who is not placed yet.
 */
export function splitIntoDays<T>(order: readonly T[], counts: readonly number[]): { days: T[][]; left: T[] } {
  const days: T[][] = [];
  let i = 0;
  for (const c of counts) {
    const n = Math.max(0, Math.floor(c));
    days.push(order.slice(i, i + n));
    i += n;
  }
  return { days, left: order.slice(i) };
}

/** Undo and redo over snapshots, capped at `limit` steps back (20 per BLUEPRINT). */
export type History<T> = { past: T[]; present: T; future: T[] };

export const historyStart = <T>(present: T): History<T> => ({ past: [], present, future: [] });

export function historyPush<T>(h: History<T>, next: T, limit = 20): History<T> {
  const past = [...h.past, h.present];
  return { past: past.slice(Math.max(0, past.length - limit)), present: next, future: [] };
}

export function historyUndo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function historyRedo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

/** Moves one item to a new index (crossing day boundaries moves a student to the next day). */
export function moveInList<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}
