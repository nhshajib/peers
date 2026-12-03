import { useEffect, useState, type ReactNode } from "react";
import { TLink } from "@/components/nav/TLink";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { Input, Textarea } from "@/components/ui/Input";
import { PinInput } from "@/components/ui/PinInput";
import { RatingScale } from "@/components/ui/RatingScale";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { LoadingRegion, Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Switch } from "@/components/ui/Switch";
import {
  BulkBar,
  Checkbox,
  checkboxCellClass,
  Pagination,
  Table,
  TableFrame,
  TableScroll,
  TBody,
  Td,
  Th,
  THead,
  Tr,
  usePageParam,
  useRowSelection,
} from "@/components/ui/Table";
import { FilterTabs } from "@/components/ui/Tabs";
import { toast, ToastCard, ToastProvider } from "@/components/ui/Toast";

/**
 * Dev-only gallery (`/__ui`): every component in every state, light and dark side by side.
 * Registered in App.tsx only when `import.meta.env.DEV`, so it never ships.
 */
export default function UiGallery() {
  // The page root stays light so Tailwind `dark:` variants only match the dark column.
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.dataset.theme;
    root.dataset.theme = "light";
    return () => {
      if (prev) root.dataset.theme = prev;
    };
  }, []);

  return (
    <ToastProvider>
      <main id="main" tabIndex={-1} className="min-h-dvh focus:outline-none">
        <header className="border-b border-border px-5 py-5 lg:px-10">
          <h1 className="text-h1">UI kit</h1>
          <p className="mt-1 text-small text-ink-2">
            Every component and state, light and dark. Shells:{" "}
            <TLink to="/dashboard" className="font-medium underline underline-offset-[3px]">
              student
            </TLink>
            ,{" "}
            <TLink to="/instructor/dashboard" className="font-medium underline underline-offset-[3px]">
              instructor
            </TLink>
            .
          </p>
        </header>
        <div className="grid lg:grid-cols-2">
          <Column theme="light" />
          <Column theme="dark" />
        </div>
      </main>
    </ToastProvider>
  );
}

function Column({ theme }: { theme: "light" | "dark" }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  return (
    <div
      ref={setEl}
      data-theme={theme}
      data-testid={`gallery-${theme}`}
      className="min-w-0 bg-background px-5 pb-16 pt-6 text-foreground lg:px-8"
    >
      <p className="text-label font-medium text-ink-2">{theme === "light" ? "Light" : "Dark"}</p>
      <Showcase container={el} theme={theme} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-9">
      <h2 className="border-b border-border pb-2 text-h2">{title}</h2>
      <div className="mt-4 flex flex-col gap-5">{children}</div>
    </section>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const words = ["Preparation", "Nonverbals", "Clarity"] as const;

const students = [
  { id: "a", name: "Amara Adeyemi", account: "PIN set", days: 7, slot: "Dec 7, slot 1", seen: "Today, 9:12 AM", active: true },
  { id: "b", name: "Ethan Cole", account: "reset", days: 4, slot: "Dec 10, slot 1", seen: "Nov 25", active: true },
  { id: "c", name: "Hannah Fischer", account: "PIN set", days: 2, slot: "Not booked", seen: "Oct 30", active: false },
  {
    id: "d",
    name: "Maximiliana Oyelaran-Featherstonehaugh",
    account: "No PIN yet",
    days: 0,
    slot: "Not booked",
    seen: "Never",
    active: true,
  },
];

function Showcase({ container, theme }: { container: HTMLElement | null; theme: string }) {
  const [loadingBtn, setLoadingBtn] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [tries, setTries] = useState(5);
  const [ratings, setRatings] = useState<Record<string, number | null>>({ Preparation: 4, Nonverbals: null, Clarity: 5 });
  const [seg, setSeg] = useState<"all" | "intro" | "info" | "pers">("all");
  const [filter, setFilter] = useState("all");
  const [active, setActive] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(students.map((s) => [s.id, s.active])),
  );
  const [regionLoading, setRegionLoading] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const selection = useRowSelection(students.map((s) => s.id));
  const page = usePageParam(3);

  return (
    <>
      <Section title="Buttons">
        <Row>
          <Button variant="primary" size="lg">
            Rate today's presenters
          </Button>
          <Button variant="secondary">Book a slot</Button>
          <Button variant="ghost">
            <Icon name="plus" size={16} />
            New code
          </Button>
          <Button variant="destructive">Delete student</Button>
          <Button variant="link">Release hold</Button>
        </Row>
        <Row>
          <Button variant="primary" size="sm">
            Release to 2 presenters
          </Button>
          <Button size="sm">Reset PIN</Button>
          <Button size="sm" variant="ghost">
            <Icon name="download" size={16} />
            Export
          </Button>
          <Button variant="primary" disabled>
            Select presenters to release
          </Button>
          <Button disabled>Join waitlist</Button>
        </Row>
        <Row>
          <Button
            variant="primary"
            size="lg"
            loading={loadingBtn}
            loadingLabel="Submitting…"
            onClick={async () => {
              setLoadingBtn(true);
              await wait(1500);
              setLoadingBtn(false);
            }}
          >
            Submit rating
          </Button>
          <Button variant="primary" loading loadingLabel="Submitting…">
            Submit rating
          </Button>
          <TLink to="/dashboard/book-slot" className={buttonVariants({ variant: "secondary" })}>
            Link styled as a button
          </TLink>
        </Row>
        <Row>
          <IconButton icon="more" size="sm" aria-label="More actions for Ethan Cole" />
          <IconButton icon="copy" aria-label="Copy submit code" />
          <IconButton icon="close" aria-label="Close" disabled />
        </Row>
      </Section>

      <Section title="Inputs">
        <Field label="Your name" hint="As it appears on the class roster.">
          <Input name="name" autoComplete="name" placeholder="First and last name" />
        </Field>
        <Field label="Email" error="Enter an email that ends in .edu, like name@school.edu.">
          <Input type="email" name="email" defaultValue="maya@gmail" spellCheck={false} />
        </Field>
        <Field label="Room">
          <Input disabled defaultValue="Hollins 212" />
        </Field>
        <Field label="Comment for Daniel (optional)" hint="Dr. Alvarez reviews comments before Daniel sees them.">
          <Textarea maxLength={600} defaultValue="The heat map slide made the problem click for me." />
        </Field>
      </Section>

      <Section title="PIN">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const left = tries - 1;
            setTries(left);
            setPinError(`That PIN didn’t match. ${left} tries left before your account locks for 24 hours.`);
          }}
        >
          <Field label="4-digit PIN" hint="The PIN you chose the first time you signed in." error={pinError}>
            <PinInput mode="current" onChange={() => setPinError(null)} />
          </Field>
          <Button type="submit" variant="primary" size="lg" block className="mt-6">
            Sign in
          </Button>
        </form>
        <Field label="Choose a 4-digit PIN" hint="You use it every time you sign in.">
          <PinInput mode="new" name="new-pin" />
        </Field>
        <Field label="4-digit PIN" error="That PIN didn’t match. 4 tries left before your account locks for 24 hours.">
          <PinInput mode="current" name="pin-err" />
        </Field>
      </Section>

      <Section title="Rating keys">
        <p className="text-label text-ink-2">1 Needs work, 2 Developing, 3 Solid, 4 Strong, 5 Excellent</p>
        {words.map((w) => (
          <RatingScale
            key={w}
            name={`${theme}-${w}`}
            label={w}
            description={w === "Preparation" ? "Organized, rehearsed, knew the material" : undefined}
            value={ratings[w] ?? null}
            onChange={(v) => setRatings((r) => ({ ...r, [w]: v }))}
          />
        ))}
        <RatingScale name={`${theme}-off`} label="Dynamism" value={3} onChange={() => {}} disabled />
      </Section>

      <Section title="Segmented control and filter tabs">
        <SegmentedControl
          legend="Filter by speech"
          value={seg}
          onChange={setSeg}
          options={[
            { value: "all", label: "All" },
            { value: "intro", label: "Introductory" },
            { value: "info", label: "Informative" },
            { value: "pers", label: "Persuasive" },
          ]}
        />
        <FilterTabs
          label="Filter students"
          current={filter}
          onSelect={setFilter}
          items={[
            { key: "all", label: "All", count: 25 },
            { key: "active", label: "Active", count: 24 },
            { key: "inactive", label: "Inactive", count: 1 },
            { key: "reset", label: "PIN reset requests", count: 1 },
          ]}
        />
      </Section>

      <Section title="Status labels, badge, callouts">
        <Row>
          <StatusLabel tone="success">Released Dec 1</StatusLabel>
          <StatusLabel tone="primary" icon="clock">
            Closes at 11:00 AM
          </StatusLabel>
          <StatusLabel tone="warning" icon="key">
            Reset requested today
          </StatusLabel>
          <StatusLabel tone="destructive">Under 30 seconds left</StatusLabel>
          <StatusLabel tone="muted" icon="clock">
            Not released yet
          </StatusLabel>
        </Row>
        <Row>
          <span className="text-h3">Informative Speech</span>
          <Badge>2 new</Badge>
          <Badge />
        </Row>
        <Callout
          tone="warning"
          icon="flag"
          action={
            <Button variant="link" className="h-auto">
              Review
            </Button>
          }
        >
          2 comments on Daniel Reyes are held by the filter and stay hidden until you review them.
        </Callout>
        <Callout tone="destructive">Your session ended at midnight. Enter your PIN to continue.</Callout>
        <Callout tone="neutral">Holding another date releases this one.</Callout>
      </Section>

      <Section title="Switch">
        <Row>
          {students.slice(0, 3).map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1 text-small">
              <Switch
                checked={active[s.id] ?? false}
                onCheckedChange={(v) => setActive((a) => ({ ...a, [s.id]: v }))}
                aria-label={`Active: ${s.name}`}
              />
              {s.name}
            </span>
          ))}
          <span className="inline-flex items-center gap-1 text-small text-muted-foreground">
            <Switch checked onCheckedChange={() => {}} aria-label="Active: locked row" disabled />
            Disabled
          </span>
        </Row>
      </Section>

      <Section title="Table">
        <TableFrame>
          <BulkBar count={selection.selected.length}>
            <Button size="sm">Set inactive</Button>
            <Button size="sm">
              <Icon name="download" size={16} />
              Export
            </Button>
          </BulkBar>
          <TableScroll>
            <Table caption={`Students in Section 004, sorted by last name. Page ${page} of 3.`} className="min-w-[760px]">
              <THead>
                <tr>
                  <Th className={checkboxCellClass}>
                    <Checkbox
                      aria-label="Select all students on this page"
                      checked={selection.all}
                      indeterminate={selection.some}
                      onChange={selection.toggleAll}
                    />
                  </Th>
                  <Th>Name</Th>
                  <Th>Account</Th>
                  <Th numeric>Days counted</Th>
                  <Th>Persuasive Speech</Th>
                  <Th>Last sign-in</Th>
                  <Th>Active</Th>
                  <Th className="w-14">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {students.map((s) => {
                  const on = active[s.id] ?? false;
                  return (
                    <Tr key={s.id} inactive={!on} selected={selection.isSelected(s.id)}>
                      <Td className={checkboxCellClass}>
                        <Checkbox
                          aria-label={`Select ${s.name}`}
                          checked={selection.isSelected(s.id)}
                          onChange={() => selection.toggle(s.id)}
                        />
                      </Td>
                      <Td className="min-w-[180px] max-w-[240px] break-words font-semibold">{s.name}</Td>
                      <Td>
                        {s.account === "reset" ? (
                          <span className="inline-flex items-center gap-3 whitespace-nowrap">
                            <StatusLabel tone="warning" icon="key">
                              Reset requested today
                            </StatusLabel>
                            <Button size="sm" aria-label={`Reset PIN for ${s.name}`}>
                              Reset PIN
                            </Button>
                          </span>
                        ) : (
                          s.account
                        )}
                      </Td>
                      <Td numeric className="whitespace-nowrap">
                        {s.days} <small className="text-small text-muted-foreground">of 10</small>
                      </Td>
                      <Td>{s.slot}</Td>
                      <Td className="tnum">{s.seen}</Td>
                      <Td>
                        <Switch
                          checked={on}
                          onCheckedChange={(v) => setActive((a) => ({ ...a, [s.id]: v }))}
                          aria-label={`Active: ${s.name}`}
                        />
                      </Td>
                      <Td align="right">
                        <IconButton icon="more" size="sm" aria-label={`More actions for ${s.name}`} />
                      </Td>
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          </TableScroll>
          <Pagination page={page} pageSize={10} total={25} noun="students" />
        </TableFrame>
        <TableFrame>
          <EmptyState variant="row">No students match “zz”. Check the spelling or clear the search.</EmptyState>
        </TableFrame>
      </Section>

      <Section title="Loading, empty and error">
        <Row>
          <Button size="sm" onClick={() => setRegionLoading((l) => !l)}>
            {regionLoading ? "Show content" : "Show loading"}
          </Button>
        </Row>
        <LoadingRegion loading={regionLoading} label="Loading students" skeleton={<SkeletonRows rows={3} />}>
          <ul role="list">
            {students.slice(0, 3).map((s) => (
              <li key={s.id} className="flex h-14 items-center justify-between border-b border-border text-small">
                <span className="font-semibold">{s.name}</span>
                <span className="tnum text-ink-2">{s.days} of 10</span>
              </li>
            ))}
          </ul>
        </LoadingRegion>
        <div className="flex items-baseline gap-3" aria-hidden="true">
          <Skeleton className="h-14 w-24" />
          <Skeleton className="h-6 w-40" />
        </div>
        <EmptyState
          title="Persuasive Speech"
          action={
            <TLink to="/dashboard/book-slot" className={buttonVariants({ variant: "secondary" })}>
              Book a slot
            </TLink>
          }
        >
          Nothing released yet. You have not booked this speech. Booking closes Fri, Dec 4 at 11:59 PM.
        </EmptyState>
        <ErrorState onRetry={() => wait(1200)}>
          Couldn’t load today’s presenters. Check your connection and try again.
        </ErrorState>
      </Section>

      <Section title="Toast">
        <ToastCard message="Released Monday’s feedback to 4 presenters." onUndo={() => {}} />
        <ToastCard message="Saved your comment for Daniel." />
        <Row>
          <Button
            onClick={() =>
              toast({
                message: "Released Monday’s feedback to 4 presenters.",
                undo: () => toast({ message: "Release undone. 4 presenters are hidden again." }),
              })
            }
          >
            Show a toast with undo
          </Button>
        </Row>
      </Section>

      <Section title="Dialog and sheet">
        <Row>
          <Dialog>
            <DialogTrigger asChild>
              <Button>Open dialog</Button>
            </DialogTrigger>
            <DialogContent container={container}>
              <DialogTitle>Release feedback to 2 presenters?</DialogTitle>
              <DialogDescription>Priya and Daniel see their ratings and comments right away.</DialogDescription>
              <DialogFooter>
                <DialogClose asChild>
                  <Button>Cancel</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button variant="primary">Release to 2 presenters</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
            Delete student
          </Button>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            container={container}
            title="Delete Mateo Diaz from Section 004?"
            description="Their ratings and bookings are deleted too. This cannot be undone."
            confirmLabel="Delete student"
            pendingLabel="Deleting…"
            onConfirm={() => wait(1000)}
          />
          <Sheet>
            <SheetTrigger asChild>
              <Button>Open sheet</Button>
            </SheetTrigger>
            <SheetContent container={container}>
              <SheetTitle>Wed, Dec 9</SheetTitle>
              <SheetDescription>3 of 6 slots open. Holding a slot keeps it for 5 minutes.</SheetDescription>
              <Button variant="primary" size="lg" block className="mt-6">
                Hold slot 4
              </Button>
            </SheetContent>
          </Sheet>
        </Row>
      </Section>
    </>
  );
}
