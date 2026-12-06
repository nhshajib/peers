import type { FeedbackItem } from "@/lib/queries/instructor/feedback";
import { StatusLabel } from "@/components/ui/StatusLabel";

/** Reported, flagged, then what the presenter sees: hidden, released or held back. */
export function Status({ f }: { f: FeedbackItem }) {
  return (
    <span className="flex flex-col gap-1">
      {f.reported ? (
        <StatusLabel tone="destructive" icon="flag">
          Reported
        </StatusLabel>
      ) : null}
      {f.flagged ? (
        <StatusLabel tone="warning" icon="flag">
          Flagged
        </StatusLabel>
      ) : null}
      {f.hidden ? (
        <StatusLabel tone="muted" icon="eye-off">
          Hidden
        </StatusLabel>
      ) : f.feedback_released ? (
        <StatusLabel tone="success">Released</StatusLabel>
      ) : (
        <StatusLabel tone="warning" icon="clock">
          Held back
        </StatusLabel>
      )}
    </span>
  );
}

