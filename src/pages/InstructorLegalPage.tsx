import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useInstructorInit } from "@/lib/queries/instructor";
import { DOC_TYPES, useLegalCurrent, useLegalHistory, usePublishLegal, type DocType, type LegalDoc } from "@/lib/queries/instructor/account";
import { COURSE_TZ } from "@/lib/dateOnly";
import { TLink } from "@/components/nav/TLink";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Textarea } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { FilterTabs } from "@/components/ui/Tabs";
import { toast } from "@/components/ui/Toast";
import { accountProblem } from "@/pages/instructor/account/errors";
import { Markdown } from "@/pages/instructor/account/Markdown";

export const docName: Record<DocType, string> = { privacy: "Privacy notice", terms: "Terms of use", cookies: "Cookie notice" };
const builtIn: Partial<Record<DocType, string>> = { privacy: "/privacy", terms: "/terms" };

export const proseClass =
  "max-w-[66ch] text-body text-foreground [&_a]:font-medium [&_a]:underline [&_a]:decoration-1 [&_a]:underline-offset-[3px] " +
  "[&_code]:mono [&_code]:text-small [&_h2]:mt-8 [&_h2]:font-display [&_h2]:text-h2 [&_h3]:mt-6 [&_h3]:text-h3 [&_h4]:mt-5 [&_h4]:text-small [&_h4]:font-semibold " +
  "[&_li]:mt-1.5 [&_ol]:mt-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mt-3 [&_strong]:font-semibold [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6 [&>:first-child]:mt-0";

/** Long date with the year ("Sunday, November 15, 2026"): legal versions outlive a semester. */
const longDate = (v: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: COURSE_TZ, weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(v));

const isDoc = (v: string | null): v is DocType => !!v && (DOC_TYPES as readonly string[]).includes(v);

/**
 * Terms and privacy: the version students and instructors see now, read inside the app. The
 * site administrator also publishes a new version (Markdown, with a preview) and reads the history.
 * `measure` width (680 px) for reading.
 */
export default function InstructorLegalPage() {
  const [params, setParams] = useSearchParams();
  const doc: DocType = isDoc(params.get("doc")) ? (params.get("doc") as DocType) : "privacy";
  const init = useInstructorInit();
  const admin = !!init.data?.is_super_admin;
  const current = useLegalCurrent(doc);
  const [editing, setEditing] = useState(false);
  const [lastDoc, setLastDoc] = useState(doc);
  if (lastDoc !== doc) {
    setLastDoc(doc);
    setEditing(false);
  }

  useEffect(() => {
    document.title = `${docName[doc]} | PeerFeedback`;
    return () => {
      document.title = "PeerFeedback";
    };
  }, [doc]);

  const d = current.data;
  const published = d && d.version > 0 && d.body_md;

  return (
    <div className="max-w-[680px]">
      <PageHeader
        title="Terms and privacy"
        lede={admin ? "What students and instructors agree to. As site administrator you publish new versions here." : "The documents that cover this tool."}
      />
      <FilterTabs
        label="Document"
        className="mt-6"
        current={doc}
        items={DOC_TYPES.map((t) => ({ key: t, label: docName[t], to: `/instructor/legal?doc=${t}` }))}
        onSelect={(k) => setParams({ doc: k }, { replace: true })}
      />

      <div className="mt-6 border-t border-rule-strong pt-5">
        {current.isError ? (
          <ErrorState onRetry={() => current.refetch()}>The {docName[doc].toLowerCase()} did not load. Check your connection and try again.</ErrorState>
        ) : !d ? (
          <div role="status" aria-label="Loading the document" aria-busy="true">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="mt-6 h-6 w-56" />
            <Skeleton className="mt-3 h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-4/5" />
          </div>
        ) : editing ? (
          <Editor doc={doc} current={d} onDone={() => setEditing(false)} />
        ) : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="tnum text-small text-ink-2">
                {published
                  ? `Version ${d.version}${d.published_at ? `, published ${longDate(d.published_at)}` : ""}.`
                  : "No version published in the app yet."}
              </p>
              {admin ? (
                <Button variant="secondary" className="lg:h-9 lg:px-3 lg:text-small" onClick={() => setEditing(true)}>
                  <Icon name="upload" size={18} />
                  {published ? "Publish a new version" : "Publish the first version"}
                </Button>
              ) : null}
            </div>
            {published ? (
              <Markdown source={d.body_md!} className={`${proseClass} mt-6`} />
            ) : (
              <EmptyState className="mt-5" title={`The built-in ${docName[doc].toLowerCase()} applies`}>
                {builtIn[doc] ? (
                  <>
                    Until a version is published here, everyone reads the{" "}
                    <TLink to={builtIn[doc]!} className="font-medium text-foreground underline decoration-1 underline-offset-[3px]">
                      {docName[doc].toLowerCase()} on the public site
                    </TLink>
                    .
                  </>
                ) : (
                  <>
                    No separate cookie notice is published. The{" "}
                    <TLink to="/privacy" className="font-medium text-foreground underline decoration-1 underline-offset-[3px]">
                      privacy notice
                    </TLink>{" "}
                    covers it: no advertising, no analytics trackers and no tracking cookies.
                  </>
                )}
                {admin ? " Publish a version to replace it." : ""}
              </EmptyState>
            )}
          </>
        )}
      </div>

      {admin && d ? <History doc={doc} /> : null}
    </div>
  );
}

function Editor({ doc, current, onDone }: { doc: DocType; current: LegalDoc; onDone: () => void }) {
  const [body, setBody] = useState(current.body_md ?? "");
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const publish = usePublishLegal();
  const area = useRef<HTMLTextAreaElement>(null);
  const next = (current.version || 0) + 1;
  const empty = body.trim().length === 0;
  const unchanged = body === (current.body_md ?? "");

  return (
    <div>
      <h2 className="font-display text-h2">
        {docName[doc]}, version {next}
      </h2>
      <p className="mt-1 text-small text-ink-2">Write in Markdown: # headings, - lists, **bold** and [links](https://example.org).</p>
      <SegmentedControl
        legend="View"
        className="mt-4"
        options={[
          { value: "write", label: "Write" },
          { value: "preview", label: "Preview" },
        ]}
        value={mode}
        onChange={setMode}
      />
      <div className="mt-4">
        {mode === "write" ? (
          <Field label="Document text" error={tried && empty ? "The document is empty. Write the text or paste it in." : undefined}>
            <Textarea ref={area} value={body} onChange={(e) => setBody(e.target.value)} rows={18} maxLength={200_000} className="mono text-small" />
          </Field>
        ) : (
          <div className="min-h-[200px] rounded-lg border border-border bg-card px-5 py-4">
            {empty ? <p className="text-small text-muted-foreground">Nothing to preview yet.</p> : <Markdown source={body} className={proseClass} />}
          </div>
        )}
      </div>
      {problem ? (
        <div role="alert" className="mt-4">
          <Callout tone="destructive">{problem}</Callout>
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={unchanged && !empty}
          onClick={() => {
            setTried(true);
            if (empty) {
              setMode("write");
              requestAnimationFrame(() => area.current?.focus());
              return;
            }
            setAsking(true);
          }}
        >
          Publish version {next}
        </Button>
        <Button variant="secondary" onClick={onDone} disabled={publish.isPending}>
          Cancel
        </Button>
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="primary"
        title={`Publish version ${next} of the ${docName[doc].toLowerCase()}?`}
        description="Students and instructors see it right away. Earlier versions stay in the history."
        confirmLabel="Publish"
        pendingLabel="Publishing…"
        onConfirm={async () => {
          setProblem(null);
          try {
            const r = await publish.mutateAsync({ doc_type: doc, body_md: body });
            toast({ message: `Published version ${r.version} of the ${docName[doc].toLowerCase()}.` });
            onDone();
          } catch (e) {
            setProblem(accountProblem(e, "The document was not published. Your text is still here; try again.").message);
          }
        }}
      />
    </div>
  );
}

function History({ doc }: { doc: DocType }) {
  const h = useLegalHistory(doc, true);
  const versions = h.data?.versions ?? [];
  return (
    <section aria-labelledby="history-h" className="mt-12 border-t border-border pt-6">
      <h2 id="history-h" className="font-display text-h2">
        Version history
      </h2>
      {h.isError ? (
        <ErrorState className="mt-3" onRetry={() => h.refetch()}>
          {accountProblem(h.error, "The history did not load. Try again.").message}
        </ErrorState>
      ) : h.isPending ? (
        <div role="status" aria-label="Loading the history" className="mt-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="mt-1 h-14 w-full" />
        </div>
      ) : versions.length === 0 ? (
        <p className="mt-2 text-small text-ink-2">No versions published yet.</p>
      ) : (
        <ul role="list" className="mt-3 border-t border-border">
          {versions.map((v) => (
            <li key={v.id} className="border-b border-border">
              <details className="group">
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-2 [&::-webkit-details-marker]:hidden">
                  <Icon name="chevron-right" size={18} className="flex-none text-ink-2 transition-transform duration-1 group-open:rotate-90" />
                  <span className="tnum min-w-0 flex-1">
                    <span className="font-semibold">Version {v.version}</span>
                    <span className="text-ink-2">, {longDate(v.published_at)}</span>
                  </span>
                  {v.is_current ? <StatusLabel tone="success">Current</StatusLabel> : null}
                </summary>
                <div className="pb-6 pl-7">
                  <Markdown source={v.body_md} className={`${proseClass} text-small`} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
