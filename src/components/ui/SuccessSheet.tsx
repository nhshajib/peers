import type { ReactNode, RefObject } from "react";
import { Button } from "./Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "./Dialog";
import { SuccessCheck } from "./SuccessCheck";

type SuccessSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What happened, as a statement: "You’re booked". */
  title: ReactNode;
  /** The specifics in one sentence: "Persuasive speech, Tuesday, 8 December 2026, slot 3." */
  description: ReactNode;
  /** A visual receipt under the sentence (the printed ticket). */
  children?: ReactNode;
  /** Extra actions next to Done, like "Add to calendar". */
  actions?: ReactNode;
  doneLabel?: string;
  /**
   * Where focus goes after closing when the trigger is gone (the hold sheet that opened it
   * has closed). Radix returns focus to the trigger otherwise.
   */
  returnFocus?: RefObject<HTMLElement | null>;
};

/**
 * The success moment shared by student pages: bottom sheet on phones, centred dialog on
 * desktop (DESIGN-SYSTEM.md "Dialog"), with the animated check beside the title. Focus
 * starts on the title so screen readers hear what happened first; Done closes.
 */
export function SuccessSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  actions,
  doneLabel = "Done",
  returnFocus,
}: SuccessSheetProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={(e) => {
          const el = returnFocus?.current;
          if (el) {
            e.preventDefault();
            el.focus();
          }
        }}
      >
        <div className="flex items-start gap-4">
          <SuccessCheck size={48} className="mt-0.5" />
          <div className="min-w-0">
            <DialogTitle className="pr-0 font-display text-[22px] leading-7">{title}</DialogTitle>
            <DialogDescription className="mt-1 text-body text-foreground">{description}</DialogDescription>
          </div>
        </div>
        {children ? <div className="mt-5">{children}</div> : null}
        <DialogFooter>
          {actions}
          <Button variant="primary" onClick={() => onOpenChange(false)} className="sm:min-w-[120px]">
            {doneLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
