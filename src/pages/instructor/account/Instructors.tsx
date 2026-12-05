import { useMemo, useRef, useState, type FormEvent } from "react";
import { isApiError } from "@/lib/api/http";
import { useInstructors, useInvite, useRevoke, type InstructorRow } from "@/lib/queries/instructor/account";
import { formatShortDate, plural } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Checkbox, Table, TableFrame, TableScroll, TBody, Td, Th, THead, Tr } from "@/components/ui/Table";
import { FilterTabs } from "@/components/ui/Tabs";
import { toast } from "@/components/ui/Toast";
import { accountProblem, type AccountProblem } from "./errors";

export type InstructorState = "active" | "invited" | "removed";
export const instructorState = (r: InstructorRow): InstructorState => (r.revoked_at ? "removed" : r.accepted ? "active" : "invited");

type Filter = "all" | InstructorState;

/** What the invite answer means, said as a result. */
export function inviteMessage(status: "invited" | "reactivated" | "already_active", email: string): string {
  if (status === "reactivated") return `Restored access for ${email} and sent a link to set a new password.`;
  if (status === "already_active") return `${email} already has access. Nothing was sent.`;
  return `Sent an invitation to ${email}.`;
}

type Ask = { kind: "remove" | "restore" | "resend"; row: InstructorRow } | null;

/**
 * Who can sign in as an instructor. Inviting adds the address to the allow-list and sends the
 * invitation; removing access bans the sign-in; restoring a removed instructor lifts the ban and
 * sends a password-reset link (an invitation if they never signed in).
 */
export function Instructors({ me }: { me: string | null }) {
  const list = useInstructors(true);
  const invite = useInvite();
  const revoke = useRevoke();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [ask, setAsk] = useState<Ask>(null);
  const [askProblem, setAskProblem] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const rows = list.data?.instructors ?? [];
  const counts = useMemo(() => {
    const c = { all: rows.length, active: 0, invited: 0, removed: 0 };
    rows.forEach((r) => c[instructorState(r)]++);
    return c;
  }, [rows]);
  const shown = rows.filter((r) => (filter === "all" || instructorState(r) === filter) && r.email.includes(q.trim().toLowerCase()));

  const confirm = async () => {
    if (!ask) return;
    const { kind, row } = ask;
    setAskProblem(null);
    try {
      if (kind === "remove") {
        await revoke.mutateAsync(row.email);
        toast({ message: `Removed access for ${row.email}.` });
        heading.current?.focus();
      } else {
        const r = await invite.mutateAsync({ email: row.email, is_super_admin: row.is_super_admin });
        toast({ message: inviteMessage(r.status, row.email) });
      }
    } catch (e) {
      const p = accountProblem(e, "That did not work. Try again.");
      // the row was saved even though the email failed: close and say so
      if (isApiError(e, "invite_email_failed")) {
        toast({ message: p.message });
        return;
      }
      setAskProblem(p.message);
      return false;
    }
  };

  return (
    <div>
      <InviteForm />

      <h3 ref={heading} tabIndex={-1} className="mt-8 text-h3 focus:outline-none">
        Everyone with access
      </h3>
      <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <FilterTabs
          label="Show instructors"
          current={filter}
          onSelect={(k) => setFilter(k as Filter)}
          items={[
            { key: "all", label: "All", count: counts.all },
            { key: "active", label: "Active", count: counts.active },
            { key: "invited", label: "Invited", count: counts.invited },
            { key: "removed", label: "Removed", count: counts.removed },
          ]}
        />
        <div className="relative lg:w-64">
          <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-[13px] text-ink-2" />
          <Input type="search" aria-label="Search by email" placeholder="Search by email" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
      </div>

      <div className="mt-3" aria-busy={list.isPending || undefined}>
        {list.isError ? (
          <ErrorState onRetry={() => list.refetch()}>{accountProblem(list.error, "The instructor list did not load. Try again.").message}</ErrorState>
        ) : (
          <TableFrame>
            <TableScroll>
              <Table caption="Instructors" className="min-w-[720px]">
                <THead>
                  <Tr>
                    <Th>Email</Th>
                    <Th>Status</Th>
                    <Th numeric>Sections</Th>
                    <Th>
                      <span className="sr-only">Actions</span>
                    </Th>
                  </Tr>
                </THead>
                <TBody>
                  {list.isPending ? (
                    [0, 1, 2].map((i) => (
                      <Tr key={i}>
                        <Td>
                          <Skeleton className="h-4 w-48" />
                        </Td>
                        <Td>
                          <Skeleton className="h-4 w-32" />
                        </Td>
                        <Td numeric>
                          <Skeleton className="ml-auto h-4 w-6" />
                        </Td>
                        <Td>
                          <Skeleton className="ml-auto h-9 w-28" />
                        </Td>
                      </Tr>
                    ))
                  ) : shown.length === 0 ? (
                    <Tr>
                      <Td colSpan={4} className="py-6 text-ink-2">
                        {rows.length === 0 ? (
                          "Nobody yet. Invite the first instructor above."
                        ) : (
                          <>
                            No instructors match. {" "}
                            <Button
                              variant="link"
                              onClick={() => {
                                setQ("");
                                setFilter("all");
                              }}
                            >
                              Show everyone
                            </Button>
                          </>
                        )}
                      </Td>
                    </Tr>
                  ) : (
                    shown.map((r) => (
                      <Row key={r.email} row={r} self={!!me && r.email === me.toLowerCase()} onAsk={(kind) => {
                        setAskProblem(null);
                        setAsk({ kind, row: r });
                      }} />
                    ))
                  )}
                </TBody>
              </Table>
            </TableScroll>
          </TableFrame>
        )}
      </div>

      <ConfirmDialog
        open={!!ask}
        onOpenChange={(o) => !o && setAsk(null)}
        tone={ask?.kind === "remove" ? "destructive" : "primary"}
        title={
          ask?.kind === "remove"
            ? ask.row.accepted
              ? `Remove access for ${ask.row.email}?`
              : `Cancel the invitation to ${ask.row.email}?`
            : ask?.kind === "restore"
              ? `Restore access for ${ask.row.email}?`
              : `Send the invitation to ${ask?.row.email ?? ""} again?`
        }
        description={
          ask?.kind === "remove"
            ? ask.row.accepted
              ? `They are signed out and cannot sign in again. Their ${plural(ask.row.section_count, "section")} and students stay as they are; you can restore access later.`
              : "The invitation link stops working. You can invite them again later."
            : ask?.kind === "restore"
              ? ask.row.accepted
                ? "Their sign-in is unblocked and they get an email with a link to set a new password."
                : "They get a new invitation email."
              : "They get a new invitation email; the earlier link stops working."
        }
        confirmLabel={ask?.kind === "remove" ? (ask.row.accepted ? "Remove access" : "Cancel invitation") : ask?.kind === "restore" ? "Restore access" : "Send again"}
        cancelLabel={ask?.kind === "remove" ? "Keep access" : "Cancel"}
        onConfirm={confirm}
      >
        {askProblem ? (
          <div role="alert" className="mt-4">
            <Callout tone="destructive">{askProblem}</Callout>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

function Row({ row, self, onAsk }: { row: InstructorRow; self: boolean; onAsk: (k: "remove" | "restore" | "resend") => void }) {
  const st = instructorState(row);
  return (
    <Tr inactive={st === "removed"}>
      <Td className="w-[40%]">
        <span className="block font-medium [overflow-wrap:anywhere]">{row.email}</span>
        {row.is_super_admin || self ? (
          <span className="block text-label text-ink-2">{[row.is_super_admin ? "Site administrator" : null, self ? "You" : null].filter(Boolean).join(", ")}</span>
        ) : null}
      </Td>
      <Td className="whitespace-nowrap">
        {st === "active" ? (
          <StatusLabel tone="success">Active{row.accepted_at ? ` since ${formatShortDate(row.accepted_at)}` : ""}</StatusLabel>
        ) : st === "invited" ? (
          <StatusLabel tone="quiet">Invited {formatShortDate(row.invited_at)}, not joined yet</StatusLabel>
        ) : (
          <StatusLabel tone="muted">Access removed {formatShortDate(row.revoked_at!)}</StatusLabel>
        )}
      </Td>
      <Td numeric className="tnum">
        {row.accepted ? row.section_count : ""}
      </Td>
      <Td align="right">
        <div className="flex justify-end gap-2">
          {st === "removed" ? (
            <Button size="sm" variant="secondary" onClick={() => onAsk("restore")}>
              Restore access
            </Button>
          ) : (
            <>
              {st === "invited" ? (
                <Button size="sm" variant="secondary" onClick={() => onAsk("resend")}>
                  Send again
                </Button>
              ) : null}
              {self ? null : (
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => onAsk("remove")}>
                  <Icon name="close" size={16} />
                  {st === "invited" ? "Cancel invitation" : "Remove access"}
                </Button>
              )}
            </>
          )}
        </div>
      </Td>
    </Tr>
  );
}

function InviteForm() {
  const [email, setEmail] = useState("");
  const [admin, setAdmin] = useState(false);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const [asking, setAsking] = useState(false);
  const invite = useInvite();
  const input = useRef<HTMLInputElement>(null);
  const clean = email.trim().toLowerCase();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
      setProblem({ field: "email", message: "Enter the instructor’s full email address, like name@university.edu." });
      input.current?.focus();
      return;
    }
    setProblem(null);
    setAsking(true);
  };

  const send = async () => {
    try {
      const r = await invite.mutateAsync({ email: clean, is_super_admin: admin });
      toast({ message: inviteMessage(r.status, clean) });
      setEmail("");
      setAdmin(false);
    } catch (e) {
      // shown under the form (invite_email_failed: the row was saved and shows up with Send again)
      setProblem(accountProblem(e, "The invitation was not sent. Try again."));
    } finally {
      requestAnimationFrame(() => input.current?.focus());
    }
  };

  return (
    <form onSubmit={submit} noValidate className="max-w-[560px]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Invite an instructor" hint="They get an email with a link to choose a password." error={problem?.field === "email" ? problem.message : undefined} className="flex-1">
          <Input ref={input} type="email" name="email" autoComplete="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@university.edu" />
        </Field>
        <Button type="submit" variant="primary" className="sm:mb-0">
          <Icon name="mail" size={18} />
          Send invitation
        </Button>
      </div>
      <label className="mt-3 flex min-h-11 items-center gap-3 text-small">
        <Checkbox checked={admin} onChange={(e) => setAdmin(e.target.checked)} aria-label="Also make them a site administrator" aria-describedby="admin-hint" />
        <span>
          Also make them a site administrator
          <span id="admin-hint" className="block text-label text-muted-foreground">
            Site administrators invite instructors, publish the terms and open the vault.
          </span>
        </span>
      </label>
      {problem && problem.field !== "email" ? (
        <div role="alert" className="mt-3">
          <Callout tone={isApiError(invite.error, "invite_email_failed") ? "warning" : "destructive"}>{problem.message}</Callout>
        </div>
      ) : null}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="primary"
        title={`Invite ${clean}${admin ? " as a site administrator" : ""}?`}
        description={
          admin
            ? "They get an invitation email. As a site administrator they can also invite and remove instructors, publish the terms and open the vault."
            : "They get an invitation email and can then create their own sections."
        }
        confirmLabel="Send invitation"
        pendingLabel="Sending…"
        onConfirm={send}
      />
    </form>
  );
}
