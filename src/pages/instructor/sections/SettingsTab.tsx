import { useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { Section } from "@/lib/api/instructor";
import { useSectionMutations } from "@/lib/queries/instructor/sections";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import { toast } from "@/components/ui/Toast";
import { FormDialog } from "./FormDialog";
import { fieldProblem, problem, type Problem } from "./problems";

type Flag = "sign_in_enabled" | "require_claim_code" | "schedule_enabled";

const ACCESS: Array<{ key: Flag; title: string; on: string; off: string; body: string; dflt: boolean }> = [
  {
    key: "sign_in_enabled",
    title: "Student sign-in",
    on: "Turned on student sign-in",
    off: "Turned off student sign-in",
    body: "Students can find this section and sign in with their PIN. Turn it off to close the section without deleting anything.",
    dflt: true,
  },
  {
    key: "require_claim_code",
    title: "Claim code at first sign-in",
    on: "Now asking for a claim code",
    off: "Stopped asking for a claim code",
    body: "A student needs a one-time code from you before choosing a PIN. Use it when names in the roster could be guessed.",
    dflt: false,
  },
  {
    key: "schedule_enabled",
    title: "Booking and running order",
    on: "Showing the schedule",
    off: "Hid the schedule",
    body: "Students see booking and the published running order. Turn it off while you prepare dates and slots.",
    dflt: true,
  },
];

/** What students see on their feedback pages. A missing key means shown. */
export const VIEW_FIELDS: Array<{ key: string; title: string; body: string }> = [
  { key: "ratings", title: "Rating scores", body: "The five 1 to 5 scores on each piece of feedback they receive." },
  { key: "comments", title: "Written comments", body: "Classmates’ comments, after you release them." },
  { key: "participation", title: "Days counted", body: "How many class days counted toward their participation." },
];

export default function SettingsTab({ section }: { section: Section }) {
  const { update } = useSectionMutations();
  const [busy, setBusy] = useState<string | null>(null);

  const flip = (key: Flag, next: boolean, labels: { on: string; off: string }) => {
    setBusy(key);
    update.mutate(
      { section_id: section.id, [key]: next },
      {
        onSuccess: () =>
          toast({
            message: `${next ? labels.on : labels.off} for ${section.name}.`,
            undo: () => update.mutate({ section_id: section.id, [key]: !next }, { onError: (e) => toast({ message: problem(e).text }) }),
          }),
        onError: (e) => toast({ message: problem(e).text }),
        onSettled: () => setBusy(null),
      },
    );
  };

  const fields = section.student_view_fields ?? {};
  const flipView = (key: string, title: string, next: boolean) => {
    setBusy(`view:${key}`);
    const prev = { ...fields };
    update.mutate(
      { section_id: section.id, student_view_fields: { ...fields, [key]: next } },
      {
        onSuccess: () =>
          toast({
            message: `${next ? "Showing" : "Hid"} ${title.toLowerCase()} for students in ${section.name}.`,
            undo: () => update.mutate({ section_id: section.id, student_view_fields: prev }),
          }),
        onError: (e) => toast({ message: problem(e).text }),
        onSettled: () => setBusy(null),
      },
    );
  };

  return (
    <div className="max-w-[720px]">
      <RenameForm section={section} />

      <Group id="access-h" title="Student access" lede="Each change applies at once.">
        {ACCESS.map((a) => {
          const value = section[a.key] ?? a.dflt;
          return (
            <ToggleRow key={a.key} title={a.title} body={a.body}>
              <Switch
                aria-label={a.title}
                checked={value}
                disabled={busy === a.key}
                onCheckedChange={(v) => flip(a.key, v, a)}
              />
            </ToggleRow>
          );
        })}
      </Group>

      <Group id="view-h" title="What students see" lede="Hide a part while you check it. Students see the change on their next page load.">
        {VIEW_FIELDS.map((f) => (
          <ToggleRow key={f.key} title={f.title} body={f.body}>
            <Switch
              aria-label={`Show ${f.title.toLowerCase()}`}
              checked={fields[f.key] !== false}
              disabled={busy === `view:${f.key}`}
              onCheckedChange={(v) => flipView(f.key, f.title, v)}
            />
          </ToggleRow>
        ))}
      </Group>

      <DeleteSection section={section} />
    </div>
  );
}

function Group({ id, title, lede, children }: { id: string; title: string; lede: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="font-display text-h2">
        {title}
      </h2>
      <p className="mt-1 text-small text-ink-2">{lede}</p>
      <ul role="list" className="mt-3 border-t border-rule-strong">
        {children}
      </ul>
    </section>
  );
}

function ToggleRow({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-4 border-b border-border py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-h3 font-semibold">{title}</p>
        <p className="mt-0.5 text-small text-ink-2">{body}</p>
      </div>
      {children}
    </li>
  );
}

function RenameForm({ section }: { section: Section }) {
  const { update } = useSectionMutations();
  const [name, setName] = useState(section.name);
  const [p, setP] = useState<Problem | null>(null);
  const dirty = name.trim() !== section.name;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setP({ code: "invalid_name", text: "Enter a name between 1 and 120 characters.", field: "name" });
    if (!dirty) return;
    setP(null);
    const old = section.name;
    update.mutate(
      { section_id: section.id, name: n },
      {
        onSuccess: () => toast({ message: `Renamed ${old} to ${n}.`, undo: () => update.mutate({ section_id: section.id, name: old }) }),
        onError: (err) => setP(problem(err)),
      },
    );
  };

  return (
    <section aria-labelledby="name-h">
      <h2 id="name-h" className="font-display text-h2">
        Name
      </h2>
      <form onSubmit={submit} noValidate className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
        <Field label="Section name" hint="Students pick it from a list when they sign in." className="flex-1" error={fieldProblem(p, "name") ?? (p && !p.field ? p.text : undefined)}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />
        </Field>
        <Button type="submit" variant="secondary" loading={update.isPending} disabled={!dirty} className="sm:mt-[60px]">
          Save name
        </Button>
      </form>
    </section>
  );
}

function DeleteSection({ section }: { section: Section }) {
  const navigate = useNavigate();
  const { remove } = useSectionMutations();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [p, setP] = useState<Problem | null>(null);
  const matches = typed.trim() === section.name;

  const confirm = () => {
    if (!matches) return;
    setP(null);
    remove.mutate(
      { section_id: section.id },
      {
        onSuccess: () => {
          setOpen(false);
          toast({ message: `Deleted ${section.name}.` });
          navigate("/instructor/sections", { replace: true });
        },
        onError: (e) => setP(problem(e)),
      },
    );
  };

  return (
    <section aria-labelledby="danger-h" className="mt-12 border-t border-foreground pt-4">
      <h2 id="danger-h" className="font-display text-h2">
        Delete this section
      </h2>
      <p className="mt-1 text-small text-ink-2">
        Deletes the roster, feedback, bookings and codes of {section.name} for good. To close it for a while, turn off student sign-in instead.
      </p>
      <Button variant="destructive" className="mt-3" onClick={() => (setTyped(""), setP(null), setOpen(true))}>
        <Icon name="close" size={18} />
        Delete section
      </Button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        tone="destructive"
        title={`Delete ${section.name}?`}
        description={`Its ${section.student_count ?? 0} students lose access, and all of its feedback, bookings and codes are deleted. This cannot be undone.`}
        submitLabel="Delete section"
        pending={remove.isPending}
        disabled={!matches}
        error={p?.text}
        onSubmit={confirm}
      >
        <Field label={`Type ${section.name} to confirm`}>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
      </FormDialog>
    </section>
  );
}
