import { useRef, useState, type FormEvent } from "react";
import {
  PROVIDERS,
  providerName,
  useDeleteKey,
  useModels,
  useSaveKey,
  useUpdateProfile,
  type Profile,
  type Provider,
} from "@/lib/queries/instructor/account";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { toast } from "@/components/ui/Toast";
import { PasswordInput } from "@/pages/instructor/AuthShell";
import { accountProblem, type AccountProblem } from "./errors";
import { Select } from "./SettingsSection";

const where: Record<Provider, string> = {
  gemini: "Create one in Google AI Studio, under Get API key.",
  openrouter: "Create one at openrouter.ai, under Keys.",
  groq: "Create one in the GroqCloud console, under API Keys.",
};

/** The saved order, with any provider it does not name added at the end. */
export function providerOrder(saved: Profile["ai_provider_order"]): Provider[] {
  const head = (saved ?? []).filter((p): p is Provider => (PROVIDERS as readonly string[]).includes(p));
  return [...new Set([...head, ...PROVIDERS])];
}

export function moveProvider(order: Provider[], p: Provider, by: -1 | 1): Provider[] {
  const i = order.indexOf(p);
  const j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** "*abcd" -> "abcd": the only part of a key the server ever returns. */
export const hintDigits = (hint: string | null) => (hint ?? "").replace(/^\*+/, "");

type Open = { kind: "key" | "model" | "remove"; provider: Provider } | null;

/**
 * Coaching insights call the providers with the instructor's own keys, tried in this order.
 * A saved key is never shown again: only its provider and last four characters.
 */
export function AiKeys({ profile }: { profile: Profile }) {
  const order = providerOrder(profile.ai_provider_order);
  const keys = new Map(profile.ai_keys.map((k) => [k.provider, k]));
  const models = profile.ai_models ?? {};
  const [open, setOpen] = useState<Open>(null);
  const update = useUpdateProfile();
  const del = useDeleteKey();
  const [orderProblem, setOrderProblem] = useState<string | null>(null);
  const rowRefs = useRef<Partial<Record<Provider, HTMLLIElement | null>>>({});

  const move = async (p: Provider, by: -1 | 1) => {
    const next = moveProvider(order, p, by);
    setOrderProblem(null);
    try {
      await update.mutateAsync({ ai_provider_order: next });
      toast({ message: `Moved ${providerName[p]} to ${ordinal(next.indexOf(p) + 1)} place.` });
    } catch (e) {
      setOrderProblem(accountProblem(e, "The order was not saved. Try again.").message);
    }
  };

  return (
    <div>
      {orderProblem ? (
        <div role="alert" className="mb-4">
          <Callout tone="destructive">{orderProblem}</Callout>
        </div>
      ) : null}
      <ol aria-label="AI providers, in the order they are tried" className="border-t border-rule-strong">
        {order.map((p, i) => {
          const k = keys.get(p);
          return (
            <li
              key={p}
              ref={(el) => {
                rowRefs.current[p] = el;
              }}
              tabIndex={-1}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 border-b border-border py-4 focus:outline-none sm:grid-cols-[28px_minmax(0,1fr)_auto]"
            >
              <span aria-hidden="true" className="tnum hidden pt-0.5 font-display text-h2 text-ink-2 sm:block">
                {i + 1}
              </span>
              <div className="min-w-0">
                <h3 className="text-h3">
                  <span className="sr-only">{ordinal(i + 1)}: </span>
                  {providerName[p]}
                </h3>
                {k ? (
                  <StatusLabel tone="success" className="mt-1">
                    Key saved, ends in <span className="mono tnum">{hintDigits(k.key_hint)}</span>
                  </StatusLabel>
                ) : (
                  <p className="mt-1 text-small text-muted-foreground">No key. This provider is skipped.</p>
                )}
                {k ? (
                  <p className="mt-0.5 text-small text-ink-2 [overflow-wrap:anywhere]">Model: {models[p] || "provider default"}</p>
                ) : null}
              </div>
              <div className="flex items-start gap-0.5">
                <IconButton
                  icon="chevron-down"
                  className="[&>svg]:rotate-180"
                  aria-label={`Try ${providerName[p]} earlier`}
                  disabled={i === 0 || update.isPending}
                  onClick={() => void move(p, -1)}
                />
                <IconButton
                  icon="chevron-down"
                  aria-label={`Try ${providerName[p]} later`}
                  disabled={i === order.length - 1 || update.isPending}
                  onClick={() => void move(p, 1)}
                />
              </div>
              <div className="col-span-2 flex flex-wrap gap-2 sm:col-start-2">
                <Button variant="secondary" size="md" className="lg:h-9 lg:px-3 lg:text-small" onClick={() => setOpen({ kind: "key", provider: p })}>
                  {k ? "Replace key" : "Add key"}
                </Button>
                {k ? (
                  <>
                    <Button variant="secondary" size="md" className="lg:h-9 lg:px-3 lg:text-small" onClick={() => setOpen({ kind: "model", provider: p })}>
                      Choose model
                    </Button>
                    <Button variant="link" className="text-destructive lg:h-9" onClick={() => setOpen({ kind: "remove", provider: p })}>
                      <Icon name="close" size={16} />
                      Remove key
                    </Button>
                  </>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      {open?.kind === "key" ? (
        <KeyDialog provider={open.provider} replacing={keys.has(open.provider)} onClose={() => setOpen(null)} />
      ) : null}
      {open?.kind === "model" ? (
        <ModelDialog provider={open.provider} profile={profile} onClose={() => setOpen(null)} />
      ) : null}
      <ConfirmDialog
        open={open?.kind === "remove"}
        onOpenChange={(o) => !o && setOpen(null)}
        title={open ? `Remove your ${providerName[open.provider]} key?` : ""}
        description="Coaching insights stop using this provider until you add a key again. The key is deleted from PeerFeedback, not from your provider account."
        confirmLabel="Remove key"
        pendingLabel="Removing…"
        onConfirm={async () => {
          if (!open) return;
          const p = open.provider;
          try {
            await del.mutateAsync(p);
            toast({ message: `Removed your ${providerName[p]} key.` });
            rowRefs.current[p]?.focus();
          } catch (e) {
            toast({ message: accountProblem(e, `The ${providerName[p]} key was not removed. Try again.`).message });
            return false;
          }
        }}
      />
    </div>
  );
}

function ordinal(n: number) {
  return n === 1 ? "first" : n === 2 ? "second" : n === 3 ? "third" : `${n}th`;
}

function KeyDialog({ provider, replacing, onClose }: { provider: Provider; replacing: boolean; onClose: () => void }) {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const save = useSaveKey();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const key = value.trim();
    if (key.length < 8) return setProblem({ field: "key", message: "Paste the whole key. Keys are at least 8 characters." });
    if (/\s/.test(key)) return setProblem({ field: "key", message: "Keys have no spaces. Copy the key again from your provider." });
    setProblem(null);
    try {
      const r = await save.mutateAsync({ provider, key });
      setValue("");
      toast({ message: `Saved your ${providerName[provider]} key, ending in ${hintDigits(r.key_hint)}.` });
      onClose();
    } catch (err) {
      setProblem(accountProblem(err, "The key was not saved. Try again."));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogTitle>{replacing ? `Replace your ${providerName[provider]} key` : `Add a ${providerName[provider]} key`}</DialogTitle>
          <DialogDescription>
            The key is encrypted before it is stored and is never shown again; only its last four characters are.
            {replacing ? " The new key replaces the old one." : ""}
          </DialogDescription>
          <Field label="API key" hint={where[provider]} error={problem?.field === "key" ? problem.message : undefined} className="mt-5">
            <PasswordInput value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" name={`${provider}-key`} />
          </Field>
          {problem && problem.field !== "key" ? (
            <div role="alert" className="mt-4">
              <Callout tone="destructive">{problem.message}</Callout>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending} loadingLabel="Saving…">
              Save key
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ModelDialog({ provider, profile, onClose }: { provider: Provider; profile: Profile; onClose: () => void }) {
  const list = useModels(provider, true);
  const current = profile.ai_models?.[provider] ?? "";
  const [choice, setChoice] = useState(current);
  const [problem, setProblem] = useState<string | null>(null);
  const update = useUpdateProfile();
  const models = list.data?.models ?? [];
  // keep a saved model selectable even when the provider no longer lists it
  const options = current && !models.some((m) => m.id === current) ? [{ id: current, name: current }, ...models] : models;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setProblem(null);
    const next = { ...(profile.ai_models ?? {}) };
    if (choice) next[provider] = choice;
    else delete next[provider];
    try {
      await update.mutateAsync({ ai_models: next });
      toast({ message: choice ? `${providerName[provider]} now uses ${choice}.` : `${providerName[provider]} now uses its default model.` });
      onClose();
    } catch (err) {
      setProblem(accountProblem(err, "The model was not saved. Try again.").message);
    }
  };

  const loadProblem = list.isError ? accountProblem(list.error, "The model list did not load. Try again.").message : null;

  return (
    <Dialog open onOpenChange={(o) => !o && !update.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={save} noValidate>
          <DialogTitle>Choose a {providerName[provider]} model</DialogTitle>
          <DialogDescription>The list comes from {providerName[provider]} using your saved key.</DialogDescription>
          <div className="mt-5" aria-busy={list.isPending || undefined}>
            {list.isPending ? (
              <div role="status" aria-label="Loading models">
                <Skeleton className="h-5 w-16" />
                <Skeleton className="mt-2 h-11 w-full" />
              </div>
            ) : loadProblem ? (
              <div role="alert">
                <Callout
                  tone="destructive"
                  action={
                    <Button variant="link" onClick={() => void list.refetch()}>
                      Try again
                    </Button>
                  }
                >
                  {loadProblem}
                </Callout>
              </div>
            ) : (
              <Field label="Model" hint={`${models.length} available.`}>
                <Select value={choice} onChange={(e) => setChoice(e.target.value)}>
                  <option value="">Provider default</option>
                  {options.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {problem ? (
            <div role="alert" className="mt-4">
              <Callout tone="destructive">{problem}</Callout>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={update.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={list.isPending || !!loadProblem || choice === current} loading={update.isPending} loadingLabel="Saving…">
              Save model
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
