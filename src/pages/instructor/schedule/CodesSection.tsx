import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { formatDate, plural, speechName } from "@/lib/format";
import { serverNow } from "@/lib/serverClock";
import type { SpeechType } from "@/lib/api/instructor";
import type { CodeRow, PresenterRow, useScheduleActions } from "@/lib/queries/instructor/schedule";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { ErrorState } from "@/components/ui/ErrorState";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Table, TableFooter, TableFrame, TableScroll, TBody, Td, Th, THead, Tr } from "@/components/ui/Table";
import { toast } from "@/components/ui/Toast";
import { errorCode, problemText } from "../scheduleFeedbackErrors";
import { codeState, codeUntil, copyCode, NativeSelect, spell } from "./parts";

type Actions = ReturnType<typeof useScheduleActions>;
export type CodeIntent = { kind: "regenerate" | "deactivate"; code: CodeRow } | { kind: "create"; date?: string; typeId?: string } | null;

/** Every submit code of the section, newest day first, with its own actions. */
export function CodesSection({
  codes,
  loading,
  failed,
  onRetry,
  today,
  onIntent,
  actions,
}: {
  codes: CodeRow[] | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => unknown;
  today: string | null;
  onIntent: (i: CodeIntent) => void;
  actions: Actions;
}) {
  const now = serverNow();
  const list = codes ?? [];
  const fromSchedule = async () => {
    try {
      const r = await actions.codesFromSchedule.mutateAsync();
      toast({
        message: r.created
          ? `Made ${plural(r.created, "submit code")} for published days.`
          : "Every published day from today on already has a code.",
      });
    } catch (e) {
      toast({ message: problemText(e, "No codes were made. Try again.") });
    }
  };

  return (
    <section aria-labelledby="codes-h" className="mt-12">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="codes-h" className="font-display text-h2">
            All submit codes
          </h2>
          <p className="mt-1 text-small text-ink-2">One code per speech and day. A code stops working at midnight.</p>
        </div>
        <Button variant="secondary" size="sm" className="self-start max-lg:h-11 max-lg:px-4" onClick={() => onIntent({ kind: "create" })}>
          <Icon name="plus" size={18} />
          Make a code
        </Button>
      </div>

      <TableFrame className="mt-4">
        {loading ? (
          <div aria-busy="true" className="p-4">
            <span role="status" className="sr-only">
              Loading codes
            </span>
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="mb-3 h-6 w-full last:mb-0" />
            ))}
          </div>
        ) : failed ? (
          <ErrorState className="p-4" onRetry={onRetry}>
            Couldn’t load the codes. Check your connection and try again.
          </ErrorState>
        ) : list.length === 0 ? (
          <p className="px-4 py-6 text-small text-ink-2">
            No codes yet. Publishing a running order makes one for each day, or make one yourself.
          </p>
        ) : (
          <TableScroll>
            <Table caption="Submit codes" className="min-w-[640px]">
              <THead>
                <tr>
                  <Th>Day</Th>
                  <Th>Speech</Th>
                  <Th>Code</Th>
                  <Th>Status</Th>
                  <Th align="right">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {list.map((c) => {
                  const state = codeState(c, now);
                  const future = today !== null && c.valid_on >= today;
                  return (
                    <Tr key={c.id} inactive={state === "expired"}>
                      <Td className="whitespace-nowrap">
                        {formatDate(c.valid_on)}
                        {c.valid_on === today ? <span className="text-ink-2">, today</span> : null}
                      </Td>
                      <Td>{speechName(c.speech_type)}</Td>
                      <Td>
                        <span
                          aria-label={spell(c.code)}
                          className={cn("mono text-body font-semibold", state !== "active" && "text-muted-foreground line-through")}
                        >
                          {c.code}
                        </span>
                      </Td>
                      <Td className="whitespace-nowrap">
                        {state === "active" ? (
                          <StatusLabel tone="success">{codeUntil(c, today)}</StatusLabel>
                        ) : state === "off" ? (
                          <StatusLabel tone="muted">Turned off</StatusLabel>
                        ) : (
                          <StatusLabel tone="muted">Expired</StatusLabel>
                        )}
                      </Td>
                      <Td align="right" className="whitespace-nowrap py-1.5">
                        {state === "active" ? (
                          <span className="inline-flex gap-1">
                            <IconButton size="sm" icon="copy" aria-label={`Copy ${c.code}`} onClick={() => copyCode(c.code)} />
                            <Button size="sm" variant="ghost" onClick={() => onIntent({ kind: "regenerate", code: c })}>
                              New code
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => onIntent({ kind: "deactivate", code: c })}>
                              Turn off
                            </Button>
                          </span>
                        ) : state === "off" && future ? (
                          <Button size="sm" variant="ghost" onClick={() => onIntent({ kind: "regenerate", code: c })}>
                            Turn on
                          </Button>
                        ) : null}
                      </Td>
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          </TableScroll>
        )}
        <TableFooter>
          <span>Missing a code for a published day?</span>
          <Button size="sm" variant="secondary" loading={actions.codesFromSchedule.isPending} onClick={fromSchedule}>
            Make codes from the schedule
          </Button>
        </TableFooter>
      </TableFrame>
    </section>
  );
}

/** Confirmations for renewing and turning off a code, and the "Make a code" form. */
export function CodeDialogs({
  intent,
  onClose,
  actions,
  speechTypes,
  today,
  rows = [],
}: {
  intent: CodeIntent;
  onClose: () => void;
  actions: Actions;
  speechTypes: SpeechType[];
  today: string | null;
  /** The section's lineups: the presenters a new code will list. */
  rows?: PresenterRow[];
}) {
  const code = intent && intent.kind !== "create" ? intent.code : null;
  const label = code ? `${speechName(code.speech_type)} on ${formatDate(code.valid_on)}` : "";
  const turningOn = intent?.kind === "regenerate" && code !== null && !code.active;

  return (
    <>
      <ConfirmDialog
        open={intent?.kind === "regenerate"}
        onOpenChange={(o) => !o && onClose()}
        tone="primary"
        title={turningOn ? `Turn on a code for ${label}?` : `Replace ${code?.code ?? "this code"}?`}
        description={
          turningOn
            ? "Students get a new code to rate with. The old value stays off."
            : `The old code stops working at once. Students who have not rated ${label} yet need the new one.`
        }
        confirmLabel={turningOn ? "Turn on" : "Make a new code"}
        onConfirm={async () => {
          if (!code) return;
          try {
            if (turningOn) {
              await actions.generateCode.mutateAsync({ speech_type_id: code.speech_type_id, valid_on: code.valid_on });
              toast({ message: `Turned on a new code for ${label}.` });
            } else {
              const r = await actions.regenerateCode.mutateAsync(code.id);
              toast({ message: `Replaced the code. The new code is ${r.code}.` });
            }
          } catch (e) {
            toast({ message: problemText(e, "The code was not changed. Try again.") });
            return false;
          }
        }}
      />
      <ConfirmDialog
        open={intent?.kind === "deactivate"}
        onOpenChange={(o) => !o && onClose()}
        title={`Turn off ${code?.code ?? "this code"}?`}
        description={`Students can no longer rate ${label} with it. You can turn on a new code for that day later.`}
        confirmLabel="Turn off"
        onConfirm={async () => {
          if (!code) return;
          try {
            await actions.deactivateCode.mutateAsync(code.id);
            toast({ message: `Turned off ${code.code}.` });
          } catch (e) {
            toast({ message: problemText(e, "The code is still on. Try again.") });
            return false;
          }
        }}
      />
      <MakeCodeDialog
        open={intent?.kind === "create"}
        initial={intent?.kind === "create" ? intent : undefined}
        onClose={onClose}
        actions={actions}
        speechTypes={speechTypes}
        today={today}
        rows={rows}
      />
    </>
  );
}

function MakeCodeDialog({
  open,
  initial,
  onClose,
  actions,
  speechTypes,
  today,
  rows,
}: {
  open: boolean;
  initial?: { date?: string; typeId?: string };
  onClose: () => void;
  actions: Actions;
  speechTypes: SpeechType[];
  today: string | null;
  rows: PresenterRow[];
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open ? (
        <DialogContent>
          <MakeCodeForm initial={initial} onClose={onClose} actions={actions} speechTypes={speechTypes} today={today} rows={rows} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function MakeCodeForm({
  initial,
  onClose,
  actions,
  speechTypes,
  today,
  rows,
}: {
  initial?: { date?: string; typeId?: string };
  onClose: () => void;
  actions: Actions;
  speechTypes: SpeechType[];
  today: string | null;
  rows: PresenterRow[];
}) {
  const navigate = useNavigate();
  const [typeId, setTypeId] = useState(initial?.typeId ?? speechTypes[0]?.id ?? "");
  const [date, setDate] = useState(initial?.date ?? today ?? "");
  const [err, setErr] = useState<{ field: "type" | "date" | "form"; text: string } | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (today && date < today) return setErr({ field: "date", text: "Codes can only be made for today or a later day." });
    actions.generateCode.mutate(
      { speech_type_id: typeId, valid_on: date },
      {
        onSuccess: (r) => {
          const t = speechTypes.find((x) => x.id === typeId);
          toast({
            message: `Made a code for ${t ? speechName(t.name) : "the speech"} on ${formatDate(date)}${r.presenters ? ` with ${plural(r.presenters, "presenter")}` : ""}.`,
            undoLabel: r.presenters ? "See presenters" : "Add presenters",
            undo: () => navigate(`/instructor/live/${r.code_id}`),
          });
          onClose();
        },
        onError: (e2) => {
          const code = errorCode(e2);
          const text = problemText(e2, "No code was made. Try again.");
          setErr({
            field: code === "invalid_date" || code === "code_exists" ? "date" : code === "speech_type_not_found" ? "type" : "form",
            text,
          });
        },
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate>
      <DialogTitle>Make a submit code</DialogTitle>
      <DialogDescription>Students enter it to rate the speeches of that day. It stops working at midnight.</DialogDescription>
      <div className="mt-5 grid gap-4">
        <Field label="Speech" error={err?.field === "type" ? err.text : undefined}>
          <NativeSelect value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            {speechTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {speechName(t.name)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Day" error={err?.field === "date" ? err.text : undefined}>
          <Input type="date" value={date} min={today ?? undefined} required onChange={(e) => setDate(e.target.value)} />
        </Field>
        <LineupPreview rows={rows.filter((r) => r.speech_type_id === typeId && r.scheduled_date === date)} />
        {err?.field === "form" ? (
          <p role="alert" className="flex items-start gap-2 text-small text-destructive">
            <Icon name="alert" size={20} />
            {err.text}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={actions.generateCode.isPending} loadingLabel="Making…" disabled={!typeId || !date}>
          Make code
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Who the new code will list: that day's lineup from the schedule (making the code publishes it). */
function LineupPreview({ rows }: { rows: PresenterRow[] }) {
  const sorted = [...rows].sort((a, b) => a.presentation_order - b.presentation_order);
  return (
    <div className="rounded-md bg-paper-2 px-4 py-3 text-small">
      {sorted.length ? (
        <>
          <p className="font-semibold">{plural(sorted.length, "presenter")} from the schedule</p>
          <p className="mt-0.5 text-ink-2">{sorted.map((r) => r.display_name).join(", ")}</p>
          {sorted.some((r) => !r.published_at) ? (
            <p className="mt-1 text-ink-2">Making the code publishes this running order, so students can see it.</p>
          ) : null}
        </>
      ) : (
        <p className="text-ink-2">Nobody is scheduled for this speech on this day. You can add presenters after making the code.</p>
      )}
    </div>
  );
}
