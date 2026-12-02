import { courseDateOnly } from "./dateOnly";

/** One point per distinct course day with at least one feedback, capped at 10. */
export const REQUIRED_DAYS = 10;
export const OFFERED_DAYS = 11;

export function countDaysSubmitted(submittedAt: Array<string | Date>): number {
  const days = new Set<string>();
  for (const value of submittedAt) {
    const instant = typeof value === "string" ? new Date(value) : value;
    if (!Number.isNaN(instant.getTime())) days.add(courseDateOnly(instant));
  }
  return days.size;
}

export function participationScore(daysSubmitted: number): number {
  return Math.max(0, Math.min(REQUIRED_DAYS, Math.floor(daysSubmitted)));
}

export function gradeFromSubmissions(submittedAt: Array<string | Date>) {
  const daysSubmitted = countDaysSubmitted(submittedAt);
  const score = participationScore(daysSubmitted);
  return {
    daysSubmitted,
    score,
    outOf: REQUIRED_DAYS,
    daysRemaining: Math.max(0, REQUIRED_DAYS - daysSubmitted),
    complete: score >= REQUIRED_DAYS,
  };
}
