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
import { buttonVariants } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";

/**
 * `/dashboard`: a deep-ink hero band (same in both themes) with the ten-day ring, one
 * Source Serif statement ("6 of 10 days. 4 to go.") and the single next action as the
 * one crimson button. Below, two asymmetric columns without cards: your speeches as a
 * timeline with status rings (2/3) and recent activity (1/3), hairlines between rows.
 */

const i = (n: number) => ({ ["--i" as string]: n }) as CSSProperties;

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
    <div className="pb-6 lg:pt-8">
      <div className="pf-stagger">
        <section
          data-theme="dark"
          aria-labelledby="score-h"
          style={i(0)}
          className="bg-band px-5 pb-7 pt-6 text-foreground sm:px-8 lg:rounded-[16px] lg:border lg:border-border lg:px-10 lg:py-9"
        >
          <p className="text-small text-ink-2">{formatLongDate(serverNow())}</p>
          {statsFailed ? (
            <>
              <h1 id="score-h" className="mt-2 font-display text-[28px] leading-[34px]">
                Days counted
              </h1>
              <ErrorState onRetry={() => stats.refetch()}>Couldn’t load your days counted. Check your connection and try again.</ErrorState>
            </>
          ) : (
            <div className="mt-4 flex flex-col gap-7 lg:mt-3 xl:flex-row xl:items-center xl:gap-10">
              <div className="flex min-w-0 flex-1 items-center gap-5 sm:gap-8 lg:gap-10">
                <ScoreRing score={score} pending={stats.isPending} countedToday={countedToday} classToday={classToday} />
                <div className="min-w-0">
                  <h1 id="score-h" className="font-display text-[26px] leading-[32px] tracking-[-0.02em] sm:text-[34px] sm:leading-[40px] xl:text-[40px] xl:leading-[46px]">
                    {stats.isPending ? (
                      <>
                        <span className="sr-only" role="status">
                          Loading your days counted…
                        </span>
                        <Skeleton className="h-10 w-64 max-w-full" />
                      </>
                    ) : (
                      <Statement score={score} />
                    )}
                  </h1>
                  <p className="mt-2 max-w-[42ch] text-small text-ink-2 sm:text-body">
                    A day counts when you rate at least one presenter. {REQUIRED_DAYS} of the 11 class days is full participation credit.
                  </p>
                </div>
              </div>
              <NextAction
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
            </div>
          )}
        </section>

        <div style={i(1)} className="mt-9 grid gap-12 px-5 lg:mt-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-14 lg:px-0">
          <Speeches sid={sid} />
          <Activity sid={sid} />
        </div>
      </div>
    </div>
  );
}

/** "6 of 10 days. 4 to go." */
function Statement({ score }: { score: number }) {
  const togo = REQUIRED_DAYS - score;
  return (
    <>
      <span aria-hidden="true">
        <span className="tnum">{score}</span> of {REQUIRED_DAYS} days. {togo > 0 ? `${togo} to go.` : "Full credit."}
      </span>
      <span className="sr-only">
        {score} of {REQUIRED_DAYS} days counted. {togo > 0 ? `${plural(togo, "more day")} for full participation credit.` : "You have full participation credit."}
      </span>
    </>
  );
}

/** One ring, sized by CSS (112 / 168 / 220 px), with the one count-up in its centre. */
function ScoreRing({ score, pending, countedToday, classToday }: { score: number; pending: boolean; countedToday: boolean; classToday: boolean }) {
  const n = useCountUp(pending ? 0 : score, 800);
  // Today's segment: the next one to count when there is class today and it isn't counted yet.
  const todayIndex = classToday && !countedToday && score < REQUIRED_DAYS ? score : -1;
  return (
    <DaysRing
      score={pending ? 0 : score}
      todayIndex={todayIndex}
      stroke={10}
      animate={!pending}
      className="h-[112px] w-[112px] sm:h-[168px] sm:w-[168px] xl:h-[220px] xl:w-[220px]"
    >
      <span className="block text-center" aria-hidden="true">
        <span className="tnum block font-display text-[34px] leading-none sm:text-[48px] xl:text-[64px]">{pending ? " " : n}</span>
        <span className="mt-1 block text-caption text-ink-2 xl:text-small">of {REQUIRED_DAYS}</span>
      </span>
    </DaysRing>
  );
}

function closesPhrase(iso: string) {
  const t = formatTime(iso);
  return t.startsWith("12:00") && t.endsWith("AM") ? "before midnight tonight" : `before the code closes at ${t}`;
}

/** The single next action: the one crimson button, or the counted state. */
function NextAction({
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
  const shown = (left ?? []).slice(0, 5);
  const avatars =
    shown.length > 0 ? (
      <div className="mt-4 flex items-center gap-3">
        <ul role="list" aria-label="Still to rate today" className="flex -space-x-2">
          {shown.map((p) => (
            <li
              key={p.presenter_id}
              title={p.display_name}
              className="grid h-9 w-9 place-items-center rounded-full border-2 border-[hsl(36_9%_9%)] bg-paper-2 text-caption font-semibold text-foreground"
            >
              <span aria-hidden="true">{initials(p.display_name)}</span>
              <span className="sr-only">{p.display_name}</span>
            </li>
          ))}
        </ul>
        <p className="min-w-0 text-small text-ink-2">
          {countedToday
            ? `${plural(left?.length ?? 0, "presenter")} still to rate`
            : `Up first: ${firstName(shown[0].display_name)}${left && left.length > 1 ? `, then ${left.length - 1} more` : ""}`}
        </p>
      </div>
    ) : null;

  if (countedToday) {
    const text =
      allRated && totalToday !== undefined
        ? `You rated all ${plural(totalToday, "presenter")}.`
        : totalToday !== undefined
          ? `You rated ${ratedToday} of ${plural(totalToday, "presenter")}.`
          : `You rated ${plural(ratedToday, "presenter")}.`;
    return (
      <div className="flex-none sm:max-w-[360px] xl:w-[260px]">
        <p className="flex items-center gap-2 text-[19px] font-semibold leading-7 text-success">
          <Icon name="check-circle" size={22} />
          Today is counted
        </p>
        <p className="mt-1 text-small text-ink-2">{text}</p>
        <TLink
          to="/dashboard/submit-feedback"
          prefetchData={() => prefetchRatingDay(code)}
          className="mt-2 inline-flex min-h-11 items-center text-small font-semibold underline decoration-1 underline-offset-[3px]"
        >
          {allRated ? "See today’s ratings" : "Rate more presenters"}
        </TLink>
        {avatars}
      </div>
    );
  }

  return (
    <div className="flex-none sm:max-w-[360px] xl:w-[260px]">
      <TLink
        to="/dashboard/submit-feedback"
        prefetchData={() => prefetchRatingDay(code)}
        className={buttonVariants({ variant: "primary", size: "lg", block: true })}
      >
        Rate today’s presenters
      </TLink>
      <p className="mt-2.5 text-small text-ink-2">
        {classToday && closesAt ? (
          <>
            Rate one presenter <span className="tnum font-semibold text-foreground">{closesPhrase(closesAt)}</span> to count today.
          </>
        ) : score >= REQUIRED_DAYS ? (
          "You have full credit. Rating still helps your classmates."
        ) : (
          "You need the code shown in class."
        )}
      </p>
      {avatars}
    </div>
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

function Speeches({ sid }: { sid: string }) {
  const picker = useBookingPicker();
  const feedback = useStudentFeedback();
  const loading = picker.isPending || feedback.isPending;
  const rows = buildRows(picker.data?.types ?? [], feedback.data?.items ?? []);
  const seen = getFeedbackSeen(sid);

  return (
    <section aria-labelledby="sp-h" className="min-w-0" aria-busy={loading || undefined}>
      <h2 id="sp-h" className="border-b border-rule-strong pb-2.5 font-display text-h2">
        Your speeches
      </h2>
      {loading ? (
        <>
          <span role="status" className="sr-only">
            Loading your speeches…
          </span>
          <div aria-hidden="true" className="flex flex-col">
            {[0, 1, 2].map((k) => (
              <div key={k} className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-4 border-b border-border py-5">
                <Skeleton className="h-6 w-6 rounded-full" />
                <span className="flex flex-col gap-2">
                  <Skeleton className="h-5 w-48" />
                  <Skeleton className="h-4 w-72 max-w-full" />
                </span>
              </div>
            ))}
          </div>
        </>
      ) : picker.isError && feedback.isError ? (
        <ErrorState onRetry={() => Promise.all([picker.refetch(), feedback.refetch()])}>
          Couldn’t load your speeches. Check your connection and try again.
        </ErrorState>
      ) : rows.length === 0 ? (
        <p className="mt-4 text-small text-ink-2">No speeches yet. Booking opens here when your instructor sets the dates.</p>
      ) : (
        <ol role="list" className="relative fade-in">
          {/* The timeline rail behind the status rings. */}
          <span aria-hidden="true" className="absolute bottom-8 left-[11px] top-8 w-px bg-border" />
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

const linkCls = "inline-flex min-h-11 items-center text-small font-semibold underline decoration-1 underline-offset-[3px]";

/** A small notched ticket for a booked slot: date and slot, then the code on the stub. */
function MiniTicket({ booking }: { booking: Booking }) {
  return (
    <div className="pf-seat mt-3 flex w-full max-w-[340px] items-stretch rounded-lg bg-paper-2 [--notch-y:50%] [--notch:6px]">
      <span className="min-w-0 flex-1 px-4 py-2.5">
        <span className="block font-display text-[19px] leading-6">{formatSlotDate(booking.slot_date)}</span>
        <span className="tnum block text-small text-ink-2">Slot {booking.slot_number}</span>
      </span>
      <span className="flex flex-col justify-center border-l border-dashed border-input px-4 py-2.5">
        <span className="block text-caption text-ink-2">Code</span>
        <span className="mono block text-small font-semibold">{booking.confirmation_code}</span>
      </span>
    </div>
  );
}

function SpeechItem({ sid, row, newCount }: { sid: string; row: SpeechRow; newCount: number }) {
  const name = speechName(row.name);
  const { type, booking, feedback } = row;
  let meta: ReactNode;
  let action: ReactNode = null;
  let extra: ReactNode = null;
  let node: "done" | "booked" | "open" | "idle" = "idle";
  const bookHref = `/dashboard/book-slot?type=${row.id}`;

  if (feedback.length) {
    node = "done";
    const released = feedback.reduce((m, f) => (f.released_at > m ? f.released_at : m), feedback[0].released_at);
    meta = `Feedback released ${formatShortDate(released)}. ${plural(feedback.length, "rating")}.`;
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
    node = "booked";
    meta = "Booked. Bring your confirmation code if your instructor asks for it.";
    extra = <MiniTicket booking={booking} />;
    if (type?.state !== "closed")
      action = (
        <TLink to={bookHref} prefetchData={() => prefetchBook(row.id)} aria-label={`Change your ${name} booking`} className={linkCls}>
          Change
        </TLink>
      );
  } else if (type) {
    switch (type.state) {
      case "open":
        node = "open";
        meta = (
          <>
            Not booked yet.{" "}
            <span className="tnum">
              {type.closes_at ? `Booking closes ${formatWhen(type.closes_at)}, ` : ""}
              <span className="font-semibold text-foreground">{type.open_slots} open</span>
            </span>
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
        node = "open";
        meta = "Every slot is taken. You can join the waitlist for a full day.";
        action = (
          <TLink to={bookHref} prefetchData={() => prefetchBook(row.id)} aria-label={`See dates for your ${name}`} className={linkCls}>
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
    <li className="relative grid grid-cols-[24px_minmax(0,1fr)_auto] items-start gap-x-4 border-b border-border py-5 last:border-b-0">
      <span
        aria-hidden="true"
        className={cn(
          "relative z-[1] mt-0.5 grid h-6 w-6 place-items-center rounded-full border-2 bg-background",
          node === "done"
            ? "border-success text-success"
            : node === "booked"
              ? "border-foreground bg-foreground text-background"
              : node === "open"
                ? "border-primary"
                : "border-input",
        )}
      >
        {node === "done" || node === "booked" ? <Icon name="check" size={14} /> : null}
      </span>
      <div className="min-w-0">
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-3 text-[17px] font-semibold leading-6">
          <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
          {feedback.length && newCount > 0 ? <span className="tnum text-small font-semibold text-ink-2">{newCount} new</span> : null}
        </p>
        <p className="mt-1 text-small text-ink-2 [text-wrap:pretty]">{meta}</p>
        {extra}
      </div>
      {action ? <span className="-mt-2">{action}</span> : <span />}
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
    <section aria-labelledby="rec-h" className="min-w-0" aria-busy={loading || undefined}>
      <h2 id="rec-h" className="border-b border-rule-strong pb-2.5 font-display text-h2">
        Recent activity
      </h2>
      {loading ? (
        <>
          <span role="status" className="sr-only">
            Loading recent activity…
          </span>
          <div aria-hidden="true" className="flex flex-col gap-4 pt-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        </>
      ) : notifications.isError ? (
        <ErrorState onRetry={() => notifications.refetch()}>Couldn’t load recent activity. Check your connection and try again.</ErrorState>
      ) : events.length === 0 ? (
        <p className="mt-4 text-small text-ink-2">Nothing yet. Released feedback and booking changes show up here.</p>
      ) : (
        <ol role="list" className="fade-in">
          {events.map((e) => (
            <li key={e.id} className="grid grid-cols-[52px_minmax(0,1fr)] gap-3 border-b border-border py-3.5 text-small last:border-b-0">
              <time dateTime={e.at} className="tnum pt-px text-caption text-ink-2">
                {formatShortDate(e.at)}
              </time>
              <div className="min-w-0">
                <p className="font-medium text-foreground">
                  {e.title}
                  {e.unread ? <span className="ml-2 font-semibold text-ink-2">New</span> : null}
                </p>
                {e.detail ? <p className="text-ink-2">{e.detail}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
