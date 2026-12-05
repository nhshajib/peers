import { useRef, useState, type FormEvent } from "react";
import { useVault, useVaultDelete, useVaultPut, useVaultReveal, type VaultLabel } from "@/lib/queries/instructor/account";
import { formatShortDate } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input, Textarea } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";
import { PasswordInput } from "@/pages/instructor/AuthShell";
import { accountProblem, type AccountProblem } from "./errors";

const LABEL_RE = /^[\w .:@/-]+$/;

/** Mirrors the edge rule: 1 to 80 characters of letters, digits, spaces and . : @ / - _ */
export function vaultLabelProblem(label: string): string | null {
  const l = label.trim();
  if (!l) return "Give the entry a name, like Supabase service key.";
  if (l.length > 80) return "Use 80 characters or fewer.";
  if (!LABEL_RE.test(l)) return "Use letters, numbers, spaces and . : @ / - _ only.";
  return null;
}

/**
 * Encrypted secrets for running the site (recovery credentials, service keys). Names and dates
 * are listed; a secret is shown only after the password is typed again, and only in the dialog.
 */
export function Vault() {
  const list = useVault(true);
  const del = useVaultDelete();
  const [adding, setAdding] = useState(false);
  const [reveal, setReveal] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const labels = list.data?.labels ?? [];

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h3 ref={heading} tabIndex={-1} className="text-h3 focus:outline-none">
          Saved secrets
        </h3>
        <Button variant="secondary" className="lg:h-9 lg:px-3 lg:text-small" onClick={() => setAdding(true)}>
          <Icon name="plus" size={18} />
          Add a secret
        </Button>
      </div>
      <div className="mt-3" aria-busy={list.isPending || undefined}>
        {list.isError ? (
          <ErrorState onRetry={() => list.refetch()}>{accountProblem(list.error, "The vault did not load. Try again.").message}</ErrorState>
        ) : list.isPending ? (
          <div role="status" aria-label="Loading the vault" className="border-t border-rule-strong">
            {[0, 1].map((i) => (
              <div key={i} className="flex h-16 items-center justify-between border-b border-border">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-9 w-24" />
              </div>
            ))}
          </div>
        ) : labels.length === 0 ? (
          <p className="border-t border-rule-strong pt-4 text-small text-ink-2">The vault is empty. Add the first secret, such as a recovery code for the database.</p>
        ) : (
          <ul role="list" className="border-t border-rule-strong">
            {labels.map((v) => (
              <VaultRow key={v.label} v={v} onReveal={() => setReveal(v.label)} onRemove={() => setRemoving(v.label)} />
            ))}
          </ul>
        )}
      </div>

      {adding ? <AddDialog taken={labels.map((l) => l.label)} onClose={() => setAdding(false)} /> : null}
      {reveal ? <RevealDialog label={reveal} onClose={() => setReveal(null)} /> : null}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Delete “${removing ?? ""}” from the vault?`}
        description="The secret is erased for good. Keep a copy elsewhere if anyone still needs it."
        confirmLabel="Delete secret"
        pendingLabel="Deleting…"
        returnFocus={heading}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await del.mutateAsync(removing);
            toast({ message: `Deleted “${removing}” from the vault.` });
          } catch (e) {
            toast({ message: accountProblem(e, "The secret was not deleted. Try again.").message });
            return false;
          }
        }}
      />
    </div>
  );
}

function VaultRow({ v, onReveal, onRemove }: { v: VaultLabel; onReveal: () => void; onRemove: () => void }) {
  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-semibold [overflow-wrap:anywhere]">{v.label}</p>
        <p className="tnum text-small text-ink-2">
          Added {formatShortDate(v.created_at)}
          {v.last_revealed_at ? `, last shown ${formatShortDate(v.last_revealed_at)}` : ", never shown"}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" className="lg:h-9 lg:px-3 lg:text-small" onClick={onReveal} aria-label={`Show ${v.label}`}>
          <Icon name="eye" size={18} />
          Show
        </Button>
        <Button variant="ghost" className="text-destructive lg:h-9 lg:px-3 lg:text-small" onClick={onRemove} aria-label={`Delete ${v.label}`}>
          <Icon name="close" size={18} />
          Delete
        </Button>
      </div>
    </li>
  );
}

function AddDialog({ taken, onClose }: { taken: string[]; onClose: () => void }) {
  const [label, setLabel] = useState("");
  const [secret, setSecret] = useState("");
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const put = useVaultPut();
  const labelErr = tried ? vaultLabelProblem(label) : null;
  const replaceNote = !labelErr && taken.includes(label.trim());
  const secretErr = tried && !secret.trim() ? "Paste the secret to store." : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (vaultLabelProblem(label) || !secret.trim()) return;
    setProblem(null);
    try {
      await put.mutateAsync({ label: label.trim(), secret });
      toast({ message: `Saved “${label.trim()}” in the vault.` });
      onClose();
    } catch (err) {
      setProblem(accountProblem(err, "The secret was not saved. Try again."));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !put.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogTitle>Add a secret</DialogTitle>
          <DialogDescription>It is encrypted before it is stored. Showing it later asks for your password.</DialogDescription>
          <Field
            className="mt-5"
            label="Name"
            hint={replaceNote ? "An entry with this name exists. Saving replaces its secret." : undefined}
            error={labelErr ?? (problem?.field === "label" ? problem.message : undefined)}
          >
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} autoComplete="off" />
          </Field>
          <Field className="mt-5" label="Secret" error={secretErr ?? undefined}>
            <Textarea value={secret} onChange={(e) => setSecret(e.target.value)} rows={4} maxLength={8000} autoComplete="off" spellCheck={false} className="mono text-small" />
          </Field>
          {problem && problem.field !== "label" ? (
            <div role="alert" className="mt-4">
              <Callout tone="destructive">{problem.message}</Callout>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={put.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={put.isPending} loadingLabel="Saving…">
              Save secret
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RevealDialog({ label, onClose }: { label: string; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [copied, setCopied] = useState(false);
  const reveal = useVaultReveal();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return setProblem({ field: "password", message: "Type your sign-in password." });
    setProblem(null);
    try {
      const r = await reveal.mutateAsync({ label, password });
      setPassword("");
      setSecret(r.secret);
    } catch (err) {
      setProblem(accountProblem(err, "The secret could not be shown. Try again."));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !reveal.isPending && onClose()}>
      <DialogContent>
        {secret === null ? (
          <form onSubmit={submit} noValidate>
            <DialogTitle>Show “{label}”</DialogTitle>
            <DialogDescription>Type your password again. Each time a secret is shown it is recorded.</DialogDescription>
            <Field className="mt-5" label="Your password" error={problem?.field === "password" ? problem.message : undefined}>
              <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" name="password" />
            </Field>
            {problem && problem.field !== "password" ? (
              <div role="alert" className="mt-4">
                <Callout tone="destructive">{problem.message}</Callout>
              </div>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={onClose} disabled={reveal.isPending}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={reveal.isPending} loadingLabel="Checking…">
                Show secret
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>Closing this window hides it again.</DialogDescription>
            <pre className="mono mt-5 max-h-60 overflow-auto whitespace-pre-wrap rounded border border-border bg-paper-2 px-4 py-3 text-small [overflow-wrap:anywhere]">
              {secret}
            </pre>
            <p className="sr-only" aria-live="polite">
              {copied ? "Copied." : ""}
            </p>
            <DialogFooter>
              <Button
                variant="secondary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(secret);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                <Icon name={copied ? "check" : "copy"} size={18} />
                {copied ? "Copied" : "Copy"}
              </Button>
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
