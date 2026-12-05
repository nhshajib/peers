import { useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { formatShortDate, formatWhen } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Sheet, SideSheetContent, SheetDescription, SheetTitle } from "@/components/ui/Dialog";
import { Field, FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import { toast } from "@/components/ui/Toast";
import type { GradeRow, PinResetRequest, RosterStudent, StudentActions } from "@/lib/queries/instructor/students";
import type { IssuedCode } from "./ClaimCodeDialog";
import { rosterProblem, type RosterProblem } from "./errors";
import { AccountStatus } from "./status";

type Props = {
  student: RosterStudent | null;
  grade?: GradeRow;
  resetRequest?: PinResetRequest;
  sectionName: string;
  actions: StudentActions;
  onClose: () => void;
  onIssued: (code: IssuedCode) => void;
  onToggleActive: (s: RosterStudent, active: boolean) => Promise<unknown>;
  /** Focus target after the student is deleted (the row is gone). */
  afterDelete: RefObject<HTMLElement | null>;
};

/** Everything about one student, and every action on them, beside the roster. */
export function StudentSheet(props: Props) {
  const { student, onClose } = props;
  return (
    <Sheet open={!!student} onOpenChange={(o) => !o && onClose()}>
      <SideSheetContent>{student ? <Body key={student.id} {...props} student={student} /> : null}</SideSheetContent>
    </Sheet>
  );
}

function Body({ student: s, grade, resetRequest, sectionName, actions, onClose, onIssued, onToggleActive, afterDelete }: Props & { student: RosterStudent }) {
  const [problem, setProblem] = useState<{ where: "signin" | "name" | "uid" | "active"; p: RosterProblem } | null>(null);
  const [confirm, setConfirm] = useState<null | "reset" | "delete" | "deactivate-instead">(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fail = (where: "signin" | "name" | "uid" | "active", e: unknown) => setProblem({ where, p: rosterProblem(e, sectionName) });

  const issue = async () => {
    setProblem(null);
    try {
      const r = await actions.issueClaimCode.mutateAsync(s.id);
      onIssued({ name: s.display_name, code: r.claim_code, expiresAt: r.expires_at, reason: "first" });
    } catch (e) {
      fail("signin", e);
    }
  };

  const resetPin = async () => {
    setProblem(null);
    try {
      const r = await actions.resetPin.mutateAsync(resetRequest ? { request_id: resetRequest.id } : { student_id: s.id });
      onIssued({ name: s.display_name, code: r.claim_code, expiresAt: r.expires_at, reason: "reset" });
    } catch (e) {
      fail("signin", e);
      return false;
    }
  };

  const unlock = async () => {
    setProblem(null);
    try {
      await actions.unlock.mutateAsync(s.id);
      toast({ message: `Unlocked ${s.display_name}. They can sign in with their PIN now.` });
    } catch (e) {
      fail("signin", e);
    }
  };

  const saveName = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const first_name = String(f.get("first_name") ?? "").trim();
    const last_name = String(f.get("last_name") ?? "").trim();
    if (!first_name) return setProblem({ where: "name", p: { code: "local", field: "first_name", message: "Enter a first name." } });
    if (!last_name) return setProblem({ where: "name", p: { code: "local", field: "last_name", message: "Enter a last name." } });
    if (first_name === s.first_name && last_name === s.last_name) return;
    setProblem(null);
    try {
      await actions.update.mutateAsync({ student_id: s.id, first_name, last_name });
      toast({ message: `Renamed ${s.display_name} to ${first_name} ${last_name}.` });
    } catch (err) {
      fail("name", err);
    }
  };

  const saveUid = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const university_id = String(new FormData(form).get("university_id") ?? "").trim();
    if (university_id.length < 3 || university_id.length > 32)
      return setProblem({ where: "uid", p: { code: "local", field: "university_id", message: "University IDs need 3 to 32 characters." } });
    setProblem(null);
    try {
      await actions.setUniversityId.mutateAsync({ student_id: s.id, university_id });
      form.reset();
      toast({ message: `Saved the university ID for ${s.display_name}.` });
    } catch (err) {
      fail("uid", err);
    }
  };

  const remove = async () => {
    setDeleteError(null);
    try {
      await actions.remove.mutateAsync(s.id);
      toast({ message: `Deleted ${s.display_name} from ${sectionName}.` });
      onClose();
      requestAnimationFrame(() => afterDelete.current?.focus());
    } catch (e) {
      const p = rosterProblem(e, sectionName);
      if (p.code === "student_has_feedback") {
        setConfirm("deactivate-instead");
        return false;
      }
      setDeleteError(p.message);
      return false;
    }
  };

  const nameError = problem?.where === "name" ? problem.p : null;
  const locked = !!s.locked_until;
  const days = grade?.days_submitted ?? null;

  return (
    <>
      <SheetTitle className="text-h1">{s.display_name}</SheetTitle>
      <SheetDescription className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        <AccountStatus student={s} resetRequested={!!resetRequest} />
        {!s.is_active ? (
          <span className="inline-flex items-center gap-1.5 text-small font-medium text-muted-foreground">Inactive</span>
        ) : null}
      </SheetDescription>

      <dl className="mt-5 grid grid-cols-2 border-t border-rule-strong [&>div:nth-last-child(-n+2)]:border-b-0">
        <Fact label="Days counted" value={days === null ? "…" : `${days} of 10`} />
        <Fact label="First signed in" value={s.claimed_at ? formatShortDate(s.claimed_at) : "Not yet"} />
        <Fact label="University ID" value={s.has_university_id ? "On file" : "None"} />
        <Fact label="Wrong PINs in a row" value={String(s.failed_count ?? 0)} />
      </dl>

      <Section title="Sign-in">
        {locked ? (
          <Callout tone="warning" className="mb-3">
            Locked after 5 wrong PINs until {formatWhen(s.locked_until!)}. Unlock if you know it is them.
          </Callout>
        ) : null}
        {resetRequest ? (
          <Callout className="mb-3" icon="key">
            Asked for a PIN reset {formatWhen(resetRequest.created_at)}.
            {resetRequest.note ? ` Their note: “${resetRequest.note}”` : ""}
          </Callout>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {locked ? (
            <Button onClick={unlock} loading={actions.unlock.isPending} loadingLabel="Unlocking…">
              Unlock
            </Button>
          ) : null}
          {s.is_claimed ? (
            <Button onClick={() => setConfirm("reset")}>
              <Icon name="key" size={18} />
              Reset PIN
            </Button>
          ) : (
            <Button onClick={issue} loading={actions.issueClaimCode.isPending} loadingLabel="Issuing…">
              <Icon name="key" size={18} />
              {s.has_claim_code ? "Issue a new claim code" : "Issue a claim code"}
            </Button>
          )}
        </div>
        <p className="mt-2 text-small text-muted-foreground">
          {s.is_claimed
            ? "A reset signs them out and gives you a one-time code to hand them; they choose a new PIN with it."
            : s.has_claim_code
              ? "A claim code is waiting for them. A new one replaces it."
              : "Only needed when the section requires a claim code, or someone else might pick this name."}
        </p>
        {problem?.where === "signin" ? <FieldError>{problem.p.message}</FieldError> : null}
      </Section>

      <Section title="Name">
        <form onSubmit={saveName} noValidate className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="First name" error={nameError?.field === "first_name" ? nameError.message : undefined}>
              <Input name="first_name" defaultValue={s.first_name} autoComplete="off" maxLength={80} />
            </Field>
            <Field label="Last name" error={nameError?.field === "last_name" ? nameError.message : undefined}>
              <Input name="last_name" defaultValue={s.last_name} autoComplete="off" maxLength={80} />
            </Field>
          </div>
          {nameError && !nameError.field ? <FieldError>{nameError.message}</FieldError> : null}
          <div>
            <Button type="submit" loading={actions.update.isPending} loadingLabel="Saving…">
              Save name
            </Button>
          </div>
        </form>
      </Section>

      <Section title="University ID">
        <form onSubmit={saveUid} noValidate className="flex flex-col gap-3">
          <Field
            label={s.has_university_id ? "Replace the university ID" : "Add a university ID"}
            hint="Stored encrypted. It is never shown, only used to catch duplicates."
            error={problem?.where === "uid" ? problem.p.message : undefined}
          >
            <Input name="university_id" autoComplete="off" maxLength={32} />
          </Field>
          <div>
            <Button type="submit" loading={actions.setUniversityId.isPending} loadingLabel="Saving…">
              Save university ID
            </Button>
          </div>
        </form>
      </Section>

      <Section title="Active">
        <div className="flex items-start justify-between gap-4">
          <p className="text-small text-ink-2">
            {s.is_active
              ? "Active students can sign in, rate and book. Setting a student inactive signs them out and keeps their grades."
              : "Inactive: they cannot sign in and are left out of lineups. Their feedback and grades are kept."}
          </p>
          <Switch
            checked={s.is_active}
            disabled={actions.toggleActive.isPending}
            onCheckedChange={(v) => onToggleActive(s, v).catch((e) => fail("active", e))}
            aria-label={`Active: ${s.display_name}`}
          />
        </div>
        {problem?.where === "active" ? <FieldError>{problem.p.message}</FieldError> : null}
      </Section>

      <Section title="Delete">
        <p className="text-small text-ink-2">
          Only for a student added by mistake. A student with feedback cannot be deleted; set them inactive instead.
        </p>
        <Button variant="link" className="mt-1 text-destructive" onClick={() => setConfirm("delete")}>
          <Icon name="close" size={18} />
          Delete {s.display_name}
        </Button>
      </Section>

      <ConfirmDialog
        open={confirm === "reset"}
        onOpenChange={(o) => !o && setConfirm(null)}
        tone="primary"
        title={`Reset the PIN for ${s.display_name}?`}
        description="Their current PIN stops working and they are signed out on every device. You get a one-time code to give them."
        confirmLabel="Reset PIN"
        pendingLabel="Resetting…"
        onConfirm={resetPin}
      >
        {problem?.where === "signin" ? <FieldError>{problem.p.message}</FieldError> : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => {
          if (!o) {
            setConfirm(null);
            setDeleteError(null);
          }
        }}
        title={`Delete ${s.display_name} from ${sectionName}?`}
        description="They leave the roster and any slot they booked opens up. This cannot be undone."
        confirmLabel="Delete student"
        pendingLabel="Deleting…"
        onConfirm={remove}
      >
        {deleteError ? <FieldError>{deleteError}</FieldError> : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm === "deactivate-instead"}
        onOpenChange={(o) => !o && setConfirm(null)}
        tone="primary"
        title={`${s.display_name} cannot be deleted`}
        description="They have given or received feedback, and deleting them would lower other students’ days counted. Set them inactive instead: they are signed out and left out of lineups, and every grade stays."
        confirmLabel="Set inactive"
        pendingLabel="Setting inactive…"
        cancelLabel="Keep active"
        onConfirm={() => onToggleActive(s, false)}
      />
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse justify-end border-b border-border py-2.5 pr-3">
      <dt className="text-label text-ink-2">{label}</dt>
      <dd className="tnum text-h3">{value}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 border-t border-border pt-4">
      <h3 className="mb-2 text-h3">{title}</h3>
      {children}
    </section>
  );
}
