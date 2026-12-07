/**
 * Plain-language summary of a speech's averages for the presenter (the old site's insights card,
 * worked out locally): up to two strengths (4.0 and above) and up to two things to work on (below 4.0).
 */
export type SummaryInput = { key: string; label: string; avg: number }[];
export type Summary = { strengths: string[]; focus: string[]; line: string };

export function feedbackSummary(rows: SummaryInput, count: number): Summary {
  const sorted = [...rows].sort((a, b) => b.avg - a.avg || a.label.localeCompare(b.label));
  const strengths = sorted.filter((r) => r.avg >= 4).slice(0, 2).map((r) => r.label);
  const focus = [...sorted].reverse().filter((r) => r.avg < 4).slice(0, 2).map((r) => r.label);
  const few = count < 3 ? ` Based on ${count === 1 ? "one rating" : `${count} ratings`}, so it may change as more arrive.` : "";
  let line: string;
  if (strengths.length && !focus.length) line = `Classmates rated every part of this speech 4 or higher.`;
  else if (!strengths.length && focus.length) line = `Every part of this speech averaged below 4, so pick one area to practise first.`;
  else if (strengths.length) line = `Classmates noticed your ${list(strengths)} most.`;
  else line = "";
  return { strengths, focus, line: line + few };
}

function list(xs: string[]): string {
  const l = xs.map((x) => x.toLowerCase());
  return l.length === 2 ? `${l[0]} and ${l[1]}` : l[0];
}
