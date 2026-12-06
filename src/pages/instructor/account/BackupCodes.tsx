import { useRef, useState } from "react";
import { generateBackupCodes } from "@/lib/queries/instructor/account";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Icon } from "@/components/ui/Icon";
import { accountProblem, backupCodesText } from "./errors";

/**
 * Ten one-time codes that remove two-step sign-in when the phone is lost. Creating them replaces
 * the earlier set, so it asks first; the codes are shown once, to copy or download.
 */
export function BackupCodes({ email }: { email: string | null }) {
  const [asking, setAsking] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  const create = async () => {
    setProblem(null);
    try {
      const r = await generateBackupCodes();
      setCopied(false);
      setCodes(r.codes);
      return true;
    } catch (e) {
      setProblem(accountProblem(e, "No codes were created. Try again.").message);
      return false;
    }
  };

  const text = codes ? backupCodesText(codes, email) : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "peerfeedback-backup-codes.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="max-w-[480px]">
      <Button ref={opener} variant="secondary" onClick={() => setAsking(true)}>
        <Icon name="key" size={18} />
        Create backup codes
      </Button>

      <ConfirmDialog
        open={asking}
        onOpenChange={(o) => {
          setAsking(o);
          if (!o) setProblem(null);
        }}
        tone="primary"
        title="Create new backup codes?"
        description="Any backup codes you saved before stop working. You will see the ten new codes once, to copy or download."
        confirmLabel="Create codes"
        pendingLabel="Creating…"
        returnFocus={opener}
        onConfirm={create}
      >
        {problem ? (
          <div role="alert" className="mt-4">
            <Callout tone="destructive">{problem}</Callout>
          </div>
        ) : null}
      </ConfirmDialog>

      <Dialog open={!!codes} onOpenChange={(o) => !o && setCodes(null)}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
          }}
        >
          <DialogTitle>Your backup codes</DialogTitle>
          <DialogDescription>
            Each code works once, in place of your second sign-in step. Keep them somewhere safe; this is the only time they are shown.
          </DialogDescription>
          <ol aria-label="Backup codes" className="mono mt-5 grid grid-cols-2 gap-x-6 gap-y-2 rounded border border-border bg-paper-2 px-4 py-3 text-body tnum">
            {(codes ?? []).map((c) => (
              <li key={c} className="select-all">
                {c}
              </li>
            ))}
          </ol>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={copy}>
              <Icon name={copied ? "check" : "copy"} size={18} />
              {copied ? "Copied" : "Copy all"}
            </Button>
            <Button variant="secondary" onClick={download}>
              <Icon name="download" size={18} />
              Download .txt
            </Button>
          </div>
          <p className="sr-only" aria-live="polite">
            {copied ? "Copied the ten codes." : ""}
          </p>
          <DialogFooter>
            <Button variant="primary" onClick={() => setCodes(null)}>
              I saved them
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
