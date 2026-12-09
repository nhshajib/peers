import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCurrentSection } from "@/lib/queries/instructor";
import {
  groupLineups,
  useCheckinActions,
  useScheduleActions,
  useScheduleData,
  type CodeRow,
  type Lineup,
} from "@/lib/queries/instructor/schedule";
import { formatDate, plural, speechName } from "@/lib/format";
import { TLink } from "@/components/nav/TLink";
import { Button, buttonVariants } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { FilterTabs } from "@/components/ui/Tabs";
import { Table, TableFrame, TableScroll, TBody, Td, Th, THead, Tr } from "@/components/ui/Table";
import { toast } from "@/components/ui/Toast";
import { TodayCodes } from "./schedule/TodayCodes";
import { CheckinRoster } from "./schedule/CheckinRoster";
import { LineupEditor } from "./schedule/LineupEditor";
import { CodeDialogs, CodesSection, type CodeIntent } from "./schedule/CodesSection";
import { ScheduleGenerator } from "./schedule/ScheduleGenerator";

/**
 * Schedule and codes for the selected section: today's code on the ink band (projectable),
 * the running-order editor, every saved running order, and every submit code.
 */
export default function SchedulePage() {
  const { section, sections, init } = useCurrentSection();
  const sid = section?.id;
  const today = init.data?.course_today ?? null;
  const speechTypes = useMemo(() => (init.data?.speech_types ?? []).filter((t) => t.is_active), [init.data]);
  const { presenters, codes, students } = useScheduleData(sid);
  const actions = useScheduleActions(sid);
  const checkin = useCheckinActions(sid);
  const [checkinBusy, setCheckinBusy] = useState<string | null>(null);
  const navigate = useNavigate();
  const runCheckin = (c: CodeRow, start: boolean, openLive = false) => {
    setCheckinBusy(c.id);
    const done = { onSettled: () => setCheckinBusy(null) };
    if (start)
      checkin.open.mutate(
        { code_id: c.id },
        {
          ...done,
          onSuccess: () => openLive && navigate(`/instructor/live/${c.id}`),
          onError: () => toast({ message: "Couldn’t start class. Try again." }),
        },
      );
    else checkin.close.mutate(c.id, { ...done, onError: () => toast({ message: "Couldn’t end class. Try again." }) });
  };
  const lineups = useMemo(() => groupLineups(presenters.data?.rows ?? []), [presenters.data]);
  const [intent, setIntent] = useState<CodeIntent>(null);
  const [picked, setPicked] = useState<{ sid: string; date: string; typeId: string } | null>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    document.title = section ? `Schedule and codes, ${section.name} | PeerFeedback` : "Schedule and codes | PeerFeedback";
    return () => {
      document.title = "PeerFeedback";
    };
  }, [section]);

  if (init.isPending) return <ScheduleSkeleton />;
  if (init.data && sections.length === 0) {
    return (
      <div className="max-w-[640px]">
        <h1 className="text-h1 lg:text-title">Schedule and codes</h1>
        <EmptyState title="No sections yet" className="mt-6">
          Create a section and add its roster first. Then build running orders and submit codes here.
        </EmptyState>
        <TLink to="/instructor/sections" className={buttonVariants({ variant: "primary", size: "md" })}>
          Set up a section
        </TLink>
      </div>
    );
  }

  // Default lineup: today's if there is one, else the next one coming, else today with the first speech.
  const fallback = (() => {
    const upcoming = lineups.find((l) => today && l.date >= today);
    if (upcoming) return { date: upcoming.date, typeId: upcoming.speech_type_id };
    return { date: today ?? "", typeId: speechTypes.find((t) => !t.is_makeup)?.id ?? speechTypes[0]?.id ?? "" };
  })();
  const sel = picked && picked.sid === sid ? picked : fallback;
  const choose = (date: string, typeId: string) => sid && setPicked({ sid, date, typeId });
  const open = (l: Lineup) => {
    choose(l.date, l.speech_type_id);
    requestAnimationFrame(() => {
      const h = document.getElementById("order-h");
      h?.scrollIntoView({ behavior: "smooth", block: "start" });
      h?.focus({ preventScroll: true });
    });
  };

  return (
    <div className="max-w-[1180px]">
      <PageHeader
        title="Schedule and codes"
        lede={section ? `Who presents when in ${section.name}, and the code students enter to rate them.` : undefined}
        action={
          <Button variant="secondary" disabled={!speechTypes.length || !students.data?.students.length} onClick={() => setGenerating(true)}>
            Generate a schedule
          </Button>
        }
      />

      <ScheduleGenerator
        open={generating}
        onClose={() => setGenerating(false)}
        onSaved={(date, typeId) => choose(date, typeId)}
        speechTypes={speechTypes}
        students={students.data?.students ?? []}
        rows={presenters.data?.rows ?? []}
        lineups={lineups}
        today={today}
        actions={actions}
      />

      <TodayCodes
        codes={codes.data?.codes}
        loading={codes.isPending && codes.fetchStatus !== "idle"}
        failed={codes.isError}
        onRetry={() => codes.refetch()}
        today={today}
        onRegenerate={(c) => setIntent({ kind: "regenerate", code: c })}
        onDeactivate={(c) => setIntent({ kind: "deactivate", code: c })}
        onCreate={() => setIntent({ kind: "create", date: today ?? undefined, typeId: sel.typeId || undefined })}
        onStartCheckin={(c, open) => runCheckin(c, true, open)}
        onEndCheckin={(c) => runCheckin(c, false)}
        checkinBusy={checkinBusy}
      />
      {sid
        ? (codes.data?.codes ?? [])
            .filter((c) => c.valid_on === today && c.active && c.checkin_opened_at)
            .map((c) => <CheckinRoster key={c.id} sid={sid} code={c} />)
        : null}

      <div>
        {presenters.isError || students.isError ? (
          <section aria-labelledby="order-h" className="mt-12">
            <h2 id="order-h" className="font-display text-h2">
              Running order
            </h2>
            <ErrorState
              className="mt-3"
              onRetry={() => {
                void presenters.refetch();
                void students.refetch();
              }}
            >
              Couldn’t load the schedule and roster. Check your connection and try again.
            </ErrorState>
          </section>
        ) : presenters.isPending || students.isPending ? (
          <EditorSkeleton />
        ) : speechTypes.length === 0 ? (
          <section className="mt-12">
            <EmptyState title="No speech types yet">
              Running orders belong to a speech, such as Informative or Persuasive. Add speech types in Sections first.
            </EmptyState>
          </section>
        ) : (
          <LineupEditor
            key={sid}
            date={sel.date}
            typeId={sel.typeId}
            onPick={choose}
            lineups={lineups}
            rows={presenters.data?.rows ?? []}
            students={students.data?.students ?? []}
            speechTypes={speechTypes}
            today={today}
            actions={actions}
          />
        )}
      </div>

      <LineupsTable lineups={lineups} loading={presenters.isPending} today={today} current={`${sel.date}|${sel.typeId}`} onOpen={open} />

      <CodesSection
        codes={codes.data?.codes}
        loading={codes.isPending && codes.fetchStatus !== "idle"}
        failed={codes.isError}
        onRetry={() => codes.refetch()}
        today={today}
        onIntent={setIntent}
        actions={actions}
      />

      <CodeDialogs
        intent={intent}
        onClose={() => setIntent(null)}
        actions={actions}
        speechTypes={speechTypes}
        today={today}
        rows={presenters.data?.rows ?? []}
      />
    </div>
  );
}

function LineupsTable({
  lineups,
  loading,
  today,
  current,
  onOpen,
}: {
  lineups: Lineup[];
  loading: boolean;
  today: string | null;
  current: string;
  onOpen: (l: Lineup) => void;
}) {
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const upcoming = lineups.filter((l) => !today || l.date >= today);
  const past = lineups.filter((l) => today && l.date < today).reverse();
  const list = tab === "upcoming" ? upcoming : past;

  return (
    <section aria-labelledby="lineups-h" className="mt-12">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2 id="lineups-h" className="font-display text-h2">
          All running orders
        </h2>
        <FilterTabs
          label="Which days"
          current={tab}
          onSelect={(k) => setTab(k as "upcoming" | "past")}
          items={[
            { key: "upcoming", label: "Today and later", count: upcoming.length },
            { key: "past", label: "Earlier", count: past.length },
          ]}
        />
      </div>
      <TableFrame className="mt-4">
        {loading ? (
          <div aria-busy="true" className="p-4">
            <Skeleton className="mb-3 h-6 w-full" />
            <Skeleton className="h-6 w-full" />
          </div>
        ) : list.length === 0 ? (
          <p className="px-4 py-6 text-small text-ink-2">
            {tab === "upcoming"
              ? "No running orders from today on. Pick a day and a speech above and add presenters."
              : "No earlier running orders."}
          </p>
        ) : (
          <TableScroll>
            <Table caption="Running orders" className="min-w-[600px]">
              <THead>
                <tr>
                  <Th>Day</Th>
                  <Th>Speech</Th>
                  <Th numeric>Presenters</Th>
                  <Th>Status</Th>
                  <Th align="right">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {list.map((l) => (
                  <Tr key={l.key} selected={l.key === current}>
                    <Td className="whitespace-nowrap font-medium">
                      {formatDate(l.date)}
                      {l.date === today ? <span className="font-normal text-ink-2">, today</span> : null}
                    </Td>
                    <Td>{speechName(l.speech_type)}</Td>
                    <Td numeric>{l.rows.length}</Td>
                    <Td>
                      {l.published ? <StatusLabel tone="success">Published</StatusLabel> : <StatusLabel tone="warning">Draft</StatusLabel>}
                    </Td>
                    <Td align="right" className="py-1.5">
                      {l.key === current ? (
                        <span className="pr-3 text-ink-2">Open above</span>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Open ${speechName(l.speech_type)} on ${formatDate(l.date)}, ${plural(l.rows.length, "presenter")}`}
                          onClick={() => onOpen(l)}
                        >
                          Open
                        </Button>
                      )}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
      </TableFrame>
    </section>
  );
}

function EditorSkeleton() {
  return (
    <section aria-busy="true" className="mt-12">
      <span role="status" className="sr-only">
        Loading the running order
      </span>
      <h2 className="font-display text-h2">Running order</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-[200px_minmax(0,280px)]">
        <Skeleton className="h-[74px]" />
        <Skeleton className="h-[74px]" />
      </div>
      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div>
          <Skeleton className="h-5 w-48" />
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="mt-3 h-11 w-full" />
          ))}
        </div>
        <div>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-3 h-[74px] w-full" />
        </div>
      </div>
    </section>
  );
}

function ScheduleSkeleton() {
  return (
    <div aria-busy="true" className="max-w-[1180px]">
      <span role="status" className="sr-only">
        Loading schedule and codes
      </span>
      <h1 className="text-h1 lg:text-title">Schedule and codes</h1>
      <Skeleton className="mt-2 h-5 w-80 max-w-full" />
      <Skeleton className="-mx-5 mt-6 h-[296px] sm:mx-0 sm:h-[262px] sm:rounded-xl" />
      <EditorSkeleton />
    </div>
  );
}
