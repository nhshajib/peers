import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isApiError } from "@/lib/api/http";
import { ik } from "@/lib/queries/instructor";
import { deleteAccount } from "@/lib/queries/instructor/account";
import { plural } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { accountProblem, deleteConfirmMatches } from "./errors";

/**
 * Deletes the account and everything in it (sections, rosters, feedback, bookings). The strong
 * confirm asks for the sign-in email typed back. The last site administrator is refused in SQL
 * (409 last_super_admin); the dialog says why and what to do instead.
 */
export function DeleteAccount({ email, sectionCount, isSuperAdmin }: { email: string | null; sectionCount: number; isSuperAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<{ message: string; lastAdmin: boolean } | null>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const opener = useRef<HTMLButtonElement>(null);
  const matches = deleteConfirmMatches(typed, email);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!matches || pending) return;
    setPending(true);
    setProblem(null);
    try {
      await deleteAccount();
    } catch (err) {
      setPending(false);
      setProblem({ message: accountProblem(err, "Your account was not deleted. Try again.").message, lastAdmin: isApiError(err, "last_super_admin") });
      return;
    }
    // The login is gone: leave the guarded area first, then forget the session on this browser.
    navigate("/instructor/account-deleted", { replace: true });
    qc.removeQueries({ queryKey: ik.all });
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  };

  return (
    <div className="max-w-[480px]">
      <Button
        ref={opener}
        variant="secondary"
        className="text-destructive"
        onClick={() => {
          setTyped("");
          setProblem(null);
          setOpen(true);
        }}
      >
        <Icon name="close" size={18} />
        Delete account
      </Button>

      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent data-tone="destructive">
          <form onSubmit={submit} noValidate>
            <DialogTitle>Delete your account and all its courses?</DialogTitle>
            <DialogDescription>
              This removes {sectionCount ? plural(sectionCount, "section") : "your sections"} with their rosters, schedules, bookings and every
              piece of feedback in them, then your sign-in. Students in those sections lose access. It cannot be undone; export grades first if
              you need them.
            </DialogDescription>
            {isSuperAdmin ? (
              <Callout tone="warning" className="mt-4">
                You are a site administrator. If you are the only one, the deletion is refused: make another instructor a site administrator
                first.
              </Callout>
            ) : null}
            <Field
              className="mt-5"
              label={
                <>
                  Type <span className="[overflow-wrap:anywhere]">{email ?? "your email"}</span> to confirm
                </>
              }
            >
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} autoCapitalize="off" inputMode="email" />
            </Field>
            {problem ? (
              <div role="alert" className="mt-4">
                <Callout tone={problem.lastAdmin ? "warning" : "destructive"}>{problem.message}</Callout>
              </div>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
                Keep account
              </Button>
              <Button type="submit" variant="destructive" disabled={!matches || problem?.lastAdmin} loading={pending} loadingLabel="Deleting…">
                <Icon name="close" size={18} />
                Delete account
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
