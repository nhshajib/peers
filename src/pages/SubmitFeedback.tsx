import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/http";
import { studentApi, type Presenter, type Ratings } from "@/lib/api/student";
import { armBookingCloseTimer } from "@/lib/bookingWindowTimer";
import { REQUIRED_DAYS, participationScore } from "@/lib/dayBasedGrade";
import { firstName, formatTime, listJoin, plural, speechName } from "@/lib/format";
import { setDaysSubmitted, sk, useCompleted, usePresenters, useSectionRoster, useStudentStats } from "@/lib/queries/student";
import { forgetSubmitCode, rememberSubmitCode, useSubmitCode, type SubmitCode } from "@/lib/session/submitCode";
import { getStudentToken, useStudentSession } from "@/lib/session/studentSession";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input, Textarea } from "@/components/ui/Input";
import { RatingScale } from "@/components/ui/RatingScale";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { toast } from "@/components/ui/Toast";
import { useStickyScrollPadding } from "@/lib/useStickyScrollPadding";

/**
 * `/dashboard/submit-feedback` (rate.html). Code, then today's presenters in speaking
 * order, five criteria and an optional comment. Submitting is optimistic: the presenter
 * is marked rated at once and the form moves on; a failure rolls back with a toast.
 */

const CRITERIA: ReadonlyArray<{ key: keyof Ratings; label: string; description: string }> = [
  { key: "preparation", label: "Preparation", description: "Organized, rehearsed, knew the material" },
  { key: "nonverbals", label: "Nonverbals", description: "Eye contact, posture, gestures" },
  { key: "clarity", label: "Clarity", description: "Easy to follow, clear structure and wording" },
  { key: "interest", label: "Interest", description: "Held the room’s attention" },
  { key: "dynamism", label: "Dynamism", description: "Energy, vocal variety, presence" },
];

const COMMENT_MAX = 2000;

type Draft = { ratings: Partial<Ratings>; comment: string };
const emptyDraft: Draft = { ratings: {}, comment: "" };
type Completed = { ok: true; presenter_ids: string[] };

export default function SubmitFeedback() {
  const session = useStudentSession();
  const sid = session?.student.id ?? "";
  const code = useSubmitCode(sid);
  const [, rerender] = useState(0);
  const [codeNote, setCodeNote] = useState<string | null>(null);

  // When the code closes (server time), drop it and go back to the code step.
  useEffect(() => {
    if (!code) return;
    return armBookingCloseTimer(Date.parse(code.expiresAt), () => {
      forgetSubmitCode(sid);
      setCodeNote("Today’s code has closed. Ratings for today are finished.");
      rerender((n) => n + 1);
    });
  }, [code, sid]);

  return (
    <div className="px-5 pt-5 lg:max-w-2xl lg:px-0 lg:pt-8">
      {code ? (
        <RatingDay
          key={code.code}
          sid={sid}
          code={code}
          onCodeRejected={(msg) => {
            forgetSubmitCode(sid);
            setCodeNote(msg);
          }}
        />
      ) : (
        <CodeStep sid={sid} note={codeNote} onAccepted={() => setCodeNote(null)} />
      )}
    </div>
  );
}

/* ---------- Code ---------- */

function CodeStep({ sid, note, onAccepted }: { sid: string; note: string | null; onAccepted: () => void }) {
  const qc = useQueryClient();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const code = value.replace(/\s+/g, "").toUpperCase();
    if (!code) {
      setError("Enter the code shown in class.");
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    setError(null);
    try {
      const r = await studentApi.verifySubmitAccess({ studentToken: getStudentToken() }, code);
      // Warm the day while the screen changes.
      void qc.prefetchQuery({ queryKey: sk.presenters(sid, code), queryFn: () => studentApi.todayPresenters({ studentToken: getStudentToken() }, code) });
      void qc.prefetchQuery({ queryKey: sk.completed(sid, code), queryFn: () => studentApi.listCompleted({ studentToken: getStudentToken() }, code) });
      onAccepted();
      rememberSubmitCode(sid, {
        code,
        speechTypeId: r.speech_type_id,
        speechTypeName: r.speech_type?.name ?? "",
        validOn: r.valid_on,
        expiresAt: r.expires_at,
      });
    } catch (err) {
      setError(
        isApiError(err, "invalid_code")
          ? "That code didn’t work. Check it on the screen and try again. A code works only on the day it is shown."
          : isApiError(err, "rate_limited")
            ? "Too many wrong codes. Wait a few minutes, then try again."
            : isApiError(err) && (err.code === "network_error" || err.code === "timeout")
              ? "You appear to be offline. Check your connection and try again."
              : "Couldn’t check the code. Try again in a moment.",
      );
      setPending(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  return (
    <>
      <h1 className="text-h1">Rate presenters</h1>
      <p className="mt-2 text-ink-2">Enter the code your instructor shows in class to rate today’s speeches.</p>
      {note ? (
        <Callout className="mt-4" icon="clock">
          {note}
        </Callout>
      ) : null}
      <form onSubmit={submit} noValidate className="mt-6">
        <Field label="Submit code" hint="Letters and numbers, as shown on the screen." error={error}>
          <Input
            ref={inputRef}
            name="code"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            maxLength={24}
            className="mono uppercase"
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" block className="mt-6" loading={pending} loadingLabel="Checking…">
          Continue
        </Button>
      </form>
      <p className="mt-4 text-small text-ink-2">Rating at least one presenter counts the day toward your participation.</p>
    </>
  );
}

/* ---------- Rating day ---------- */

function closesLabel(iso: string) {
  const t = formatTime(iso);
  return t.startsWith("12:00") && t.endsWith("AM") ? "Rate before midnight tonight" : `Rate before the code closes at ${t}`;
}

function RatingDay({ sid, code, onCodeRejected }: { sid: string; code: SubmitCode; onCodeRejected: (msg: string) => void }) {
  const qc = useQueryClient();
  const presentersQ = usePresenters(code.code);
  const completedQ = useCompleted(code.code);
  const stats = useStudentStats();
  const done = useMemo(() => new Set(completedQ.data?.presenter_ids ?? []), [completedQ.data]);

  // today_presenters leaves out who you already rated, so remember everyone seen today
  // and fill in names for rated ones from the section roster.
  // The lineup is kept for the tab, so the speaking order survives a reload.
  const lineupKey = `pf-lineup:${sid}:${code.code}`;
  const known = useRef<Map<string, Presenter> | null>(null);
  if (!known.current) {
    known.current = new Map();
    try {
      for (const p of JSON.parse(sessionStorage.getItem(lineupKey) ?? "[]") as Presenter[]) known.current.set(p.presenter_id, p);
    } catch {
      /* ignore */
    }
  }
  const fresh = (presentersQ.data?.presenters ?? []).filter((p) => !known.current?.has(p.presenter_id));
  for (const p of presentersQ.data?.presenters ?? []) known.current.set(p.presenter_id, p);
  useEffect(() => {
    try {
      if (known.current?.size) sessionStorage.setItem(lineupKey, JSON.stringify([...known.current.values()]));
    } catch {
      /* private mode */
    }
  }, [fresh.length, lineupKey]);
  const missingNames = [...done].some((id) => !known.current?.has(id));
  const roster = useSectionRoster(missingNames);
  const queue = useMemo(() => {
    const map = new Map(known.current ?? []);
    for (const id of done) {
      if (!map.has(id)) {
        const r = roster.data?.students.find((s) => s.id === id);
        map.set(id, { presenter_id: id, display_name: r?.display_name ?? "Rated presenter", presentation_order: 0 });
      }
    }
    return [...map.values()].sort((a, b) => a.presentation_order - b.presentation_order);
    // known is a ref filled during render from presentersQ.data
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presentersQ.data, done, roster.data]);

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const nameRef = useRef<HTMLHeadingElement>(null);
  const fieldsets = useRef<Record<string, HTMLFieldSetElement | null>>({});
  const focusName = useRef(false);

  // Invalid or expired code while loading the day: back to the code step.
  const loadError = presentersQ.error ?? completedQ.error;
  useEffect(() => {
    if (isApiError(loadError, "invalid_code")) onCodeRejected("That code no longer works. Enter today’s code.");
  }, [loadError, onCodeRejected]);

  const firstOpen = queue.find((p) => !done.has(p.presenter_id));
  const current = queue.find((p) => p.presenter_id === currentId && !done.has(p.presenter_id)) ?? firstOpen ?? null;

  useEffect(() => {
    if (focusName.current) {
      focusName.current = false;
      nameRef.current?.focus();
    }
  });

  const loading = presentersQ.isPending || completedQ.isPending;
  const days = stats.data?.days_submitted;

  if (loading) {
    return (
      <div aria-busy="true">
        <span role="status" className="sr-only">
          Loading today’s presenters…
        </span>
        <h1 className="text-h1">Rate presenters</h1>
        <Skeleton className="mt-3 h-5 w-56" />
        <div className="mt-5 grid grid-cols-4 gap-2 border-b border-border pb-2" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
        <Skeleton className="mt-6 h-7 w-44" />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="mt-6 h-[86px]" />
        ))}
      </div>
    );
  }

  if (loadError && !isApiError(loadError, "invalid_code")) {
    return (
      <>
        <h1 className="text-h1">Rate presenters</h1>
        <ErrorState onRetry={() => Promise.all([presentersQ.refetch(), completedQ.refetch()])}>
          Couldn’t load today’s presenters. Check your connection and try again.
        </ErrorState>
      </>
    );
  }

  const completedKey = sk.completed(sid, code.code);
  const setDone = (id: string, on: boolean) =>
    qc.setQueryData<Completed>(completedKey, (old) => {
      const ids = new Set(old?.presenter_ids ?? []);
      if (on) ids.add(id);
      else ids.delete(id);
      return { ok: true, presenter_ids: [...ids] };
    });

  const draftOf = (id: string) => drafts[id] ?? emptyDraft;
  const patchDraft = (id: string, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [id]: { ...(d[id] ?? emptyDraft), ...patch } }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!current) return;
    const id = current.presenter_id;
    const draft = draftOf(id);
    const missing = CRITERIA.filter((c) => !draft.ratings[c.key]);
    if (missing.length) {
      const fs = fieldsets.current[missing[0].key];
      fs?.scrollIntoView({ block: "center" });
      fs?.querySelector<HTMLInputElement>('input[tabindex="0"]')?.focus({ preventScroll: true });
      setAnnounce(`${listJoin(missing.map((m) => m.label))} ${missing.length === 1 ? "still needs" : "still need"} a rating.`);
      return;
    }

    // Optimistic: rated now, next presenter now. The request settles in the background.
    const name = current.display_name;
    const order = queue.findIndex((p) => p.presenter_id === id);
    const next = [...queue.slice(order + 1), ...queue.slice(0, order)].find((p) => !done.has(p.presenter_id) && p.presenter_id !== id);
    setDone(id, true);
    setCurrentId(next?.presenter_id ?? null);
    setAnnounce(next ? `Rating for ${name} submitted. Now rating ${next.display_name}.` : `Rating for ${name} submitted. You rated everyone today.`);
    focusName.current = !!next;

    const comment = draft.comment.trim();
    studentApi
      .submitFeedback(
        { studentToken: getStudentToken() },
        { code: code.code, presenter_id: id, ratings: draft.ratings as Ratings, ...(comment ? { comments: comment } : {}) },
      )
      .then((r) => {
        setDaysSubmitted(sid, r.days_submitted, qc);
        setDrafts((d) => {
          const rest = { ...d };
          delete rest[id];
          return rest;
        });
        void qc.invalidateQueries({ queryKey: sk.feedback(sid) });
      })
      .catch((err: unknown) => {
        if (isApiError(err, "already_submitted")) return; // it is rated: keep it done
        setDone(id, false);
        if (isApiError(err, "invalid_code")) {
          onCodeRejected("Today’s code has closed, so that rating was not saved.");
          return;
        }
        const why = isApiError(err, "cannot_rate_self")
          ? "You can’t rate your own speech."
          : isApiError(err, "presenter_not_scheduled")
            ? `${firstName(name)} isn’t on today’s list any more.`
            : isApiError(err) && (err.code === "network_error" || err.code === "timeout")
              ? "You appear to be offline. Your ratings are kept; submit again."
              : "Your ratings are kept; submit again.";
        setAnnounce(`Rating for ${name} was not saved. ${why}`);
        toast({
          message: `Couldn’t submit your rating for ${name}. ${why}`,
          undoLabel: "Review",
          undo: () => {
            setCurrentId(id);
            focusName.current = true;
          },
        });
        if (isApiError(err, "presenter_not_scheduled")) void presentersQ.refetch();
      });
  };

  const total = queue.length;
  const ratedCount = queue.filter((p) => done.has(p.presenter_id)).length;

  return (
    <>
      <h1 className="text-h1">Rate presenters</h1>
      <div className="mt-2 flex flex-col gap-1">
        <span className="text-small text-ink-2">
          {code.speechTypeName ? `${speechName(code.speechTypeName)} code accepted.` : "Code accepted."}{" "}
          <button
            type="button"
            onClick={() => onCodeRejected("Enter the other code.")}
            className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-[3px]"
          >
            Use a different code
          </button>
        </span>
        <StatusLabel tone="primary">{closesLabel(code.expiresAt)}</StatusLabel>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      {total === 0 ? (
        <div className="mt-6">
          <Callout>No one is presenting for this code today. Check the code with your instructor.</Callout>
        </div>
      ) : (
        <nav aria-label="Today’s presenters, in speaking order" className="-mx-5 mt-5 overflow-x-auto px-5 lg:mx-0 lg:px-0">
          <div className="flex min-w-full border-b border-border">
            {queue.map((p, i) => {
              const isDone = done.has(p.presenter_id);
              const isCurrent = current?.presenter_id === p.presenter_id;
              return (
                <button
                  key={p.presenter_id}
                  type="button"
                  aria-current={isCurrent ? "true" : undefined}
                  aria-label={`${i + 1}, ${p.display_name}${isDone ? ", rated" : ""}`}
                  disabled={isDone}
                  onClick={() => {
                    setCurrentId(p.presenter_id);
                    focusName.current = true;
                  }}
                  className={cn(
                    "relative flex min-h-14 min-w-[76px] flex-1 flex-col items-start gap-0.5 px-1 pb-2.5 pt-2 text-left text-[15px] leading-5",
                    "transition-[color] duration-1 ease-out disabled:cursor-default",
                    isCurrent ? "font-semibold text-foreground" : "font-medium text-ink-2",
                  )}
                >
                  <span className="tnum flex items-center gap-1 text-label leading-4 text-muted-foreground">
                    {i + 1}
                    {isDone ? <Icon name="check" size={14} className="text-success" /> : null}
                  </span>
                  <span className="max-w-full truncate">{firstName(p.display_name)}</span>
                  {isCurrent ? <span aria-hidden="true" className="absolute inset-x-1 -bottom-px h-0.5 bg-primary" /> : null}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {total > 0 && !current ? (
        <section aria-labelledby="done-h" className="mt-8 border-t border-foreground pt-4 fade-in">
          <h2 id="done-h" tabIndex={-1} className="font-display text-h2 outline-none">
            You rated everyone today
          </h2>
          <p className="mt-1 text-ink-2">
            {`You rated ${ratedCount} of ${plural(total, "presenter")}. Today counts toward your participation`}
            {days !== undefined ? `: ${participationScore(days)} of ${REQUIRED_DAYS} days counted.` : "."}
          </p>
          <TLink to="/dashboard" back className={cn(buttonVariants({ variant: "secondary", size: "md" }), "mt-4")}>
            Back to home
          </TLink>
        </section>
      ) : null}

      {current ? (
        <form id="rating" key={current.presenter_id} onSubmit={submit} noValidate className="fade-in">
          <div className="pb-1 pt-6">
            <h2 ref={nameRef} tabIndex={-1} className="text-presenter outline-none [overflow-wrap:anywhere]">
              {current.display_name}
            </h2>
            <p className="tnum mt-0.5 text-small text-ink-2">
              Speaker {queue.findIndex((p) => p.presenter_id === current.presenter_id) + 1} of {total}
            </p>
          </div>
          <p className="mt-3 text-label text-ink-2">1 Needs work, 2 Developing, 3 Solid, 4 Strong, 5 Excellent</p>

          {CRITERIA.map((c, i) => (
            <RatingScale
              key={c.key}
              ref={(el) => {
                fieldsets.current[c.key] = el;
              }}
              name={`${current.presenter_id}-${c.key}`}
              label={c.label}
              description={c.description}
              value={draftOf(current.presenter_id).ratings[c.key] ?? null}
              onChange={(v) =>
                patchDraft(current.presenter_id, { ratings: { ...draftOf(current.presenter_id).ratings, [c.key]: v } })
              }
              className={i === 0 ? "mt-4" : "mt-6"}
            />
          ))}

          <CommentField
            name={current.display_name}
            value={draftOf(current.presenter_id).comment}
            onChange={(v) => patchDraft(current.presenter_id, { comment: v })}
          />

          <SubmitBar ratings={draftOf(current.presenter_id).ratings} />
        </form>
      ) : (
        <div className="pb-6" />
      )}
    </>
  );
}

function CommentField({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  const first = firstName(name);
  const near = value.length > COMMENT_MAX - 100;
  return (
    <div className="pt-7">
      <Field label={`Comment for ${first} (optional)`}>
        <Textarea
          name="comment"
          value={value}
          maxLength={COMMENT_MAX}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby="comment-hint comment-count"
          autoCapitalize="sentences"
        />
      </Field>
      <div className="mt-1.5 flex justify-between gap-3 text-small text-muted-foreground">
        <span id="comment-hint">Your instructor reviews comments before {first} sees them.</span>
        <span id="comment-count" className={cn("tnum whitespace-nowrap", near && "font-medium text-warning")}>
          {value.length} of {COMMENT_MAX}
        </span>
      </div>
    </div>
  );
}

function SubmitBar({ ratings }: { ratings: Partial<Ratings> }) {
  const ref = useRef<HTMLDivElement>(null);
  useStickyScrollPadding(ref);
  const missing = CRITERIA.filter((c) => !ratings[c.key]);
  const n = CRITERIA.length - missing.length;
  const text =
    missing.length === 0
      ? "Ready to submit."
      : missing.length <= 2
        ? `${listJoin(missing.map((m) => m.label))} ${missing.length === 1 ? "still needs" : "still need"} a rating.`
        : `${missing.length} criteria still need a rating.`;
  return (
    <div
      ref={ref}
      className={cn(
        "sticky z-20 -mx-5 mt-8 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 bg-card px-5 py-3 shadow-sticky",
        "bottom-[calc(var(--pf-bottom-bar)+env(safe-area-inset-bottom))] -mb-8 lg:mx-0 lg:-mb-16 lg:rounded-t-lg",
      )}
    >
      <div className="min-w-0">
        <div className="grid w-[120px] grid-cols-5 gap-[3px]" aria-hidden="true">
          {CRITERIA.map((c, i) => (
            <span key={c.key} className="h-1 overflow-hidden rounded-[2px] bg-border">
              <span
                className="block h-full origin-left bg-foreground transition-transform duration-2 ease-out"
                style={{ transform: `scaleX(${i < n ? 1 : 0})` }}
              />
            </span>
          ))}
        </div>
        <p className="mt-1.5 text-small" aria-live="polite">
          <b className="tnum font-semibold">{n} of 5 rated.</b> {text}
        </p>
      </div>
      <Button type="submit" variant="primary" size="lg">
        Submit rating
      </Button>
    </div>
  );
}
