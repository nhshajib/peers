import { pendingFactor, verifyCode } from "@/lib/mfa";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { instructorAuth } from "@/lib/api/instructor";
import { cn } from "@/lib/utils";
import { withViewTransition } from "@/components/nav/transition";
import { TLink } from "@/components/nav/TLink";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { AuthShell, PasswordInput } from "./AuthShell";
import { afterSignIn, backupCodeProblem, loginProblem, type LoginProblem } from "./loginErrors";

type Mode = "signin" | "reset" | "backup" | "mfa";
type NavState = { from?: string; reason?: "session_expired" | "signed_out" | "password_set" | "idle"; mode?: Mode } | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * /instructor: email and password through the instructor-auth proxy (rate limits and
 * lockout live server-side), with the two side paths an instructor may need: a reset
 * link by email and a backup code that removes two-step sign-in.
 */
export default function InstructorLogin() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as NavState) ?? null;
  const [mode, setMode] = useState<Mode>(state?.mode ?? "signin");
  const [email, setEmail] = useState("");
  const [factor, setFactor] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  // Already signed in on this browser: straight to the dashboard.
  useEffect(() => {
    let live = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!live || !data.session) return;
        void pendingFactor().then((f) => {
          if (!live) return;
          if (f) {
            setFactor(f);
            setMode("mfa");
          } else navigate(afterSignIn(state?.from), { replace: true });
        });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // run once on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Moving between sign in, reset and backup code: focus the new heading.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [mode]);

  const title =
    mode === "signin" ? "Instructor sign in" : mode === "reset" ? "Reset your password" : mode === "mfa" ? "Enter your sign-in code" : "Use a backup code";
  const done = () => withViewTransition(() => navigate(afterSignIn(state?.from), { replace: true }));

  return (
    <AuthShell title={title}>
      <div key={mode} className={cn(!first.current && "pf-step-in")}>
        {mode === "signin" ? (
          <SignInForm
            headingRef={headingRef}
            email={email}
            setEmail={setEmail}
            notice={state?.reason}
            onReset={() => setMode("reset")}
            onBackup={() => setMode("backup")}
            onSignedIn={async () => {
              const f = await pendingFactor();
              if (f) {
                setFactor(f);
                setMode("mfa");
              } else done();
            }}
          />
        ) : mode === "mfa" ? (
          <MfaForm
            headingRef={headingRef}
            factorId={factor}
            onVerified={done}
            onBackup={async () => {
              await supabase.auth.signOut({ scope: "local" }).catch(() => {});
              setMode("backup");
            }}
            onCancel={async () => {
              await supabase.auth.signOut({ scope: "local" }).catch(() => {});
              setMode("signin");
            }}
          />
        ) : mode === "reset" ? (
          <ResetForm headingRef={headingRef} email={email} setEmail={setEmail} onBack={() => setMode("signin")} />
        ) : (
          <BackupForm headingRef={headingRef} email={email} setEmail={setEmail} onBack={() => setMode("signin")} />
        )}
      </div>
    </AuthShell>
  );
}

type FormProps = {
  headingRef: React.RefObject<HTMLHeadingElement>;
  email: string;
  setEmail: (v: string) => void;
};

function Heading({ headingRef, children }: { headingRef: FormProps["headingRef"]; children: ReactNode }) {
  return (
    <h1 ref={headingRef} tabIndex={-1} className="text-h1 outline-none lg:text-title">
      {children}
    </h1>
  );
}

/** The error callout: a headline, then what to do. Announced as an alert. */
function ProblemCallout({ problem, action }: { problem: LoginProblem; action?: ReactNode }) {
  return (
    <div role="alert" className="mt-5">
      <Callout tone="destructive" action={action}>
        <b className="font-semibold">{problem.title}.</b> {problem.body}
      </Callout>
    </div>
  );
}

const linkButton =
  "inline-flex min-h-11 items-center font-medium text-foreground underline decoration-1 underline-offset-[3px] hover:decoration-2";

function SignInForm({
  headingRef,
  email,
  setEmail,
  notice,
  onReset,
  onBackup,
  onSignedIn,
}: FormProps & { notice?: NonNullable<NavState>["reason"]; onReset: () => void; onBackup: () => void; onSignedIn: () => void }) {
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<LoginProblem | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const em = email.trim();
    const eErr = !em ? "Enter your email address." : !EMAIL_RE.test(em) ? "Enter a full email address, like name@university.edu." : null;
    const pErr = !password ? "Enter your password." : null;
    setEmailError(eErr);
    setPasswordError(pErr);
    setProblem(null);
    if (eErr) return emailRef.current?.focus();
    if (pErr) return passwordRef.current?.focus();

    setPending(true);
    try {
      await instructorAuth.login(em, password);
      onSignedIn();
    } catch (err) {
      const p = loginProblem(err);
      setProblem(p);
      setPending(false);
      if (p.field === "password") {
        setPassword("");
        passwordRef.current?.focus();
      } else if (p.field === "email") emailRef.current?.focus();
    }
  };

  return (
    <>
      <Heading headingRef={headingRef}>Instructor sign in</Heading>
      <p className="mt-2 text-ink-2">Use the email address your invitation was sent to.</p>

      {notice === "session_expired" && !problem ? (
        <Callout className="mt-5" icon="clock">
          Your session ended. Sign in again to pick up where you left off.
        </Callout>
      ) : notice === "idle" && !problem ? (
        <Callout className="mt-5" icon="clock">
          You were signed out after 25 minutes without activity, to keep student records private. Sign in again to continue.
        </Callout>
      ) : notice === "signed_out" && !problem ? (
        <p role="status" className="mt-5">
          <StatusLabel tone="success">You are signed out on this browser.</StatusLabel>
        </p>
      ) : notice === "password_set" && !problem ? (
        <p role="status" className="mt-5">
          <StatusLabel tone="success">Password saved. Sign in with it now.</StatusLabel>
        </p>
      ) : null}

      {problem ? (
        <ProblemCallout
          problem={problem}
          action={
            problem.offerReset ? (
              <button type="button" onClick={onReset} className="font-semibold underline underline-offset-[3px]">
                Reset password
              </button>
            ) : undefined
          }
        />
      ) : null}

      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-5">
        <Field label="Email" error={emailError ?? undefined}>
          <Input
            ref={emailRef}
            type="email"
            name="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="off"
            spellCheck={false}
            value={email}
            invalid={!!emailError || problem?.field === "email"}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError(null);
            }}
          />
        </Field>
        <Field label="Password" error={passwordError ?? undefined}>
          <PasswordInput
            ref={passwordRef}
            name="password"
            autoComplete="current-password"
            value={password}
            aria-invalid={!!passwordError || problem?.field === "password" || undefined}
            onChange={(e) => {
              setPassword(e.target.value);
              if (passwordError) setPasswordError(null);
            }}
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={pending} loadingLabel="Signing in…">
          Sign in
        </Button>
      </form>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-5 text-small">
        <button type="button" onClick={onReset} className={linkButton}>
          Forgot password
        </button>
        <button type="button" onClick={onBackup} className={linkButton}>
          Use a backup code
        </button>
      </div>

      <p className="mt-8 border-t border-border pt-4 text-small text-ink-2">
        A student?{" "}
        <TLink to="/" className="font-medium text-foreground underline underline-offset-[3px]">
          Go to the student home page
        </TLink>{" "}
        and sign in with your PIN.
      </p>
    </>
  );
}

function ResetForm({ headingRef, email, setEmail, onBack }: FormProps & { onBack: () => void }) {
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const em = email.trim();
    const err = !em ? "Enter your email address." : !EMAIL_RE.test(em) ? "Enter a full email address, like name@university.edu." : null;
    setError(err);
    setOffline(false);
    if (err) return emailRef.current?.focus();
    setPending(true);
    try {
      const { error: authErr } = await supabase.auth.resetPasswordForEmail(em, {
        redirectTo: `${window.location.origin}/instructor/reset-password`,
      });
      // Only a dropped connection is reported. Every other answer gets the same neutral
      // confirmation, so the page never reveals whether an account exists.
      if (authErr && (authErr.name === "AuthRetryableFetchError" || authErr.status === 0)) setOffline(true);
      else setSentTo(em);
    } catch {
      setOffline(true);
    } finally {
      setPending(false);
    }
  };

  if (sentTo) {
    return (
      <>
        <Heading headingRef={headingRef}>Check your email</Heading>
        <div role="status" className="mt-4 flex flex-col gap-3 text-ink-2">
          <p>
            If an instructor account uses <b className="font-semibold text-foreground [overflow-wrap:anywhere]">{sentTo}</b>, a link to
            choose a new password is on its way.
          </p>
          <p>Open it on this device. If nothing arrives in a few minutes, check the spam folder, then try again.</p>
        </div>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button variant="secondary" size="lg" onClick={onBack}>
            Back to sign in
          </Button>
          <Button variant="ghost" size="lg" onClick={() => setSentTo(null)}>
            Send another link
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <Heading headingRef={headingRef}>Reset your password</Heading>
      <p className="mt-2 text-ink-2">We email you a link. It opens a page where you choose a new password.</p>
      {offline ? (
        <ProblemCallout problem={{ code: "network_error", title: "No connection", body: "The request did not reach the server. Check your connection and try again." }} />
      ) : null}
      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-5">
        <Field label="Email" error={error ?? undefined}>
          <Input
            ref={emailRef}
            type="email"
            name="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="off"
            spellCheck={false}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={pending} loadingLabel="Sending link…">
          Send reset link
        </Button>
      </form>
      <button type="button" onClick={onBack} className={cn(linkButton, "mt-3 text-small")}>
        Back to sign in
      </button>
    </>
  );
}

function BackupForm({ headingRef, email, setEmail, onBack }: FormProps & { onBack: () => void }) {
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<LoginProblem | null>(null);
  const [done, setDone] = useState(false);
  const [fieldErr, setFieldErr] = useState<{ email?: string; code?: string }>({});
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const em = email.trim();
    const c = code.trim();
    const errs = {
      email: !em ? "Enter your email address." : !EMAIL_RE.test(em) ? "Enter a full email address, like name@university.edu." : undefined,
      code: !c ? "Enter one of your backup codes." : undefined,
    };
    setFieldErr(errs);
    setProblem(null);
    if (errs.email) return emailRef.current?.focus();
    if (errs.code) return codeRef.current?.focus();
    setPending(true);
    try {
      await instructorAuth.redeemBackupCode(em, c);
      setDone(true);
    } catch (err) {
      const p = backupCodeProblem(err);
      setProblem(p);
      if (p.field === "code") codeRef.current?.focus();
    } finally {
      setPending(false);
    }
  };

  if (done) {
    return (
      <>
        <Heading headingRef={headingRef}>Two-step sign-in removed</Heading>
        <div role="status" className="mt-4 flex flex-col gap-3 text-ink-2">
          <p>Your authenticator is no longer linked to this account, and the backup code is used up.</p>
          <p>Sign in with your password, then set up two-step sign-in again from your profile.</p>
        </div>
        <Button variant="primary" size="lg" block className="mt-6" onClick={onBack}>
          Sign in
        </Button>
      </>
    );
  }

  return (
    <>
      <Heading headingRef={headingRef}>Use a backup code</Heading>
      <p className="mt-2 text-ink-2">
        Lost your authenticator app? One of the backup codes you saved removes two-step sign-in, so you can sign in with your
        password again.
      </p>
      {problem ? <ProblemCallout problem={problem} /> : null}
      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-5">
        <Field label="Email" error={fieldErr.email}>
          <Input
            ref={emailRef}
            type="email"
            name="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="off"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="Backup code" hint="Each code works once." error={fieldErr.code}>
          <Input
            ref={codeRef}
            type="text"
            name="backup-code"
            autoComplete="one-time-code"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="mono"
            value={code}
            invalid={!!fieldErr.code || problem?.field === "code"}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={pending} loadingLabel="Checking code…">
          Use backup code
        </Button>
      </form>
      <button type="button" onClick={onBack} className={cn(linkButton, "mt-3 text-small")}>
        Back to sign in
      </button>
    </>
  );
}

/** Second step: the 6-digit code from the authenticator app (session is upgraded to aal2). */
function MfaForm({
  headingRef,
  factorId,
  onVerified,
  onBackup,
  onCancel,
}: {
  headingRef: FormProps["headingRef"];
  factorId: string | null;
  onVerified: () => void;
  onBackup: () => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const c = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(c)) {
      setError("Enter the 6 digits your authenticator app shows.");
      return ref.current?.focus();
    }
    setPending(true);
    setError(null);
    // Arriving by redirect, the factor may still be loading; look it up now if so.
    const id = factorId ?? (await pendingFactor());
    if (!id) {
      setPending(false);
      return setError("Sign in again to continue.");
    }
    const r = await verifyCode(id, c);
    setPending(false);
    if (r === "ok") return onVerified();
    setCode("");
    setError(r === "wrong" ? "That code did not match. Codes change every 30 seconds, so use the one showing now." : "Couldn’t check the code. Check your connection and try again.");
    ref.current?.focus();
  };

  return (
    <>
      <Heading headingRef={headingRef}>Enter your sign-in code</Heading>
      <p className="mt-2 text-ink-2">Open your authenticator app and type the 6-digit code for PeerFeedback.</p>
      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-5">
        <Field label="Code" error={error ?? undefined}>
          <Input
            ref={ref}
            autoFocus
            type="text"
            name="totp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            className="mono tracking-[0.2em]"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={pending} loadingLabel="Checking…">
          Continue
        </Button>
      </form>
      <div className="mt-4 flex flex-wrap gap-x-6">
        <button type="button" className={linkButton} onClick={onBackup}>
          Lost your authenticator? Use a backup code
        </button>
        <button type="button" className={linkButton} onClick={onCancel}>
          Sign in as someone else
        </button>
      </div>
    </>
  );
}
