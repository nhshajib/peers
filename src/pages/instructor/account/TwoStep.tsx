import { useEffect, useRef, useState, type FormEvent } from "react";
import { cancelEnroll, startEnroll, totpStatus, turnOff, verifyCode, type TotpStatus } from "@/lib/mfa";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { toast } from "@/components/ui/Toast";

type Setup = { factorId: string; qr: string; secret: string };

/**
 * Two-step sign-in with an authenticator app (TOTP). Setting it up shows a QR code and the
 * same key as text, then asks for one code to confirm. Once on, every sign-in asks for a code,
 * and the server refuses instructor actions until it is entered.
 */
export function TwoStep({ onEnabled }: { onEnabled?: () => void }) {
  const [status, setStatus] = useState<TotpStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [starting, setStarting] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  const load = () =>
    totpStatus()
      .then((s) => {
        setStatus(s);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  useEffect(() => {
    void load();
  }, []);

  const begin = async () => {
    setStarting(true);
    setError(null);
    try {
      setSetup(await startEnroll());
      setCode("");
      requestAnimationFrame(() => codeRef.current?.focus());
    } catch {
      setError("Couldn’t start the setup. Try again.");
    } finally {
      setStarting(false);
    }
  };

  const confirm = async (e: FormEvent) => {
    e.preventDefault();
    if (!setup || checking) return;
    const c = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(c)) {
      setError("Enter the 6 digits your app shows for PeerFeedback.");
      return codeRef.current?.focus();
    }
    setChecking(true);
    const r = await verifyCode(setup.factorId, c);
    setChecking(false);
    if (r !== "ok") {
      setCode("");
      setError(
        r === "wrong"
          ? "That code did not match. Use the code showing now; it changes every 30 seconds."
          : "Couldn’t check the code. Try again.",
      );
      return codeRef.current?.focus();
    }
    setSetup(null);
    toast({ message: "Turned on two-step sign-in. Create backup codes next, in case you lose your phone." });
    await load();
    onEnabled?.();
  };

  const abandon = async () => {
    if (setup) await cancelEnroll(setup.factorId).catch(() => {});
    setSetup(null);
    setError(null);
  };

  if (failed) {
    return (
      <Callout tone="warning">
        Couldn’t check two-step sign-in.{" "}
        <button type="button" className="font-medium underline underline-offset-[3px]" onClick={() => void load()}>
          Try again
        </button>
      </Callout>
    );
  }
  if (!status) return <Skeleton className="h-11 w-56" />;

  if (status.enabled && status.factorId) {
    const id = status.factorId;
    return (
      <div className="max-w-[480px]">
        <StatusLabel tone="success">On. Every sign-in asks for a code from your authenticator app.</StatusLabel>
        <div className="mt-4">
          <Button variant="secondary" onClick={() => setConfirmOff(true)}>
            Turn off two-step sign-in
          </Button>
        </div>
        <ConfirmDialog
          open={confirmOff}
          onOpenChange={setConfirmOff}
          title="Turn off two-step sign-in?"
          description="Signing in will need only your password again. Your backup codes stop mattering until you turn it back on."
          confirmLabel="Turn off"
          onConfirm={async () => {
            try {
              await turnOff(id);
              toast({ message: "Turned off two-step sign-in." });
              await load();
              return true;
            } catch {
              toast({ message: "Two-step sign-in is still on. Sign in again, then try once more." });
              return false;
            }
          }}
        />
      </div>
    );
  }

  if (!setup) {
    return (
      <div className="max-w-[480px]">
        <p className="text-ink-2">Off. Sign-in needs only your password.</p>
        {error ? (
          <p role="alert" className="mt-2 text-small text-destructive">
            {error}
          </p>
        ) : null}
        <Button variant="secondary" className="mt-4" loading={starting} loadingLabel="Starting…" onClick={begin}>
          Set up two-step sign-in
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={confirm} noValidate className="max-w-[520px]">
      <ol className="flex flex-col gap-4 text-body">
        <li>
          <b className="font-semibold">1.</b> Open an authenticator app on your phone (for example Google Authenticator, Microsoft
          Authenticator or 1Password) and scan this code.
          <div className="mt-3 inline-block rounded-lg border border-border bg-white p-3">
            <img src={setup.qr} alt="QR code to add PeerFeedback to your authenticator app" width={176} height={176} />
          </div>
          <p className="mt-2 text-small text-ink-2">
            Can’t scan? Enter this key instead: <span className="mono select-all break-all text-foreground">{setup.secret}</span>
          </p>
        </li>
        <li>
          <b className="font-semibold">2.</b> Type the 6-digit code the app now shows.
          <Field label="Code" error={error ?? undefined} className="mt-2 max-w-[220px]">
            <Input
              ref={codeRef}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              className="mono tracking-[0.2em]"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
            />
          </Field>
        </li>
      </ol>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="submit" variant="primary" loading={checking} loadingLabel="Checking…">
          Turn on
        </Button>
        <Button variant="secondary" onClick={() => void abandon()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
