import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Section, Semester } from "@/lib/api/instructor";
import { setSelectedSection, useCurrentSection } from "@/lib/queries/instructor";
import { useSectionMutations, useSemesterMutations } from "@/lib/queries/instructor/sections";
import { formatCourseDate } from "@/lib/dateOnly";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Table, TableFrame, TableScroll, TBody, Td, Th, THead, Tr } from "@/components/ui/Table";
import { toast } from "@/components/ui/Toast";
import { FormDialog } from "./sections/FormDialog";
import { fieldProblem, formProblem, problem, type Problem } from "./sections/problems";

const longDate = (d: string) => formatCourseDate(d, { month: "short", day: "numeric", year: "numeric" });

/**
 * Sections and settings: every section the instructor teaches with its access switches at a
 * glance, then the terms they belong to. Creating a section opens it on its detail page.
 */
export default function SectionsPage() {
  const { section: current, sections, init } = useCurrentSection();
  const semesters = init.data?.semesters ?? [];
  const isSuper = init.data?.is_super_admin ?? false;
  const [creating, setCreating] = useState(false);
  const [term, setTerm] = useState<Semester | "new" | null>(null);

  useEffect(() => {
    document.title = "Sections and settings | PeerFeedback";
    return () => {
      document.title = "PeerFeedback";
    };
  }, []);

  const termName = (id: string) => semesters.find((s) => s.id === id)?.name ?? "Earlier term";

  return (
    <div className="max-w-[936px]">
      <PageHeader
        title="Sections and settings"
        lede="Each class meeting you teach, with its roster, booking and access settings."
        action={
          <Button variant="primary" onClick={() => setCreating(true)} disabled={init.isPending} className="w-full sm:w-auto lg:h-9 lg:px-3 lg:text-small">
            <Icon name="plus" size={18} />
            New section
          </Button>
        }
      />

      <section aria-labelledby="sections-h" className="mt-8">
        <h2 id="sections-h" className="sr-only">
          Your sections
        </h2>
        {init.isPending ? (
          <SectionsSkeleton />
        ) : sections.length === 0 ? (
          <EmptyState
            title="No sections yet"
            action={
              <Button variant="secondary" onClick={() => setCreating(true)}>
                Create your first section
              </Button>
            }
          >
            Create a section for each class meeting, named the way students know it. You add its roster and booking dates next.
          </EmptyState>
        ) : (
          <>
            <ul role="list" aria-label="Your sections" className="border-t border-rule-strong sm:hidden">
              {sections.map((s) => (
                <li key={s.id} className="border-b border-border">
                  <TLink to={`/instructor/sections/${s.id}`} className="flex min-h-[68px] items-center gap-3 py-3 no-underline">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-h3 font-semibold">
                        {s.name}
                        {s.id === current?.id ? <span className="ml-2 text-label font-normal text-ink-2">Selected</span> : null}
                      </span>
                      <span className="tnum mt-0.5 block text-small text-ink-2">
                        {termName(s.semester_id)}. {s.student_count ?? 0} students, {s.claimed_count ?? 0} signed in.
                        {s.sign_in_enabled === false ? " Sign-in off." : ""}
                      </span>
                    </span>
                    <Icon name="chevron-right" size={20} className="flex-none text-ink-2" />
                  </TLink>
                </li>
              ))}
            </ul>
            <TableFrame className="hidden sm:block">
              <TableScroll>
                <Table caption="Your sections" className="min-w-[640px]">
                  <THead>
                    <tr>
                      <Th>Section</Th>
                      <Th>Term</Th>
                      <Th numeric>Students</Th>
                      <Th numeric>Signed in</Th>
                      <Th>Student sign-in</Th>
                      <Th>Schedule</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {sections.map((s) => (
                      <SectionRow key={s.id} s={s} term={termName(s.semester_id)} selected={s.id === current?.id} />
                    ))}
                  </TBody>
                </Table>
              </TableScroll>
            </TableFrame>
          </>
        )}
      </section>

      <section aria-labelledby="terms-h" className="mt-12">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h2 id="terms-h" className="font-display text-h2">
              Terms
            </h2>
            <p className="mt-1 text-small text-ink-2">
              New sections join the current term.
              {isSuper ? "" : " Only a site administrator can edit a term or change which one is current."}
            </p>
          </div>
          <Button variant="secondary" onClick={() => setTerm("new")} className="w-full sm:w-auto lg:h-9 lg:px-3 lg:text-small">
            <Icon name="plus" size={18} />
            Add a term
          </Button>
        </div>
        {init.isPending ? (
          <Skeleton className="mt-4 h-24 w-full" />
        ) : semesters.length === 0 ? (
          <EmptyState className="mt-4">No terms yet. Add the current term before creating sections.</EmptyState>
        ) : (
          <ul role="list" className="mt-4 border-t border-rule-strong">
            {semesters.map((t) => (
              <TermRow key={t.id} t={t} isSuper={isSuper} onEdit={() => setTerm(t)} sectionCount={sections.filter((s) => s.semester_id === t.id).length} />
            ))}
          </ul>
        )}
      </section>

      {creating ? <NewSectionDialog onClose={() => setCreating(false)} semesters={semesters} /> : null}
      {term ? <TermDialog term={term === "new" ? null : term} onClose={() => setTerm(null)} /> : null}
    </div>
  );
}

function SectionRow({ s, term, selected }: { s: Section; term: string; selected: boolean }) {
  return (
    <Tr>
      <Td className="min-w-0">
        <TLink to={`/instructor/sections/${s.id}`} className="inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-[3px] hover:underline lg:min-h-0">
          <span className="max-w-[260px] truncate">{s.name}</span>
        </TLink>
        {selected ? <span className="ml-2 text-label text-ink-2">Selected</span> : null}
      </Td>
      <Td className="text-ink-2">{term}</Td>
      <Td numeric>{s.student_count ?? 0}</Td>
      <Td numeric>
        {s.claimed_count ?? 0}
        <span className="text-ink-2"> of {s.student_count ?? 0}</span>
      </Td>
      <Td>
        {s.sign_in_enabled === false ? (
          <StatusLabel tone="warning">Off</StatusLabel>
        ) : (
          <StatusLabel tone="success">{s.require_claim_code ? "Open, claim code needed" : "Open"}</StatusLabel>
        )}
      </Td>
      <Td>{s.schedule_enabled === false ? <StatusLabel tone="muted">Hidden</StatusLabel> : <span>Shown</span>}</Td>
    </Tr>
  );
}

function TermRow({ t, isSuper, onEdit, sectionCount }: { t: Semester; isSuper: boolean; onEdit: () => void; sectionCount: number }) {
  const { setCurrent } = useSemesterMutations();
  const makeCurrent = () =>
    setCurrent.mutate(
      { semester_id: t.id },
      {
        onSuccess: () => toast({ message: `Made ${t.name} the current term.` }),
        onError: (e) => toast({ message: problem(e).text }),
      },
    );
  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-h3 font-semibold">{t.name}</span>
          {t.is_current ? <StatusLabel tone="success">Current term</StatusLabel> : null}
        </p>
        <p className="tnum mt-0.5 text-small text-ink-2">
          {longDate(t.starts_on)} to {longDate(t.ends_on)}, {sectionCount === 1 ? "1 of your sections" : `${sectionCount} of your sections`}
        </p>
      </div>
      {isSuper ? (
        <div className="flex gap-2">
          {t.is_current ? null : (
            <Button size="sm" variant="secondary" loading={setCurrent.isPending} onClick={makeCurrent}>
              Make current
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onEdit} aria-label={`Edit ${t.name}`}>
            Edit
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function NewSectionDialog({ onClose, semesters }: { onClose: () => void; semesters: Semester[] }) {
  const navigate = useNavigate();
  const { create } = useSectionMutations();
  const currentTerm = semesters.find((s) => s.is_current) ?? semesters[0];
  const [name, setName] = useState("");
  const [semesterId, setSemesterId] = useState(currentTerm?.id ?? "");
  const [p, setP] = useState<Problem | null>(null);

  const submit = () => {
    const n = name.trim();
    if (!n) return setP({ code: "invalid_name", text: "Enter the section name students know, like Section 004.", field: "name" });
    setP(null);
    create.mutate(
      { name: n, ...(semesterId ? { semester_id: semesterId } : {}) },
      {
        onSuccess: (r) => {
          setSelectedSection(r.id);
          toast({ message: `Created ${n}.` });
          onClose();
          navigate(`/instructor/sections/${r.id}?tab=settings`);
        },
        onError: (e) => setP(problem(e)),
      },
    );
  };

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="New section"
      description="Name it the way students know it. You can add the roster and booking dates once it exists."
      submitLabel="Create section"
      pending={create.isPending}
      error={formProblem(p, ["name", "semester"])}
      onSubmit={submit}
    >
      <Field label="Section name" error={fieldProblem(p, "name")}>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" placeholder="Section 004" />
      </Field>
      <Field label="Term" error={fieldProblem(p, "semester")}>
        {semesters.length ? (
          <Select value={semesterId} onChange={(e) => setSemesterId(e.target.value)}>
            {semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.is_current ? " (current)" : ""}
              </option>
            ))}
          </Select>
        ) : (
          <p className="text-small text-ink-2">No terms yet. Add a term first.</p>
        )}
      </Field>
    </FormDialog>
  );
}

function TermDialog({ term, onClose }: { term: Semester | null; onClose: () => void }) {
  const { create, update } = useSemesterMutations();
  const [name, setName] = useState(term?.name ?? "");
  const [starts, setStarts] = useState(term?.starts_on ?? "");
  const [ends, setEnds] = useState(term?.ends_on ?? "");
  const [p, setP] = useState<Problem | null>(null);
  const m = term ? update : create;

  const submit = () => {
    const n = name.trim();
    if (!n) return setP({ code: "invalid_name", text: "Enter a name, like Spring 2027.", field: "name" });
    if (!starts) return setP({ code: "starts", text: "Choose the first day of the term.", field: "starts_on" });
    if (!ends) return setP({ code: "ends", text: "Choose the last day of the term.", field: "ends_on" });
    if (ends < starts) return setP({ code: "invalid_semester", text: "The last day must be on or after the first day.", field: "ends_on" });
    setP(null);
    const done = { onSuccess: () => (toast({ message: term ? `Saved ${n}.` : `Added ${n}.` }), onClose()), onError: (e: unknown) => setP(problem(e)) };
    if (term) update.mutate({ semester_id: term.id, name: n, starts_on: starts, ends_on: ends }, done);
    else create.mutate({ name: n, starts_on: starts, ends_on: ends }, done);
  };

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={term ? `Edit ${term.name}` : "Add a term"}
      description={term ? "Dates are in course time, New York." : "A term groups the sections you teach in it. Dates are in course time, New York."}
      submitLabel={term ? "Save term" : "Add term"}
      pending={m.isPending}
      error={formProblem(p, ["name", "starts_on", "ends_on"])}
      onSubmit={submit}
    >
      <Field label="Term name" error={fieldProblem(p, "name")}>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Spring 2027" autoComplete="off" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First day" error={fieldProblem(p, "starts_on")}>
          <Input type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />
        </Field>
        <Field label="Last day" error={fieldProblem(p, "ends_on")}>
          <Input type="date" value={ends} min={starts || undefined} onChange={(e) => setEnds(e.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}

function SectionsSkeleton() {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        Loading sections
      </span>
      <ul aria-hidden="true" className="border-t border-rule-strong sm:hidden">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="flex min-h-[68px] flex-col justify-center gap-1.5 border-b border-border py-3">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-56" />
          </li>
        ))}
      </ul>
      <TableSkeleton />
    </div>
  );
}

function TableSkeleton() {
  return (
    <div aria-hidden="true" className="hidden overflow-hidden rounded-lg border border-border bg-card sm:block">
      <div className="border-b border-rule-strong px-3 py-2.5">
        <Skeleton className="h-4 w-40" />
      </div>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className={cn("flex gap-6 px-3 py-3.5", i < 3 && "border-b border-border")}>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="ml-auto h-5 w-16" />
        </div>
      ))}
    </div>
  );
}
