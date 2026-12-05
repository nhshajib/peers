import { useState, type ReactNode } from "react";
import { formatWhen } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FieldError } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { FilterTabs } from "@/components/ui/Tabs";
import { toast } from "@/components/ui/Toast";
import {
  useNameCorrections,
  usePinResets,
  type NameCorrectionRequest,
  type PinResetRequest,
  type StudentActions,
} from "@/lib/queries/instructor/students";
import type { IssuedCode } from "./ClaimCodeDialog";
import { rosterProblem } from "./errors";
import { compact } from "./status";

type Props = {
  sid: string;
  sectionName: string;
  actions: StudentActions;
  onIssued: (code: IssuedCode) => void;
  /** Pending lists, loaded by the page (their counts sit on the tab). */
  pinResets: ReturnType<typeof usePinResets>;
  names: ReturnType<typeof useNameCorrections>;
};

/**
 * Requests students sent from the sign-in screen: PIN resets and name corrections.
 * Waiting first (the sidebar counts these); Handled keeps the record.
 */
export function RequestsPanel({ sid, sectionName, actions, onIssued, pinResets, names }: Props) {
  const [view, setView] = useState<"waiting" | "handled">("waiting");
  const handled = view === "handled";
  const pinDone = usePinResets(sid, "completed", handled);
  const pinRejected = usePinResets(sid, "rejected", handled);
  const nameApproved = useNameCorrections(sid, "approved", handled);
  const nameRejected = useNameCorrections(sid, "rejected", handled);

  const waiting = (pinResets.data?.requests.length ?? 0) + (names.data?.requests.length ?? 0);

  return (
    <div>
      <FilterTabs
        label="Show requests"
        current={view}
        onSelect={(k) => setView(k as "waiting" | "handled")}
        items={[
          { key: "waiting", label: "Waiting", count: pinResets.data && names.data ? waiting : undefined },
          { key: "handled", label: "Handled" },
        ]}
      />

      <Group
        id="pin-h"
        title="PIN reset requests"
        query={handled ? merge(pinDone, pinRejected) : pinResets}
        what="PIN reset requests"
        empty={handled ? "No handled PIN resets yet." : "No student is waiting for a PIN reset. Requests sent from the sign-in screen appear here."}
        render={(rows: PinResetRequest[]) =>
          rows.map((r) => <PinRow key={r.id} r={r} actions={actions} onIssued={onIssued} sectionName={sectionName} />)
        }
      />

      <Group
        id="names-h"
        title="Name corrections"
        query={handled ? merge(nameApproved, nameRejected) : names}
        what="name corrections"
        empty={handled ? "No handled name corrections yet." : "No name corrections are waiting. Students ask for one when they cannot find their name at sign-in."}
        render={(rows: NameCorrectionRequest[]) => rows.map((r) => <NameRow key={r.id} r={r} actions={actions} sectionName={sectionName} />)}
      />
    </div>
  );
}

type ListQuery<T> = { data?: { requests: T[] }; isPending: boolean; isError: boolean; fetchStatus: string; refetch: () => unknown };

/** Two status lists shown as one, newest first. */
function merge<T extends { created_at: string }>(a: ListQuery<T>, b: ListQuery<T>): ListQuery<T> {
  return {
    data: a.data && b.data ? { requests: [...a.data.requests, ...b.data.requests].sort((x, y) => y.created_at.localeCompare(x.created_at)) } : undefined,
    isPending: a.isPending || b.isPending,
    isError: a.isError || b.isError,
    fetchStatus: a.fetchStatus === "fetching" || b.fetchStatus === "fetching" ? "fetching" : "idle",
    refetch: () => Promise.all([a.refetch(), b.refetch()]),
  };
}

function Group<T>({
  id,
  title,
  query,
  what,
  empty,
  render,
}: {
  id: string;
  title: string;
  query: ListQuery<T>;
  what: string;
  empty: string;
  render: (rows: T[]) => ReactNode;
}) {
  const rows = query.data?.requests ?? [];
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="font-display text-h2">
        {title}
        {query.data ? <span className="tnum ml-2 font-sans text-small font-normal text-ink-2">{rows.length}</span> : null}
      </h2>
      <div className="mt-3 border-t border-rule-strong">
        {query.isPending && query.fetchStatus !== "idle" ? (
          <div aria-busy="true">
            <span role="status" className="sr-only">
              Loading {what}
            </span>
            {[0, 1].map((i) => (
              <div key={i} aria-hidden="true" className="border-b border-border py-4">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="mt-2 h-4 w-72 max-w-full" />
              </div>
            ))}
          </div>
        ) : query.isError ? (
          <ErrorState onRetry={() => query.refetch()}>Couldn’t load {what}. Check your connection and try again.</ErrorState>
        ) : rows.length === 0 ? (
          <EmptyState variant="row" className="px-0">
            {empty}
          </EmptyState>
        ) : (
          <ul role="list">{render(rows)}</ul>
        )}
      </div>
    </section>
  );
}

function Row({ title, meta, status, children, error }: { title: ReactNode; meta: ReactNode; status?: ReactNode; children?: ReactNode; error?: string | null }) {
  return (
    <li className="flex flex-col gap-3 border-b border-border py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <h3 className="break-words text-h3">{title}</h3>
        <p className="mt-0.5 break-words text-small text-ink-2">{meta}</p>
        {error ? <FieldError>{error}</FieldError> : null}
      </div>
      {status ? <div className="flex-none">{status}</div> : null}
      {children ? <div className="flex flex-none flex-wrap gap-2">{children}</div> : null}
    </li>
  );
}

function PinRow({ r, actions, onIssued, sectionName }: { r: PinResetRequest; actions: StudentActions; onIssued: (c: IssuedCode) => void; sectionName: string }) {
  const [busy, setBusy] = useState<null | "reset" | "decline">(null);
  const [error, setError] = useState<string | null>(null);
  const meta = `Asked ${formatWhen(r.created_at)}.${r.note ? ` Note: “${r.note}”` : ""}`;

  if (r.status !== "pending") {
    return (
      <Row
        title={r.display_name}
        meta={meta}
        status={
          r.status === "completed" ? (
            <StatusLabel tone="success">PIN reset{r.handled_at ? ` ${formatWhen(r.handled_at)}` : ""}</StatusLabel>
          ) : (
            <StatusLabel tone="muted">Declined{r.handled_at ? ` ${formatWhen(r.handled_at)}` : ""}</StatusLabel>
          )
        }
      />
    );
  }

  const reset = async () => {
    setBusy("reset");
    setError(null);
    try {
      const c = await actions.resetPin.mutateAsync({ request_id: r.id });
      onIssued({ name: r.display_name, code: c.claim_code, expiresAt: c.expires_at, reason: "reset" });
    } catch (e) {
      setError(rosterProblem(e, sectionName).message);
    } finally {
      setBusy(null);
    }
  };
  const decline = async () => {
    setBusy("decline");
    setError(null);
    try {
      await actions.rejectPinReset.mutateAsync(r.id);
      toast({ message: `Declined the PIN reset for ${r.display_name}. Their PIN still works.` });
    } catch (e) {
      setError(rosterProblem(e, sectionName).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Row title={r.display_name} meta={meta} error={error}>
      <Button className={compact} onClick={reset} loading={busy === "reset"} loadingLabel="Resetting…" disabled={busy === "decline"} aria-label={`Reset PIN for ${r.display_name}`}>
        Reset PIN
      </Button>
      <Button className={compact} variant="ghost" onClick={decline} loading={busy === "decline"} loadingLabel="Declining…" disabled={busy === "reset"} aria-label={`Decline the PIN reset for ${r.display_name}`}>
        Decline
      </Button>
    </Row>
  );
}

function NameRow({ r, actions, sectionName }: { r: NameCorrectionRequest; actions: StudentActions; sectionName: string }) {
  const [busy, setBusy] = useState<null | "approve" | "decline">(null);
  const [error, setError] = useState<string | null>(null);
  const requested = `${r.requested_first} ${r.requested_last}`;
  const title = r.current_name ? `${r.current_name} to ${requested}` : requested;
  const meta = [
    `Asked ${formatWhen(r.created_at)}`,
    r.current_name ? null : "No matching student on the roster",
    r.typed_name ? `Typed “${r.typed_name}” at sign-in` : null,
    r.reason ? `Reason: “${r.reason}”` : null,
  ]
    .filter(Boolean)
    .join(". ")
    .concat(".");

  if (r.status !== "pending") {
    return (
      <Row
        title={title}
        meta={meta}
        status={r.status === "approved" ? <StatusLabel tone="success">Approved</StatusLabel> : <StatusLabel tone="muted">Declined</StatusLabel>}
      />
    );
  }

  const approve = async () => {
    setBusy("approve");
    setError(null);
    try {
      await actions.approveName.mutateAsync(r.id);
      toast({ message: `Renamed ${r.current_name ?? "the student"} to ${requested}.` });
    } catch (e) {
      setError(rosterProblem(e, sectionName).message);
    } finally {
      setBusy(null);
    }
  };
  const decline = async () => {
    setBusy("decline");
    setError(null);
    try {
      await actions.rejectName.mutateAsync(r.id);
      toast({ message: `Declined the name correction to ${requested}.` });
    } catch (e) {
      setError(rosterProblem(e, sectionName).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Row title={<>Change {title}</>} meta={meta} error={error}>
      {r.student_id ? (
        <Button className={compact} onClick={approve} loading={busy === "approve"} loadingLabel="Approving…" disabled={busy === "decline"} aria-label={`Approve the change to ${requested}`}>
          Approve
        </Button>
      ) : null}
      <Button className={compact} variant="ghost" onClick={decline} loading={busy === "decline"} loadingLabel="Declining…" disabled={busy === "approve"} aria-label={`Decline the change to ${requested}`}>
        Decline
      </Button>
    </Row>
  );
}

