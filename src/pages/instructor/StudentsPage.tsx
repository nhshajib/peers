import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCurrentSection } from "@/lib/queries/instructor";
import {
  useGrades,
  useNameCorrections,
  usePinResets,
  useRoster,
  useStudentActions,
  type GradeRow,
  type PinResetRequest,
  type RosterStudent,
} from "@/lib/queries/instructor/students";
import { instructorApi } from "@/lib/api/instructor";
import { courseDateOnly } from "@/lib/dateOnly";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Button, buttonVariants } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Icon } from "@/components/ui/Icon";
import { inputClass } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { Pagination, Table, TableFrame, TableScroll, TBody, Td, Th, THead, Tr, usePageParam } from "@/components/ui/Table";
import { FilterTabs } from "@/components/ui/Tabs";
import { toast } from "@/components/ui/Toast";
import { AddStudentDialog } from "./students/AddStudentDialog";
import { ClaimCodeDialog, type IssuedCode } from "./students/ClaimCodeDialog";
import { rosterProblem } from "./students/errors";
import { ImportDialog } from "./students/ImportDialog";
import { toCsv } from "./students/importParse";
import { RequestsPanel } from "./students/RequestsPanel";
import { StudentSheet } from "./students/StudentSheet";
import { AccountStatus, accountState, compact } from "./students/status";

const PAGE_SIZE = 25;

type Filter = "all" | "active" | "inactive" | "unclaimed" | "locked";
const FILTERS: ReadonlyArray<{ key: Filter; label: string; test: (s: RosterStudent) => boolean }> = [
  { key: "all", label: "All", test: () => true },
  { key: "active", label: "Active", test: (s) => s.is_active },
  { key: "inactive", label: "Inactive", test: (s) => !s.is_active },
  { key: "unclaimed", label: "Not signed in yet", test: (s) => !s.is_claimed },
  { key: "locked", label: "Locked", test: (s) => !!s.locked_until },
];

/** Accent- and case-insensitive name match. */
const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Students: the section's roster with search, filters, sign-in state and days counted,
 * a side sheet per student, and the requests students send from the sign-in screen.
 */
export default function StudentsPage() {
  const { section, sections, init } = useCurrentSection();
  const sid = section?.id;
  const sectionName = section?.name ?? "this section";
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "requests" ? "requests" : "roster";
  const filter = (FILTERS.find((f) => f.key === params.get("filter"))?.key ?? "all") as Filter;
  const q = params.get("q") ?? "";

  const roster = useRoster(sid);
  const grades = useGrades(sid);
  const pinResets = usePinResets(sid, "pending");
  const names = useNameCorrections(sid, "pending");
  const actions = useStudentActions(sid);

  const [openId, setOpenId] = useState<string | null>(() => params.get("student"));
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const [exporting, setExporting] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = section ? `Students, ${section.name} | PeerFeedback` : "Students | PeerFeedback";
    return () => {
      document.title = "PeerFeedback";
    };
  }, [section]);

  // A new section closes whatever was open for the old one.
  useEffect(() => setOpenId(null), [sid]);

  const students = useMemo(() => roster.data?.students ?? [], [roster.data]);
  const gradeBy = useMemo(() => new Map((grades.data?.rows ?? []).map((g) => [g.student_id, g])), [grades.data]);
  const resetBy = useMemo(() => new Map((pinResets.data?.requests ?? []).map((r) => [r.student_id, r])), [pinResets.data]);
  const requestCount = pinResets.data && names.data ? pinResets.data.requests.length + names.data.requests.length : undefined;

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, students.filter(f.test).length])) as Record<Filter, number>, [students]);
  const visible = useMemo(() => {
    const test = FILTERS.find((f) => f.key === filter)!.test;
    const needle = norm(q.trim());
    return students.filter((s) => test(s) && (!needle || norm(s.display_name).includes(needle) || norm(`${s.last_name} ${s.first_name}`).includes(needle)));
  }, [students, filter, q]);
  const page = usePageParam(Math.ceil(visible.length / PAGE_SIZE));
  const pageRows = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const open = students.find((s) => s.id === openId) ?? null;

  const setParam = (k: string, v: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v) n.set(k, v);
        else n.delete(k);
        if (k !== "page") n.delete("page");
        return n;
      },
      { replace: true },
    );

  /**
   * From the table the toast carries Undo. From the side sheet it does not: the sheet is
   * modal, so the page (and the toast) cannot be clicked, and its own switch undoes it.
   */
  const toggleActive = async (s: RosterStudent, active: boolean, withUndo = true) => {
    await actions.toggleActive.mutateAsync({ student_id: s.id, active });
    toast({
      message: active ? `Set ${s.display_name} active.` : `Set ${s.display_name} inactive. They were signed out.`,
      undo: withUndo
        ? () =>
            actions.toggleActive.mutate(
              { student_id: s.id, active: !active },
              { onError: (e) => toast({ message: rosterProblem(e, sectionName).message }) },
            )
        : undefined,
    });
  };

  const resetFromRow = async (s: RosterStudent, r: PinResetRequest) => {
    try {
      const c = await actions.resetPin.mutateAsync({ request_id: r.id });
      setIssued({ name: s.display_name, code: c.claim_code, expiresAt: c.expires_at, reason: "reset" });
    } catch (e) {
      toast({ message: rosterProblem(e, sectionName).message });
    }
  };

  const unlockFromRow = async (s: RosterStudent) => {
    try {
      await actions.unlock.mutateAsync(s.id);
      toast({ message: `Unlocked ${s.display_name}. They can sign in with their PIN now.` });
    } catch (e) {
      toast({ message: rosterProblem(e, sectionName).message });
    }
  };

  const exportGrades = async () => {
    if (!sid) return;
    setExporting(true);
    try {
      const r = await instructorApi<{ rows: GradeRow[] }>("export_grades", { section_id: sid });
      const csv = toCsv(
        ["Name", "Active", "Days counted", "Participation score (of 10)"],
        r.rows.map((g) => [g.name, g.is_active ? "Yes" : "No", g.days_submitted, g.score]),
      );
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `grades-${sectionName.replace(/[^\w-]+/g, "-").toLowerCase()}-${courseDateOnly()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({ message: `Exported grades for ${plural(r.rows.length, "student")}.` });
    } catch (e) {
      toast({ message: `Couldn’t export grades. ${rosterProblem(e, sectionName).message}` });
    } finally {
      setExporting(false);
    }
  };

  if (init.data && sections.length === 0) {
    return (
      <div className="max-w-[680px]">
        <h1 className="text-h1 lg:text-title">Students</h1>
        <EmptyState title="No sections yet" className="mt-6">
          Create a section first; then add its students here, one by one or from a class list.
        </EmptyState>
        <TLink to="/instructor/sections" className={cn(buttonVariants({ variant: "primary", size: "md" }), "mt-1")}>
          Set up a section
        </TLink>
      </div>
    );
  }

  const active = counts.active ?? 0;
  const inactive = counts.inactive ?? 0;

  return (
    <div className="pf-stagger">
      <header style={{ ["--i" as string]: 0 }} className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
        <div className="min-w-0">
          <h1 ref={headingRef} tabIndex={-1} className="pf-lcp text-h1 outline-none lg:text-title">
            Students
          </h1>
          <p className="tnum mt-1 text-ink-2">
            {section ? `${section.name}. ` : ""}
            {roster.data ? `${active} active${inactive ? ` and ${inactive} inactive` : ""}.` : <span className="inline-block w-40" />}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className={compact} onClick={() => setAdding(true)} disabled={!sid}>
            <Icon name="plus" size={18} />
            Add student
          </Button>
          <Button className={compact} onClick={() => setImporting(true)} disabled={!sid || !roster.data}>
            <Icon name="upload" size={18} />
            Import class list
          </Button>
          <Button className={compact} variant="ghost" onClick={exportGrades} loading={exporting} loadingLabel="Exporting…" disabled={!sid}>
            <Icon name="download" size={18} />
            Export grades
          </Button>
        </div>
      </header>

      <div style={{ ["--i" as string]: 1 }} className="mt-6 border-b border-border">
        <nav aria-label="Students views" className="-mb-px flex gap-6">
          {(["roster", "requests"] as const).map((v) => (
            <TLink
              key={v}
              to={v === "roster" ? "/instructor/students" : "/instructor/students?view=requests"}
              replace
              aria-current={view === v ? "page" : undefined}
              className={cn(
                "inline-flex h-11 items-center gap-2 border-b-2 text-small font-medium no-underline transition-[color,border-color] duration-1 ease-out",
                view === v ? "border-foreground font-semibold text-foreground" : "border-transparent text-ink-2 hover:text-foreground",
              )}
            >
              {v === "roster" ? "Roster" : "Requests"}
              {v === "roster" ? (
                roster.data ? <span className="tnum font-medium text-muted-foreground">{students.length}</span> : null
              ) : requestCount !== undefined ? (
                <span className={cn("tnum font-medium", requestCount > 0 ? "text-primary" : "text-muted-foreground")}>
                  {requestCount > 0 ? `${requestCount} waiting` : 0}
                </span>
              ) : null}
            </TLink>
          ))}
        </nav>
      </div>

      <div style={{ ["--i" as string]: 2 }} className="mt-5">
        {view === "requests" && sid ? (
          <RequestsPanel sid={sid} sectionName={sectionName} actions={actions} onIssued={setIssued} pinResets={pinResets} names={names} />
        ) : (
          <>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <FilterTabs
                label="Filter students"
                current={filter}
                onSelect={(k) => setParam("filter", k === "all" ? null : k)}
                items={FILTERS.map((f) => ({ key: f.key, label: f.label, count: roster.data ? counts[f.key] : undefined }))}
              />
              <div role="search" className="relative lg:w-72">
                <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <label htmlFor="student-q" className="sr-only">
                  Search students
                </label>
                <input
                  id="student-q"
                  type="search"
                  value={q}
                  onChange={(e) => setParam("q", e.target.value || null)}
                  placeholder="Search by name"
                  autoComplete="off"
                  className={cn(inputClass, "h-11 pl-10 lg:h-10")}
                />
              </div>
            </div>

            <TableFrame className="mt-4">
              {roster.isPending ? (
                <RosterSkeleton />
              ) : roster.isError ? (
                <div className="px-4">
                  <ErrorState onRetry={() => roster.refetch()}>Couldn’t load the roster. Check your connection and try again.</ErrorState>
                </div>
              ) : students.length === 0 ? (
                <EmptyState
                  variant="row"
                  title={`No students in ${sectionName} yet`}
                  headingLevel={2}
                  action={
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" onClick={() => setImporting(true)}>
                        <Icon name="upload" size={18} />
                        Import class list
                      </Button>
                      <Button onClick={() => setAdding(true)}>Add one student</Button>
                    </div>
                  }
                >
                  Import the class list from your course system, or add students one by one. Each student chooses a PIN the first
                  time they sign in.
                </EmptyState>
              ) : (
                <>
                  <TableScroll>
                    <Table caption={`Students in ${sectionName}, sorted by last name. ${visible.length} shown.`} className="sm:min-w-[760px]">
                      <THead>
                        <Tr>
                          <Th>Name</Th>
                          <Th>Sign-in</Th>
                          <Th numeric>Days counted</Th>
                          <Th className="hidden sm:table-cell">University ID</Th>
                          <Th>Active</Th>
                          <Th className="hidden sm:table-cell">
                            <span className="sr-only">Quick action</span>
                          </Th>
                        </Tr>
                      </THead>
                      <TBody>
                        {pageRows.map((s) => (
                          <RosterRow
                            key={s.id}
                            s={s}
                            grade={gradeBy.get(s.id)}
                            gradesLoading={grades.isPending}
                            reset={resetBy.get(s.id)}
                            selected={s.id === openId}
                            onOpen={() => setOpenId(s.id)}
                            onToggle={(v) => toggleActive(s, v).catch((e) => toast({ message: rosterProblem(e, sectionName).message }))}
                            toggling={actions.toggleActive.isPending && actions.toggleActive.variables?.student_id === s.id}
                            onReset={(r) => resetFromRow(s, r)}
                            onUnlock={() => unlockFromRow(s)}
                          />
                        ))}
                      </TBody>
                    </Table>
                  </TableScroll>
                  {visible.length === 0 ? (
                    <EmptyState variant="row">
                      {q ? `No students match “${q}”.` : `No ${FILTERS.find((f) => f.key === filter)!.label.toLowerCase()} students.`}{" "}
                      <button
                        type="button"
                        className="font-medium text-foreground underline underline-offset-[3px]"
                        onClick={() => setParams(new URLSearchParams(), { replace: true })}
                      >
                        Show all students
                      </button>
                    </EmptyState>
                  ) : visible.length > PAGE_SIZE ? (
                    <Pagination page={page} pageSize={PAGE_SIZE} total={visible.length} noun="students" />
                  ) : null}
                </>
              )}
            </TableFrame>
          </>
        )}
      </div>

      <StudentSheet
        student={open}
        grade={open ? gradeBy.get(open.id) : undefined}
        resetRequest={open ? resetBy.get(open.id) : undefined}
        sectionName={sectionName}
        actions={actions}
        onClose={() => setOpenId(null)}
        onIssued={setIssued}
        onToggleActive={(s, v) => toggleActive(s, v, false)}
        afterDelete={headingRef}
      />
      <AddStudentDialog open={adding} onOpenChange={setAdding} sectionName={sectionName} add={actions.add} />
      <ImportDialog open={importing} onOpenChange={setImporting} sectionName={sectionName} roster={students} bulkImport={actions.bulkImport} />
      <ClaimCodeDialog issued={issued} onClose={() => setIssued(null)} />
    </div>
  );
}

function RosterRow({
  s,
  grade,
  gradesLoading,
  reset,
  selected,
  onOpen,
  onToggle,
  toggling,
  onReset,
  onUnlock,
}: {
  s: RosterStudent;
  grade?: GradeRow;
  gradesLoading: boolean;
  reset?: PinResetRequest;
  selected: boolean;
  onOpen: () => void;
  onToggle: (v: boolean) => void;
  toggling: boolean;
  onReset: (r: PinResetRequest) => Promise<void>;
  onUnlock: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const state = accountState(s, !!reset);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Tr inactive={!s.is_active} selected={selected}>
      <Td className="max-w-[260px]">
        <button
          type="button"
          onClick={onOpen}
          aria-haspopup="dialog"
          aria-label={`${s.display_name}, open details`}
          className="-mx-1 rounded px-1 text-left font-semibold text-foreground underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="break-words">{s.display_name}</span>
        </button>
        {!s.is_active ? <span className="block text-label text-muted-foreground">Inactive</span> : null}
      </Td>
      <Td>
        <AccountStatus student={s} resetRequested={!!reset} short />
      </Td>
      <Td numeric>
        {grade ? (
          <>
            {grade.days_submitted} <span className="text-muted-foreground">of 10</span>
          </>
        ) : gradesLoading ? (
          <Skeleton className="ml-auto h-4 w-12" />
        ) : (
          <span className="text-muted-foreground">…</span>
        )}
      </Td>
      <Td className={cn("hidden sm:table-cell", !s.has_university_id && "text-muted-foreground")}>{s.has_university_id ? "On file" : "None"}</Td>
      <Td className="py-1">
        <Switch checked={s.is_active} disabled={toggling} onCheckedChange={onToggle} aria-label={`Active: ${s.display_name}`} />
      </Td>
      <Td align="right" className="hidden py-1 sm:table-cell">
        {state === "reset" && reset ? (
          <Button className={compact} onClick={() => run(() => onReset(reset))} loading={busy} loadingLabel="Resetting…" aria-label={`Reset PIN for ${s.display_name}`}>
            Reset PIN
          </Button>
        ) : state === "locked" ? (
          <Button className={compact} onClick={() => run(onUnlock)} loading={busy} loadingLabel="Unlocking…" aria-label={`Unlock ${s.display_name}`}>
            Unlock
          </Button>
        ) : null}
      </Td>
    </Tr>
  );
}

function RosterSkeleton() {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        Loading the roster
      </span>
      <div aria-hidden="true" className="border-b border-rule-strong px-3 py-2.5">
        <Skeleton className="h-4 w-40" />
      </div>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} aria-hidden="true" className="flex h-[57px] items-center gap-6 border-b border-border px-3 last:border-b-0">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="ml-auto h-4 w-12" />
        </div>
      ))}
    </div>
  );
}
