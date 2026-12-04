import { useState, type FormEvent } from "react";
import { isApiError } from "@/lib/api/http";
import { studentAuth } from "@/lib/api/student";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Field, FieldError } from "@/components/ui/Field";
import { Input, Textarea } from "@/components/ui/Input";

/**
 * "Ask for a name fix" from the name step. Its own module, loaded the first time a
 * student opens it, so the home page does not carry the dialog code up front.
 */
export default function NameFixDialog({
  open,
  onOpenChange,
  section,
  typed,
  onSent,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  section: { id: string; name: string };
  typed: string;
  onSent: () => void;
}) {
  const parts = typed.split(/\s+/).filter(Boolean);
  const [first, setFirst] = useState(parts[0] ?? "");
  const [lastName, setLast] = useState(parts.slice(1).join(" "));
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
