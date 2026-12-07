import { useRef, useState } from "react";
import type { SpeechType } from "@/lib/api/instructor";
import { useInstructorInit } from "@/lib/queries/instructor";
import { useSpeechTypeMutations } from "@/lib/queries/instructor/sections";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Switch } from "@/components/ui/Switch";
import { Table, TableFrame, TableScroll, TBody, Td, Th, THead, Tr } from "@/components/ui/Table";
import { toast } from "@/components/ui/Toast";
import { FormDialog } from "./FormDialog";
import { fieldProblem, formProblem, problem, type Problem } from "./problems";

const byOrder = (a: SpeechType, b: SpeechType) => a.sort_order - b.sort_order || a.name.localeCompare(b.name);

/**
 * Speech types are the instructor's, shared by all their sections (course-wide types come from
 * the site administrator and are read-only here). Order is the order students see.
 */
export default function SpeechTypesTab() {
  const init = useInstructorInit();
  const isSuper = init.data?.is_super_admin ?? false;
  const types = [...(init.data?.speech_types ?? [])].sort(byOrder);
  const m = useSpeechTypeMutations();
  const [editing, setEditing] = useState<SpeechType | "new" | null>(null);
  const [deleting, setDeleting] = useState<SpeechType | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const canEdit = (t: SpeechType) => !t.is_global || isSuper;

  const move = (i: number, dir: -1 | 1) => {
    const next = [...types];
    const j = i + dir;
    [next[i], next[j]] = [next[j], next[i]];
    m.reorder.mutate(
      { ids: next.map((t) => t.id) },
      {
        onSuccess: () => toast({ message: `Moved ${types[i].name} ${dir < 0 ? "up" : "down"}.`, undo: () => m.reorder.mutate({ ids: types.map((t) => t.id) }) }),
        onError: (e) => toast({ message: problem(e).text }),
      },
    );
  };

  const setActive = (t: SpeechType, active: boolean) =>
    m.update.mutate(
      { speech_type_id: t.id, is_active: active },
      {
        onSuccess: () =>
          toast({
            message: `${active ? "Turned on" : "Turned off"} ${t.name}.`,
            undo: () => m.update.mutate({ speech_type_id: t.id, is_active: !active }),
          }),
        onError: (e) => toast({ message: problem(e).text }),
      },
    );

  return (
    <div className="max-w-[936px]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 ref={headingRef} tabIndex={-1} className="font-display text-h2 outline-none">
            Speech types
          </h2>
          <p className="mt-1 max-w-[60ch] text-small text-ink-2">
            Shared by all your sections, in the order students see them. Course-wide types come from the site administrator.
          </p>
        </div>
        <Button variant="secondary" onClick={() => setEditing("new")} className="w-full sm:w-auto lg:h-9 lg:px-3 lg:text-small">
          <Icon name="plus" size={18} />
          Add speech type
        </Button>
      </div>

      {/* Phone: one row per type, no sideways scroll. */}
      <ul aria-label="Speech types" className="mt-4 divide-y divide-border rounded-lg border border-border bg-card sm:hidden">
        {types.length === 0 ? (
          <li className="px-4 py-6 text-small text-ink-2">No speech types yet. Add the speeches your course assigns, like Informative or Persuasive.</li>
        ) : null}
        {types.map((t, i) => {
          const editable = canEdit(t);
          return (
            <li key={t.id} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className={t.is_active ? "font-semibold" : "font-semibold text-ink-2"}>{t.name}</p>
                  <p className="text-small text-ink-2">
                    {t.is_makeup ? "Make-up" : "Regular"}
                    {t.is_global ? ", course-wide" : ""}
                    {t.is_active ? "" : ", not offered"}
                  </p>
                </div>
                {editable ? (
                  <Switch aria-label={`Offer ${t.name}`} checked={t.is_active} onCheckedChange={(v) => setActive(t, v)} disabled={m.update.isPending} />
                ) : (
                  <span className="text-small text-ink-2">Read-only</span>
                )}
              </div>
              {editable ? (
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <IconButton icon="chevron-down" className="rotate-180" aria-label={`Move ${t.name} up`} disabled={i === 0 || m.reorder.isPending} onClick={() => move(i, -1)} />
                  <IconButton icon="chevron-down" aria-label={`Move ${t.name} down`} disabled={i === types.length - 1 || m.reorder.isPending} onClick={() => move(i, 1)} />
                  <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setEditing(t)} aria-label={`Rename ${t.name}`}>
                    Rename
                  </Button>
                  <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(t)} aria-label={`Delete ${t.name}`}>
                    Delete
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <TableFrame className="mt-4 hidden sm:block">
        <TableScroll>
          <Table caption="Speech types" className="min-w-[600px]">
            <THead>
              <tr>
                <Th className="w-24">Order</Th>
                <Th>Name</Th>
                <Th>Kind</Th>
                <Th>Offered</Th>
                <Th align="right">
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {types.length === 0 ? (
                <tr>
                  <Td colSpan={5} className="py-6 text-ink-2">
                    No speech types yet. Add the speeches your course assigns, like Informative or Persuasive.
                  </Td>
                </tr>
              ) : null}
              {types.map((t, i) => {
                const editable = canEdit(t);
                return (
                  <Tr key={t.id} inactive={!t.is_active}>
                    <Td>
                      <div className="flex gap-1">
                        <IconButton icon="chevron-down" className="rotate-180" size="sm" aria-label={`Move ${t.name} up`} disabled={!editable || i === 0 || m.reorder.isPending} onClick={() => move(i, -1)} />
                        <IconButton icon="chevron-down" size="sm" aria-label={`Move ${t.name} down`} disabled={!editable || i === types.length - 1 || m.reorder.isPending} onClick={() => move(i, 1)} />
                      </div>
                    </Td>
                    <Td>
                      <span className="font-semibold">{t.name}</span>
                      {t.is_global ? <span className="block text-label text-ink-2">Course-wide</span> : null}
                    </Td>
                    <Td className="text-ink-2">{t.is_makeup ? "Make-up" : "Regular"}</Td>
                    <Td>
                      {editable ? (
                        <Switch aria-label={`Offer ${t.name}`} checked={t.is_active} onCheckedChange={(v) => setActive(t, v)} disabled={m.update.isPending} />
                      ) : t.is_active ? (
                        <span>Yes</span>
                      ) : (
                        <StatusLabel tone="muted">Off</StatusLabel>
                      )}
                    </Td>
                    <Td align="right">
                      {editable ? (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setEditing(t)} aria-label={`Rename ${t.name}`}>
                            Rename
                          </Button>
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(t)} aria-label={`Delete ${t.name}`}>
                            Delete
                          </Button>
                        </div>
                      ) : (
                        <span className="text-label text-ink-2">Read-only</span>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
        </TableScroll>
      </TableFrame>

      {editing ? (
        <TypeDialog
          type={editing === "new" ? null : editing}
          isSuper={isSuper}
          nextOrder={(types.at(-1)?.sort_order ?? 0) + 1}
          onClose={() => setEditing(null)}
        />
      ) : null}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.name ?? ""}?`}
        description="It disappears from every section. A type that already has bookings, codes or feedback cannot be deleted; turn it off instead."
        confirmLabel="Delete speech type"
        returnFocus={headingRef}
        onConfirm={() =>
          deleting
            ? m.remove.mutateAsync({ speech_type_id: deleting.id }).then(
                () => toast({ message: `Deleted ${deleting.name}.` }),
                (e) => {
                  toast({ message: problem(e).text });
                  throw e;
                },
              )
            : undefined
        }
      />
    </div>
  );
}

function TypeDialog({ type, isSuper, nextOrder, onClose }: { type: SpeechType | null; isSuper: boolean; nextOrder: number; onClose: () => void }) {
  const m = useSpeechTypeMutations();
  const [name, setName] = useState(type?.name ?? "");
  const [kind, setKind] = useState<"regular" | "makeup">(type?.is_makeup ? "makeup" : "regular");
  const [global, setGlobal] = useState(false);
  const [p, setP] = useState<Problem | null>(null);
  const pending = m.create.isPending || m.update.isPending;

  const submit = () => {
    const n = name.trim();
    if (!n) return setP({ code: "invalid_name", text: "Enter a name, like Persuasive.", field: "name" });
    setP(null);
    const done = { onSuccess: () => (toast({ message: type ? `Renamed ${type.name} to ${n}.` : `Added ${n}.` }), onClose()), onError: (e: unknown) => setP(problem(e)) };
    if (type) m.update.mutate({ speech_type_id: type.id, name: n }, done);
    else m.create.mutate({ name: n, is_makeup: kind === "makeup", sort_order: nextOrder, ...(isSuper && global ? { global: true } : {}) }, done);
  };

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={type ? `Rename ${type.name}` : "Add speech type"}
      description={type ? "The new name shows everywhere this type is used." : "It becomes available in all your sections."}
      submitLabel={type ? "Save name" : "Add speech type"}
      pending={pending}
      error={formProblem(p, ["name"])}
      onSubmit={submit}
    >
      <Field label="Name" error={fieldProblem(p, "name")}>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" placeholder="Persuasive" />
      </Field>
      {type ? null : (
        <div>
          <p className="mb-1.5 text-small font-semibold">Kind</p>
          <SegmentedControl
            legend="Kind"
            value={kind}
            onChange={setKind}
            options={[
              { value: "regular", label: "Regular" },
              { value: "makeup", label: "Make-up" },
            ]}
          />
          <p className="mt-2 text-small text-muted-foreground">
            {kind === "makeup" ? "Replaces a missed speech. You set how many make-ups each speech allows in Booking." : "A speech every student gives once."}
          </p>
        </div>
      )}
      {!type && isSuper ? (
        <label className="flex items-start gap-3 text-small">
          <Switch aria-label="Course-wide for every instructor" checked={global} onCheckedChange={setGlobal} />
          <span className="pt-2">Course-wide for every instructor</span>
        </label>
      ) : null}
    </FormDialog>
  );
}
