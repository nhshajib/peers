/** Make-up places per original speech type, e.g. { "Introductory Speech": 3 }. */
export type MakeupCapacityLimits = Record<string, number>;

export interface MakeupAvailability {
  speechType: string;
  limit: number;
  used: number;
  remaining: number;
  full: boolean;
}

/**
 * Remaining make-up places for each original speech type. A type with no limit
 * set is not offered for make-up. The database trigger is the real guard; this
 * only drives what the student sees.
 */
export function makeupAvailability(
  limits: MakeupCapacityLimits | null | undefined,
  usedCounts: Record<string, number>,
): MakeupAvailability[] {
  if (!limits) return [];
  return Object.entries(limits)
    .filter(([, limit]) => Number.isFinite(limit) && limit > 0)
    .map(([speechType, limit]) => {
      const used = usedCounts[speechType] ?? 0;
      const remaining = Math.max(0, limit - used);
      return { speechType, limit, used, remaining, full: remaining === 0 };
    })
    .sort((a, b) => a.speechType.localeCompare(b.speechType));
}

/** Count existing make-up bookings by the original type they replace. */
export function countMakeupUsage(bookings: Array<{ missed_speech_types?: string[] | null }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const booking of bookings) {
    for (const type of booking.missed_speech_types ?? []) counts[type] = (counts[type] ?? 0) + 1;
  }
  return counts;
}
