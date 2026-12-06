import { useState, type FormEvent } from "react";
import { plural, speechName } from "@/lib/format";
import type { SpeechType } from "@/lib/api/instructor";
import { fallbackInsights, useFeedbackActions, useProfile, type Aggregates, type InsightsResult } from "@/lib/queries/instructor/feedback";
import type { RosterStudent } from "@/lib/queries/instructor/schedule";
import { TLink } from "@/components/nav/TLink";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/Dialog";
import { Field, FieldError } from "@/components/ui/Field";
import { problemText } from "../scheduleFeedbackErrors";
import { NativeSelect } from "../schedule/parts";
import type { ReleasePreset } from "./ReleaseDialog";

type Props = {
  open: boolean;
  onClose: () => void;
  sid: string | undefined;
  roster: RosterStudent[];
  speechTypes: SpeechType[];
  preset: ReleasePreset;
};

const profileLink = (
  <TLink to="/instructor/profile" className="font-medium underline underline-offset-[3px]">
    Add a key in Profile
  </TLink>
);

/**
 * Coaching insights for one presenter, one speech or the whole section. Written by the
 * instructor's own AI provider (keys and models live in Profile); without one, the
 * averages and recent comments still give a plain summary.
 */
export function InsightsDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      {props.open ? (
        <DialogContent showClose className="sm:max-w-[640px]">
          <Insights {...props} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function Insights({ sid, roster, speechTypes, preset }: Props) {
  const a = useFeedbackActions(sid);
  const profile = useProfile();
  const [presenter, setPresenter] = useState(preset.presenter_id ?? "");
  const [speech, setSpeech] = useState(preset.speech_type_id ?? "");
  const noKeys = profile.data ? profile.data.ai_keys.length === 0 : false;
  const res = a.insights.data;
  const who = roster.find((r) => r.id === presenter)?.display_name;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    a.insights.mutate({ presenter_id: presenter || undefined, speech_type_id: speech || undefined });
  };

  return (
    <div>
      <DialogTitle className="pr-10">Coaching insights</DialogTitle>
      <DialogDescription>A short summary of what raters said, with strengths, what to work on and a five-minute exercise.</DialogDescription>

      {noKeys ? (
        <Callout className="mt-4" action={profileLink}>
          No AI key is saved, so you get the averages and recent comments only. For written coaching, add a Gemini, OpenRouter or Groq key.
        </Callout>
      ) : null}

      <form onSubmit={submit} className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Presenter" className="sm:flex-1">
          <NativeSelect value={presenter} onChange={(e) => setPresenter(e.target.value)}>
            <option value="">Whole section</option>
            {roster.map((r) => (
              <option key={r.id} value={r.id}>
                {r.display_name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Speech" className="sm:flex-1">
          <NativeSelect value={speech} onChange={(e) => setSpeech(e.target.value)}>
            <option value="">All speeches</option>
            {speechTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {speechName(t.name)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit" variant="primary" loading={a.insights.isPending} loadingLabel="Writing…">
          {res ? "Write again" : "Write insights"}
        </Button>
      </form>

      <div aria-live="polite" className="mt-6">
        {a.insights.isPending ? (
          <p className="text-small text-ink-2">Asking your AI provider. This can take up to half a minute.</p>
        ) : a.insights.isError ? (
          <FieldError>{problemText(a.insights.error, "No insights this time. Try again.")}</FieldError>
        ) : res ? (
          <Result res={res} who={who} />
        ) : null}
      </div>
    </div>
  );
}

function Result({ res, who }: { res: InsightsResult; who?: string }) {
  if (!res.fallback) {
    const i = res.insights;
    return (
      <article aria-labelledby="ins-h" className="border-t border-border pt-4">
        <h3 id="ins-h" className="text-h3">
          {who ? `For ${who}` : "For the section"}
        </h3>
        <p className="mt-2 text-body">{i.summary}</p>
        <List title="Strengths" items={i.strengths} />
        <List title="What to work on" items={i.improvements} />
        <List title="Coaching tips" items={i.coaching_tips} />
        {i.five_minute_exercise ? (
          <div className="mt-4 rounded bg-paper-2 px-3.5 py-3">
            <h4 className="text-small font-semibold">Five-minute exercise</h4>
            <p className="mt-1 text-small">{i.five_minute_exercise}</p>
          </div>
        ) : null}
        <p className="mt-4 text-label text-ink-2">
          Written by {res.provider}, {res.model}. Names and numbers in comments were replaced before they were sent.
        </p>
      </article>
    );
  }
  if (res.reason === "no_feedback") {
    return <p className="text-small text-ink-2">No ratings yet for {who ?? "this choice"}. Insights need at least one response that is not hidden.</p>;
  }
  return (
    <div>
      {res.reason === "providers_failed" ? (
        <Callout tone="warning" className="mb-4" action={<TLink to="/instructor/profile" className="font-medium underline underline-offset-[3px]">Check your keys in Profile</TLink>}>
          Every saved AI provider failed to answer. Here is the summary from the numbers instead.
        </Callout>
      ) : null}
      <Plain a={res.aggregates} who={who} />
    </div>
  );
}

function Plain({ a, who }: { a: Aggregates; who?: string }) {
  const s = fallbackInsights(a);
  return (
    <article aria-labelledby="plain-h" className="border-t border-border pt-4">
      <h3 id="plain-h" className="text-h3">
        {who ? `${who}, from ${plural(a.count, "response")}` : `The section, from ${plural(a.count, "response")}`}
      </h3>
      {s ? (
        <p className="mt-2 text-body">
          Average {s.overall.toFixed(1)} of 5. Strongest on {s.strongest.label} ({s.strongest.avg.toFixed(1)}); most room to grow on{" "}
          {s.weakest.label} ({s.weakest.avg.toFixed(1)}).
        </p>
      ) : null}
      <dl className="mt-3 grid grid-cols-5 border-y border-border">
        {a.criteria.map((c) => (
          <div key={c.key} className="flex min-w-0 flex-col-reverse py-2.5 pr-2">
            <dt className="truncate text-label text-ink-2" title={c.label}>
              {c.label}
            </dt>
            <dd className="tnum font-display text-h1">{a.averages?.[c.key] != null ? Number(a.averages[c.key]).toFixed(1) : "None"}</dd>
          </div>
        ))}
      </dl>
      {a.comments.length ? <List title="Recent comments" items={[...new Set(a.comments)].slice(0, 5)} /> : null}
    </article>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items?.length) return null;
  return (
    <div className="mt-4">
      <h4 className="text-small font-semibold">{title}</h4>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-small">
        {items.map((t, i) => (
          <li key={i} className="break-words">
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}
