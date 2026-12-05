import { useRef, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Field } from "@/components/ui/Field";
import { toast } from "@/components/ui/Toast";
import { PasswordInput } from "@/pages/instructor/AuthShell";
import { MIN_PASSWORD, newPasswordProblem, passwordChangeProblem } from "./errors";

/** New password twice, at least 12 characters; supabase.auth.updateUser keeps this session signed in. */
export function PasswordForm({ email }: { email: string | null }) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState<ReturnType<typeof newPasswordProblem>>(null);
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pwRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const dirty = pw.length > 0 || confirm.length > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const p = newPasswordProblem(pw, confirm);
    setErr(p);
    setServerErr(null);
    if (p) return (p.field === "password" ? pwRef : confirmRef).current?.focus();
    setPending(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setPending(false);
    if (error) return setServerErr(passwordChangeProblem(error));
    setPw("");
    setConfirm("");
    toast({ message: "Changed your password. Use it the next time you sign in." });
  };

  return (
    <form onSubmit={submit} noValidate className="flex max-w-[480px] flex-col gap-5">
      {/* lets password managers attach the new password to the right account */}
      <input type="email" name="username" autoComplete="username" value={email ?? ""} readOnly hidden />
      <Field label="New password" hint={`At least ${MIN_PASSWORD} characters. A short sentence works well.`} error={err?.field === "password" ? err.message : undefined}>
        <PasswordInput ref={pwRef} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" name="new-password" />
      </Field>
      <Field label="Type it again" error={err?.field === "confirm" ? err.message : undefined}>
        <PasswordInput ref={confirmRef} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" name="confirm-password" />
      </Field>
      {serverErr ? (
        <div role="alert">
          <Callout tone="destructive">{serverErr}</Callout>
        </div>
      ) : null}
      <div>
        <Button type="submit" variant={dirty ? "primary" : "secondary"} loading={pending} loadingLabel="Changing…">
          Change password
        </Button>
      </div>
    </form>
  );
}
