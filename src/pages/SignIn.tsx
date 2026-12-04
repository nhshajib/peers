import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/http";
import { studentAuth, type RosterName, type StudentAuthResult } from "@/lib/api/student";
import { sk, usePublicSections, useRosterNames } from "@/lib/queries/student";
import { getStudentSession, setStudentSession } from "@/lib/session/studentSession";
import { cn } from "@/lib/utils";
import { signInError } from "./signInErrors";
import { TLink } from "@/components/nav/TLink";
import { withViewTransition } from "@/components/nav/transition";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field, FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { Input, Textarea } from "@/components/ui/Input";
import { PinInput } from "@/components/ui/PinInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { SkipLink } from "@/components/ui/SkipLink";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Wordmark } from "@/components/brand/Logo";
import { DaysRing } from "@/components/progress/DaysRing";
import { prefersReducedMotion, useCountUp } from "@/lib/motion";

/**
 * `/signin`: the student sign-in wizard. Desktop: a deep-ink brand panel beside the form.
 * Phone: one focused column. Steps slide in from the side they come from.
 * Step 1 section, step 2 name, step 3 PIN. A claimed account signs in with its PIN;
 * an unclaimed one chooses a PIN twice (and enters a claim code after a reset).
 */

type Section = { id: string; name: string };
type Step = "section" | "name" | "pin";
/** PIN step modes: sign in, choose a new PIN, repeat it, or enter a claim code. */
type PinMode = "login" | "choose" | "confirm" | "claim-code";
type LastStudent = { section: Section; student: RosterName };
type Notice = { text: ReactNode; tone: "error" | "info" };

const LAST_KEY = "pf-last-student";

function readLast(): LastStudent | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    const v = raw ? (JSON.parse(raw) as LastStudent) : null;
    return v?.section?.id && v?.student?.id ? v : null;
  } catch {
    return null;
  }
}

function writeLast(v: LastStudent) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(v));
  } catch {
    /* private mode */
  }
}

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export default function SignIn() {
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const state = (location.state ?? {}) as { from?: string; reason?: string };
  // Already signed in: go straight to the dashboard (checked once, not after signing in here).
  const [signedIn] = useState(() => !!getStudentSession());

  const [last] = useState(readLast);
  const [step, setStep] = useState<Step>(last ? "pin" : "section");
  const [dir, setDir] = useState<"forward" | "back" | null>(null);
  const [section, setSection] = useState<Section | null>(last?.section ?? null);
  const [student, setStudent] = useState<RosterName | null>(last?.student ?? null);
  const [success, setSuccess] = useState(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  // Focus follows the step: the new heading, so screen readers start at the top of it.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (step !== "pin") headingRef.current?.focus();
  }, [step]);

  if (signedIn) return <Navigate to="/dashboard" replace />;

  // Steps slide in from the side they come from (transform and opacity, 280 ms).
  const go = (next: Step, back = false) => {
    setDir(back ? "back" : "forward");
    setStep(next);
  };

  const onSignedIn = (r: StudentAuthResult) => {
    if (section && student) writeLast({ section, student: { ...student, is_claimed: true } });
    // A different student on this browser must never see the last one's cache.
    qc.removeQueries({ queryKey: sk.all });
    setStudentSession(r);
    const to = state.from && state.from.startsWith("/dashboard") ? state.from : "/dashboard";
    // A short success tick on the PIN, then the dashboard.
    setSuccess(true);
    setTimeout(() => withViewTransition(() => navigate(to, { replace: true })), prefersReducedMotion() ? 120 : 520);
  };

  const stepNo = step === "section" ? 1 : step === "name" ? 2 : 3;

  return (
    <div className="min-h-dvh pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <SkipLink />
      <BrandPanel />

      <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col lg:max-w-[520px] lg:justify-center lg:py-10">
        <header className="box-content flex h-14 items-center gap-2 border-b border-border pl-5 pr-3 pt-[env(safe-area-inset-top)] lg:border-b-0 lg:px-0">
          {step !== "section" ? (
            <IconButton
              icon="chevron-left"
              aria-label={step === "name" ? "Back to section" : "Back to name"}
              className="-ml-3"
              onClick={() => go(step === "pin" ? "name" : "section", true)}
            />
          ) : null}
          <TLink to="/" aria-label="PeerFeedback home" className="inline-flex min-h-11 items-center no-underline lg:hidden">
            <Wordmark />
          </TLink>
          <span className="mr-auto truncate pl-1 text-small text-muted-foreground lg:hidden">COMM 1100</span>
        </header>

        <main id="main" tabIndex={-1} className="flex-1 overflow-x-clip focus:outline-none lg:flex-none">
          {state.reason === "session_expired" ? (
            <Callout className="mx-5 mt-5 lg:mx-0" icon="clock">
              Your session ended. Sign in again to pick up where you left off.
            </Callout>
          ) : null}

          <div className="px-5 pb-4 pt-6 lg:px-0">
            <Progress step={stepNo} />
            <div
              key={step}
              className={cn(dir === "forward" && "pf-step-in", dir === "back" && "pf-step-in-back")}
            >
              {step === "section" ? (
                <SectionStep
                  headingRef={headingRef}
                  value={section}
                  onContinue={(s) => {
                    if (s.id !== section?.id) setStudent(null);
                    setSection(s);
                    go("name");
                  }}
                />
              ) : step === "name" && section ? (
                <NameStep
                  headingRef={headingRef}
                  section={section}
                  onChangeSection={() => go("section", true)}
                  onPick={(s) => {
                    setStudent(s);
                    go("pin");
                  }}
                />
              ) : section && student ? (
                <PinStep
                  key={student.id}
                  section={section}
                  student={student}
                  success={success}
                  onChangeSection={() => go("section", true)}
                  onChangeName={() => go("name", true)}
                  onSignedIn={onSignedIn}
                />
              ) : (
                <SectionStep headingRef={headingRef} value={section} onContinue={(s) => { setSection(s); go("name"); }} />
              )}
            </div>
          </div>
        </main>

        <footer className="mx-5 mt-10 flex items-center justify-between gap-3 border-t border-border pb-6 pt-3 text-small lg:mx-0">
          <TLink to="/instructor" className="inline-flex min-h-11 items-center underline-offset-[3px]">
            Instructor sign-in
          </TLink>
          <TLink to="/privacy" className="inline-flex min-h-11 items-center underline-offset-[3px]">
            Privacy
          </TLink>
        </footer>
      </div>
    </div>
  );
}

const STEP_NAMES = ["Section", "Name", "PIN"];

/** "Step 2 of 3" (and the step's name for screen readers) above three segments; the current one fills (transform only). */
function Progress({ step }: { step: number }) {
  return (
    <div className="mb-4">
      <p className="tnum text-label font-medium text-ink-2">
        Step {step} of 3<span className="sr-only">, {STEP_NAMES[step - 1]}</span>
      </p>
      <div className="mt-2 grid grid-cols-3 gap-1.5" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <span key={i} className="h-1 overflow-hidden rounded-[2px] bg-border">
            <span
              className="block h-full origin-left bg-foreground transition-transform duration-3 ease-out"
              style={{ transform: `scaleX(${i <= step ? 1 : 0})` }}
            />
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Desktop only: the deep-ink brand panel. One calm moment: the ten-day ring fills
 * once (opacity, staggered) next to what signing in gives you.
 */
function BrandPanel() {
  const n = useCountUp(7, 900);
  return (
    <aside data-theme="dark" aria-label="About PeerFeedback" className="sticky top-0 hidden h-dvh flex-col bg-band px-12 py-10 text-foreground lg:flex xl:px-16">
      <TLink to="/" aria-label="PeerFeedback home" className="inline-flex min-h-11 w-fit items-center no-underline">
        <Wordmark />
      </TLink>
      <div className="my-auto max-w-[440px]">
        <DaysRing score={7} todayIndex={7} size={200} stroke={13}>
          <span className="tnum block font-display text-[56px] leading-[56px] tracking-[-0.03em]">{n}</span>
          <span className="block text-small text-ink-2">of 10 days</span>
        </DaysRing>
        <p className="mt-10 font-display text-display-s">One PIN for your whole course</p>
        <ul className="mt-5 flex flex-col gap-3 text-ink-2">
          {[
            "Rate classmates with the code shown in class",
            "Watch your counted days add up to full credit",
            "Book your speaking slot and read your feedback",
          ].map((t) => (
            <li key={t} className="flex items-start gap-3">
              <Icon name="check" size={20} className="mt-0.5 text-success" />
              {t}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-small text-muted-foreground">COMM 1100 public speaking</p>
    </aside>
  );
}

/* ---------- Step 1: section ---------- */

function SectionStep({
  headingRef,
  value,
  onContinue,
}: {
  headingRef: React.RefObject<HTMLHeadingElement>;
  value: Section | null;
  onContinue: (s: Section) => void;
}) {
  const sections = usePublicSections();
  const list = sections.data?.sections ?? [];
  const [picked, setPicked] = useState<string | null>(value?.id ?? null);
  const [missing, setMissing] = useState(false);
  const chosen = list.find((s) => s.id === picked) ?? (list.length === 1 ? list[0] : undefined);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!chosen) {
      setMissing(true);
      return;
    }
    onContinue(chosen);
  };

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="text-h1 outline-none">
        Choose your section
      </h1>
      <p className="mt-2 text-ink-2">
        Rate classmates’ speeches, book your presentation slot and read the feedback your instructor releases to you.
      </p>

      <form onSubmit={submit} className="mt-6" noValidate>
        <div aria-busy={sections.isPending || undefined}>
          {sections.isPending ? (
            <>
              <span role="status" className="sr-only">
                Loading sections…
              </span>
              <div aria-hidden="true" className="border-t border-border">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex h-[68px] items-center gap-3.5 border-b border-border pl-1">
                    <Skeleton className="h-5 w-5 rounded-full" />
                    <Skeleton className="h-4 w-32" />
                  </div>
                ))}
              </div>
            </>
          ) : sections.isError ? (
            <ErrorState onRetry={() => sections.refetch()}>
              Couldn’t load the sections. Check your connection and try again.
            </ErrorState>
          ) : list.length === 0 ? (
            <Callout>No sections are open for sign-in right now. Ask your instructor when sign-in opens.</Callout>
          ) : (
            <fieldset className="m-0 min-w-0 border-0 p-0 fade-in">
              <legend className="sr-only">Section</legend>
              <div className="flex flex-col border-t border-border">
                {list.map((s) => (
                  <ChoiceRow
                    key={s.id}
                    name="section"
                    checked={chosen?.id === s.id}
                    onChange={() => {
                      setPicked(s.id);
                      setMissing(false);
                    }}
                    title={s.name}
                  />
                ))}
              </div>
            </fieldset>
          )}
        </div>
        {missing ? <FieldError>Choose your section to continue.</FieldError> : null}
        {/* Appears with the list (not pushed down by it), so nothing shifts when sections load. */}
        {sections.isSuccess && list.length > 0 ? (
          <div className="pt-6 fade-in">
            <Button type="submit" variant="primary" size="lg" block>
              Continue
            </Button>
            <p className="mt-2.5 text-center text-small text-muted-foreground">Next you pick your name from the class list</p>
          </div>
        ) : null}
      </form>
    </>
  );
}

function ChoiceRow({
  name,
  checked,
  onChange,
  title,
  meta,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  meta?: string;
}) {
  return (
    <label
      className={cn(
        "grid min-h-[68px] cursor-pointer grid-cols-[24px_minmax(0,1fr)] items-center gap-3.5 border-b border-border py-3 pl-1 pr-3",
        "transition-[background-color] duration-1 ease-out hover:bg-paper-2",
        "has-[:checked]:rounded has-[:checked]:border-b-transparent has-[:checked]:bg-card has-[:checked]:shadow-[inset_0_0_0_1px_hsl(var(--foreground))]",
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="ml-0.5 h-5 w-5 accent-[hsl(var(--foreground))]"
      />
      <span className="min-w-0">
        <b className="block text-body font-semibold [overflow-wrap:anywhere]">{title}</b>
        {meta ? <span className="block text-small text-ink-2">{meta}</span> : null}
      </span>
    </label>
  );
}

/* ---------- Step 2: name ---------- */

function NameStep({
  headingRef,
  section,
  onChangeSection,
  onPick,
}: {
  headingRef: React.RefObject<HTMLHeadingElement>;
  section: Section;
  onChangeSection: () => void;
  onPick: (s: RosterName) => void;
}) {
  const roster = useRosterNames(section.id);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<RosterName[] | null>(null);
  const [correction, setCorrection] = useState(false);
  const [sent, setSent] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const names = useMemo(() => roster.data?.students ?? [], [roster.data]);
  const q = fold(query);
  const matches = useMemo(
    () => (q ? names.filter((n) => fold(n.display_name).includes(q) || q.split(" ").every((w) => fold(n.display_name).includes(w))) : names),
    [names, q],
  );

  // No local match for a full name: ask the server for close spellings (trigram), debounced.
  const words = query.trim().split(/\s+/).filter(Boolean);
  const wantsServer = !roster.isPending && q.length > 0 && matches.length === 0 && words.length >= 2;
  useEffect(() => {
    if (!wantsServer) {
      setSuggestions(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      studentAuth
        .validateName(section.id, words[0], words.slice(1).join(" "))
        .then((r) => live && setSuggestions(r.match ? [r.match] : r.suggestions))
        .catch(() => live && setSuggestions([]));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // words is derived from query
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsServer, query, section.id]);

  // The list answers typing (so it never pushes the page around on load).
  const shown = !q ? [] : matches.length > 0 ? matches : (suggestions ?? []);

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="text-h1 outline-none">
        Find your name
      </h1>
      <DoneList items={[{ k: "Section", v: section.name, change: onChangeSection, changeLabel: "Change section" }]} />

      <div className="mt-6">
        <Field label="Your name" hint="Type your first or last name, then tap it in the list">
          <div className="relative">
            {/* type="text", not "search": no native blue clear button; ours is ink and 44 px. */}
            <Input
              ref={nameRef}
              type="text"
              inputMode="search"
              name="name"
              autoComplete="off"
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              className={query ? "pr-11" : undefined}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <IconButton
                icon="close"
                aria-label="Clear name"
                className="absolute right-0 top-0 text-ink-2 hover:text-foreground"
                onClick={() => {
                  setQuery("");
                  nameRef.current?.focus();
                }}
              />
            ) : null}
          </div>
        </Field>
        {sent ? (
          <p role="status" className="mt-3">
            <StatusLabel tone="success">Request sent. Your instructor adds or fixes your name, then you can sign in here.</StatusLabel>
          </p>
        ) : (
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-small text-ink-2">
            Not on the list or spelled wrong?
            <button
              type="button"
              onClick={() => setCorrection(true)}
              className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-[3px]"
            >
              Tell your instructor
            </button>
          </p>
        )}
      </div>

      <div className="mt-4" aria-busy={roster.isPending || undefined}>
        {roster.isPending ? (
          <>
            <span role="status" className={q ? "text-small text-ink-2" : "sr-only"}>
              Loading the class list…
            </span>
          </>
        ) : roster.isError ? (
          <ErrorState onRetry={() => roster.refetch()}>Couldn’t load the class list. Check your connection and try again.</ErrorState>
        ) : (
          <>
            <p role="status" className="sr-only">
              {q ? `${shown.length} ${shown.length === 1 ? "name matches" : "names match"}` : ""}
            </p>
            {matches.length === 0 && q ? (
              <p className="pb-2 text-small text-ink-2">
                {wantsServer && suggestions === null
                  ? "Looking for close spellings…"
                  : shown.length > 0
                    ? `No exact match for “${query.trim()}”. Is it one of these?`
                    : `No one in ${section.name} matches “${query.trim()}”. Check the spelling, or tell your instructor.`}
              </p>
            ) : null}
            {shown.length > 0 ? (
              <ul role="list" aria-label={`Students in ${section.name}`} className="border-t border-border fade-in">
                {shown.map((n) => (
                  <li key={n.id} className="border-b border-border">
                    <button
                      type="button"
                      onClick={() => onPick(n)}
                      className="flex min-h-14 w-full items-center justify-between gap-3 px-1 text-left text-body font-semibold transition-[background-color] duration-1 ease-out hover:bg-paper-2 active:bg-paper-2"
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere]">{n.display_name}</span>
                      <Icon name="chevron-right" size={18} className="text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </div>

      <NameCorrectionDialog
        open={correction}
        onOpenChange={setCorrection}
        section={section}
        typed={query.trim()}
        onSent={() => {
          setCorrection(false);
          setSent(true);
        }}
      />
    </>
  );
}

function NameCorrectionDialog({
  open,
  onOpenChange,
  section,
  typed,
  onSent,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  section: Section;
  typed: string;
  onSent: () => void;
}) {
  const parts = typed.split(/\s+/).filter(Boolean);
  const [first, setFirst] = useState("");
  const [lastName, setLast] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setFirst(parts[0] ?? "");
      setLast(parts.slice(1).join(" "));
      setReason("");
      setError(null);
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!first.trim() || !lastName.trim()) {
      setError("Enter your first and last name.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await studentAuth.submitNameCorrection({
        section_id: section.id,
        typed_name: typed || `${first.trim()} ${lastName.trim()}`,
        requested_first: first.trim(),
        requested_last: lastName.trim(),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      onSent();
    } catch (err) {
      setError(
        isApiError(err, "rate_limited")
          ? "You sent several requests already. Wait an hour, or ask your instructor in class."
          : "Couldn’t send the request. Check your connection and try again.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent>
        <DialogTitle>Ask for a name fix</DialogTitle>
        <DialogDescription>Your instructor adds you to {section.name} or corrects your name. Then you sign in here.</DialogDescription>
        <form onSubmit={submit} noValidate className="mt-5 flex flex-col gap-4">
          <Field label="First name">
            <Input value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="given-name" maxLength={60} />
          </Field>
          <Field label="Last name">
            <Input value={lastName} onChange={(e) => setLast(e.target.value)} autoComplete="family-name" maxLength={60} />
          </Field>
          <Field label="What is wrong (optional)">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className="min-h-20" />
          </Field>
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter className="mt-2">
            <Button onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={pending} loadingLabel="Sending…">
              Send request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Step 3: PIN ---------- */

function DoneList({ items }: { items: { k: string; v: string; change: () => void; changeLabel: string }[] }) {
  return (
    <ul role="list" aria-label="Already chosen" className="mt-4 border-t border-border">
      {items.map((it) => (
        <li key={it.k} className="grid min-h-14 grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-3 border-b border-border">
          <Icon name="check" size={20} className="text-success" />
          <span className="min-w-0">
            <span className="block text-label text-ink-2">{it.k}</span>
            <span className="block truncate font-semibold leading-[22px]">{it.v}</span>
          </span>
          <Button variant="link" onClick={it.change} aria-label={it.changeLabel} className="text-small">
            Change
          </Button>
        </li>
      ))}
    </ul>
  );
}

function PinStep({
  section,
  student,
  onChangeSection,
  onChangeName,
  onSignedIn,
  success = false,
}: {
  section: Section;
  student: RosterName;
  onChangeSection: () => void;
  onChangeName: () => void;
  onSignedIn: (r: StudentAuthResult) => void;
  success?: boolean;
}) {
  // The roster is the truth for claimed or not (a PIN reset makes an account unclaimed again).
  const roster = useRosterNames(section.id);
  const live = roster.data?.students.find((s) => s.id === student.id);
  const claimed = live ? live.is_claimed : student.is_claimed;

  const [mode, setMode] = useState<PinMode>(claimed ? "login" : "choose");
  const [prevClaimed, setPrevClaimed] = useState(claimed);
  if (prevClaimed !== claimed) {
    setPrevClaimed(claimed);
    setMode(claimed ? "login" : "choose");
  }

  const [pin, setPin] = useState("");
  const [chosen, setChosen] = useState("");
  const [claimCode, setClaimCode] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pinRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Focus: the PIN field (or claim code) on arrival and on each mode change, so the keyboard opens on phones.
  useEffect(() => {
    if (mode === "claim-code") codeRef.current?.focus();
    else pinRef.current?.focus();
  }, [mode]);

  // A wrong PIN: the cells are cleared (PinInput empties on error); once the field is
  // enabled again, focus goes back to cell 1 so the student can retype at once.
  useEffect(() => {
    if (pinError && !pending && mode !== "claim-code") pinRef.current?.focus();
  }, [pinError, pending, mode]);

  const fail = (e: unknown) => {
    const m = signInError(e);
    if (isApiError(e, "claim_code_invalid") && mode !== "claim-code") {
      // Needed after a PIN reset (or when the section requires one): ask for it now.
      setNotice({ tone: "info", text: "Your instructor gave you a one-time claim code. Enter it to finish." });
      setMode("claim-code");
      return;
    }
    if (isApiError(e, "already_claimed")) {
      setMode("login");
      setNotice({ tone: "info", text: m.text });
      void roster.refetch();
      return;
    }
    if (isApiError(e, "weak_pin")) {
      setChosen("");
      setMode("choose");
      setPinError(m.text);
      return;
    }
    if (m.locked !== undefined) {
      setLockedUntil(m.locked);
      setNotice({ tone: "error", text: m.text });
      return;
    }
    if (m.pin) {
      setPin(""); // PinInput clears itself when it turns invalid
      setPinError(m.text);
    } else setNotice({ tone: "error", text: m.text });
  };

  const run = async (fn: () => Promise<StudentAuthResult>) => {
    setPending(true);
    setNotice(null);
    try {
      const r = await fn();
      // Stay pending through the success tick (about 520 ms) until the page moves on, so
      // Enter or a second click in that window cannot send the PIN again.
      onSignedIn(r);
      return;
    } catch (e) {
      fail(e);
    }
    setPending(false);
  };

  const submitLogin = (value = pin) => {
    if (pending || lockedUntil !== null) return;
    if (value.length !== 4) {
      setPinError("Enter all 4 digits of your PIN.");
      return;
    }
    void run(() => studentAuth.login(student.id, value));
  };

  const submitChoose = (value = pin) => {
    if (value.length !== 4) {
      setPinError("Enter 4 digits.");
      return;
    }
    setChosen(value);
    setPin("");
    setPinError(null);
    setMode("confirm");
  };

  const submitConfirm = (value = pin) => {
    if (pending) return;
    if (value.length !== 4) {
      setPinError("Enter the same 4 digits again.");
      return;
    }
    if (value !== chosen) {
      setChosen("");
      setPin("");
      setMode("choose");
      setPinError("The two PINs didn’t match. Choose your PIN again.");
      return;
    }
    void run(() => studentAuth.claim(student.id, value));
  };

  const submitClaimCode = () => {
    if (pending) return;
    const code = claimCode.trim();
    if (!code) {
      setNotice({ tone: "error", text: "Enter the claim code from your instructor." });
      return;
    }
    void run(() => studentAuth.claim(student.id, chosen, code));
  };

  const onPinChange = (v: string) => {
    setPin(v);
    if (pinError) setPinError(null);
    if (notice?.tone === "error" && !lockedUntil) setNotice(null);
  };

  const title =
    mode === "login" ? "Enter your PIN" : mode === "choose" ? "Choose a PIN" : mode === "confirm" ? "Enter the PIN again" : "Enter your claim code";

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === "login") submitLogin();
    else if (mode === "choose") submitChoose();
    else if (mode === "confirm") submitConfirm();
    else submitClaimCode();
  };

  const locked = lockedUntil !== null;

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="text-h1 outline-none">
        {title}
      </h1>
      <DoneList
        items={[
          { k: "Section", v: section.name, change: onChangeSection, changeLabel: "Change section" },
          { k: "Name", v: student.display_name, change: onChangeName, changeLabel: "Change name" },
        ]}
      />

      <form onSubmit={onSubmit} noValidate className="mt-6">
        {mode === "claim-code" ? (
          <Field label="Claim code" hint="A one-time code from your instructor. Your new PIN is the one you just chose.">
            <Input
              ref={codeRef}
              name="claim_code"
              className="mono uppercase"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={32}
              value={claimCode}
              onChange={(e) => {
                setClaimCode(e.target.value);
                if (notice?.tone === "error") setNotice(null);
              }}
            />
          </Field>
        ) : (
          <Field
            label="4-digit PIN"
            hint={
              mode === "login"
                ? "The PIN you chose the first time you signed in"
                : mode === "choose"
                  ? "First time here. Pick 4 digits you will remember, not a repeat or a sequence like 1111 or 1234."
                  : "Type the same 4 digits to make sure they are right"
            }
            error={pinError}
          >
            <PinInput
              key={mode}
              ref={pinRef}
              mode={mode === "login" ? "current" : "new"}
              disabled={locked || pending || success}
              success={success}
              onChange={onPinChange}
              onComplete={(v) => {
                if (mode === "login") submitLogin(v);
                else if (mode === "choose") submitChoose(v);
                else submitConfirm(v);
              }}
            />
          </Field>
        )}

        {notice ? (
          <div role={notice.tone === "error" ? "alert" : "status"} className="mt-4">
            <Callout tone={notice.tone === "error" ? "destructive" : "neutral"}>{notice.text}</Callout>
          </div>
        ) : null}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          block
          className="mt-6"
          loading={pending}
          loadingLabel="Signing in…"
          disabled={locked}
        >
          {mode === "choose" ? "Continue" : "Sign in"}
        </Button>
        {mode === "login" || mode === "confirm" ? (
          <p className="mt-3 flex items-center justify-center gap-2 text-small text-ink-2">
            <Icon name="clock" size={16} />
            You stay signed in until midnight tonight
          </p>
        ) : null}
      </form>

      {mode === "login" ? <PinReset studentId={student.id} emphasise={locked} /> : null}
    </>
  );
}

function PinReset({ studentId, emphasise }: { studentId: string; emphasise: boolean }) {
  const [state, setState] = useState<"idle" | "pending" | "sent" | "already" | "error" | "limited">("idle");
  const request = async () => {
    setState("pending");
    try {
      const r = await studentAuth.requestPinReset(studentId);
      setState(r.already_pending ? "already" : "sent");
    } catch (e) {
      setState(isApiError(e, "rate_limited") ? "limited" : "error");
    }
  };
  return (
    <section aria-labelledby="forgot-h" className="mt-9 border-t border-border pb-8 pt-4">
      <h2 id="forgot-h" className="text-h3">
        Forgot your PIN?
      </h2>
      <p className="mb-3 mt-1 text-small text-ink-2">
        Send a reset request to your instructor. Once they reset it, you choose a new PIN here.
      </p>
      <div role="status">
        {state === "sent" ? (
          <StatusLabel tone="success">Reset requested. Your instructor will reset your PIN.</StatusLabel>
        ) : state === "already" ? (
          <StatusLabel tone="success">You already asked for a reset. Your instructor has the request.</StatusLabel>
        ) : null}
      </div>
      {state === "error" || state === "limited" ? (
        <FieldError className="mb-3">
          {state === "limited"
            ? "Too many reset requests. Try again in an hour, or ask your instructor in class."
            : "Couldn’t send the request. Check your connection and try again."}
        </FieldError>
      ) : null}
      {state !== "sent" && state !== "already" ? (
        <Button
          block
          variant={emphasise ? "primary" : "secondary"}
          onClick={request}
          loading={state === "pending"}
          loadingLabel="Sending…"
        >
          {emphasise ? "Ask for a PIN reset" : "Request a PIN reset"}
        </Button>
      ) : null}
    </section>
  );
}
