import { useState, type FormEvent } from "react";
import { useFeedbackActions, type Criterion } from "@/lib/queries/instructor/feedback";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Field, FieldError } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";
import { problemText } from "../scheduleFeedbackErrors";

type Props = { open: boolean; onClose: () => void; sid: string | undefined; criteria: Criterion[]; loading: boolean };

/** The five things students rate (names and one-line descriptions). The five slots are fixed; their wording is the instructor's. */
export function CriteriaDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      {props.open ? (
        <DialogContent className="sm:max-w-[600px]">
          {props.loading ? (
            <div aria-busy="true">
              <DialogTitle>Rating criteria</DialogTitle>
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="mt-4 h-[74px] w-full" />
              ))}
            </div>
          ) : (
            <CriteriaForm {...props} />
          )}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function CriteriaForm({ onClose, sid, criteria }: Props) {
  const a = useFeedbackActions(sid);
  const [rows, setRows] = useState(() => criteria.map((c) => ({ ...c, description: c.description ?? "" })));
  const [err, setErr] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setErr(null);
    if (rows.some((r) => !r.label.trim())) return;
    a.setConfig.mutate(
      rows.map((r) => ({ key: r.key, label: r.label.trim(), ...(r.description.trim() ? { description: r.description.trim() } : {}) })),
      {
        onSuccess: () => {
          toast({ message: "Saved the rating criteria. Students see the new wording on their next rating." });
          onClose();
        },
        onError: (e2) => setErr(problemText(e2, "The criteria were not saved. Try again.")),
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate>
      <DialogTitle>Rating criteria</DialogTitle>
      <DialogDescription>Students rate each speech 1 to 5 on these five. Rename them to match your course.</DialogDescription>
      <ol className="mt-4">
        {rows.map((r, i) => (
          <li key={r.key} className="grid gap-3 border-t border-border py-4 sm:grid-cols-[180px_minmax(0,1fr)]">
            <Field label={`Criterion ${i + 1}`} error={touched && !r.label.trim() ? "Give this criterion a name." : undefined}>
              <Input value={r.label} maxLength={60} required onChange={(e) => set(i, { label: e.target.value })} />
            </Field>
            <Field label="Description">
              <Input value={r.description} maxLength={200} placeholder="Optional" onChange={(e) => set(i, { description: e.target.value })} />
            </Field>
          </li>
        ))}
      </ol>
      {err ? <FieldError>{err}</FieldError> : null}
      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={a.setConfig.isPending} loadingLabel="Saving…">
          Save criteria
        </Button>
      </DialogFooter>
    </form>
  );
}
