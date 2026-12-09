import { useEffect, type ReactNode } from "react";
import { useCurrentSection, useSectionData } from "@/lib/queries/instructor";
import { formatCourseDate } from "@/lib/dateOnly";
import { formatTime, plural, speechName } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { buttonVariants } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";

export type SectionStats = {
  students: number;
  claimed: number;
  locked: number;
  feedback_total: number;
  feedback_released: number;
  feedback_flagged: number;
  feedback_reported: number;
  active_bookings: number;
  open_slots: number;
  waiting: number;
  pending_pin_resets: number;
  pending_name_corrections: number;
};
export type CodeRow = {
  id: string;
  code: string;
  speech_type_id: string;
  speech_type: string;
  valid_on: string;
  expires_at: string;
  active: boolean;
  class_started_at?: string | null;
  class_ended_at?: string | null;
  current_presenter?: string | null;
  current_presenter_id?: string | null;
};
export type PresenterRow = {
  id: string;
  student_id: string;
  display_name: string;
  speech_type_id: string;
  speech_type: string;
  scheduled_date: string;
  presentation_order: number;
  published_at: string | null;
};

/**
 * Class day: the selected section at a glance. A status row with today's submit codes,
 * today's presenters and requests that need the instructor, then the section's numbers.
 * Each block loads, fails and retries on its own, so one slow call never blanks the page.
 */
export default function Dashboard() {
  const { section, sections, init } = useCurrentSection();
  const sid = section?.id;
  const stats = useSectionData<SectionStats>("stats", sid);
  const codes = useSectionData<{ codes: CodeRow[] }>("codes", sid);
  const presenters = useSectionData<{ rows: PresenterRow[] }>("presenters", sid);
  const today = init.data?.course_today ?? null;

  useEffect(() => {
    document.title = section ? `Class day, ${section.name} | PeerFeedback` : "Class day | PeerFeedback";
    return () => {
      document.title = "PeerFeedback";
    };
  }, [section]);

  if (init.isPending) return <DashboardSkeleton />;

  if (init.data && sections.length === 0) {
    return (
      <div className="max-w-[640px]">
        <h1 className="text-h1 lg:text-title">Class day</h1>
        <EmptyState title="No sections yet" className="mt-6">
          Create your first section and add its roster. Class day then shows the submit code, the running order and the numbers for that
          section.
        </EmptyState>
        <TLink to="/instructor/sections" className={cn(buttonVariants({ variant: "primary", size: "md" }), "mt-1")}>
          Set up a section
        </TLink>
      </div>
    );
  }

  const todayCodes = (codes.data?.codes ?? []).filter((c) => c.valid_on === today);
  const todayRows = (presenters.data?.rows ?? []).filter((r) => r.scheduled_date === today);
  const oneType = new Set(todayRows.map((r) => r.speech_type_id)).size <= 1;
  const s = stats.data;
  const requests = s ? s.pending_pin_resets + s.pending_name_corrections : 0;

  return (
    <div className="pf-stagger">
      <header style={{ ["--i" as string]: 0 }} className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="pf-lcp text-h1 lg:text-title">Class day</h1>
          <p className="tnum mt-1 text-ink-2">
            {today ? formatCourseDate(today, { weekday: "long", month: "long", day: "numeric" }) : ""}
            {section ? `. ${section.name}` : ""}
            {todayRows.length ? `, ${plural(todayRows.length, "presenter")} today.` : "."}
          </p>
        </div>
        <TLink
          to="/instructor/schedule"
          className={cn(buttonVariants({ variant: "secondary", size: "md" }), "lg:h-9 lg:px-3 lg:text-small")}
        >
          Open schedule and codes
        </TLink>
      </header>

      {/* Status row: framed, three cells; stacked under 1024 px. */}
      <div style={{ ["--i" as string]: 1 }} className="mt-6 grid rounded-lg border border-border bg-card lg:grid-cols-[1.15fr_1fr_1fr]">
        <Cell id="code-h" title={todayCodes.length > 1 ? "Submit codes today" : "Submit code today"}>
          <Block query={codes} label="Loading today’s codes" what="today’s codes" skeleton={<BigSkeleton />}>
            {todayCodes.length === 0 ? (
              <>
                <Big muted>None</Big>
                <p className="mt-2 text-small text-ink-2">
                  No code for today. Publish today’s schedule to create one, or make one in Schedule and codes.
                </p>
              </>
            ) : (
              <ul role="list" className="flex flex-col gap-4">
                {todayCodes.map((c) => (
                  <li key={c.id}>
                    <p className="text-small text-ink-2">{speechName(c.speech_type)}</p>
                    <p
                      aria-label={c.code.split("").join(" ")}
                      className={cn(
                        "mono mt-0.5 text-stat-desk font-semibold tracking-[0.08em]",
                        !c.active && "text-muted-foreground line-through decoration-2",
                      )}
                    >
                      {c.code}
                    </p>
                    {c.active ? (
                      <>
                        <StatusLabel tone="primary" className="mt-1.5">
                          Closes at {formatTime(c.expires_at)}
                        </StatusLabel>
                        {c.class_started_at && !c.class_ended_at && c.current_presenter ? (
                          <p className="mt-1.5 text-small">
                            <span className="text-ink-2">Now presenting</span> <b className="font-semibold">{c.current_presenter}</b>
                          </p>
                        ) : null}
                        <TLink
                          to={`/instructor/live/${c.id}`}
                          className={cn(
                            buttonVariants({ variant: c.class_started_at ? "secondary" : "primary", size: "sm" }),
                            "mt-3 max-lg:h-11 max-lg:px-4",
                          )}
                        >
                          {c.class_started_at ? "Open live class" : "Run class"}
                        </TLink>
                      </>
                    ) : (
                      <StatusLabel tone="muted" icon="info" className="mt-1.5">
                        Turned off
                      </StatusLabel>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Block>
        </Cell>

        <Cell id="presenting-h" title="Presenting today">
          <Block query={presenters} label="Loading today’s presenters" what="today’s presenters" skeleton={<ListSkeleton />}>
            <Big>{todayRows.length}</Big>
            {oneType && todayRows[0] ? <p className="text-small text-ink-2">{speechName(todayRows[0].speech_type)}</p> : null}
            {todayRows.length === 0 ? (
              <p className="mt-2 text-small text-ink-2">Nobody is on today’s running order.</p>
            ) : (
              <ol aria-label="Running order today" className="mt-3 border-t border-border">
                {todayRows.map((r) => (
                  <li key={r.id} className="flex items-baseline gap-3 border-b border-border py-2 text-small last:border-b-0">
                    <span className="tnum w-5 flex-none text-right font-semibold text-ink-2">{r.presentation_order}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{r.display_name}</span>
                    {todayCodes.some(
                      (c) => c.speech_type_id === r.speech_type_id && !c.class_ended_at && c.current_presenter_id === r.student_id,
                    ) ? (
                      <span className="font-semibold text-primary">Now</span>
                    ) : null}
                    {oneType ? null : <span className="hidden truncate text-label text-ink-2 sm:block">{r.speech_type}</span>}
                  </li>
                ))}
              </ol>
            )}
            {todayRows.length > 0 && todayRows.every((r) => !r.published_at) ? (
              <StatusLabel tone="warning" className="mt-3">
                Not published yet, so students cannot see it
              </StatusLabel>
            ) : null}
          </Block>
        </Cell>

        <Cell id="requests-h" title="Waiting for you">
          <Block query={stats} label="Loading requests" what="requests" skeleton={<BigSkeleton />}>
            <Big muted={requests === 0}>{requests}</Big>
            {s ? (
              <ul role="list" className="mt-2 flex flex-col gap-1 text-small text-ink-2">
                <li className="tnum">{plural(s.pending_pin_resets, "PIN reset request")}</li>
                <li className="tnum">{plural(s.pending_name_corrections, "name correction")}</li>
                {s.locked > 0 ? <li className="tnum">{plural(s.locked, "student")} locked out after wrong PINs</li> : null}
                {s.feedback_reported > 0 ? (
                  <li className="tnum">{plural(s.feedback_reported, "comment")} reported by a presenter</li>
                ) : null}
              </ul>
            ) : null}
            {requests > 0 || (s?.locked ?? 0) > 0 ? (
              <TLink
                to="/instructor/students"
                className="mt-3 inline-flex min-h-11 items-center text-small font-medium underline underline-offset-[3px]"
              >
                Review in Students
              </TLink>
            ) : null}
          </Block>
        </Cell>
      </div>

      <section style={{ ["--i" as string]: 2 }} aria-labelledby="numbers-h" className="mt-10">
        <h2 id="numbers-h" className="font-display text-h2">
          {section ? `${section.name} so far` : "This section so far"}
        </h2>
        <Block query={stats} label="Loading section numbers" what="the section numbers" skeleton={<StatsSkeleton />}>
          {s ? (
            <dl className="mt-3 grid grid-cols-2 border-t border-rule-strong sm:grid-cols-3 xl:grid-cols-6">
              <Stat label="Students on the roster" value={s.students} />
              <Stat label="Signed in at least once" value={s.claimed} of={s.students} />
              <Stat
                label="Feedback released"
                value={s.feedback_released}
                of={s.feedback_total}
                note={s.feedback_total > s.feedback_released ? `${s.feedback_total - s.feedback_released} not released yet` : undefined}
              />
              <Stat label="Active bookings" value={s.active_bookings} />
              <Stat label="Open slots ahead" value={s.open_slots} />
              <Stat label="Waiting for a swap" value={s.waiting} />
            </dl>
          ) : null}
        </Block>
      </section>
    </div>
  );
}

function Cell({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 border-border px-5 pb-5 pt-4 [&+&]:border-t lg:px-6 lg:pb-6 lg:pt-5 lg:[&+&]:border-l lg:[&+&]:border-t-0"
    >
      <h2 id={id} className="text-small font-semibold text-ink-2">
        {title}
      </h2>
      <div className="mt-1.5">{children}</div>
    </section>
  );
}

function Big({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <p className={cn("tnum font-display text-stat-desk", muted && "text-muted-foreground")}>{children}</p>;
}

function Stat({ label, value, of, note }: { label: string; value: number; of?: number; note?: string }) {
  return (
    <div className="flex flex-col-reverse justify-end border-b border-border py-3 pr-4">
      <dt className="text-small text-ink-2">
        {label}
        {note ? <span className="block text-label text-muted-foreground">{note}</span> : null}
      </dt>
      <dd className="tnum font-display text-title">
        {value}
        {of !== undefined ? <span className="ml-1.5 font-sans text-small font-normal text-ink-2">of {of}</span> : null}
      </dd>
    </div>
  );
}

type Q = { isPending: boolean; isError: boolean; refetch: () => unknown; fetchStatus: string };

/** One block's loading, error and content, with the layout kept while it loads. */
function Block({
  query,
  label,
  what,
  skeleton,
  children,
}: {
  query: Q;
  label: string;
  what: string;
  skeleton: ReactNode;
  children: ReactNode;
}) {
  if (query.isPending && query.fetchStatus !== "idle") {
    return (
      <div aria-busy="true">
        <span role="status" className="sr-only">
          {label}
        </span>
        {skeleton}
      </div>
    );
  }
  if (query.isError) {
    return (
      <ErrorState className="py-2" onRetry={() => query.refetch()}>
        Couldn’t load {what}. Check your connection and try again.
      </ErrorState>
    );
  }
  return <div className="fade-in">{children}</div>;
}

function BigSkeleton() {
  return (
    <div aria-hidden="true">
      <Skeleton className="h-12 w-28" />
      <Skeleton className="mt-2 h-5 w-40" />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-hidden="true">
      <Skeleton className="h-12 w-12" />
      <Skeleton className="mt-4 h-4 w-4/5" />
      <Skeleton className="mt-3 h-4 w-3/5" />
    </div>
  );
}

function StatsSkeleton() {
  return (
    <div aria-hidden="true" className="mt-3 grid grid-cols-2 border-t border-rule-strong sm:grid-cols-3 xl:grid-cols-6">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="border-b border-border py-3 pr-4">
          <Skeleton className="h-9 w-14" />
          <Skeleton className="mt-1.5 h-4 w-24" />
        </div>
      ))}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        Loading class day
      </span>
      <h1 className="text-h1 lg:text-title">Class day</h1>
      <Skeleton className="mt-2 h-5 w-64" />
      <div className="mt-6 grid gap-6 rounded-lg border border-border bg-card p-5 lg:grid-cols-3">
        <BigSkeleton />
        <ListSkeleton />
        <BigSkeleton />
      </div>
      <StatsSkeleton />
    </div>
  );
}
