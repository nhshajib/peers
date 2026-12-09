import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/http";
import { studentApi, type CheckinPayload, type Presenter, type Ratings } from "@/lib/api/student";
import { armBookingCloseTimer } from "@/lib/bookingWindowTimer";
import { REQUIRED_DAYS, participationScore } from "@/lib/dayBasedGrade";
import { firstName, formatTime, listJoin, plural, speechName } from "@/lib/format";
import { prefetchStudent, setDaysSubmitted, sk, useCompleted, usePresenters, useStudentStats } from "@/lib/queries/student";
import { serverNow } from "@/lib/serverClock";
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
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { SuccessCheck } from "@/components/ui/SuccessCheck";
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
  const live = useSubmitCode(sid);
  // Keep the day on screen after its code closes (server time), so the student sees what
  // they rated and why the form is gone. A rejected code clears it and asks again.
  const [code, setCode] = useState<SubmitCode | null>(live);
  if (live && live !== code) setCode(live);
  const [codeNote, setCodeNote] = useState<CodeNote | null>(null);
  // Checked in earlier today (another tab, another phone, after class): skip the code step.
  const [looking, setLooking] = useState(!live);
  useEffect(() => {
    if (live || !sid) return setLooking(false);
    let on = true;
    const stop = window.setTimeout(() => on && setLooking(false), 4000);
    studentApi
      .checkinStatus({ studentToken: getStudentToken() })
      .then((r) => {
        if (on && r.checked_in) rememberSubmitCode(sid, toSubmitCode(r));
      })
      .catch(() => {})
      .finally(() => {
        window.clearTimeout(stop);
        if (on) setLooking(false);
      });
    return () => {
      on = false;
      window.clearTimeout(stop);
    };
    // once per arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid]);

  if (!code && looking) {
    return (
      <div className="px-5 pt-5 lg:max-w-measure lg:px-0 lg:pt-8" aria-busy="true">
        <PageHeader title="Rate presenters" lede={<Skeleton className="mt-0.5 h-5 w-56" />} />
        <Skeleton className="mt-6 h-11 w-full max-w-[320px]" />
      </div>
    );
  }

  return (
    <div className="px-5 pt-5 lg:max-w-measure lg:px-0 lg:pt-8">
      {code ? (
        <RatingDay
          key={code.code}
          sid={sid}
          code={code}
          onCodeRejected={(note) => {
            forgetSubmitCode(sid);
            setCode(null);
            setCodeNote(note);
          }}
        />
      ) : (
        <CodeStep sid={sid} note={codeNote} onAccepted={() => setCodeNote(null)} />
      )}
    </div>
  );
}

type CodeNote = { text: string; tone: "neutral" | "destructive" };

const toSubmitCode = (r: Omit<CheckinPayload, "ok">): SubmitCode => ({
  code: r.code,
  speechTypeId: r.speech_type_id,
  speechTypeName: r.speech_type?.name ?? "",
  validOn: r.valid_on,
  expiresAt: r.expires_at,
});

/* ---------- Code ---------- */

function CodeStep({ sid, note, onAccepted }: { sid: string; note: CodeNote | null; onAccepted: () => void }) {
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
      void qc.prefetchQuery({
        queryKey: sk.presenters(sid, code),
        queryFn: () => studentApi.todayPresenters({ studentToken: getStudentToken() }, code),
      });
      void qc.prefetchQuery({
        queryKey: sk.completed(sid, code),
        queryFn: () => studentApi.listCompleted({ studentToken: getStudentToken() }, code),
      });
      onAccepted();
      rememberSubmitCode(sid, toSubmitCode({ ...r, code: r.code ?? code }));
    } catch (err) {
      setError(
        isApiError(err, "invalid_code")
          ? "That code didn’t work. Check it on the screen and try again. A code works only on the day it is shown."
          : isApiError(err, "checkin_closed")
            ? "Check-in for today’s class is closed. If you are in class, ask your instructor to mark you present."
            : isApiError(err, "rate_limited")
              ? "Too many wrong codes. Wait a few minutes, then try again."
              : isApiError(err) && (err.code === "network_error" || err.code === "timeout")
                ? "You appear to be offline. Check your connection and try again."
                : "Couldn’t check the code. Try again in a moment.",
      );
      setPending(false);
      // Select what was typed, so the student can retype it in one go.
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  };

  // Sent back from the rating day (the code stopped working): start at the field.
  useEffect(() => {
    if (note) inputRef.current?.focus();
  }, [note]);

  return (
    <>
      <PageHeader title="Rate presenters" lede="Enter the code your instructor shows in class to rate today’s speeches." />
      {note ? (
        <div role={note.tone === "destructive" ? "alert" : "status"} className="mt-4">
          <Callout tone={note.tone} icon={note.tone === "neutral" ? "clock" : undefined}>
            {note.text}
          </Callout>
        </div>
      ) : null}
      <form onSubmit={submit} noValidate className="mt-6">
        <Field label="Submit code" hint="Letters and numbers, as shown on the screen" error={error}>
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
      <p className="mt-4 text-small text-ink-2">Rating at least one presenter counts the day toward your participation</p>
    </>
  );
}

/* ---------- Rating day ---------- */

function closesLabel(iso: string, done: boolean) {
  const t = formatTime(iso);
  const midnight = t.startsWith("12:00") && t.endsWith("AM");
  if (done) return midnight ? "The code works until midnight tonight" : `The code works until ${t}`;
  return midnight ? "Rate before midnight tonight" : `Rate before the code closes at ${t}`;
}

const without = (s: Set<string>, id: string) => {
  if (!s.has(id)) return s;
  const n = new Set(s);
  n.delete(id);
  return n;
};

function RatingDay({ sid, code, onCodeRejected }: { sid: string; code: SubmitCode; onCodeRejected: (note: CodeNote | null) => void }) {
  const qc = useQueryClient();
  const presentersQ = usePresenters(code.code, true);
  const completedQ = useCompleted(code.code);
  const stats = useStudentStats();

  // Who is rated: what this page sent (optimistic) plus what the server says, minus what
  // failed. A refetch of list_completed (window focus, another tab) can arrive before the
  // server has a rating in flight, so it never removes a local mark.
  const [localDone, setLocalDone] = useState<Set<string>>(() => new Set());
  const [rolledBack, setRolledBack] = useState<Set<string>>(() => new Set());
  const done = useMemo(() => {
    const s = new Set(localDone);
    for (const id of completedQ.data?.presenter_ids ?? []) if (!rolledBack.has(id)) s.add(id);
    for (const p of presentersQ.data?.presenters ?? []) if (p.rated && !rolledBack.has(p.presenter_id)) s.add(p.presenter_id);
    return s;
  }, [localDone, rolledBack, completedQ.data, presentersQ.data]);

  // The whole lineup in speaking order. Presenters the instructor has not called yet are locked.
  const queue = useMemo(
    () => [...(presentersQ.data?.presenters ?? [])].sort((a, b) => a.presentation_order - b.presentation_order),
    [presentersQ.data],
  );
  const live = presentersQ.data?.class;
  const running = !!live?.started && !live.ended;
  const nowId = presentersQ.data?.current_presenter_id ?? null;
  const nowPresenter = queue.find((p) => p.presenter_id === nowId) ?? null;
  const youPresent = !!nowId && nowId === sid;
  const isOpen = (p: Presenter) => p.status !== "upcoming" && !done.has(p.presenter_id);

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [showMissing, setShowMissing] = useState(false);
  // The success line shown above the next presenter after each rating.
  const [lastRated, setLastRated] = useState<{ id: string; name: string } | null>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  const [announce, setAnnounce] = useState("");
  const [closed, setClosed] = useState(() => Date.parse(code.expiresAt) <= serverNow());
  const nameRef = useRef<HTMLHeadingElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const fieldsets = useRef<Record<string, HTMLFieldSetElement | null>>({});
  const focusNext = useRef<"name" | "done" | null>(null);

  // The code closes in server time: stop taking ratings, keep the day on screen.
  useEffect(() => armBookingCloseTimer(Date.parse(code.expiresAt), () => setClosed(true)), [code.expiresAt]);

  // A changed code while loading goes back to the code step; a closed one closes the day.
  const loadError = presentersQ.error ?? completedQ.error;
  const closedError = isApiError(loadError, "code_expired") || isApiError(loadError, "code_not_valid_today");
  useEffect(() => {
    if (isApiError(loadError, "invalid_code")) onCodeRejected({ tone: "neutral", text: "That code no longer works. Enter today’s code." });
    else if (isApiError(loadError, "not_checked_in"))
      onCodeRejected({ tone: "neutral", text: "You are not checked in for today’s class. Enter the code shown in class." });
    else if (closedError) setClosed(true);
  }, [loadError, closedError, onCodeRejected]);

  // The form shows the presenter the student picked, else who is presenting now, else the first one left to rate.
  const firstOpen = (nowPresenter && isOpen(nowPresenter) ? nowPresenter : null) ?? queue.find(isOpen);
  const current = closed ? null : (queue.find((p) => p.presenter_id === currentId && isOpen(p)) ?? firstOpen ?? null);
  const total = queue.length;
  const upcoming = queue.filter((p) => p.status === "upcoming").length;
  const caughtUp = total > 0 && !queue.some(isOpen);
  // Nothing to rate yet, but more presenters will be called: wait, do not celebrate.
  const waiting = caughtUp && upcoming > 0 && !live?.ended;
  const allDone = caughtUp && !waiting;

  // When the instructor calls someone new, follow them, but never take away a form the student has started:
  // pin the presenter they are rating and offer the new one instead.
  const draftStarted = (id: string) => {
    const d = drafts[id];
    return !!d && (Object.keys(d.ratings).length > 0 || d.comment.trim() !== "");
  };
  const seenNow = useRef(nowId);
  useEffect(() => {
    if (seenNow.current === nowId) return;
    seenNow.current = nowId;
    // patchDraft pins the presenter being rated, so `current` here is still the one with the draft.
    if (current && current.presenter_id !== nowId && draftStarted(current.presenter_id)) return;
    if (nowPresenter && isOpen(nowPresenter)) {
      setCurrentId(nowId);
      setLastRated(null);
    }
    // only when the instructor's call changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowId]);
  const offerNow = !!current && !!nowPresenter && isOpen(nowPresenter) && current.presenter_id !== nowPresenter.presenter_id;

  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const el = target === "done" ? doneRef.current : nameRef.current;
    el?.focus({ preventScroll: true });
    (target === "name" && noteRef.current ? noteRef.current : el)?.scrollIntoView({ block: "nearest" });
  });

  const loading = presentersQ.isPending || completedQ.isPending;
  const days = stats.data?.days_submitted;

  if (loading && !closedError) {
    return (
      <div aria-busy="true">
        <span role="status" className="sr-only">
          Loading today’s presenters…
        </span>
        <PageHeader title="Rate presenters" lede={<Skeleton className="mt-0.5 h-5 w-56" />} />
        <Skeleton className="mt-2 h-5 w-48" />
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

  if (loadError && !isApiError(loadError, "invalid_code") && !closedError) {
    return (
      <>
        <PageHeader title="Rate presenters" />
        <ErrorState onRetry={() => Promise.all([presentersQ.refetch(), completedQ.refetch()])}>
          Couldn’t load today’s presenters. Check your connection and try again.
        </ErrorState>
      </>
    );
  }

  const completedKey = sk.completed(sid, code.code);
  // Confirmed by the server: record it in the shared cache (Home reads it). Any refetch
  // still in flight is cancelled first, so it cannot land afterwards with the old list.
  const confirmDone = (id: string) =>
    void qc
      .cancelQueries({ queryKey: completedKey })
      .then(() =>
        qc.setQueryData<Completed>(completedKey, (old) => ({ ok: true, presenter_ids: [...new Set([...(old?.presenter_ids ?? []), id])] })),
      );

  const draftOf = (id: string) => drafts[id] ?? emptyDraft;
  const patchDraft = (id: string, patch: Partial<Draft>) => {
    // Typing pins this presenter, so a new call from the instructor never swaps the form out from under the student.
    if (currentId !== id) setCurrentId(id);
    setDrafts((d) => ({ ...d, [id]: { ...(d[id] ?? emptyDraft), ...patch } }));
  };

  const select = (id: string) => {
    setCurrentId(id);
    setShowMissing(false);
    setLastRated(null);
    focusNext.current = "name";
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!current || closed) return;
    const id = current.presenter_id;
    const draft = draftOf(id);
    const missing = CRITERIA.filter((c) => !draft.ratings[c.key]);
    if (missing.length) {
      setShowMissing(true);
      const fs = fieldsets.current[missing[0].key];
      fs?.scrollIntoView({ block: "center" });
      fs?.querySelector<HTMLInputElement>('input[tabindex="0"]')?.focus({ preventScroll: true });
      setAnnounce(`${missingText(missing, true)}.`);
      return;
    }

    // Optimistic: rated now, next presenter now. The request settles in the background.
    const name = current.display_name;
    const order = queue.findIndex((p) => p.presenter_id === id);
    const rest = [...queue.slice(order + 1), ...queue.slice(0, order)].filter((p) => isOpen(p) && p.presenter_id !== id);
    const next = rest.find((p) => p.presenter_id === nowId) ?? rest[0];
    setLocalDone((s) => new Set(s).add(id));
    setRolledBack((s) => without(s, id));
    setCurrentId(next?.presenter_id ?? null);
    setShowMissing(false);
    setLastRated({ id, name });
    setAnnounce(
      next
        ? `Rating for ${name} submitted. Now rating ${next.display_name}.`
        : `Rating for ${name} submitted. ${upcoming > 0 && !live?.ended ? "The next presenter appears here when called." : "You rated everyone who presented."}`,
    );
    focusNext.current = next ? "name" : "done";

    const comment = draft.comment.trim();
    studentApi
      .submitFeedback(
        { studentToken: getStudentToken() },
        { code: code.code, presenter_id: id, ratings: draft.ratings as Ratings, ...(comment ? { comments: comment } : {}) },
      )
      .then((r) => {
        setDaysSubmitted(sid, r.days_submitted, qc);
        confirmDone(id);
        setDrafts((d) => {
          const rest = { ...d };
          delete rest[id];
          return rest;
        });
        void qc.invalidateQueries({ queryKey: sk.feedback(sid) });
      })
      .catch((err: unknown) => {
        if (isApiError(err, "already_submitted")) {
          confirmDone(id); // it is rated: keep it done
          return;
        }
        setLocalDone((s) => without(s, id));
        setRolledBack((s) => new Set(s).add(id));
        setLastRated((l) => (l?.id === id ? null : l));
        if (isApiError(err, "not_checked_in")) {
          onCodeRejected({
            tone: "destructive",
            text: `Your rating for ${name} was not saved: your check-in for today was removed. Ask your instructor if this is a mistake.`,
          });
          return;
        }
        if (isApiError(err, "invalid_code")) {
          // The code was changed or withdrawn: nothing more can be sent with it.
          onCodeRejected({
            tone: "destructive",
            text: `Your rating for ${name} was not saved because that code no longer works. Enter the code shown in class to rate again.`,
          });
          return;
        }
        const codeClosed = isApiError(err, "code_expired") || isApiError(err, "code_not_valid_today");
        if (codeClosed) setClosed(true);
        const why = codeClosed
          ? "The code has closed for today."
          : isApiError(err, "cannot_rate_self")
            ? "You can’t rate your own speech."
            : isApiError(err, "presenter_not_scheduled")
              ? `${firstName(name)} isn’t on today’s list any more.`
              : isApiError(err, "presenter_not_called")
                ? `Your instructor hasn’t called ${firstName(name)} yet.`
                : isApiError(err) && (err.code === "network_error" || err.code === "timeout")
                  ? "You appear to be offline. Your ratings are kept; submit again."
                  : "Your ratings are kept; submit again.";
        setAnnounce(`Rating for ${name} was not saved. ${why}`);
        toast({
          message: `Couldn’t submit your rating for ${name}. ${why}`,
          duration: 8000,
          ...(codeClosed ? {} : { undoLabel: "Review", undo: () => select(id) }),
        });
        if (isApiError(err, "presenter_not_scheduled") || isApiError(err, "presenter_not_called")) void presentersQ.refetch();
      });
  };

  const ratedCount = queue.filter((p) => done.has(p.presenter_id)).length;
  const closeTime = formatTime(code.expiresAt);

  return (
    <>
      <PageHeader
        title="Rate presenters"
        lede={
          <>
            {code.speechTypeName ? `${speechName(code.speechTypeName)} code accepted.` : "Code accepted."}{" "}
            <button
              type="button"
              onClick={() => onCodeRejected(null)}
              className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-[3px]"
            >
              Use a different code
            </button>
          </>
        }
      />
      <div className="mt-2 flex flex-col items-start gap-1">
        {closed && !allDone ? (
          <StatusLabel tone="destructive">The code closed at {closeTime}</StatusLabel>
        ) : allDone ? (
          <StatusLabel tone="quiet" icon="clock">
            {closesLabel(code.expiresAt, true)}
          </StatusLabel>
        ) : (
          <StatusLabel tone="primary">{closesLabel(code.expiresAt, false)}</StatusLabel>
        )}
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      {total > 0 && !closed ? (
        <p className="mt-4 text-small" aria-live="polite">
          {youPresent ? (
            <b className="font-semibold">You’re presenting now.</b>
          ) : nowPresenter ? (
            <>
              <span className="text-ink-2">Now presenting</span> <b className="font-semibold">{nowPresenter.display_name}</b>
            </>
          ) : running && !waiting ? (
            <span className="text-ink-2">Waiting for your instructor to call the next presenter.</span>
          ) : !live?.started && !waiting ? (
            <span className="text-ink-2">Class hasn’t started. Presenters appear here when your instructor calls them.</span>
          ) : null}
        </p>
      ) : null}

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
              const locked = p.status === "upcoming";
              const isNow = p.presenter_id === nowId;
              return (
                <button
                  key={p.presenter_id}
                  type="button"
                  aria-current={isCurrent ? "true" : undefined}
                  aria-label={`${i + 1}, ${p.display_name}${isDone ? ", rated" : locked ? ", not presented yet" : isNow ? ", presenting now" : ""}`}
                  disabled={isDone || locked || closed}
                  onClick={() => select(p.presenter_id)}
                  className={cn(
                    "relative flex min-h-14 min-w-[76px] flex-1 flex-col items-start gap-0.5 px-1 pb-2.5 pt-2 text-left text-small",
                    "transition-[color] duration-1 ease-out disabled:cursor-default",
                    isCurrent ? "font-semibold text-foreground" : locked ? "font-medium text-muted-foreground" : "font-medium text-ink-2",
                  )}
                >
                  <span className="tnum flex items-center gap-1.5 text-label leading-4 text-muted-foreground">
                    {i + 1}
                    {isDone ? <Icon name="check" size={14} className="text-success" /> : null}
                    {isNow && !isDone ? <span className="font-medium text-foreground">Now</span> : locked ? <span>Later</span> : null}
                  </span>
                  <span className="max-w-full truncate">{firstName(p.display_name)}</span>
                  {isCurrent ? <span aria-hidden="true" className="absolute inset-x-1 -bottom-px h-0.5 bg-primary" /> : null}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {allDone ? (
        // Success pattern (DESIGN.md section 4): check, past tense, the specifics, then the
        // next action as a secondary button (going home is not a task, so not crimson).
        <section aria-labelledby="done-h" className="flex items-start gap-4 pt-8">
          <SuccessCheck size={40} className="mt-0.5" />
          <div className="min-w-0">
            <h2 id="done-h" ref={doneRef} tabIndex={-1} className="font-display text-h2 outline-none">
              {upcoming > 0 ? "You rated everyone who presented" : "You rated everyone on today’s list"}
            </h2>
            <p className="mt-1 text-ink-2">
              Rated {plural(ratedCount, "presenter")}
              {code.speechTypeName ? ` for the ${speechName(code.speechTypeName)}` : ""}. Today is counted.
              {days !== undefined && stats.data?.view?.participation !== false ? (
                <>
                  {" "}
                  You have{" "}
                  <b className="tnum font-semibold text-foreground">
                    {participationScore(days)} of {REQUIRED_DAYS}
                  </b>{" "}
                  days counted.
                </>
              ) : null}
            </p>
            <TLink
              to="/dashboard"
              back
              prefetchData={() => prefetchStudent("stats")}
              className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "mt-5")}
            >
              Back to home
            </TLink>
          </div>
        </section>
      ) : waiting && !closed ? (
        <div className="mt-6">
          <Callout>
            {ratedCount > 0
              ? `You’re up to date: rated ${ratedCount} of ${total}. The next presenter appears here when your instructor calls them.`
              : "Nobody is ready to rate yet. The next presenter appears here when your instructor calls them."}
          </Callout>
        </div>
      ) : closed && total > 0 ? (
        <div className="mt-6">
          <Callout tone="warning">
            {ratedCount > 0
              ? `The code closed at ${closeTime}, so ratings are no longer accepted. You rated ${ratedCount} of ${total} presenters, and today is counted.`
              : `The code closed at ${closeTime}, so ratings are no longer accepted for today.`}
          </Callout>
        </div>
      ) : null}

      {current ? (
        <form id="rating" key={current.presenter_id} onSubmit={submit} noValidate className="fade-in">
          {lastRated && lastRated.id !== current.presenter_id ? (
            <div key={lastRated.id} ref={noteRef} className="mt-6 flex scroll-mt-4 items-center gap-3">
              <SuccessCheck size={24} />
              <p className="text-small">
                <b className="font-semibold">Rated {lastRated.name}.</b>{" "}
                <span className="tnum text-ink-2">
                  {ratedCount} of {total} done.
                </span>
              </p>
            </div>
          ) : null}
          {offerNow && nowPresenter ? (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md bg-paper-2 px-4 py-3 ring-1 ring-inset ring-border">
              <p className="text-small">
                <b className="font-semibold">{nowPresenter.display_name}</b> is presenting now.
              </p>
              <Button type="button" variant="secondary" size="sm" className="max-lg:h-11" onClick={() => select(nowPresenter.presenter_id)}>
                Rate {firstName(nowPresenter.display_name)}
              </Button>
            </div>
          ) : null}
          <div className={cn("pb-1", lastRated && lastRated.id !== current.presenter_id ? "pt-5" : "pt-6")}>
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
              onChange={(v) => patchDraft(current.presenter_id, { ratings: { ...draftOf(current.presenter_id).ratings, [c.key]: v } })}
              className={i === 0 ? "mt-4" : "mt-6"}
            />
          ))}

          <CommentField
            name={current.display_name}
            value={draftOf(current.presenter_id).comment}
            onChange={(v) => patchDraft(current.presenter_id, { comment: v })}
          />

          <SubmitBar ratings={draftOf(current.presenter_id).ratings} showMissing={showMissing} />
        </form>
      ) : (
        <div className="pb-6" />
      )}
    </>
  );
}

/** "Clarity and Dynamism still need a rating" (every name once the student pressed Submit). */
function missingText(missing: typeof CRITERIA, nameAll: boolean): string {
  if (missing.length === 0) return "Ready to submit";
  if (missing.length === CRITERIA.length && !nameAll) return "Rate each of the 5 criteria";
  if (missing.length > 2 && !nameAll) return `${missing.length} criteria still need a rating`;
  return `${listJoin(missing.map((m) => m.label))} ${missing.length === 1 ? "still needs" : "still need"} a rating`;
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
        <span id="comment-hint">{first} sees your comment as soon as you submit, without your name.</span>
        <span id="comment-count" className={cn("tnum whitespace-nowrap", near && "font-medium text-warning")}>
          {value.length} of {COMMENT_MAX}
        </span>
      </div>
    </div>
  );
}

function SubmitBar({ ratings, showMissing }: { ratings: Partial<Ratings>; showMissing: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useStickyScrollPadding(ref);
  const missing = CRITERIA.filter((c) => !ratings[c.key]);
  const n = CRITERIA.length - missing.length;
  return (
    <div
      ref={ref}
      className={cn(
        "sticky z-20 -mx-5 mt-8 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 bg-card px-5 py-3 shadow-sticky",
        "bottom-[calc(var(--pf-bottom-bar)+env(safe-area-inset-bottom))] -mb-8 lg:mx-0 lg:-mb-16 lg:rounded-t-lg",
      )}
    >
      <div className="min-w-0">
        <div className="grid w-[120px] grid-cols-5 gap-1" aria-hidden="true">
          {CRITERIA.map((c, i) => (
            <span key={c.key} className="h-1 overflow-hidden bg-border">
              <span
                className="block h-full origin-left bg-foreground transition-transform duration-2 ease-out"
                style={{ transform: `scaleX(${i < n ? 1 : 0})` }}
              />
            </span>
          ))}
        </div>
        {/* Not a live region: the page's single status line speaks on submit. */}
        <p className="mt-1.5 text-small">
          <b className="tnum font-semibold">{n} of 5 rated.</b>{" "}
          <span className={cn(showMissing && missing.length ? "text-foreground" : "text-ink-2")}>{missingText(missing, showMissing)}.</span>
        </p>
      </div>
      <Button type="submit" variant="primary" size="lg">
        Submit rating
      </Button>
    </div>
  );
}
