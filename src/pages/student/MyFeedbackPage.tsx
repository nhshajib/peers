import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { isApiError } from "@/lib/api/http";
import { studentApi, type FeedbackItem, type PickerType, type Ratings } from "@/lib/api/student";
import { REQUIRED_DAYS, participationScore } from "@/lib/dayBasedGrade";
import { getFeedbackSeen, markFeedbackSeen } from "@/lib/feedbackSeen";
import { formatShortDate, formatSlotDate, formatWhen, plural, speechName } from "@/lib/format";
import { prefetchBook, sk, useBookingPicker, useStudentFeedback } from "@/lib/queries/student";
import { getStudentToken, useStudentSession } from "@/lib/session/studentSession";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Textarea } from "@/components/ui/Input";
import { RATING_WORDS } from "@/components/ui/RatingScale";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { toast } from "@/components/ui/Toast";

/**
 * `/dashboard/feedback` (design/final/feedback.html). Released ratings and comments
 * from classmates, grouped by speech: the newest speech open with criteria averages and
 * every response (comment plus a compact five-criterion scale, "New" since the last
 * visit, Report), older speeches collapsed, speeches with nothing released said in words.
 * Locked until the student has rated a classmate once.
 */

const CRITERIA: { key: keyof Ratings; label: string; short: string }[] = [
  { key: "preparation", label: "Preparation", short: "Prep." },
  { key: "nonverbals", label: "Nonverbals", short: "Nonverbal" },
  { key: "clarity", label: "Clarity", short: "Clarity" },
  { key: "interest", label: "Interest", short: "Interest" },
  { key: "dynamism", label: "Dynamism", short: "Dynamism" },
];

const SHOWN = 4;

type Group = {
  id: string;
  name: string;
  items: FeedbackItem[];
  latest: string;
  avg: Record<keyof Ratings, number>;
  overall: number;
};

const word = (n: number) => RATING_WORDS[Math.min(5, Math.max(1, Math.round(n))) - 1];
const one = (n: number) => n.toFixed(1);
const stagger = (n: number) => ({ ["--i" as string]: n }) as CSSProperties;

function buildGroups(items: FeedbackItem[]): Group[] {
  const by = new Map<string, FeedbackItem[]>();
  for (const f of items) by.set(f.speech_type_id, [...(by.get(f.speech_type_id) ?? []), f]);
  const groups: Group[] = [];
  for (const [id, list] of by) {
    const avg = {} as Record<keyof Ratings, number>;
    for (const c of CRITERIA) avg[c.key] = list.reduce((s, f) => s + f.ratings[c.key], 0) / list.length;
    const overall = CRITERIA.reduce((s, c) => s + avg[c.key], 0) / CRITERIA.length;
    const latest = list.reduce((m, f) => (f.released_at > m ? f.released_at : m), list[0].released_at);
    groups.push({ id, name: list[0].speech_type, items: list, latest, avg, overall });
  }
  return groups.sort((a, b) => Date.parse(b.latest) - Date.parse(a.latest));
}

export default function MyFeedbackPage() {
  const session = useStudentSession();
  const sid = session?.student.id ?? "";
  const feedback = useStudentFeedback();
  const picker = useBookingPicker();
  const [params, setParams] = useSearchParams();
  // What was seen before this visit: the "New" marks stay put while the page is open.
  const [seenBefore] = useState(() => getFeedbackSeen(sid));

  const data = feedback.data;
  const groups = buildGroups(data?.items ?? []);
  // Speeches with nothing released yet (make-ups only once booked).
  const pending = (picker.data?.types ?? []).filter(
    (t) => !groups.some((g) => g.id === t.speech_type_id) && (!t.is_makeup || t.my_bookings.some((b) => b.status === "active")),
  );
  const filterTypes = [...groups.map((g) => ({ id: g.id, name: g.name })), ...pending.map((t) => ({ id: t.speech_type_id, name: t.name }))];
  const requested = params.get("type");
  const filter = requested && filterTypes.some((t) => t.id === requested) ? requested : "all";
  const [announce, setAnnounce] = useState("");

  const setFilter = (v: string) => {
    setParams(v === "all" ? {} : { type: v }, { replace: true });
    const name = filterTypes.find((t) => t.id === v)?.name;
    setAnnounce(`Showing feedback for ${name ? speechName(name) : "all speeches"}.`);
  };

  const shownGroups = filter === "all" ? groups : groups.filter((g) => g.id === filter);
  const shownPending = filter === "all" ? pending : pending.filter((t) => t.speech_type_id === filter);

  return (
    <div className="px-5 pt-5 lg:px-0 lg:pt-8">
      <div className="max-w-[720px] lg:max-w-[1000px]">
        <h1 className="text-h1 lg:text-title">My feedback</h1>
        <p className="mt-1 text-[15px] leading-[22px] text-ink-2">
          Ratings and comments from classmates, shown after your instructor releases them. Names are never shown.
        </p>

        {feedback.isPending ? (
          <FeedbackSkeleton />
        ) : feedback.isError || !data ? (
          <ErrorState className="mt-4" onRetry={() => feedback.refetch()}>
            Couldn’t load your feedback. Check your connection and try again.
          </ErrorState>
        ) : data.locked ? (
          <Locked />
        ) : (
          <div className="pf-stagger">
            <Participation days={data.days_submitted} rated={data.submission_count} style={stagger(0)} />
            {filterTypes.length > 1 ? (
              <div style={stagger(1)}>
                <SegmentedControl
                  legend="Filter by speech"
                  className="mt-6"
                  value={filter}
                  onChange={setFilter}
                  options={[{ value: "all", label: "All" }, ...filterTypes.map((t) => ({ value: t.id, label: t.name.replace(/\s*speech$/i, "") }))]}
                />
              </div>
            ) : null}
            <p className="sr-only" aria-live="polite">
              {announce}
            </p>

            {groups.length === 0 && filter === "all" ? (
              <section aria-labelledby="none-h" className="mt-7 border-t border-foreground pt-4" style={stagger(2)}>
                <h2 id="none-h" className="font-display text-h2">
                  Nothing released yet
                </h2>
                <p className="mt-1 max-w-[60ch] text-small text-ink-2">
                  Your instructor releases feedback after each speech day. It shows up here, and Home tells you how many are new.
                </p>
              </section>
            ) : null}

            {shownGroups.map((g, idx) =>
              filter !== "all" || idx === 0 ? (
                <SpeechFeedback key={g.id} sid={sid} group={g} seenAt={seenBefore[g.id]} style={stagger(2 + idx)} />
              ) : (
                <OlderSpeech key={g.id} sid={sid} group={g} seenAt={seenBefore[g.id]} style={stagger(2 + idx)} />
              ),
            )}

            {shownPending.map((t, idx) => (
              <NotReleased key={t.speech_type_id} type={t} style={stagger(2 + shownGroups.length + idx)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- States ---------- */

function FeedbackSkeleton() {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        Loading your feedback…
      </span>
      <div aria-hidden="true">
        <Skeleton className="mt-6 h-[60px]" />
        <Skeleton className="mt-6 h-12" />
        <Skeleton className="mt-7 h-7 w-52" />
        <Skeleton className="mt-2 h-5 w-72 max-w-full" />
        <div className="mt-3 border-t border-foreground">
          {CRITERIA.map((c) => (
            <div key={c.key} className="flex h-[43px] items-center gap-3 border-b border-border">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="ml-auto h-4 w-28" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Locked() {
  return (
    <section aria-labelledby="locked-h" className="fade-in mt-6 border-t border-foreground pt-4">
      <h2 id="locked-h" className="flex items-center gap-2 font-display text-h2">
        <Icon name="key" size={20} className="text-ink-2" />
        Your feedback is locked
      </h2>
      <p className="mt-2 max-w-[60ch] text-body text-foreground">
        Classmates’ ratings of your speeches open after you rate your first presenter. Everyone who reads feedback has given some.
      </p>
      <p className="mt-1 max-w-[60ch] text-small text-ink-2">
        Rate one presenter with the code shown in class. Your released feedback appears here right away, and that day counts toward your{" "}
        {REQUIRED_DAYS} days.
      </p>
      <TLink
        to="/dashboard/submit-feedback"
        className={cn(buttonVariants({ variant: "primary", size: "lg" }), "mt-5 w-full sm:w-auto")}
      >
        Rate today’s presenters
      </TLink>
    </section>
  );
}

/** Days counted, as ten small cells and a sentence. */
function Participation({ days, rated, style }: { days: number; rated: number; style?: CSSProperties }) {
  const score = participationScore(days);
  const togo = REQUIRED_DAYS - score;
  return (
    <section aria-labelledby="part-h" style={style} className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg bg-paper-2 px-4 py-3.5">
      <h2 id="part-h" className="sr-only">
        Participation
      </h2>
      <span aria-hidden="true" className="grid grid-cols-10 gap-1">
        {Array.from({ length: REQUIRED_DAYS }, (_, k) => (
          <span key={k} className={cn("h-5 w-3.5 rounded-[3px] border", k < score ? "border-foreground bg-foreground" : "border-input bg-card")} />
        ))}
      </span>
      <p className="min-w-0 text-small text-ink-2">
        <span className="tnum font-semibold text-foreground">
          {score} of {REQUIRED_DAYS} days counted.
        </span>{" "}
        {togo > 0 ? `${plural(togo, "more day")} for full credit.` : "Full participation credit."}{" "}
        <span className="tnum">You have rated {plural(rated, "presenter")}.</span>
      </p>
    </section>
  );
}

function NotReleased({ type, style }: { type: PickerType; style?: CSSProperties }) {
  const name = speechName(type.name);
  const booking = type.my_bookings.find((b) => b.status === "active");
  let text: string;
  let action: ReactNode = null;
  if (booking) {
    text = `Nothing released yet. You speak on ${formatSlotDate(booking.slot_date)}, slot ${booking.slot_number}. Feedback appears here after your instructor releases it.`;
  } else if (type.state === "open" || type.state === "full") {
    text = `Nothing released yet. You have not booked this speech.${type.closes_at ? ` Booking closes ${formatWhen(type.closes_at)}.` : ""}`;
    action = (
      <TLink
        to={`/dashboard/book-slot?type=${type.speech_type_id}`}
        prefetchData={() => prefetchBook(type.speech_type_id)}
        aria-label={`Book a slot for your ${name}`}
        className={cn(buttonVariants({ variant: "secondary", size: "md" }), "mt-3")}
      >
        Book a slot
      </TLink>
    );
  } else if (type.state === "upcoming") {
    text = `Nothing released yet. Booking opens ${type.opens_at ? formatWhen(type.opens_at) : "soon"}.`;
  } else {
    text = "Nothing released yet.";
  }
  return (
    <section aria-labelledby={`nr-${type.speech_type_id}`} style={style} className="mt-7 border-t border-foreground py-4">
      <h2 id={`nr-${type.speech_type_id}`} className="font-display text-h2">
        {name}
      </h2>
      <p className="mt-1 text-small text-ink-2 [text-wrap:pretty]">{text}</p>
      {action}
    </section>
  );
}

/* ---------- A speech's feedback ---------- */

function isNew(f: FeedbackItem, seenAt: string | undefined) {
  return !seenAt || Date.parse(f.released_at) > Date.parse(seenAt);
}

function groupMeta(g: Group) {
  return `Released ${formatShortDate(g.latest)}. ${plural(g.items.length, "classmate")} rated it.`;
}

function SpeechFeedback({ sid, group, seenAt, style }: { sid: string; group: Group; seenAt: string | undefined; style?: CSSProperties }) {
  const hid = useId();
  const newCount = group.items.filter((f) => isNew(f, seenAt)).length;
  // Opening a speech's feedback counts as seeing it (Home's "2 new" clears).
  useEffect(() => markFeedbackSeen(sid, group.id), [sid, group.id]);
  return (
    <article aria-labelledby={hid} style={style} className="mt-8">
      <header className="flex items-end justify-between gap-3 border-b border-foreground pb-2.5">
        <div className="min-w-0">
          <h2 id={hid} className="font-display text-h2 lg:text-[22px] lg:leading-7">
            {speechName(group.name)}
          </h2>
          <p className="mt-0.5 text-small text-ink-2 [text-wrap:balance]">{groupMeta(group)}</p>
        </div>
        {newCount > 0 ? <Badge className="mb-0.5">{newCount} new</Badge> : null}
      </header>
      <GroupBody group={group} seenAt={seenAt} />
    </article>
  );
}

function OlderSpeech({ sid, group, seenAt, style }: { sid: string; group: Group; seenAt: string | undefined; style?: CSSProperties }) {
  const [open, setOpen] = useState(false);
  const newCount = group.items.filter((f) => isNew(f, seenAt)).length;
  useEffect(() => {
    if (open) markFeedbackSeen(sid, group.id);
  }, [open, sid, group.id]);
  return (
    <details
      style={style}
      className="group mt-8 border-b border-border border-t border-t-foreground"
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="grid min-h-16 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_20px] items-center gap-3 py-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="font-display text-h2">{speechName(group.name)}</span>
            {newCount > 0 ? <Badge>{newCount} new</Badge> : null}
          </span>
          <span className="block text-small text-ink-2 [text-wrap:balance]">{groupMeta(group)}</span>
        </span>
        <span className="tnum whitespace-nowrap text-[15px] font-semibold">{one(group.overall)} overall</span>
        <Icon name="chevron-down" size={20} className="transition-transform duration-2 ease-out group-open:rotate-180" />
      </summary>
      {open ? (
        <div className="fade-in pb-4">
          <GroupBody group={group} seenAt={seenAt} />
        </div>
      ) : null}
    </details>
  );
}

function GroupBody({ group, seenAt }: { group: Group; seenAt: string | undefined }) {
  const [all, setAll] = useState(false);
  const comments = group.items.filter((f) => f.comments?.trim()).length;
  const newCount = group.items.filter((f) => isNew(f, seenAt)).length;
  // New ones first, then the newest release; the server sends newest first already.
  const ordered = [...group.items].sort((a, b) => Number(isNew(b, seenAt)) - Number(isNew(a, seenAt)));
  const shown = all ? ordered : ordered.slice(0, SHOWN);
  const listId = useId();

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] lg:items-start lg:gap-12">
      <div className="lg:sticky lg:top-6">
        <Averages group={group} />
        <p className="mt-3 text-label text-ink-2">
          Averages of {plural(group.items.length, "rating")}, from 1 Needs work to 5 Excellent.
        </p>
      </div>

      <div className="min-w-0">
        <div className="mt-7 flex items-baseline justify-between gap-3 border-b border-rule-strong pb-2 lg:mt-0 lg:pt-2.5">
          <h3 className="text-h3">Responses</h3>
          <span className="tnum text-label text-ink-2">
            {plural(comments, "comment")}
            {newCount > 0 ? `, ${newCount} new` : ""}
          </span>
        </div>
        <ul role="list" id={listId}>
          {shown.map((f, k) => (
            <Response key={f.id} item={f} n={k + 1} speech={speechName(group.name)} fresh={isNew(f, seenAt)} groupLatest={group.latest} />
          ))}
        </ul>
        {group.items.length > SHOWN ? (
          <Button variant="secondary" block className="mt-3 sm:w-auto" aria-controls={listId} aria-expanded={all} onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer responses" : `Show all ${group.items.length} responses`}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Criteria averages: name, a five-step meter, the figure and its word. */
function Averages({ group }: { group: Group }) {
  const rows = [...CRITERIA.map((c) => ({ key: c.key as string, label: c.label, v: group.avg[c.key] })), { key: "overall", label: "Overall", v: group.overall }];
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto]">
      {rows.map((r) => {
        const total = r.key === "overall";
        const cell = cn("flex items-center border-b border-border py-2.5 text-[15px] leading-[22px]", total && "border-b-0 font-semibold");
        return (
          <div key={r.key} className="contents">
            <dt className={cell}>{r.label}</dt>
            <dd className={cn(cell, "pl-3")} aria-hidden="true">
              <Meter value={r.v} />
            </dd>
            <dd className={cn(cell, "tnum justify-end pl-3 font-semibold")}>
              <span className="sr-only">average </span>
              {one(r.v)}
            </dd>
            <dd className={cn(cell, "min-w-[86px] pl-2.5 text-ink-2", total && "text-foreground")}>{word(r.v)}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Five cells filled to the value (partial last cell), drawn with scaleX only. */
function Meter({ value, size = "md" }: { value: number; size?: "sm" | "md" }) {
  return (
    <span className={cn("grid grid-cols-5", size === "md" ? "w-[76px] gap-[3px]" : "w-full gap-0.5")}>
      {[0, 1, 2, 3, 4].map((k) => {
        const fill = Math.max(0, Math.min(1, value - k));
        return (
          <span key={k} className={cn("relative overflow-hidden rounded-[2px] bg-border", size === "md" ? "h-2" : "h-1.5")}>
            <span className="absolute inset-0 origin-left bg-foreground" style={{ transform: `scaleX(${fill})` }} />
          </span>
        );
      })}
    </span>
  );
}

function Response({ item, n, speech, fresh, groupLatest }: { item: FeedbackItem; n: number; speech: string; fresh: boolean; groupLatest: string }) {
  const [reporting, setReporting] = useState(false);
  const comment = item.comments?.trim();
  return (
    <li className="border-b border-border py-4">
      {fresh ? <Badge className="mb-2">New</Badge> : null}
      {comment ? (
        <p className="max-w-[65ch] whitespace-pre-line text-[15px] leading-[23px] [overflow-wrap:anywhere]">{comment}</p>
      ) : (
        <p className="text-small text-ink-2">Ratings only, no comment.</p>
      )}
      <dl className="mt-3 grid max-w-[460px] grid-cols-5 gap-2.5">
        {CRITERIA.map((c) => {
          const v = item.ratings[c.key];
          return (
            <div key={c.key} className="min-w-0">
              <dt className="truncate text-caption text-ink-2">
                <span className="sm:hidden" aria-hidden="true">
                  {c.short}
                </span>
                <span className="max-sm:sr-only">{c.label}</span>
              </dt>
              <dd className="mt-0.5">
                <span className="tnum block text-small font-semibold">
                  {v}
                  <span className="sr-only">, {RATING_WORDS[v - 1]}</span>
                </span>
                <span aria-hidden="true" className="mt-1 block">
                  <Meter value={v} size="sm" />
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
      <div className="mt-1 flex items-center justify-between gap-3">
        {/* The group header already says when; only an earlier release gets its own date. */}
        <span className="text-label text-muted-foreground">
          {formatShortDate(item.released_at) !== formatShortDate(groupLatest) ? `Released ${formatShortDate(item.released_at)}` : ""}
        </span>
        {item.reported ? (
          <StatusLabel tone="quiet" icon="flag">
            Reported
          </StatusLabel>
        ) : (
          <button
            type="button"
            onClick={() => setReporting(true)}
            aria-label={`Report response ${n} on your ${speech}`}
            className="-mr-2 inline-flex h-11 items-center gap-1.5 rounded px-2 text-label font-medium text-ink-2 transition-[background-color,color] duration-1 ease-out hover:bg-accent hover:text-foreground"
          >
            <Icon name="flag" size={16} />
            Report
          </button>
        )}
      </div>
      {reporting ? <ReportDialog item={item} onClose={() => setReporting(false)} /> : null}
    </li>
  );
}

function reportError(e: unknown): string {
  if (isApiError(e, "feedback_not_found")) return "This response is no longer available. Your instructor may have hidden it already.";
  if (isApiError(e, "network_error")) return "You appear to be offline. Check your connection and try again.";
  if (isApiError(e, "rate_limited")) return "Too many reports in a short time. Wait a minute, then try again.";
  return "Couldn’t send the report. Try again in a moment.";
}

function ReportDialog({ item, onClose }: { item: FeedbackItem; onClose: () => void }) {
  const qc = useQueryClient();
  const session = useStudentSession();
  const sid = session?.student.id ?? "none";
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonId = useId();

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = reason.trim();
      await studentApi.reportFeedback({ studentToken: getStudentToken() }, item.id, r || undefined);
      qc.setQueriesData({ queryKey: ["student", sid, "feedback"] }, (old: { items: FeedbackItem[] } | undefined) =>
        old ? { ...old, items: old.items.map((f) => (f.id === item.id ? { ...f, reported: true } : f)) } : old,
      );
      toast({ message: "Reported the response. Your instructor will review it." });
      onClose();
    } catch (e) {
      setError(reportError(e));
      if (isApiError(e, "feedback_not_found")) void qc.invalidateQueries({ queryKey: sk.feedback(sid) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>Report this response?</DialogTitle>
        <DialogDescription>
          Your instructor reviews it and can hide it. The classmate who wrote it is not told that you reported it.
        </DialogDescription>
        <div className="mt-4">
          <label htmlFor={reasonId} className="mb-1.5 block text-small font-semibold">
            What is wrong with it? <span className="font-normal text-ink-2">(optional)</span>
          </label>
          <Textarea
            id={reasonId}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={3}
            className="min-h-24"
            placeholder="For example: it is rude, or it is about someone else’s speech."
          />
          <p className="tnum mt-1 text-right text-label text-muted-foreground" aria-hidden="true">
            {reason.length} of 500
          </p>
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Keep it
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} loadingLabel="Reporting…">
            Report response
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
