import { useState, type ReactNode, type RefObject } from "react";
import { Button } from "./Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "./Dialog";
import { Icon } from "./Icon";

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
  /**
   * May return a promise; the dialog stays open with the button busy until it settles, then
   * closes. Resolve to `false` (or throw) to keep it open, for example to show an error inside.
   */
  onConfirm: () => unknown;
  /** Extra content between the description and the buttons (a reason field, an error line). */
  children?: ReactNode;
  /** Where focus goes after closing when the trigger is gone (it returns to the trigger otherwise). */
  returnFocus?: RefObject<HTMLElement | null>;
  container?: HTMLElement | null;
};

/**
 * Asks before an action that changes something for other people or cannot be taken back.
 * Radix gives the focus trap, Escape, scroll lock and returning focus; focus starts on the
 * title. The destructive tone fills the action in the destructive colour and keeps the
 * safe choice ("Keep booking") as the first button.
 */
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
  children,
  returnFocus,
  container,
}: ConfirmDialogProps) {
  const [pending, setPending] = useState(false);

  const confirm = async () => {
    setPending(true);
    let close = true;
    try {
      close = (await onConfirm()) !== false;
    } catch {
      close = false;
    } finally {
      setPending(false);
    }
    if (close) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent
        container={container}
        data-tone={tone}
        onCloseAutoFocus={(e) => {
          const el = returnFocus?.current;
          if (el) {
            e.preventDefault();
            el.focus();
          }
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {children}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={confirm} loading={pending} loadingLabel={pendingLabel ?? `${confirmLabel}…`}>
            {/* Destructive always carries an icon, so it never reads as the primary action. */}
            {tone === "destructive" ? <Icon name="close" size={18} /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
