/**
 * When the student last opened each speech type's released feedback, so Home can
 * say "2 new". Kept per student in localStorage; the server has no read flag for
 * released feedback. The feedback page should call `markFeedbackSeen` on view.
 */
type Seen = Record<string, string>;
const key = (sid: string) => `pf-feedback-seen:${sid}`;

export function getFeedbackSeen(sid: string): Seen {
  try {
    return (JSON.parse(localStorage.getItem(key(sid)) ?? "{}") as Seen) ?? {};
  } catch {
    return {};
  }
}

export function markFeedbackSeen(sid: string, speechTypeId: string, at = new Date().toISOString()) {
  try {
    localStorage.setItem(key(sid), JSON.stringify({ ...getFeedbackSeen(sid), [speechTypeId]: at }));
  } catch {
    /* private mode */
  }
}

/** Items released after the last visit (all of them on a first visit). */
export function countNew(items: { released_at: string }[], seenAt: string | undefined): number {
  if (!seenAt) return items.length;
  const t = Date.parse(seenAt);
  return items.filter((i) => Date.parse(i.released_at) > t).length;
}
