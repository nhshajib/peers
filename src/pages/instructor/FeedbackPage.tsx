import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useCurrentSection, useSectionData } from "@/lib/queries/instructor";
import {
  average,
  CRITERIA_KEYS,
  parseFilters,
  useFeedbackConfig,
  useFeedbackList,
  type Criterion,
  type FeedbackItem,
  type FeedbackStatus,
} from "@/lib/queries/instructor/feedback";
import type { RosterStudent } from "@/lib/queries/instructor/schedule";
import type { SectionStats } from "./Dashboard";
import { formatDate, plural, speechName } from "@/lib/format";
import { TLink } from "@/components/nav/TLink";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { FilterTabs } from "@/components/ui/Tabs";
import { Pagination, Table, TableFrame, TableScroll, TBody, Td, Th, THead, Tr } from "@/components/ui/Table";
import { NativeSelect } from "./schedule/parts";
import { Status } from "./feedback/Status";
import { ReviewDialog } from "./feedback/ReviewDialog";
import { ReleaseDialog, type ReleasePreset } from "./feedback/ReleaseDialog";
import { CriteriaDialog } from "./feedback/CriteriaDialog";
import { InsightsDialog } from "./feedback/InsightsDialog";

const DEFAULT_CRITERIA: Criterion[] = CRITERIA_KEYS.map((key) => ({ key, label: key[0].toUpperCase() + key.slice(1) }));

const statusTabs: Array<{ key: FeedbackStatus; label: string }> = [
  { key: "all", label: "All" },
  { key: "reported", label: "Reported" },
  { key: "flagged", label: "Flagged" },
  { key: "hidden", label: "Hidden" },
  { key: "unreleased", label: "Held back" },
  { key: "released", label: "Released" },
];

/**
 * Every rating and comment in the section, with the rater's name. Feedback reaches the
 * presenter as soon as it is written, so this page is for reading, hiding, editing and
 * holding back; plus the rating criteria and coaching insights.
 */
export default function FeedbackPage() {
  const { section, sections, init } = useCurrentSection();
  const sid = section?.id;
  const [params, setParams] = useSearchParams();
  const filters = parseFilters(params);
  const list = useFeedbackList(sid, filters);
  const stats = useSectionData<SectionStats>("stats", sid);
  const students = useSectionData<{ students: RosterStudent[] }>("students", sid);
  const config = useFeedbackConfig(sid);
  const criteria = config.data?.criteria?.length === 5 ? config.data.criteria : DEFAULT_CRITERIA;
  const speechTypes = useMemo(() => init.data?.speech_types ?? [], [init.data]);
  const [reviewing, setReviewing] = useState<FeedbackItem | null>(null);
  const [dialog, setDialog] = useState<"release" | "criteria" | "insights" | null>(null);
  const [releasePreset, setReleasePreset] = useState<ReleasePreset>({});

  useEffect(() => {
    document.title = section ? `Feedback, ${section.name} | PeerFeedback` : "Feedback | PeerFeedback";
    return () => {
      document.title = "PeerFeedback";
    };
  }, [section]);

  const setFilter = (k: "status" | "speech" | "presenter", v: string) => {
    const next = new URLSearchParams(params);
    if (!v || v === "all") next.delete(k);
    else next.set(k, v);
    next.delete("page");
    setParams(next, { replace: true });
  };

  if (init.isPending) return <FeedbackSkeleton />;
  if (init.data && sections.length === 0) {
    return (
      <div className="max-w-[640px]">
        <h1 className="text-h1 lg:text-title">Feedback</h1>
        <EmptyState title="No sections yet" className="mt-6">
          Feedback appears here once students in one of your sections start rating each other.
        </EmptyState>
        <TLink to="/instructor/sections" className={buttonVariants({ variant: "primary", size: "md" })}>
          Set up a section
        </TLink>
      </div>
    );
  }

  const s = stats.data;
  const counts: Partial<Record<FeedbackStatus, number>> = s
    ? { all: s.feedback_total, reported: s.feedback_reported, flagged: s.feedback_flagged, unreleased: s.feedback_total - s.feedback_released, released: s.feedback_released }
    : {};
  const roster = students.data?.students ?? [];
  const data = list.data;
  const items = data?.items ?? [];
  const filtered = filters.status !== "all" || !!filters.speech_type_id || !!filters.presenter_id;
  const presenterName = roster.find((r) => r.id === filters.presenter_id)?.display_name;
  // The open review follows fresh data after each change; it keeps its snapshot if a filter drops it.
  const current = reviewing ? (items.find((i) => i.id === reviewing.id) ?? reviewing) : null;

  return (
    <div className="max-w-[1180px]">
      <PageHeader
        title="Feedback"
        lede={section ? `Every rating and comment in ${section.name}, with who wrote it. Presenters see a response as soon as it is sent, unless you hide it or hold it back.` : undefined}
        action={
          <Button variant="secondary" className="lg:h-9 lg:px-3 lg:text-small" onClick={() => setDialog("insights")}>
            <Icon name="bulb" size={18} />
            Coaching insights
          </Button>
        }
      />

      {s && s.feedback_reported > 0 && filters.status !== "reported" ? (
        <Callout
          tone="warning"
          icon="flag"
          className="mt-6"
          action={
            <Button variant="link" className="h-auto" onClick={() => setFilter("status", "reported")}>
              Review reported
            </Button>
          }
        >
          {plural(s.feedback_reported, "response")} {s.feedback_reported === 1 ? "was" : "were"} reported by the presenter.
        </Callout>
      ) : null}

      <div className="mt-6 flex flex-col gap-4">
        <FilterTabs
          label="Status"
          current={filters.status}
          onSelect={(k) => setFilter("status", k)}
          items={statusTabs.map((t) => ({ ...t, count: counts[t.key] }))}
          className="max-sm:-mx-5 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-5"
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Speech" className="sm:w-56">
            <NativeSelect value={filters.speech_type_id ?? ""} onChange={(e) => setFilter("speech", e.target.value)}>
              <option value="">All speeches</option>
              {speechTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {speechName(t.name)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Presenter" className="sm:w-64">
            <NativeSelect value={filters.presenter_id ?? ""} onChange={(e) => setFilter("presenter", e.target.value)}>
              <option value="">All presenters</option>
              {roster.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.display_name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <Button
              variant="secondary"
              size="sm"
              className="max-lg:h-11 max-lg:px-4"
              onClick={() => {
                setReleasePreset({ presenter_id: filters.presenter_id, speech_type_id: filters.speech_type_id });
                setDialog("release");
              }}
            >
              Release or hold back
            </Button>
            <Button variant="ghost" size="sm" className="max-lg:h-11 max-lg:px-4" onClick={() => setDialog("criteria")}>
              <Icon name="settings" size={18} />
              Rating criteria
            </Button>
          </div>
        </div>
      </div>

      <TableFrame className="mt-4" aria-busy={list.isFetching || undefined}>
        {list.isPending && list.fetchStatus !== "idle" ? (
          <TableSkeleton />
        ) : list.isError ? (
          <ErrorState className="p-4" onRetry={() => list.refetch()}>
            Couldn’t load the feedback. Check your connection and try again.
          </ErrorState>
        ) : items.length === 0 ? (
          <div className="px-4 py-6">
            <p className="text-small text-ink-2">
              {filtered
                ? `No responses match these filters${presenterName ? ` for ${presenterName}` : ""}.`
                : "No feedback yet. Responses appear here as students rate the speeches on the running order."}
            </p>
            {filtered ? (
              <Button variant="link" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                Clear the filters
              </Button>
            ) : (
              <TLink to="/instructor/schedule" className="inline-flex min-h-11 items-center text-small font-medium underline underline-offset-[3px]">
                Open schedule and codes
              </TLink>
            )}
          </div>
        ) : (
          <>
            <TableScroll>
              <Table caption="Feedback responses" className={cn("min-w-[920px]", list.isPlaceholderData && "opacity-60")}>
                <THead>
                  <tr>
                    <Th>Day</Th>
                    <Th>Presenter</Th>
                    <Th>From</Th>
                    <Th numeric>Average</Th>
                    <Th>Comment</Th>
                    <Th>Status</Th>
                    <Th align="right">
                      <span className="sr-only">Actions</span>
                    </Th>
                  </tr>
                </THead>
                <TBody>
                  {items.map((f) => (
                    <Row key={f.id} f={f} criteria={criteria} onReview={() => setReviewing(f)} />
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination page={data?.page ?? 1} pageSize={data?.page_size ?? filters.page_size} total={data?.total ?? 0} noun="responses" />
          </>
        )}
      </TableFrame>

      <ReviewDialog
        item={current}
        onClose={() => setReviewing(null)}
        sid={sid}
        criteria={criteria}
        roster={roster}
        onRelease={(p) => {
          setReviewing(null);
          setReleasePreset(p);
          setDialog("release");
        }}
      />
      <ReleaseDialog
        open={dialog === "release"}
        onClose={() => setDialog(null)}
        sid={sid}
        sectionName={section?.name ?? "this section"}
        preset={releasePreset}
        roster={roster}
        speechTypes={speechTypes}
      />
      <CriteriaDialog open={dialog === "criteria"} onClose={() => setDialog(null)} sid={sid} criteria={criteria} loading={config.isPending} />
      <InsightsDialog
        open={dialog === "insights"}
        onClose={() => setDialog(null)}
        sid={sid}
        roster={roster}
        speechTypes={speechTypes}
        preset={{ presenter_id: filters.presenter_id, speech_type_id: filters.speech_type_id }}
      />
    </div>
  );
}

function Row({ f, criteria, onReview }: { f: FeedbackItem; criteria: Criterion[]; onReview: () => void }) {
  const avg = average(f.ratings);
  const spoken = criteria.map((c) => `${c.label} ${f.ratings[c.key]}`).join(", ");
  return (
    <Tr inactive={f.hidden}>
      <Td className="whitespace-nowrap align-top">
        {formatDate(f.feedback_date)}
        <span className="block text-label text-ink-2">{speechName(f.speech_type)}</span>
      </Td>
      <Td className="align-top font-medium">{f.presenter_name}</Td>
      <Td className="align-top">{f.reviewer_name}</Td>
      <Td numeric className="align-top">
        <span className="font-semibold" aria-label={`Average ${avg ?? "none"}. ${spoken}`}>
          {avg?.toFixed(1) ?? "None"}
        </span>
        <span aria-hidden="true" className="tnum block text-label text-ink-2">
          {CRITERIA_KEYS.map((k) => f.ratings[k]).join(" ")}
        </span>
      </Td>
      <Td className="max-w-[360px] align-top">
        {f.comments ? (
          <p className="line-clamp-2 break-words">{f.comments}</p>
        ) : (
          <span className="text-muted-foreground">No comment</span>
        )}
        {f.comments_original !== null && f.comments_original !== f.comments ? <span className="text-label text-ink-2">Edited by you</span> : null}
      </Td>
      <Td className="align-top">
        <Status f={f} />
      </Td>
      <Td align="right" className="align-top py-1.5">
        <Button size="sm" variant="ghost" aria-label={`Review ${f.reviewer_name}’s response to ${f.presenter_name}`} onClick={onReview}>
          Review
        </Button>
      </Td>
    </Tr>
  );
}

function TableSkeleton() {
  return (
    <div className="p-4">
      <span role="status" className="sr-only">
        Loading feedback
      </span>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex gap-4 border-b border-border py-3 last:border-b-0">
          <Skeleton className="h-10 w-24" />
          <Skeleton className="h-10 w-32" />
          <Skeleton className="h-10 w-32" />
          <Skeleton className="h-10 flex-1" />
        </div>
      ))}
    </div>
  );
}

function FeedbackSkeleton() {
  return (
    <div aria-busy="true" className="max-w-[1180px]">
      <h1 className="text-h1 lg:text-title">Feedback</h1>
      <Skeleton className="mt-2 h-5 w-96 max-w-full" />
      <Skeleton className="mt-6 h-9 w-full max-w-[560px]" />
      <TableFrame className="mt-4">
        <TableSkeleton />
      </TableFrame>
    </div>
  );
}
