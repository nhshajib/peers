import { useState } from "react";
import { formatDate, speechName } from "@/lib/format";
import { useFeedbackActions, type Criterion, type FeedbackItem } from "@/lib/queries/instructor/feedback";
import type { RosterStudent } from "@/lib/queries/instructor/schedule";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/Dialog";
import { Field, FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input, Textarea } from "@/components/ui/Input";
import { toast } from "@/components/ui/Toast";
import { problemText } from "../scheduleFeedbackErrors";
import { NativeSelect } from "../schedule/parts";
import { Status } from "./Status";
import type { ReleasePreset } from "./ReleaseDialog";

type Props = {
  item: FeedbackItem | null;
  onClose: () => void;
  sid: string | undefined;
  criteria: Criterion[];
  roster: RosterStudent[];
  onRelease: (p: ReleasePreset) => void;
};

/** One response in full, with every moderation action for it. */
export function ReviewDialog({ item, onClose, sid, criteria, roster, onRelease }: Props) {
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      {item ? (
        <DialogContent showClose className="sm:max-w-[600px]">
          <Review key={item.id} f={item} sid={sid} criteria={criteria} roster={roster} onRelease={onRelease} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function Review({ f, sid, criteria, roster, onRelease }: { f: FeedbackItem; sid: string | undefined; criteria: Criterion[]; roster: RosterStudent[]; onRelease: (p: ReleasePreset) => void }) {
  const a = useFeedbackActions(sid);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(f.comments ?? "");
  const [flagReason, setFlagReason] = useState("");
  const [flagOpen, setFlagOpen] = useState(false);
  const [moveTo, setMoveTo] = useState("");
  const [err, setErr] = useState<{ where: "comment" | "flag" | "move" | "general"; text: string } | null>(null);
  const fail = (where: "comment" | "flag" | "move" | "general", fallback: string) => (e: unknown) => setErr({ where, text: problemText(e, fallback) });

  const setHidden = (hidden: boolean) => {
    setErr(null);
    a.moderate.mutate(
      { feedback_id: f.id, hidden },
      {
        onSuccess: () =>
          toast({
            message: hidden ? `Hid ${f.reviewer_name}’s response from ${f.presenter_name}.` : `${f.presenter_name} can see the response again.`,
            undo: () => a.moderate.mutate({ feedback_id: f.id, hidden: !hidden }),
          }),
        onError: fail("general", "Nothing changed. Try again."),
      },
    );
  };

  const saveComment = (value: string) => {
    setErr(null);
    a.moderate.mutate(
      { feedback_id: f.id, comments: value },
      {
        onSuccess: () => {
          setEditing(false);
          toast({ message: value === f.comments_original ? "Put back the original comment." : "Saved the edited comment. The original is kept." });
        },
        onError: fail("comment", "The comment was not saved. Try again."),
      },
    );
  };

  const setFlag = (flagged: boolean) => {
    setErr(null);
    a.flag.mutate(
      { feedback_id: f.id, flagged, ...(flagged && flagReason.trim() ? { reason: flagReason.trim() } : {}) },
      {
        onSuccess: () => {
          setFlagOpen(false);
          setFlagReason("");
          toast({
            message: flagged ? "Flagged for follow-up." : "Removed the flag.",
            undo: () => a.flag.mutate({ feedback_id: f.id, flagged: !flagged, ...(f.flag_reason ? { reason: f.flag_reason } : {}) }),
          });
        },
        onError: fail("flag", "The flag did not change. Try again."),
      },
    );
  };

  const target = roster.find((r) => r.id === moveTo);
  const move = () => {
    if (!target) return;
    setErr(null);
    a.reassign.mutate(
      { feedback_id: f.id, new_presenter_id: target.id },
      {
        onSuccess: () => {
          setMoveTo("");
          toast({
            message: `Moved the response to ${target.display_name}.`,
            undo: () => a.reassign.mutate({ feedback_id: f.id, new_presenter_id: f.presenter_id }),
          });
        },
        onError: fail("move", "The response was not moved. Try again."),
      },
    );
  };

  const clearReport = () => {
    setErr(null);
    a.clearReport.mutate(f.id, {
      onSuccess: () => toast({ message: "Cleared the report." }),
      onError: fail("general", "The report is still open. Try again."),
    });
  };

  return (
    <div>
      <DialogTitle className="pr-10">Response to {f.presenter_name}</DialogTitle>
      <DialogDescription>
        From {f.reviewer_name}, {speechName(f.speech_type)} on {formatDate(f.feedback_date)}.
      </DialogDescription>
      <div className="mt-3">
        <Status f={f} />
      </div>

      {f.reported ? (
        <Callout
          tone="destructive"
          icon="flag"
          className="mt-4"
          action={
            <Button variant="link" className="h-auto" loading={a.clearReport.isPending} onClick={clearReport}>
              Clear the report
            </Button>
          }
        >
          {f.presenter_name} reported this response{f.report_reason ? `: “${f.report_reason}”` : "."}
        </Callout>
      ) : null}

      <dl className="mt-5 grid grid-cols-5 border-y border-border">
        {criteria.map((c) => (
          <div key={c.key} className="flex min-w-0 flex-col-reverse py-2.5 pr-2">
            <dt className="truncate text-label text-ink-2" title={c.label}>
              {c.label}
            </dt>
            <dd className="tnum font-display text-h1">{f.ratings[c.key]}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="cmt-h" className="mt-5">
        <div className="flex items-baseline justify-between gap-3">
          <h3 id="cmt-h" className="text-h3">
            Comment
          </h3>
          {!editing ? (
            <Button variant="link" className="h-9" onClick={() => (setText(f.comments ?? ""), setEditing(true))}>
              Edit comment
            </Button>
          ) : null}
        </div>
        {editing ? (
          <form
            className="mt-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveComment(text);
            }}
          >
            <Field label="Edited comment" error={err?.where === "comment" ? err.text : undefined} hint="The presenter sees your version. The original stays on record here.">
              <Textarea value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
            </Field>
            <div className="mt-3 flex gap-2">
              <Button type="submit" variant="primary" loading={a.moderate.isPending} loadingLabel="Saving…">
                Save comment
              </Button>
              <Button variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <p className="mt-1.5 whitespace-pre-wrap break-words text-body">{f.comments ?? <span className="text-muted-foreground">No comment</span>}</p>
        )}
        {f.comments_filtered ? <p className="mt-2 text-small text-ink-2">The word filter masked part of this comment.</p> : null}
        {f.comments_original !== null && f.comments_original !== f.comments ? (
          <div className="mt-3 rounded bg-paper-2 px-3.5 py-3 text-small">
            <p className="font-semibold">Original comment</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-ink-2">{f.comments_original || "No comment"}</p>
            <Button variant="link" className="h-9" loading={a.moderate.isPending} onClick={() => saveComment(f.comments_original ?? "")}>
              Put back the original
            </Button>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="mod-h" className="mt-6 border-t border-border pt-4">
        <h3 id="mod-h" className="text-h3">
          What the presenter sees
        </h3>
        <p className="mt-1 text-small text-ink-2">
          {f.hidden
            ? `Hidden. ${f.presenter_name} does not see this response.`
            : f.feedback_released
              ? `${f.presenter_name} can read this response now.`
              : `Held back. ${f.presenter_name} sees it once you release ${speechName(f.speech_type)} feedback.`}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" loading={a.moderate.isPending && !editing} onClick={() => setHidden(!f.hidden)}>
            <Icon name={f.hidden ? "eye" : "eye-off"} size={18} />
            {f.hidden ? "Show to presenter" : "Hide from presenter"}
          </Button>
          <Button variant="ghost" onClick={() => onRelease({ presenter_id: f.presenter_id, speech_type_id: f.speech_type_id })}>
            {f.feedback_released ? "Hold back" : "Release"} {f.presenter_name.split(" ")[0]}’s {speechName(f.speech_type)} feedback
          </Button>
        </div>
        {err?.where === "general" ? <FieldError>{err.text}</FieldError> : null}
      </section>

      <section aria-labelledby="flag-h" className="mt-6 border-t border-border pt-4">
        <h3 id="flag-h" className="text-h3">
          Flag for follow-up
        </h3>
        <p className="mt-1 text-small text-ink-2">
          {f.flagged ? `Flagged${f.flag_reason ? `: “${f.flag_reason}”` : "."} Only you see flags.` : "A note for yourself. Students never see flags."}
        </p>
        {f.flagged ? (
          <Button variant="secondary" className="mt-3" loading={a.flag.isPending} onClick={() => setFlag(false)}>
            Remove the flag
          </Button>
        ) : flagOpen ? (
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              setFlag(true);
            }}
          >
            <Field label="Reason (optional)" error={err?.where === "flag" ? err.text : undefined}>
              <Input value={flagReason} maxLength={300} onChange={(e) => setFlagReason(e.target.value)} />
            </Field>
            <div className="mt-3 flex gap-2">
              <Button type="submit" variant="secondary" loading={a.flag.isPending}>
                <Icon name="flag" size={18} />
                Flag
              </Button>
              <Button variant="ghost" onClick={() => setFlagOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button variant="secondary" className="mt-3" onClick={() => setFlagOpen(true)}>
            <Icon name="flag" size={18} />
            Flag
          </Button>
        )}
      </section>

      <section aria-labelledby="move-h" className="mt-6 border-t border-border pt-4">
        <h3 id="move-h" className="text-h3">
          Rated the wrong presenter?
        </h3>
        <p className="mt-1 text-small text-ink-2">Move this response to the student it was meant for.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <Field label="Move to" className="sm:flex-1" error={err?.where === "move" ? err.text : undefined}>
            <NativeSelect value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              <option value="">Choose a student</option>
              {roster
                .filter((r) => r.id !== f.presenter_id && r.id !== f.reviewer_id)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.display_name}
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Button variant="secondary" disabled={!target} loading={a.reassign.isPending} onClick={move}>
            Move response
          </Button>
        </div>
      </section>
    </div>
  );
}
