import { firstName, plural, speechName } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/Dialog";
import { spell } from "../schedule/parts";

/**
 * Full screen for the projector: the code, and while class runs who is presenting and who is next.
 * Updates with the data it is given (the Live class screen polls every 5 s).
 */
export function ProjectView({
  open,
  onOpenChange,
  code,
  speechType,
  footer,
  now,
  next,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  code: string;
  speechType: string;
  /** "Check in now. 23 students checked in.", or when the code works until. */
  footer: string;
  now?: string | null;
  next?: string | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DialogContent
          data-theme="dark"
          className="flex flex-col items-center justify-center bg-band text-center text-foreground sm:inset-0 sm:h-auto sm:max-h-none sm:w-auto sm:max-w-none sm:rounded-none max-sm:inset-0 max-sm:max-h-none max-sm:rounded-none"
        >
          <p className="text-h2 font-normal text-ink-2">{speechName(speechType)}</p>
          <DialogTitle className="mt-1 text-display-s text-ink-2 sm:text-display-m">Enter this code to rate today’s speeches</DialogTitle>
          <p aria-label={spell(code)} className="mono mt-6 text-[min(19vw,220px)] font-semibold leading-none tracking-[0.08em]">
            {code}
          </p>
          {footer ? <p className="mt-8 text-display-s font-normal text-ink-2">{footer}</p> : null}
          {now || next ? (
            <p className="mt-10 text-display-s sm:text-display-m" aria-live="polite">
              {now ? (
                <>
                  <span className="text-ink-2">Now presenting</span> <span className="font-display font-semibold">{now}</span>
                  {next ? <span className="mt-2 block text-h2 font-normal text-ink-2">Next: {firstName(next)}</span> : null}
                </>
              ) : (
                <>
                  <span className="text-ink-2">Next up</span> <span className="font-display font-semibold">{next}</span>
                </>
              )}
            </p>
          ) : null}
          <DialogClose asChild>
            <Button variant="secondary" className="mt-10">
              Close full screen
            </Button>
          </DialogClose>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

/** "Check in now. 23 students checked in." while check-in is open. */
export const checkinFooter = (open: boolean, checkedIn: number, otherwise: string) =>
  open ? `Check in now. ${plural(checkedIn, "student")} checked in.` : otherwise;
