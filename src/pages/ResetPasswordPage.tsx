import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { withViewTransition } from "@/components/nav/transition";
import { TLink } from "@/components/nav/TLink";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Field } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { AuthShell, PasswordInput } from "@/pages/instructor/AuthShell";

export const MIN_PASSWORD = 12;

/** "type" and any error the email link carried, read before supabase-js tidies the address bar. */
export type LinkInfo = { type: string | null; error: string | null; code: string | null };

export function readLink(loc: { hash: string; search: string }): LinkInfo {
  const h = new URLSearchParams(loc.hash.replace(/^#/, ""));
  const q = new URLSearchParams(loc.search.replace(/^\?/, ""));
  const desc = h.get("error_description") ?? q.get("error_description");
  return {
    type: h.get("type") ?? q.get("type"),
    error: desc ? desc.replace(/\+/g, " ") : h.get("error") ?? q.get("error"),
    code: q.get("code"),
  };
}

// Module scope: runs when this chunk loads, in the same tick the client starts reading the URL.
const arrivedWith = typeof window === "undefined" ? { type: null, error: null, code: null } : readLink(window.location);

/** The password rule, said in words: at least 12 characters, not only spaces. */
export function passwordProblem(pw: string, confirm: string): { field: "password" | "confirm"; message: string } | null {
  if (pw.trim().length === 0) return { field: "password", message: "Enter a new password." };
  if (pw.length < MIN_PASSWORD)
    return { field: "password", message: `Use at least ${MIN_PASSWORD} characters. You have ${pw.length}. A short sentence works well.` };
  if (confirm !== pw) return { field: "confirm", message: "The two passwords are different. Type the same password in both." };
  return null;
}

type Phase = "checking" | "ready" | "invalid" | "done";

/**
 * Set a password from an email link: a password reset, or the first password of a newly
 * invited instructor (`type=invite`; the invite email may land on /instructor/email-verified
 * or the site root, which forwards here). supabase-js reads the session from the link;
 * this page waits for it (PASSWORD_RECOVERY or SIGNED_IN, or a session already stored),
 * then calls `updateUser({ password })` and opens the dashboard.
 */
export default function ResetPasswordPage({ arrival }: { arrival?: "invite" | "recovery" } = {}) {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>(arrivedWith.error ? "invalid" : "checking");
  const [email, setEmail] = useState<string | null>(null);
  const invite = arrivedWith.type === "invite" || (arrival === "invite" && arrivedWith.type !== "recovery");
  const title = invite ? "Choose your password" : "Set a new password";

  useEffect(() => {
    if (arrivedWith.error) return;
    let live = true;
    const accept = (s: Session | null) => {
      if (!live || !s) return false;
      setEmail(s.user.email ?? null);
      setPhase((p) => (p === "checking" ? "ready" : p));
      return true;
    };
    const { data: sub } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, s) => {
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") accept(s);
    });
    (async () => {
      // A PKCE link (?code=) needs an exchange; a hash link is read by the client on its own.
      if (arrivedWith.code) await supabase.auth.exchangeCodeForSession(arrivedWith.code).catch(() => null);
      const { data } = await supabase.auth.getSession();
      if (accept(data.session)) return;
      // No session yet: give the link a moment to be read, then say the link did not work.
      setTimeout(async () => {
        if (!live) return;
        const again = await supabase.auth.getSession();
        if (!accept(again.data.session) && live) setPhase((p) => (p === "checking" ? "invalid" : p));
      }, 2500);
    })();
    return () => {
      live = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return (
    <AuthShell title={title}>
      <p className="text-small font-medium text-ink-2">Instructors</p>
      {phase === "invalid" ? (
        <InvalidLink error={arrivedWith.error} invite={invite} />
      ) : (
        <>
          <h1 className="text-h1 lg:text-title">{title}</h1>
          {phase === "checking" ? (
            <div aria-busy="true" className="mt-2">
              <span role="status" className="sr-only">
                Checking your link…
              </span>
              <Skeleton className="mt-1 h-5 w-4/5" />
              <Skeleton className="mt-8 h-5 w-28" />
              <Skeleton className="mt-2 h-11 w-full" />
              <Skeleton className="mt-6 h-5 w-36" />
              <Skeleton className="mt-2 h-11 w-full" />
              <Skeleton className="mt-6 h-12 w-full" />
            </div>
          ) : (
            <PasswordForm
              email={email}
              invite={invite}
              onSaved={() => withViewTransition(() => navigate("/instructor/dashboard", { replace: true }))}
            />
          )}
        </>
      )}
    </AuthShell>
  );
}

function PasswordForm({ email, invite, onSaved }: { email: string | null; invite: boolean; onSaved: () => void }) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState<ReturnType<typeof passwordProblem>>(null);
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pwRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const long = pw.length >= MIN_PASSWORD;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const p = passwordProblem(pw, confirm);
    setErr(p);
    setServerErr(null);
    if (p) return (p.field === "password" ? pwRef : confirmRef).current?.focus();
    setPending(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (!error) return onSaved();
    setPending(false);
    const code = (error as { code?: string }).code;
    setServerErr(
      code === "same_password"
        ? "That is your current password. Choose a different one."
        : code === "weak_password"
          ? "That password is too easy to guess. Try a longer one, such as a short sentence."
          : error.name === "AuthRetryableFetchError"
            ? "The password was not saved: no connection. Check your connection and try again."
            : error.name === "AuthSessionMissingError" || error.status === 401 || error.status === 403
              ? "This link has expired. Ask for a new link from the sign-in page."
              : "The password was not saved. Try again in a minute.",
    );
  };

  return (
    <>
      <p className="mt-2 text-ink-2">
        {invite ? "Welcome. Choose the password you will sign in with" : "Choose a new password"}
        {email ? (
          <>
            {" "}
            for <b className="font-semibold text-foreground [overflow-wrap:anywhere]">{email}</b>
          </>
        ) : null}
        .
      </p>
      {serverErr ? (
        <div role="alert" className="mt-5">
          <Callout tone="destructive">{serverErr}</Callout>
        </div>
      ) : null}
      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-5 fade-in">
        <Field label="New password" hint={`At least ${MIN_PASSWORD} characters.`} error={err?.field === "password" ? err.message : undefined}>
          <PasswordInput
            ref={pwRef}
            name="new-password"
            autoComplete="new-password"
            value={pw}
            onChange={(e) => {
              setPw(e.target.value);
              if (err) setErr(null);
            }}
          />
        </Field>
        <p aria-live="polite" className="-mt-3 min-h-5">
          {pw && err?.field !== "password" ? (
            long ? (
              <StatusLabel tone="success" icon="check">
                Long enough
              </StatusLabel>
            ) : (
              <span className="tnum text-small text-ink-2">
                {MIN_PASSWORD - pw.length} more {MIN_PASSWORD - pw.length === 1 ? "character" : "characters"} to go
              </span>
            )
          ) : null}
        </p>
        <Field label="Type it again" error={err?.field === "confirm" ? err.message : undefined}>
          <PasswordInput
            ref={confirmRef}
            name="confirm-password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => {
              setConfirm(e.target.value);
              if (err) setErr(null);
            }}
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={pending} loadingLabel="Saving password…">
          {invite ? "Save password and continue" : "Save new password"}
        </Button>
      </form>
    </>
  );
}

function InvalidLink({ error, invite }: { error: string | null; invite: boolean }) {
  const expired = !error || /expired|invalid/i.test(error);
  return (
    <>
      <h1 className="text-h1 lg:text-title">{expired ? "This link has expired" : "This link did not work"}</h1>
      <div className="mt-3 flex flex-col gap-3 text-ink-2">
        <p>
          Email links work once and only for a limited time.{" "}
          {invite
            ? "Send yourself a password link from the sign-in page with the address your invitation went to."
            : "Ask for a new link from the sign-in page, and open the newest email."}
        </p>
        {error && !expired ? <p className="text-small">The link said: {error}</p> : null}
      </div>
      <div className="mt-6 flex flex-col gap-3">
        <TLink to="/instructor" state={{ mode: "reset" }} className={buttonVariants({ variant: "primary", size: "lg", block: true })}>
          Send a new link
        </TLink>
        <TLink to="/instructor" className={buttonVariants({ variant: "secondary", size: "lg", block: true })}>
          Go to sign in
        </TLink>
      </div>
    </>
  );
}
