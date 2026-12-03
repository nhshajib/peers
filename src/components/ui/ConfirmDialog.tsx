import { useState, type ReactNode } from "react";
import { Button } from "./Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "./Dialog";

type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** States the action: "Delete Mateo Diaz from Section 004?" */
  title: ReactNode;
  /** One sentence on the consequence. */
  description: ReactNode;
  /** Same verb as the title: "Delete student". */
  confirmLabel: string;
  /** Shown while `onConfirm` runs. Defaults to the label plus "…". */
  pendingLabel?: string;
  cancelLabel?: string;
  tone?: "destructive" | "primary";
  /** May return a promise; the dialog stays open with the button busy until it settles, then closes. */
  onConfirm: () => unknown;
  container?: HTMLElement | null;
};

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  pendingLabel,
  cancelLabel = "Cancel",
  tone = "destructive",
  onConfirm,
  container,
}: ConfirmDialogProps) {
  const [pending, setPending] = useState(false);

  const confirm = async () => {
    setPending(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent container={container}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={confirm} loading={pending} loadingLabel={pendingLabel}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
