import { useEffect, useRef, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { studentApi, type Booking, type FeedbackItem, type Notification, type PickerType } from "@/lib/api/student";
import { REQUIRED_DAYS, participationScore } from "@/lib/dayBasedGrade";
import { countNew, getFeedbackSeen, markFeedbackSeen } from "@/lib/feedbackSeen";
import { formatLongDate, formatShortDate, formatSlotDate, formatTime, formatWhen, plural, speechName } from "@/lib/format";
import {
  prefetchBook,
  prefetchRatingDay,
  prefetchStudent,
  sk,
  useBookingPicker,
  useCompleted,
  useNotifications,
  usePresenters,
  useStudentFeedback,
  useStudentStats,
} from "@/lib/queries/student";
import { serverNow } from "@/lib/serverClock";
import { useSubmitCode } from "@/lib/session/submitCode";
import { getStudentToken, useStudentSession } from "@/lib/session/studentSession";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Badge } from "@/components/ui/Badge";
import { buttonVariants } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Icon } from "@/components/ui/Icon";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";

/**
 * `/dashboard` (home.html): days counted with ten tally cells, today's callout and the
 * one primary action (Rate today's presenters), your speeches, recent activity.
 */
export default function DashboardHome() {
  const session = useStudentSession();
  const sid = session?.student.id ?? "";
  const stats = useStudentStats();
  const code = useSubmitCode(sid);
  const completed = useCompleted(code?.code ?? null);
  const presenters = usePresenters(code?.code ?? null);

  const days = stats.data?.days_submitted ?? 0;
  // Never show "0 of 10" for a count that failed to load.
  const statsFailed = stats.isError && !stats.data;
  const score = participationScore(days);
  const ratedToday = completed.data?.presenter_ids.length ?? 0;
  const countedToday = ratedToday > 0;
  // today_presenters leaves out the ones already rated, so the day's total is both lists together.
  const leftToRate = presenters.data?.presenters.filter((p) => !completed.data?.presenter_ids.includes(p.presenter_id)).length;
  const totalToday = presenters.data && completed.data ? (leftToRate ?? 0) + ratedToday : undefined;
  const allRated = totalToday !== undefined && totalToday > 0 && leftToRate === 0;
  const classToday = !!code;

  return (
    <div className="px-5 pb-6 pt-5 lg:px-0 lg:pt-8">
      <section aria-labelledby="score-h" className="lg:max-w-2xl">
        <p className="text-small text-ink-2">{formatLongDate(serverNow())}</p>
        <h1 id="score-h" className="mt-1.5 flex items-baseline gap-2.5">
          {statsFailed ? (
            <span className="text-h1">Days counted</span>
          ) : stats.isPending ? (
            <>
              <Skeleton className="h-14 w-10" />
              <span className="text-h2">of {REQUIRED_DAYS} days counted</span>
              <span role="status" className="sr-only">
                Loading your days counted…
              </span>
            </>
          ) : (
            <>
              <span key={score} className="tnum text-stat fade-in">
                {score}
              </span>
              <span className="text-h2">of {REQUIRED_DAYS} days counted</span>
            </>
          )}
        </h1>
        {statsFailed ? (
          <ErrorState onRetry={() => stats.refetch()}>Couldn’t load your days counted. Check your connection and try again.</ErrorState>
        ) : null}
        <p className="mt-1.5 max-w-[60ch] text-small text-ink-2">
          A day counts when you rate at least one presenter. Rate on {REQUIRED_DAYS} of the 11 class days for full credit.
        </p>

        {statsFailed ? null : <Tally score={score} countedToday={countedToday} />}

        <TodayNote
          score={score}
          classToday={classToday}
          countedToday={countedToday}
          ratedToday={ratedToday}
          totalToday={totalToday}
          allRated={allRated}
          closesAt={code?.expiresAt}
        />
      </section>

      <div className="pt-4 lg:max-w-[430px]">
        <TLink
          to="/dashboard/submit-feedback"
          prefetchData={() => prefetchRatingDay(code?.code)}
          className={buttonVariants({ variant: countedToday ? "secondary" : "primary", size: "lg", block: true })}
        >
          {allRated ? "See today’s ratings" : countedToday ? "Rate more presenters" : "Rate today’s presenters"}
        </TLink>
        {/* One line of help, only when it adds something the note above does not say. */}
        {!classToday ? (
          <p className="mt-2 text-center text-small text-muted-foreground">You need the code shown in class</p>
        ) : !countedToday ? (
          // Space kept while the lineup loads, so nothing below moves.
          <p className="mt-2 min-h-5 text-center text-small text-muted-foreground">
            {totalToday !== undefined && totalToday > 0 ? `${plural(totalToday, "presenter")} today, none rated yet` : ""}
          </p>
        ) : null}
      </div>

      <div className="lg:grid lg:grid-cols-2 lg:gap-10">
        <Speeches sid={sid} />
        <Activity sid={sid} />
      </div>
    </div>
  );
}

function Tally({ score, countedToday }: { score: number; countedToday: boolean }) {
  // Today's cell: the last counted one once today counts, else the next one to count.
  const todayIndex = countedToday ? score - 1 : score < REQUIRED_DAYS ? score : -1;
  return (
    <ol role="list" aria-label="Participation days" className="mt-4 grid max-w-[430px] grid-cols-5 gap-1.5">
      {Array.from({ length: REQUIRED_DAYS }, (_, i) => {
        const on = i < score;
        const today = i === todayIndex;
        return (
          <li
            key={i}
            className={cn(
              "tnum grid h-11 place-items-center rounded-sm border text-label font-medium",
              "transition-[background-color,border-color,color] duration-2 ease-out",
              on
                ? "border-foreground bg-foreground text-background dark:border-input dark:bg-accent dark:text-foreground"
                : today
                  ? "border-2 border-primary font-semibold text-primary"
                  : "border-border text-muted-foreground",
              on && today && "font-semibold",
            )}
          >
            <span className="sr-only">
              {on ? `Day ${i + 1} counted${today ? ", today" : ""}` : today ? `Day ${i + 1}, today, not counted yet` : `Day ${i + 1}`}
            </span>
            <span aria-hidden="true">{today ? "Today" : i + 1}</span>
          </li>
        );
      })}
    </ol>
  );
}

function closesPhrase(iso: string) {
  const t = formatTime(iso);
  return t.startsWith("12:00") && t.endsWith("AM") ? "before midnight tonight" : `before the code closes at ${t}`;
}

function TodayNote({
  score,
  classToday,
  countedToday,
  ratedToday,
  totalToday,
  allRated,
  closesAt,
}: {
  score: number;
  classToday: boolean;
  countedToday: boolean;
  ratedToday: number;
  totalToday: number | undefined;
  allRated: boolean;
  closesAt: string | undefined;
}) {
  let icon: "check-circle" | "clock" | "info" = "info";
  let text: ReactNode;
  if (countedToday) {
    icon = "check-circle";
    text =
      allRated && totalToday !== undefined
        ? `Today is counted. You rated all ${plural(totalToday, "presenter")}.`
        : totalToday !== undefined
          ? `Today is counted. You rated ${ratedToday} of ${plural(totalToday, "presenter")}.`
          : `Today is counted. You rated ${plural(ratedToday, "presenter")}.`;
  } else if (classToday && closesAt) {
    icon = "clock";
    text = (
      <>
        Today isn’t counted yet. Rate one presenter <b className="tnum font-semibold">{closesPhrase(closesAt)}</b>.
      </>
    );
  } else if (score >= REQUIRED_DAYS) {
    icon = "check-circle";
    text = "You have full credit. Rating more still helps your classmates.";
  } else {
    text = "On a class day with speeches, enter the code shown in class and rate one presenter to count the day.";
  }
  return (
    <p className="mt-4 flex items-start gap-2.5 text-[15px] leading-[22px]">
      <Icon name={icon} size={20} className={cn("mt-px", countedToday ? "text-success" : "text-ink-2")} />
      <span className="min-w-0">{text}</span>
    </p>
  );
}

/* ---------- Your speeches ---------- */

type SpeechRow = {
  id: string;
  name: string;
  type?: PickerType;
  booking?: Booking;
  feedback: FeedbackItem[];
};

function buildRows(types: PickerType[], items: FeedbackItem[]): SpeechRow[] {
  const rows = new Map<string, SpeechRow>();
  for (const t of types) {
    const booking = t.my_bookings.find((b) => b.status === "active");
    if (t.is_makeup && !booking) continue; // make-up shows only once booked
    rows.set(t.speech_type_id, { id: t.speech_type_id, name: t.name, type: t, booking, feedback: [] });
  }
  for (const f of items) {
    const row = rows.get(f.speech_type_id) ?? { id: f.speech_type_id, name: f.speech_type, feedback: [] };
    row.feedback.push(f);
    rows.set(f.speech_type_id, row);
  }
  const rank = (r: SpeechRow) => (r.feedback.length ? 2 : r.booking ? 1 : 0);
  const latest = (r: SpeechRow) => Math.max(0, ...r.feedback.map((f) => Date.parse(f.released_at)));
  return [...rows.values()].sort((a, b) => rank(a) - rank(b) || latest(b) - latest(a));
}

function Speeches({ sid }: { sid: string }) {
  const picker = useBookingPicker();
  const feedback = useStudentFeedback();
  const loading = picker.isPending || feedback.isPending;
  const rows = buildRows(picker.data?.types ?? [], feedback.data?.items ?? []);
  const seen = getFeedbackSeen(sid);

  return (
    <section aria-labelledby="sp-h" className="min-w-0 pt-9" aria-busy={loading || undefined}>
      <h2 id="sp-h" className="border-b border-border pb-2 font-display text-h2">
        Your speeches
      </h2>
      {loading ? (
        <>
          <span role="status" className="sr-only">
            Loading your speeches…
          </span>
          <SkeletonRows rows={2} rowHeight={76} />
        </>
      ) : picker.isError && feedback.isError ? (
        <ErrorState onRetry={() => Promise.all([picker.refetch(), feedback.refetch()])}>
          Couldn’t load your speeches. Check your connection and try again.
        </ErrorState>
      ) : rows.length === 0 ? (
        <p className="mt-2 text-small text-ink-2">No speeches yet. Booking opens here when your instructor sets the dates.</p>
      ) : (
        <ul role="list" className="fade-in">
          {rows.map((r) => (
            <SpeechItem key={r.id} sid={sid} row={r} newCount={countNew(r.feedback, seen[r.id])} />
          ))}
        </ul>
      )}
      {!loading && (picker.isError !== feedback.isError) ? (
        <ErrorState onRetry={() => (picker.isError ? picker.refetch() : feedback.refetch())}>
          {picker.isError ? "Couldn’t load booking details." : "Couldn’t load released feedback."} Check your connection and try again.
        </ErrorState>
      ) : null}
    </section>
  );
}

function SpeechItem({ sid, row, newCount }: { sid: string; row: SpeechRow; newCount: number }) {
  const name = speechName(row.name);
  const { type, booking, feedback } = row;
  let meta: ReactNode;
  let action: ReactNode = null;
  const bookHref = `/dashboard/book-slot?type=${row.id}`;

  if (feedback.length) {
    const released = feedback.reduce((m, f) => (f.released_at > m ? f.released_at : m), feedback[0].released_at);
    meta = `Feedback released ${formatShortDate(released)}. ${plural(feedback.length, "rating")}.`;
    action = (
      <TLink
        to={`/dashboard/feedback?type=${row.id}`}
        prefetchData={() => prefetchStudent("feedback")}
        onClick={() => markFeedbackSeen(sid, row.id)}
        aria-label={`Read ${name} feedback`}
        className="inline-flex min-h-11 items-center gap-1 text-small font-medium underline underline-offset-[3px]"
      >
        Read
      </TLink>
    );
  } else if (booking) {
    meta = (
      <>
        Booked for {formatSlotDate(booking.slot_date)}, slot {booking.slot_number}. Code{" "}
        <span className="mono font-medium text-foreground">{booking.confirmation_code}</span>.
      </>
    );
    if (type?.state !== "closed")
      action = (
        <TLink
          to={bookHref}
          prefetchData={() => prefetchBook(row.id)}
          aria-label={`Change your ${name} booking`}
          className="inline-flex min-h-11 items-center text-small font-medium underline underline-offset-[3px]"
        >
          Change
        </TLink>
      );
  } else if (type) {
    switch (type.state) {
      case "open":
        meta = (
          <>
            Not booked. {type.closes_at ? `Booking closes ${formatWhen(type.closes_at)}.` : "Booking is open."}
          </>
        );
        action = (
          <TLink
            to={bookHref}
            prefetchData={() => prefetchBook(row.id)}
            aria-label={`Book a slot for your ${name}`}
            className={buttonVariants({ variant: "secondary", size: "md" })}
          >
            Book a slot
          </TLink>
        );
        break;
      case "upcoming":
        meta = type.opens_at ? `Booking opens ${formatWhen(type.opens_at)}.` : "Booking opens soon.";
        break;
      case "full":
        meta = "Every slot is taken. You can join the waitlist for a full day.";
        action = (
          <TLink to={bookHref} prefetchData={() => prefetchBook(row.id)} className="inline-flex min-h-11 items-center text-small font-medium underline underline-offset-[3px]">
            See dates
          </TLink>
        );
        break;
      case "closed":
        meta = "Booking closed. Your instructor assigns you one of the open slots.";
        break;
      default:
        meta = "Booked.";
    }
  }

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-border py-3.5">
      <span className="flex min-w-0 items-center gap-2 text-h3">
        <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
        {feedback.length && newCount > 0 ? <Badge>{newCount} new</Badge> : null}
      </span>
      <span className="col-start-1 text-small text-ink-2 [text-wrap:balance]">{meta}</span>
      {action ? <span className="col-start-2 row-span-2 row-start-1">{action}</span> : null}
    </li>
  );
}

/* ---------- Recent activity ---------- */

type Event = { id: string; at: string; title: string; detail?: string; unread?: boolean };

function notificationEvent(n: Notification): Event {
  const p = n.payload ?? {};
  switch (n.kind) {
    case "waitlist_promoted":
      return {
        id: n.id,
        at: n.created_at,
        title: "You moved off the waitlist into a slot",
        detail: typeof p.date === "string" ? `${formatSlotDate(p.date)}${p.slot_number ? `, slot ${p.slot_number}` : ""}` : undefined,
        unread: !n.read_at,
      };
    case "failed_logins":
      return {
        id: n.id,
        at: n.created_at,
        title: "Wrong PINs were tried on your account",
        detail: typeof p.count === "number" ? `${plural(p.count, "wrong try", "wrong tries")} before your last sign-in` : undefined,
        unread: !n.read_at,
      };
    default:
      return { id: n.id, at: n.created_at, title: "Update on your account", unread: !n.read_at };
  }
}

function feedbackEvents(items: FeedbackItem[]): Event[] {
  const groups = new Map<string, { name: string; at: string; n: number }>();
  for (const f of items) {
    const k = `${f.speech_type_id}:${f.released_at.slice(0, 10)}`;
    const g = groups.get(k) ?? { name: f.speech_type, at: f.released_at, n: 0 };
    g.n += 1;
    groups.set(k, g);
  }
  return [...groups.entries()].map(([k, g]) => ({
    id: `fb:${k}`,
    at: g.at,
    title: `Feedback released for your ${speechName(g.name)}`,
    detail: `${plural(g.n, "classmate")} rated it`,
  }));
}

function Activity({ sid }: { sid: string }) {
  const qc = useQueryClient();
  const notifications = useNotifications();
  const feedback = useStudentFeedback();
  const unread = notifications.data?.unread_count ?? 0;
  const marked = useRef(false);

  // Seeing Home counts as reading the activity: clear the badge once, keep the "New" marks on screen.
  useEffect(() => {
    if (!unread || marked.current) return;
    marked.current = true;
    const t = setTimeout(() => {
      studentApi
        .markNotificationsRead({ studentToken: getStudentToken() })
        .then(() =>
          qc.setQueryData(sk.notifications(sid), (old: { unread_count: number } | undefined) => (old ? { ...old, unread_count: 0 } : old)),
        )
        .catch(() => {
          marked.current = false;
        });
    }, 1500);
    return () => clearTimeout(t);
  }, [unread, qc, sid]);

  const events = [...(notifications.data?.notifications ?? []).map(notificationEvent), ...feedbackEvents(feedback.data?.items ?? [])]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 5);
  const loading = notifications.isPending;

  return (
    <section aria-labelledby="rec-h" className="min-w-0 pt-9" aria-busy={loading || undefined}>
      <h2 id="rec-h" className="border-b border-border pb-2 font-display text-h2">
        Recent activity
      </h2>
      {loading ? (
        <>
          <span role="status" className="sr-only">
            Loading recent activity…
          </span>
          <SkeletonRows rows={2} rowHeight={68} />
        </>
      ) : notifications.isError ? (
        <ErrorState onRetry={() => notifications.refetch()}>Couldn’t load recent activity. Check your connection and try again.</ErrorState>
      ) : events.length === 0 ? (
        <p className="mt-2 text-small text-ink-2">Nothing yet. Released feedback and booking changes show up here.</p>
      ) : (
        <ul role="list" className="fade-in">
          {events.map((e) => (
            <li key={e.id} className="grid grid-cols-[56px_minmax(0,1fr)] gap-3 border-b border-border py-3 text-[15px] leading-[22px]">
              <time dateTime={e.at} className="tnum text-label leading-[22px] text-muted-foreground">
                {formatShortDate(e.at)}
              </time>
              <p className="min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  {e.title}
                  {e.unread ? <Badge>New</Badge> : null}
                </span>
                {e.detail ? <span className="block text-small text-ink-2">{e.detail}</span> : null}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
