import { useState } from "react";
import { formatWhen } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Icon } from "@/components/ui/Icon";

export type IssuedCode = { name: string; code: string; expiresAt: string; reason: "first" | "reset" };

/**
 * A one-time claim code, shown once. The server keeps only a hash, so closing this
 * dialog is the last chance to read it; the copy says so and Copy is right there.
 */
export function ClaimCodeDialog({ issued, onClose }: { issued: IssuedCode | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.code);
      setCopied(true);
    } catch {
      // Clipboard blocked: select the code so Ctrl+C works.
      const el = document.getElementById("claim-code-value");
      if (el) window.getSelection()?.selectAllChildren(el);
    }
  };

  return (
    <Dialog
      open={!!issued}
      onOpenChange={(o) => {
        if (!o) {
          setCopied(false);
          onClose();
        }
      }}
    >
      <DialogContent>
        {issued ? (
          <>
            <DialogTitle>Claim code for {issued.name}</DialogTitle>
            <DialogDescription>
              {issued.reason === "reset"
                ? `Their old PIN no longer works and they were signed out. Give them this code; they enter it with a new PIN at sign-in.`
                : `Give them this code; they enter it with a new PIN the first time they sign in.`}
            </DialogDescription>
            <div className="mt-5 flex flex-wrap items-center gap-3 rounded border border-border bg-paper-2 px-4 py-3">
              <p
                id="claim-code-value"
                aria-label={`Claim code ${issued.code.split("").join(" ")}`}
                className="mono min-w-0 flex-1 select-all text-stat-desk font-semibold tracking-[0.08em]"
              >
                {issued.code}
              </p>
              <Button size="md" onClick={copy}>
                <Icon name={copied ? "check" : "copy"} size={18} />
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p role="status" className="sr-only">
              {copied ? "Claim code copied" : ""}
            </p>
            <p className="mt-3 text-small text-ink-2">
              Works once, until {formatWhen(issued.expiresAt)}. You will not see this code again; if it is lost, issue a new
              one.
            </p>
            <DialogFooter>
              <Button
                variant="secondary"
                onClick={() => {
                  setCopied(false);
                  onClose();
                }}
              >
                Done
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
