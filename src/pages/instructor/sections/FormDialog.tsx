import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { FieldError } from "@/components/ui/Field";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  submitLabel: string;
  pending?: boolean;
  /** Disables submit (a required confirmation not typed yet). */
  disabled?: boolean;
  /** A form-level problem (one that belongs to no single field). */
  error?: ReactNode;
  tone?: "primary" | "destructive";
  onSubmit: () => void;
  children?: ReactNode;
  className?: string;
};

/** A dialog that is a form: Enter submits, Cancel then the action, errors inline above the buttons. */
export function FormDialog({ open, onOpenChange, title, description, submitLabel, pending, disabled, error, tone = "primary", onSubmit, children, className }: Props) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!pending && !disabled) onSubmit();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent className={className}>
        <form onSubmit={submit} noValidate>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
          <div className="mt-5 flex flex-col gap-4">{children}</div>
          {error ? <FieldError className="mt-4">{error}</FieldError> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant={tone} loading={pending} disabled={disabled}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
