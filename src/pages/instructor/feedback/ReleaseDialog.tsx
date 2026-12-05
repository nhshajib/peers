import { useState, type FormEvent } from "react";
import { plural, speechName } from "@/lib/format";
import type { SpeechType } from "@/lib/api/instructor";
import { useFeedbackActions } from "@/lib/queries/instructor/feedback";
import type { RosterStudent } from "@/lib/queries/instructor/schedule";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Field, FieldError } from "@/components/ui/Field";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { toast } from "@/components/ui/Toast";
import { problemText } from "../scheduleFeedbackErrors";
import { NativeSelect } from "../schedule/parts";

export type ReleasePreset = { presenter_id?: string; speech_type_id?: string };

type Props = {
  open: boolean;
  onClose: () => void;
  sid: string | undefined;
  sectionName: string;
  preset: ReleasePreset;
  roster: RosterStudent[];
  speechTypes: SpeechType[];
};

/**
 * Feedback is released the moment it is written. This holds it back (or releases it again)
 * for one presenter or the whole section, optionally for one speech only.
 */
export function ReleaseDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      {props.open ? (
        <DialogContent className="sm:max-w-[520px]">
          <ReleaseForm {...props} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function ReleaseForm({ onClose, sid, sectionName, preset, roster, speechTypes }: Props) {
  const a = useFeedbackActions(sid);
  const [mode, setMode] = useState<"hold" | "release">("hold");
  const [presenter, setPresenter] = useState(preset.presenter_id ?? "");
  const [speech, setSpeech] = useState(preset.speech_type_id ?? "");
  const [err, setErr] = useState<string | null>(null);

  const who = roster.find((r) => r.id === presenter)?.display_name;
  const type = speechTypes.find((t) => t.id === speech);
  const what = `${type ? `${speechName(type.name)} ` : ""}feedback`;
  const target = who ?? `everyone in ${sectionName}`;
  const summary =
    mode === "hold"
      ? `${who ?? "Presenters"} stop${who ? "s" : ""} seeing their ${what} until you release it again. New responses still arrive released.`
      : `${who ?? "Every presenter"} can read their ${what} again, except responses you hid.`;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    a.release.mutate(
      { presenter_id: presenter || undefined, speech_type_id: speech || undefined, release: mode === "release" },
      {
        onSuccess: (r) => {
          toast({
            message:
              r.updated === 0
                ? `Nothing changed. All ${what} for ${target} was already ${mode === "hold" ? "held back" : "released"}.`
                : `${mode === "hold" ? "Held back" : "Released"} ${plural(r.updated, "response")} for ${target}.`,
          });
          onClose();
        },
        onError: (e2) => setErr(problemText(e2, "Nothing changed. Try again.")),
      },
    );
  };

  return (
    <form onSubmit={submit}>
      <DialogTitle>Release or hold back feedback</DialogTitle>
      <DialogDescription>Presenters see each response as soon as it is sent. Hold some back while you review them.</DialogDescription>
      <div className="mt-5 grid gap-4">
        <SegmentedControl
          legend="Change"
          value={mode}
          onChange={setMode}
          options={[
            { value: "hold", label: "Hold back" },
            { value: "release", label: "Release" },
          ]}
        />
        <Field label="Presenter">
          <NativeSelect value={presenter} onChange={(e) => setPresenter(e.target.value)}>
            <option value="">Everyone in {sectionName}</option>
            {roster.map((r) => (
              <option key={r.id} value={r.id}>
                {r.display_name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Speech">
          <NativeSelect value={speech} onChange={(e) => setSpeech(e.target.value)}>
            <option value="">All speeches</option>
            {speechTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {speechName(t.name)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <p className="text-small text-ink-2">{summary}</p>
        {err ? <FieldError>{err}</FieldError> : null}
      </div>
      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={a.release.isPending} loadingLabel={mode === "hold" ? "Holding back…" : "Releasing…"}>
          {mode === "hold" ? "Hold back" : "Release"} {who ? `${who.split(" ")[0]}’s` : "all"} {what}
        </Button>
      </DialogFooter>
    </form>
  );
}
