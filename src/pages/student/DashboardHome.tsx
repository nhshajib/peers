import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { studentApi, type Booking, type FeedbackItem, type Notification, type PickerType, type Presenter } from "@/lib/api/student";
import { REQUIRED_DAYS, participationScore } from "@/lib/dayBasedGrade";
import { countNew, getFeedbackSeen, markFeedbackSeen } from "@/lib/feedbackSeen";
import { firstName, formatLongDate, formatShortDate, formatSlotDate, formatTime, formatWhen, initials, plural, speechName } from "@/lib/format";
import { useCountUp } from "@/lib/motion";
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
import { DaysRing } from "@/components/progress/DaysRing";
import { Badge } from "@/components/ui/Badge";
import { buttonVariants } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";

/**
 * `/dashboard`: the days-counted ring with what it means for the grade, today's card
 * (rate presenters, or the counted state), your speeches as a timeline of tickets and
 * feedback, quick actions and recent activity. Desktop uses two columns.
 */

const i = (n: number) => ({ ["--i" as string]: n }) as CSSProperties;
const card = "rounded-[14px] border border-border bg-card";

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
  const left = presenters.data?.presenters.filter((p) => !completed.data?.presenter_ids.includes(p.presenter_id));
  const leftToRate = left?.length;
  const totalToday = presenters.data && completed.data ? (leftToRate ?? 0) + ratedToday : undefined;
  const allRated = totalToday !== undefined && totalToday > 0 && leftToRate === 0;
  const classToday = !!code;

  return (
    <div className="px-5 pb-6 pt-5 lg:px-0 lg:pt-8">
      <div className="pf-stagger grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)] lg:gap-8">
        <div className="flex min-w-0 flex-col gap-5">
          <section aria-labelledby="score-h" style={i(0)} className={cn(card, "p-5 sm:p-6")}>
            <p className="text-small text-ink-2">{formatLongDate(serverNow())}</p>
            {statsFailed ? (
              <>
                <h1 id="score-h" className="mt-1.5 text-h1">
                  Days counted
                </h1>
                <ErrorState onRetry={() => stats.refetch()}>Couldn’t load your days counted. Check your connection and try again.</ErrorState>
              </>
            ) : (
              <div className="mt-4 flex flex-row items-center gap-5 sm:gap-7">
                <ScoreRing score={score} pending={stats.isPending} countedToday={countedToday} classToday={classToday} />
                <div className="min-w-0">
                  <h1 id="score-h" className="text-[22px] leading-7 tracking-[-0.015em] sm:text-title">
                    {stats.isPending ? (
                      <>
                        <span className="sr-only" role="status">
                          Loading your days counted…
                        </span>
                        <Skeleton className="h-8 w-56" />
                      </>
                    ) : (
                      <>
                        <span className="tnum">{score}</span> of {REQUIRED_DAYS} days counted
                      </>
                    )}
                  </h1>
                  <p className="mt-1.5 max-w-[46ch] text-ink-2">
                    {stats.isPending
                      ? " "
                      : score >= REQUIRED_DAYS
                        ? "You have full participation credit. Rating more still helps your classmates."
                        : `${plural(REQUIRED_DAYS - score, "more counted day")} for full participation credit.`}
                  </p>
                  <p className="mt-3 text-small text-muted-foreground">
                    A day counts when you rate at least one presenter. {REQUIRED_DAYS} of the 11 class days is full credit.
                  </p>
                </div>
              </div>
            )}
          </section>

          <TodayCard
            style={i(1)}
            classToday={classToday}
            countedToday={countedToday}
            ratedToday={ratedToday}
            totalToday={totalToday}
            allRated={allRated}
            left={left}
            closesAt={code?.expiresAt}
            score={score}
            code={code?.code}
          />

          <Speeches sid={sid} style={i(2)} />
        </div>

        <aside className="flex min-w-0 flex-col gap-5" aria-label="Shortcuts and activity" style={i(3)}>
          <QuickActions code={code?.code} />
          <Activity sid={sid} />
        </aside>
      </div>
    </div>
  );
}

function ScoreRing({ score, pending, countedToday, classToday }: { score: number; pending: boolean; countedToday: boolean; classToday: boolean }) {
  const n = useCountUp(pending ? 0 : score, 800);
  // Today's segment: the next one to count when there is class today and it isn't counted yet.
  const todayIndex = classToday && !countedToday && score < REQUIRED_DAYS ? score : -1;
  return (
    <DaysRing score={pending ? 0 : score} todayIndex={todayIndex} size={128} stroke={11} animate={!pending}>
      <span className="tnum block font-display text-[44px] leading-[44px] tracking-[-0.03em]" aria-hidden="true">
        {pending ? " " : n}
      </span>
      <span className="block text-caption text-ink-2" aria-hidden="true">
        of {REQUIRED_DAYS}
      </span>
    </DaysRing>
  );
}

function closesPhrase(iso: string) {
  const t = formatTime(iso);
  return t.startsWith("12:00") && t.endsWith("AM") ? "before midnight tonight" : `before the code closes at ${t}`;
}

function TodayCard({
  style,
  classToday,
  countedToday,
  ratedToday,
  totalToday,
  allRated,
  left,
  closesAt,
  score,
  code,
}: {
  style: CSSProperties;
  classToday: boolean;
  countedToday: boolean;
  ratedToday: number;
  totalToday: number | undefined;
  allRated: boolean;
  left: Presenter[] | undefined;
  closesAt: string | undefined;
  score: number;
  code: string | undefined;
}) {
  let icon: IconName = "info";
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

  const shown = (left ?? []).slice(0, 5);
  return (
    <section aria-labelledby="today-h" style={style} className={cn(card, "p-5 sm:p-6", countedToday && "border-success/40")}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="today-h" className="font-display text-h2">
          Today
        </h2>
        {countedToday ? (
          <span className="inline-flex items-center gap-1.5 text-small font-semibold text-success">
            <Icon name="check" size={16} />
            Counted
          </span>
        ) : null}
      </div>
      <p className="mt-2 flex items-start gap-2.5 text-[15px] leading-[22px]">
        <Icon name={icon} size={20} className={cn("mt-px", countedToday ? "text-success" : "text-ink-2")} />
        <span className="min-w-0">{text}</span>
      </p>

      {shown.length > 0 ? (
        <div className="mt-4 flex items-center gap-3">
          <ul role="list" aria-label="Still to rate today" className="flex -space-x-2">
            {shown.map((p) => (
              <li
                key={p.presenter_id}
                title={p.display_name}
                className="grid h-10 w-10 place-items-center rounded-full border-2 border-card bg-paper-2 text-label font-semibold text-foreground"
              >
                <span aria-hidden="true">{initials(p.display_name)}</span>
                <span className="sr-only">{p.display_name}</span>
              </li>
            ))}
          </ul>
          <p className="min-w-0 text-small text-ink-2">
            {left && left.length > shown.length ? `and ${left.length - shown.length} more ` : ""}
            {countedToday ? `${plural(left?.length ?? 0, "presenter")} still to rate` : `Up first: ${firstName(shown[0].display_name)}`}
          </p>
        </div>
      ) : null}

      <div className="mt-5 sm:max-w-[360px]">
        <TLink
          to="/dashboard/submit-feedback"
          prefetchData={() => prefetchRatingDay(code)}
          className={buttonVariants({ variant: countedToday ? "secondary" : "primary", size: "lg", block: true })}
        >
          {allRated ? "See today’s ratings" : countedToday ? "Rate more presenters" : "Rate today’s presenters"}
        </TLink>
        {!classToday ? <p className="mt-2 text-small text-muted-foreground">You need the code shown in class</p> : null}
      </div>
    </section>
  );
}

/* ---------- Quick actions ---------- */

function QuickActions({ code }: { code: string | undefined }) {
  const items: { to: string; label: string; detail: string; icon: IconName; prefetch: () => void }[] = [
    { to: "/dashboard/submit-feedback", label: "Rate presenters", detail: "With today’s class code", icon: "rate", prefetch: () => prefetchRatingDay(code) },
    { to: "/dashboard/book-slot", label: "Book a slot", detail: "Pick your speaking slot", icon: "calendar", prefetch: () => prefetchBook() },
    { to: "/dashboard/feedback", label: "Read feedback", detail: "Released by your instructor", icon: "inbox", prefetch: () => prefetchStudent("feedback") },
  ];
  return (
    <nav aria-label="Quick actions" className={cn(card, "p-2")}>
      <ul role="list">
        {items.map((it) => (
          <li key={it.to}>
            <TLink
              to={it.to}
              prefetchData={it.prefetch}
              className="flex min-h-14 items-center gap-3 rounded-[10px] px-3 py-2 no-underline transition-[background-color] duration-1 ease-out hover:bg-accent"
            >
              <span className="grid h-9 w-9 flex-none place-items-center rounded-lg bg-paper-2 text-ink-2">
                <Icon name={it.icon} size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-5">{it.label}</span>
                <span className="block truncate text-small text-ink-2">{it.detail}</span>
              </span>
              <Icon name="chevron-right" size={18} className="text-muted-foreground" />
            </TLink>
          </li>
        ))}
      </ul>
    </nav>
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
  // Timeline order: what needs you (open to book) first, then booked, then done (feedback).
  const rank = (r: SpeechRow) => (r.feedback.length ? 2 : r.booking ? 1 : 0);
  const latest = (r: SpeechRow) => Math.max(0, ...r.feedback.map((f) => Date.parse(f.released_at)));
  return [...rows.values()].sort((a, b) => rank(a) - rank(b) || latest(b) - latest(a));
}

function Speeches({ sid, style }: { sid: string; style: CSSProperties }) {
  const picker = useBookingPicker();
  const feedback = useStudentFeedback();
  const loading = picker.isPending || feedback.isPending;
  const rows = buildRows(picker.data?.types ?? [], feedback.data?.items ?? []);
  const seen = getFeedbackSeen(sid);

  return (
    <section aria-labelledby="sp-h" className="min-w-0 pt-3" style={style} aria-busy={loading || undefined}>
      <h2 id="sp-h" className="font-display text-h2">
        Your speeches
      </h2>
      {loading ? (
        <>
          <span role="status" className="sr-only">
            Loading your speeches…
          </span>
          <div aria-hidden="true" className="mt-3 flex flex-col gap-3">
            <Skeleton className="h-[92px] rounded-[14px]" />
            <Skeleton className="h-[92px] rounded-[14px]" />
          </div>
        </>
      ) : picker.isError && feedback.isError ? (
        <ErrorState onRetry={() => Promise.all([picker.refetch(), feedback.refetch()])}>
          Couldn’t load your speeches. Check your connection and try again.
        </ErrorState>
      ) : rows.length === 0 ? (
        <p className={cn(card, "mt-3 p-5 text-small text-ink-2")}>No speeches yet. Booking opens here when your instructor sets the dates.</p>
      ) : (
        <ol role="list" className="relative mt-3 flex flex-col gap-3 fade-in">
          {rows.map((r) => (
            <SpeechItem key={r.id} sid={sid} row={r} newCount={countNew(r.feedback, seen[r.id])} />
          ))}
        </ol>
      )}
      {!loading && picker.isError !== feedback.isError ? (
        <ErrorState onRetry={() => (picker.isError ? picker.refetch() : feedback.refetch())}>
          {picker.isError ? "Couldn’t load booking details." : "Couldn’t load released feedback."} Check your connection and try again.
        </ErrorState>
      ) : null}
    </section>
  );
}

const linkCls = "inline-flex min-h-11 items-center gap-1 text-small font-semibold underline decoration-1 underline-offset-[3px]";

function SpeechItem({ sid, row, newCount }: { sid: string; row: SpeechRow; newCount: number }) {
  const name = speechName(row.name);
  const { type, booking, feedback } = row;
  let status: { icon: IconName; text: string; tone: string };
  let body: ReactNode = null;
  let action: ReactNode = null;
  const bookHref = `/dashboard/book-slot?type=${row.id}`;

  if (feedback.length) {
    const released = feedback.reduce((m, f) => (f.released_at > m ? f.released_at : m), feedback[0].released_at);
    status = { icon: "inbox", text: "Feedback released", tone: "text-success" };
    body = `Released ${formatShortDate(released)}. ${plural(feedback.length, "rating")}.`;
    action = (
      <TLink
        to={`/dashboard/feedback?type=${row.id}`}
        prefetchData={() => prefetchStudent("feedback")}
        onClick={() => markFeedbackSeen(sid, row.id)}
        aria-label={`Read ${name} feedback`}
        className={linkCls}
      >
        Read
      </TLink>
    );
  } else if (booking) {
    status = { icon: "check-circle", text: "Booked", tone: "text-success" };
    body = (
      <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="tnum font-semibold text-foreground">
          {formatSlotDate(booking.slot_date)}, slot {booking.slot_number}
        </span>
        <span>
          Code <span className="mono font-semibold text-foreground">{booking.confirmation_code}</span>
        </span>
      </span>
    );
    if (type?.state !== "closed")
      action = (
        <TLink to={bookHref} prefetchData={() => prefetchBook(row.id)} aria-label={`Change your ${name} booking`} className={linkCls}>
          Change
        </TLink>
      );
  } else if (type) {
    switch (type.state) {
      case "open":
        status = { icon: "calendar", text: "Not booked", tone: "text-foreground" };
        body = type.closes_at ? `Booking closes ${formatWhen(type.closes_at)}. ${plural(type.open_slots, "open slot")}.` : "Booking is open.";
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
        status = { icon: "clock", text: "Booking not open yet", tone: "text-ink-2" };
        body = type.opens_at ? `Booking opens ${formatWhen(type.opens_at)}.` : "Booking opens soon.";
        break;
      case "full":
        status = { icon: "users", text: "Full", tone: "text-foreground" };
        body = "Every slot is taken. You can join the waitlist for a full day.";
        action = (
          <TLink to={bookHref} prefetchData={() => prefetchBook(row.id)} className={linkCls}>
            See dates
          </TLink>
        );
        break;
      case "closed":
        status = { icon: "info", text: "Booking closed", tone: "text-ink-2" };
        body = "Your instructor assigns you one of the open slots.";
        break;
      default:
        status = { icon: "check-circle", text: "Booked", tone: "text-success" };
    }
  } else {
    status = { icon: "info", text: "", tone: "text-ink-2" };
  }

  return (
    <li className={cn(card, "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-4")}>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="text-h3 [overflow-wrap:anywhere]">{name}</span>
        {feedback.length && newCount > 0 ? <Badge>{newCount} new</Badge> : null}
      </span>
      <span className="col-start-1 flex flex-col gap-1 text-small text-ink-2">
        {status.text ? (
          <span className={cn("inline-flex items-center gap-1.5 font-medium", status.tone)}>
            <Icon name={status.icon} size={16} />
            {status.text}
          </span>
        ) : null}
        {body ? <span className="[text-wrap:balance]">{body}</span> : null}
      </span>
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
    <section aria-labelledby="rec-h" className={cn(card, "min-w-0 p-5")} aria-busy={loading || undefined}>
      <h2 id="rec-h" className="font-display text-h2">
        Recent activity
      </h2>
      {loading ? (
        <>
          <span role="status" className="sr-only">
            Loading recent activity…
          </span>
          <div aria-hidden="true" className="mt-4 flex flex-col gap-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        </>
      ) : notifications.isError ? (
        <ErrorState onRetry={() => notifications.refetch()}>Couldn’t load recent activity. Check your connection and try again.</ErrorState>
      ) : events.length === 0 ? (
        <p className="mt-2 text-small text-ink-2">Nothing yet. Released feedback and booking changes show up here.</p>
      ) : (
        <ol role="list" className="mt-3 fade-in">
          {events.map((e, n) => (
            <li key={e.id} className="relative grid grid-cols-[12px_minmax(0,1fr)] gap-3 pb-4 last:pb-0">
              {/* Timeline rail: a dot per event joined by a hairline. */}
              <span aria-hidden="true" className="relative flex justify-center">
                <span className={cn("mt-[7px] h-2 w-2 rounded-full", e.unread ? "bg-foreground" : "bg-input")} />
                {n < events.length - 1 ? <span className="absolute bottom-[-4px] top-[19px] w-px bg-border" /> : null}
              </span>
              <div className="min-w-0 text-small">
                <p className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                  {e.title}
                  {e.unread ? <Badge>New</Badge> : null}
                </p>
                <p className="text-ink-2">
                  <time dateTime={e.at} className="tnum">
                    {formatShortDate(e.at)}
                  </time>
                  {e.detail ? `, ${e.detail}` : null}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
