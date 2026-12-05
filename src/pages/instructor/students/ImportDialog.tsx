import { useId, useMemo, useState, type ChangeEvent } from "react";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";
import { Field, FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Textarea } from "@/components/ui/Input";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/ui/Table";
import { toast } from "@/components/ui/Toast";
import type { ImportResult, RosterStudent, StudentActions } from "@/lib/queries/instructor/students";
import { importRowProblem, rosterProblem } from "./errors";
import { parseClassList, swapNames, type ParsedRow } from "./importParse";
import { compact } from "./status";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sectionName: string;
  roster: RosterStudent[];
  bulkImport: StudentActions["bulkImport"];
};

type Step = { kind: "source" } | { kind: "preview"; rows: ParsedRow[]; columns: string } | { kind: "done"; sent: ParsedRow[]; result: ImportResult };

const MAX_ROWS = 500;
const MAX_FILE = 1_000_000;

/**
 * Paste a class list or pick a CSV file, see every row with its verdict, then import the
 * good rows in one call. The server's per-row duplicates and errors come back by row.
 */
export function ImportDialog({ open, onOpenChange, sectionName, roster, bulkImport }: Props) {
  const [text, setText] = useState("");
  const [step, setStep] = useState<Step>({ kind: "source" });
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const fileId = useId();

  const reset = () => {
    setText("");
    setStep({ kind: "source" });
    setSourceError(null);
    setSendError(null);
  };

  const close = (o: boolean) => {
    if (bulkImport.isPending) return;
    if (!o) reset();
    onOpenChange(o);
  };

  const preview = (src: string) => {
    const r = parseClassList(src, roster);
    if (r.rows.length === 0) return setSourceError("No names found. Paste one student per line, or pick a CSV file.");
    if (r.rows.length > MAX_ROWS) return setSourceError(`That list has ${r.rows.length} rows. One import takes at most 500; split it into parts.`);
    setSourceError(null);
    setStep({ kind: "preview", rows: r.rows, columns: r.columns });
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_FILE) return setSourceError("That file is larger than 1 MB. Export only the name and ID columns, then try again.");
    const content = await file.text();
    setText(content);
    preview(content);
  };

  const send = async (rows: ParsedRow[]) => {
    const good = rows.filter((r) => !r.problem);
    setSendError(null);
    try {
      const result = await bulkImport.mutateAsync(
        good.map((r) => ({ first_name: r.first_name, last_name: r.last_name, ...(r.university_id ? { university_id: r.university_id } : {}) })),
      );
      setStep({ kind: "done", sent: good, result });
      toast({ message: `Imported ${plural(result.inserted, "student")} into ${sectionName}.` });
    } catch (err) {
      setSendError(rosterProblem(err, sectionName).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-[720px]">
        {step.kind === "source" ? (
          <>
            <DialogTitle>Import a class list into {sectionName}</DialogTitle>
            <DialogDescription>
              One student per line: a full name, or first and last name in two columns, with an optional university ID in a
              third. A header row such as “First name, Last name, Student ID” is read too.
            </DialogDescription>
            <form
              className="mt-5 flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                preview(text);
              }}
            >
              <Field label="Paste the list" hint="From a spreadsheet, a CSV file or your course system.">
                <Textarea
                  name="list"
                  rows={8}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={"Ada Lovelace\nAlan Turing"}
                  className="mono text-small"
                  spellCheck={false}
                />
              </Field>
              <div className="flex flex-wrap items-center gap-3 text-small text-ink-2">
                <span>Or</span>
                <label
                  htmlFor={fileId}
                  className="inline-flex h-11 cursor-pointer items-center gap-2 rounded border border-input bg-card px-4 font-medium text-foreground transition-[background-color] duration-1 ease-out hover:bg-accent focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring"
                >
                  <Icon name="upload" size={18} />
                  Choose a CSV file
                  <input id={fileId} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={onFile} className="sr-only" />
                </label>
              </div>
              {sourceError ? <FieldError>{sourceError}</FieldError> : null}
              <DialogFooter className="mt-2">
                <Button variant="secondary" onClick={() => close(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={!text.trim()}>
                  Check the list
                </Button>
              </DialogFooter>
            </form>
          </>
        ) : step.kind === "preview" ? (
          <Preview
            rows={step.rows}
            columns={step.columns}
            sectionName={sectionName}
            pending={bulkImport.isPending}
            error={sendError}
            onBack={() => setStep({ kind: "source" })}
            onSwap={() => setStep({ ...step, rows: swapNames(step.rows, roster) })}
            onSend={() => send(step.rows)}
          />
        ) : (
          <Done sent={step.sent} result={step.result} sectionName={sectionName} onClose={() => close(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Preview({
  rows,
  columns,
  sectionName,
  pending,
  error,
  onBack,
  onSwap,
  onSend,
}: {
  rows: ParsedRow[];
  columns: string;
  sectionName: string;
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onSwap: () => void;
  onSend: () => void;
}) {
  const good = rows.filter((r) => !r.problem).length;
  const bad = rows.length - good;
  const [onlyProblems, setOnlyProblems] = useState(false);
  const shown = useMemo(() => (onlyProblems ? rows.filter((r) => r.problem) : rows), [rows, onlyProblems]);

  return (
    <>
      <DialogTitle>
        {good > 0 ? `Import ${plural(good, "student")}?` : "Nothing to import yet"}
      </DialogTitle>
      <DialogDescription>
        Read as {columns}. {bad > 0 ? `${plural(bad, "row")} will be skipped; the reason is on each row.` : "Every row is ready."}
      </DialogDescription>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button className={compact} onClick={onSwap}>
          Swap first and last names
        </Button>
        {bad > 0 ? (
          <Button className={compact} variant="ghost" aria-pressed={onlyProblems} onClick={() => setOnlyProblems((v) => !v)}>
            {onlyProblems ? "Show all rows" : `Show only the ${plural(bad, "skipped row")}`}
          </Button>
        ) : null}
      </div>
      <div className="mt-3 max-h-[46dvh] overflow-auto rounded-lg border border-border bg-card">
        <Table caption={`Rows to import into ${sectionName}`} className="min-w-[520px]">
          <THead>
            <Tr>
              <Th numeric className="sticky top-0 w-14">Row</Th>
              <Th className="sticky top-0">First name</Th>
              <Th className="sticky top-0">Last name</Th>
              <Th className="sticky top-0">University ID</Th>
              <Th className="sticky top-0">Check</Th>
            </Tr>
          </THead>
          <TBody>
            {shown.map((r) => (
              <Tr key={r.line} inactive={!!r.problem}>
                <Td numeric>{r.line}</Td>
                <Td className="max-w-[160px] break-words">{r.first_name || <span className="text-muted-foreground">Missing</span>}</Td>
                <Td className="max-w-[160px] break-words">{r.last_name || <span className="text-muted-foreground">Missing</span>}</Td>
                <Td>{r.university_id ? "Added" : <span className="text-muted-foreground">None</span>}</Td>
                <Td>
                  {r.problem ? (
                    <StatusLabel tone="warning">{r.problem}</StatusLabel>
                  ) : (
                    <StatusLabel tone="success">Ready</StatusLabel>
                  )}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </div>
      {error ? <FieldError>{error}</FieldError> : null}
      <DialogFooter>
        <Button variant="secondary" onClick={onBack} disabled={pending}>
          <Icon name="chevron-left" size={18} />
          Edit the list
        </Button>
        <Button variant="primary" onClick={onSend} disabled={good === 0} loading={pending} loadingLabel="Importing…">
          Import {plural(good, "student")}
        </Button>
      </DialogFooter>
    </>
  );
}

function Done({ sent, result, sectionName, onClose }: { sent: ParsedRow[]; result: ImportResult; sectionName: string; onClose: () => void }) {
  // Server rows are 1-based positions in what was sent.
  const failed = [...result.duplicates, ...result.errors]
    .map((f) => ({ row: sent[f.row - 1], code: f.code }))
    .filter((f) => f.row)
    .sort((a, b) => a.row.line - b.row.line);
  return (
    <>
      <DialogTitle>
        Imported {plural(result.inserted, "student")} into {sectionName}
      </DialogTitle>
      <DialogDescription>
        {failed.length === 0
          ? "Every row was added. Each student chooses a PIN the first time they sign in."
          : `${plural(failed.length, "row")} could not be added. Fix them one by one with Add student.`}
      </DialogDescription>
      {failed.length > 0 ? (
        <ul role="list" className={cn("mt-4 flex flex-col border-t border-border")}>
          {failed.map((f) => (
            <li key={f.row.line} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2.5 text-small">
              <span className="min-w-0 break-words">
                <span className="tnum text-ink-2">Row {f.row.line}: </span>
                <b className="font-semibold">
                  {f.row.first_name} {f.row.last_name}
                </b>
              </span>
              <StatusLabel tone="warning">{importRowProblem(f.code)}</StatusLabel>
            </li>
          ))}
        </ul>
      ) : (
        <Callout className="mt-4" icon="check-circle">
          Until a student signs in for the first time, the roster lists them as “Not signed in yet”.
        </Callout>
      )}
      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      </DialogFooter>
    </>
  );
}
