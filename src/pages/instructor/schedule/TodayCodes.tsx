import { useState } from "react";
import { cn } from "@/lib/utils";
import { formatTime, plural, speechName } from "@/lib/format";
import { serverNow } from "@/lib/serverClock";
import type { CodeRow } from "@/lib/queries/instructor/schedule";
import { Button, buttonVariants } from "@/components/ui/Button";
import { TLink } from "@/components/nav/TLink";
import { ErrorState } from "@/components/ui/ErrorState";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { codeState, codeUntil, copyCode, spell } from "./parts";
import { checkinFooter, ProjectView } from "../live/ProjectView";
import { splitClass, useClassState } from "@/lib/queries/instructor/live";

type Props = {
  codes: CodeRow[] | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => unknown;
  today: string | null;
  onRegenerate: (c: CodeRow) => void;
  onDeactivate: (c: CodeRow) => void;
  onCreate: () => void;
  /** Start class: opens check-in and calls the first presenter. `open` goes on to the Live class screen. */
  onStartCheckin: (c: CodeRow, open: boolean) => void;
  onEndCheckin: (c: CodeRow) => void;
  checkinBusy: string | null;
};

/** "Now presenting: Maya Okafor · check-in open until 10:45 AM · 23 checked in" */
function CheckinLine({ c }: { c: CodeRow }) {
  const n = c.checked_in ?? 0;
  const presenters = c.presenters ?? 0;
  const running = !!c.class_started_at && !c.class_ended_at;
  if (running) {
    return (
      <p className="mt-2 flex items-start gap-2 text-small text-foreground">
        <Icon name="users" size={18} className="mt-px shrink-0" />
        <span>
          {c.current_presenter ? (
            <>
              Now presenting <b className="font-semibold">{c.current_presenter}</b> ·{" "}
            </>
          ) : null}
          {c.checkin_open ? `Check-in open until ${formatTime(c.checkin_closes_at ?? c.expires_at)}` : "Check-in closed"} ·{" "}
          <span className="tnum">{plural(n, "student")}</span> checked in
        </span>
      </p>
    );
  }
  return (
    <p className="mt-2 flex items-start gap-2 text-small text-ink-2">
      <Icon name="users" size={18} className="mt-px shrink-0" />
      {c.class_ended_at
        ? `Class ended · ${plural(c.called ?? 0, "presenter")} presented, ${plural(n, "student")} checked in. They can rate until the code expires.`
        : `${plural(presenters, "presenter")} under this code. Students can rate once you start class and call each presenter.`}
    </p>
  );
}

/**
 * The page's one ink band: today's submit codes, big enough to read off a projector,
 * with copy and a full-screen view. Turning a code off or renewing it asks first.
 */
export function TodayCodes({
  codes,
  loading,
  failed,
  onRetry,
  today,
  onRegenerate,
  onDeactivate,
  onCreate,
  onStartCheckin,
  onEndCheckin,
  checkinBusy,
}: Props) {
  const [projectedId, setProjectedId] = useState<string | null>(null);
  const projected = (codes ?? []).find((c) => c.id === projectedId) ?? null;
  // Showing the code to the class starts class: check-in opens and the first presenter is called. An ended class stays ended; resuming is a deliberate step.
  const project = (c: CodeRow) => {
    if (!c.class_started_at) onStartCheckin(c, false);
    setProjectedId(c.id);
  };
  const todays = (codes ?? []).filter((c) => c.valid_on === today);
  const now = serverNow();

  return (
    <section
      aria-labelledby="today-codes-h"
      data-theme="dark"
      className="pf-band-edge -mx-5 mt-6 bg-band px-5 py-6 text-foreground sm:mx-0 sm:rounded-xl sm:px-7 lg:py-7"
    >
      <h2 id="today-codes-h" className="text-small font-semibold text-ink-2">
        {todays.length > 1 ? "Submit codes today" : "Submit code today"}
      </h2>

      {loading ? (
        <div aria-busy="true" className="mt-2">
          <span role="status" className="sr-only">
            Loading today’s codes
          </span>
          <Skeleton className="h-6 w-44" />
          <Skeleton className="mt-1 h-[52px] w-72 max-w-full sm:h-[70px]" />
          <Skeleton className="mt-2 h-5 w-48" />
          <Skeleton className="mt-4 h-24 w-72 max-w-full sm:h-11 sm:w-96 lg:h-9" />
        </div>
      ) : failed ? (
        <ErrorState className="mt-2" onRetry={onRetry}>
          Couldn’t load today’s codes. Check your connection and try again.
        </ErrorState>
      ) : todays.length === 0 ? (
        <div className="mt-2 max-w-[60ch]">
          <p className="font-display text-display-s text-muted-foreground">No code yet</p>
          <p className="mt-2 text-small text-ink-2">
            Students need a code to rate today’s speeches. Publish today’s running order below to make one, or make a code now.
          </p>
          <Button variant="secondary" className="mt-4" onClick={onCreate}>
            <Icon name="plus" size={18} />
            Make today’s code
          </Button>
        </div>
      ) : (
        <ul role="list" className={cn("mt-2 grid gap-x-10 gap-y-7", todays.length > 1 && "lg:grid-cols-2")}>
          {todays.map((c) => {
            const state = codeState(c, now);
            return (
              <li key={c.id} className="min-w-0">
                <p className="text-body text-ink-2">{speechName(c.speech_type)}</p>
                <p
                  aria-label={spell(c.code)}
                  className={cn(
                    "mono mt-1 break-all text-display-l font-semibold tracking-[0.08em] sm:text-display-xl",
                    state !== "active" && "text-muted-foreground line-through decoration-2",
                  )}
                >
                  {c.code}
                </p>
                <p className="mt-2 flex items-center gap-2 text-small text-ink-2">
                  <Icon name={state === "active" ? "clock" : "info"} size={18} />
                  {state === "active" ? codeUntil(c, today) : state === "off" ? "Turned off. Students cannot rate with it." : "Expired"}
                </p>
                {state === "active" ? <CheckinLine c={c} /> : null}
                <div className="mt-4 flex flex-wrap gap-2">
                  {state === "active" ? (
                    <>
                      {c.class_started_at && !c.class_ended_at ? (
                        <>
                          <TLink
                            to={`/instructor/live/${c.id}`}
                            className={cn(buttonVariants({ variant: "primary", size: "sm" }), "max-lg:h-11 max-lg:px-4")}
                          >
                            Open live class
                          </TLink>
                          <Button
                            variant="secondary"
                            size="sm"
                            className="max-lg:h-11 max-lg:px-4"
                            loading={checkinBusy === c.id}
                            loadingLabel="Ending…"
                            onClick={() => onEndCheckin(c)}
                          >
                            End class
                          </Button>
                        </>
                      ) : c.class_ended_at ? (
                        <TLink
                          to={`/instructor/live/${c.id}`}
                          className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "max-lg:h-11 max-lg:px-4")}
                        >
                          Open live class
                        </TLink>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          className="max-lg:h-11 max-lg:px-4"
                          loading={checkinBusy === c.id}
                          loadingLabel="Starting…"
                          onClick={() => onStartCheckin(c, true)}
                        >
                          Start class
                        </Button>
                      )}
                      <Button variant="secondary" size="sm" className="max-lg:h-11 max-lg:px-4" onClick={() => copyCode(c.code)}>
                        <Icon name="copy" size={18} />
                        Copy
                      </Button>
                      <Button variant="secondary" size="sm" className="max-lg:h-11 max-lg:px-4" onClick={() => project(c)}>
                        <Icon name="maximize" size={18} />
                        Show full screen
                      </Button>
                      <Button variant="ghost" size="sm" className="max-lg:h-11 max-lg:px-4" onClick={() => onRegenerate(c)}>
                        <Icon name="refresh" size={18} />
                        New code
                      </Button>
                      <Button variant="ghost" size="sm" className="max-lg:h-11 max-lg:px-4" onClick={() => onDeactivate(c)}>
                        Turn off
                      </Button>
                    </>
                  ) : state === "off" ? (
                    <Button variant="secondary" size="sm" className="max-lg:h-11 max-lg:px-4" onClick={() => onRegenerate(c)}>
                      <Icon name="refresh" size={18} />
                      Turn on with a new code
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {projected ? <ProjectedCode c={projected} today={today} onClose={() => setProjectedId(null)} /> : null}
    </section>
  );
}

/** The projector follows the live class state (polled every 5 s while class runs), so a call made elsewhere shows up. */
function ProjectedCode({ c, today, onClose }: { c: CodeRow; today: string | null; onClose: () => void }) {
  const live = useClassState(c.id).data;
  const open = live ? live.checkin.open : !!c.checkin_open;
  const n = live ? live.checkin.checked_in : (c.checked_in ?? 0);
  const ended = live ? !!live.ended_at : !!c.class_ended_at;
  const next = live ? splitClass(live).next : null;
  return (
    <ProjectView
      open
      onOpenChange={(o) => !o && onClose()}
      code={c.code}
      speechType={c.speech_type}
      footer={checkinFooter(open, n, codeUntil(c, today))}
      now={ended ? null : live ? live.current?.display_name : c.current_presenter}
      next={ended ? null : next?.display_name}
    />
  );
}
