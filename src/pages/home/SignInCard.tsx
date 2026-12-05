import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/http";
import { studentAuth, type RosterName, type StudentAuthResult } from "@/lib/api/student";
import { sk, usePublicSections, useRosterNames } from "@/lib/queries/student";
import { setStudentSession } from "@/lib/session/studentSession";
import { cn } from "@/lib/utils";
import { signInError } from "./signInErrors";
import { withViewTransition } from "@/components/nav/transition";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field, FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { PinInput } from "@/components/ui/PinInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { prefersReducedMotion } from "@/lib/motion";

// Opened rarely: its code loads the first time a student asks for a name fix.
const NameFixDialog = lazy(() => import("./NameFixDialog"));

/**
 * The student sign-in wizard, embedded in the home page (`/`). Steps slide in from the
 * side they come from: 1 section, 2 name, 3 PIN. A claimed account signs in with its
 * PIN; an unclaimed one chooses a PIN twice (and enters a claim code after a reset).
 * A remembered student (this browser signed in before) starts at the PIN step.
 * `location.state.from` (set by the dashboard guard and the session keeper) is where
 * the student lands after signing in; `state.reason` shows the session-ended note.
 *
 * The page owns the one h1; each step's title is an h2 that takes focus when the step
 * changes (not on page load, so the page still reads from its top).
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

export function SignInCard() {
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const state = (location.state ?? {}) as { from?: string; reason?: string };

  const [last] = useState(readLast);
  const [step, setStep] = useState<Step>(last ? "pin" : "section");
  const [dir, setDir] = useState<"forward" | "back" | null>(null);
  const [section, setSection] = useState<Section | null>(last?.section ?? null);
  const [student, setStudent] = useState<RosterName | null>(last?.student ?? null);
  const [success, setSuccess] = useState(false);
  // False until the student moves between steps: nothing grabs focus on page load.
  const [moved, setMoved] = useState(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Focus follows the step: the new heading, so screen readers start at the top of it.
  // The PIN step focuses its own field (so the keyboard opens on phones). On phones the
  // form also rises to the top of the screen once the student is past step 1, so the
  // name list and the PIN cells have the room above the keyboard.
  useEffect(() => {
    if (!moved) return;
    if (step !== "pin") headingRef.current?.focus({ preventScroll: true });
    const el = rootRef.current;
    if (el && step !== "section" && window.innerWidth < 1024 && el.getBoundingClientRect().top > 8) {
      el.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }
  }, [step, moved]);

  // Steps slide in from the side they come from (transform and opacity, 280 ms).
  const go = (next: Step, back = false) => {
    setMoved(true);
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
    // data-rise: the page gives the form a full screen of room on phones (see Landing).
    <div ref={rootRef} data-rise={moved || undefined} className="scroll-mt-3">
      {state.reason === "session_expired" ? (
        <Callout className="mb-5" icon="clock">
          Your session ended. Sign in again to pick up where you left off.
        </Callout>
      ) : null}

      <Progress
        step={stepNo}
        onBack={step !== "section" ? () => go(step === "pin" ? "name" : "section", true) : undefined}
        backLabel={step === "name" ? "Back to section" : "Back to name"}
      />

      <div className="overflow-x-clip">
        <div key={step} className={cn(dir === "forward" && "pf-step-in", dir === "back" && "pf-step-in-back")}>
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
              focusOnArrival={moved}
              onChangeSection={() => go("section", true)}
              onChangeName={() => go("name", true)}
              onSignedIn={onSignedIn}
            />
          ) : (
            <SectionStep headingRef={headingRef} value={section} onContinue={(s) => { setSection(s); go("name"); }} />
          )}
        </div>
      </div>
    </div>
  );
}

const STEP_NAMES = ["Section", "Name", "PIN"];

/**
 * "Student sign in" with a back button once past step 1, "Step 2 of 3" (and the step's
 * name for screen readers) and three segments; the current one fills (transform only).
 */
function Progress({ step, onBack, backLabel }: { step: number; onBack?: () => void; backLabel: string }) {
  return (
    <div className="mb-5">
      <div className="flex min-h-11 items-center gap-1">
        {onBack ? <IconButton icon="chevron-left" aria-label={backLabel} className="-ml-3" onClick={onBack} /> : null}
        <p className="text-small font-semibold">Student sign in</p>
        <p className="tnum ml-auto text-label font-medium text-ink-2">
          Step {step} of 3<span className="sr-only">, {STEP_NAMES[step - 1]}</span>
        </p>
      </div>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <span key={i} className="h-1 overflow-hidden bg-border">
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
      <h2 ref={headingRef} tabIndex={-1} className="font-display text-h1 outline-none">
        Choose your section
      </h2>
      <form onSubmit={submit} className="mt-4" noValidate>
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
        "has-[:checked]:rounded has-[:checked]:border-b-transparent has-[:checked]:bg-card has-[:checked]:ring-1 has-[:checked]:ring-inset has-[:checked]:ring-foreground",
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
  const asked = useRef(false);
  if (correction) asked.current = true;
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
      <h2 ref={headingRef} tabIndex={-1} className="font-display text-h1 outline-none">
        Find your name
      </h2>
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
              onPointerEnter={() => void import("./NameFixDialog")}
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

      {/* Mounted from the first open on, so it can animate closed. */}
      {asked ? (
        <Suspense fallback={null}>
          <NameFixDialog
            open={correction}
            onOpenChange={setCorrection}
            section={section}
            typed={query.trim()}
            onSent={() => {
              setCorrection(false);
              setSent(true);
            }}
          />
        </Suspense>
      ) : null}
    </>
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
  focusOnArrival = true,
}: {
  section: Section;
  student: RosterName;
  onChangeSection: () => void;
  onChangeName: () => void;
  onSignedIn: (r: StudentAuthResult) => void;
  success?: boolean;
  /** False when the page opens at this step (a remembered student): no focus grab on load. */
  focusOnArrival?: boolean;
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

  // Focus: the PIN field (or claim code) on arrival and on each mode change, so the keyboard
  // opens on phones. Not on page load: the home page then reads from its headline.
  const arrived = useRef(focusOnArrival);
  useEffect(() => {
    if (!arrived.current) {
      arrived.current = true;
      return;
    }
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
      <h2 ref={headingRef} tabIndex={-1} className="font-display text-h1 outline-none">
        {title}
      </h2>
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
    <section aria-labelledby="forgot-h" className="mt-8 border-t border-border pt-4">
      <h3 id="forgot-h" className="text-h3">
        Forgot your PIN?
      </h3>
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
