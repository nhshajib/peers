import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Field, FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { toast } from "@/components/ui/Toast";
import type { StudentActions } from "@/lib/queries/instructor/students";
import { rosterProblem, type RosterProblem } from "./errors";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sectionName: string;
  add: StudentActions["add"];
};

/** One student: first and last name, optional university ID. "Add another" keeps the dialog open. */
export function AddStudentDialog({ open, onOpenChange, sectionName, add }: Props) {
  const [problem, setProblem] = useState<RosterProblem | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const another = useRef(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const first_name = String(f.get("first_name") ?? "").trim();
    const last_name = String(f.get("last_name") ?? "").trim();
    const university_id = String(f.get("university_id") ?? "").trim();
    if (!first_name) return setProblem({ code: "local", field: "first_name", message: "Enter a first name." });
    if (!last_name) return setProblem({ code: "local", field: "last_name", message: "Enter a last name." });
    if (university_id && (university_id.length < 3 || university_id.length > 32))
      return setProblem({ code: "local", field: "university_id", message: "University IDs need 3 to 32 characters." });
    setProblem(null);
    try {
      await add.mutateAsync({ first_name, last_name, ...(university_id ? { university_id } : {}) });
      toast({ message: `Added ${first_name} ${last_name} to ${sectionName}.` });
      if (another.current) {
        formRef.current?.reset();
        formRef.current?.querySelector<HTMLInputElement>("input[name=first_name]")?.focus();
      } else onOpenChange(false);
    } catch (err) {
      setProblem(rosterProblem(err, sectionName));
    }
  };

  const fieldError = (name: RosterProblem["field"]) => (problem && problem.field === name ? problem.message : undefined);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (add.isPending) return;
        if (!o) setProblem(null);
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogTitle>Add a student to {sectionName}</DialogTitle>
        <DialogDescription>
          Use the name the student will look for at sign-in. They choose their own PIN the first time.
        </DialogDescription>
        <form ref={formRef} onSubmit={submit} noValidate className="mt-5 flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" error={fieldError("first_name")}>
              <Input name="first_name" autoComplete="off" maxLength={80} required />
            </Field>
            <Field label="Last name" error={fieldError("last_name")}>
              <Input name="last_name" autoComplete="off" maxLength={80} required />
            </Field>
          </div>
          <Field
            label="University ID (optional)"
            hint="Stored encrypted and never shown again. Used to catch the same student added twice."
            error={fieldError("university_id")}
          >
            <Input name="university_id" autoComplete="off" maxLength={32} inputMode="text" />
          </Field>
          {problem && !problem.field ? <FieldError>{problem.message}</FieldError> : null}
          <DialogFooter className="mt-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={add.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="secondary"
              onClick={() => (another.current = true)}
              loading={add.isPending && another.current}
              loadingLabel="Adding…"
            >
              Add and add another
            </Button>
            <Button
              type="submit"
              variant="primary"
              onClick={() => (another.current = false)}
              loading={add.isPending && !another.current}
              loadingLabel="Adding…"
            >
              <Icon name="plus" size={18} />
              Add student
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
