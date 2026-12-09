import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { studentApi, type Booking, type FeedbackItem, type Notification, type PickerType } from "@/lib/api/student";
import { countNew, getFeedbackSeen, markFeedbackSeen } from "@/lib/feedbackSeen";
import { formatDate, formatTime, formatWhen, plural, speechName } from "@/lib/format";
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
import { DaysCounted } from "@/components/progress/DaysCounted";
import { SpeechRow, type SpeechMark } from "@/components/booking/SpeechRow";
import { buttonVariants } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";

/**
 * `/dashboard`. One ink band (the page's only one): what to do now, chosen from a state
 * table (one action per state), then days counted with today's status. Below, Your
 * speeches as status rows (mark, title, one meta line, one control) and Updates.
 * Phone first; from 1024 px the speeches and updates sit side by side.
 */

const i = (n: number) => ({ ["--i" as string]: n }) as CSSProperties;

type Speech = {
  id: string;
  name: string;
  type?: PickerType;
  booking?: Booking;
  feedback: FeedbackItem[];
  newCount: number;
};

function buildSpeeches(types: PickerType[], items: FeedbackItem[], seen: Record<string, string>): Speech[] {
  const rows = new Map<string, Speech>();
  for (const t of types) {
    const booking = t.my_bookings.find((b) => b.status === "active");
    if (t.is_makeup && !booking) continue; // make-up shows only once booked
    rows.set(t.speech_type_id, { id: t.speech_type_id, name: t.name, type: t, booking, feedback: [], newCount: 0 });
  }
  for (const f of items) {
    const row = rows.get(f.speech_type_id) ?? { id: f.speech_type_id, name: f.speech_type, feedback: [], newCount: 0 };
    row.feedback.push(f);
    rows.set(f.speech_type_id, row);
  }
  for (const r of rows.values()) r.newCount = countNew(r.feedback, seen[r.id]);
  // What needs you first (to book), then booked, then done; keeps the picker's order inside each group.
  const rank = (r: Speech) =>
    r.feedback.length ? 2 : r.booking ? 1 : r.type && (r.type.state === "open" || r.type.state === "full") ? 0 : 1.5;
  return [...rows.values()].sort((a, b) => rank(a) - rank(b));
}

/* ---------- The state table: exactly one next action ---------- */

type Next =
  | { kind: "rate"; codeKnown: boolean; closesAt?: string; left?: number }
  | { kind: "book"; speech: Speech }
  | { kind: "feedback"; speech: Speech }
  | { kind: "waitlist"; speech: Speech }
  | { kind: "unknown" }
  | { kind: "none"; allBooked: boolean };

/**
 * | Today                      | Next action                                                   |
 * | code entered, not counted  | Rate (the code closes today)                                  |
 * | counted, or no code yet    | the most urgent speech action: book the speech closing first  |
 * |                            | else read new feedback                                        |
 * | not counted, nothing above | Rate (enter the code shown in class)                           |
 * | counted, nothing above     | nothing due                                                   |
 */
export function nextAction(o: {
  codeKnown: boolean;
  counted: boolean;
  closesAt?: string;
  left?: number;
  speeches: Speech[];
  bookingFailed?: boolean;
}): Next {
  if (o.codeKnown && !o.counted) return { kind: "rate", codeKnown: true, closesAt: o.closesAt, left: o.left };
  // Without booking data we cannot say what is due, so never claim "nothing due".
  if (o.bookingFailed) return o.counted ? { kind: "unknown" } : { kind: "rate", codeKnown: false };
  const toBook = o.speeches
    .filter((s) => !s.booking && s.type?.state === "open")
    .sort((a, b) => Date.parse(a.type?.closes_at ?? "9999") - Date.parse(b.type?.closes_at ?? "9999"))[0];
  if (toBook) return { kind: "book", speech: toBook };
  const full = o.speeches.find((s) => !s.booking && s.type?.state === "full");
  if (full) return { kind: "waitlist", speech: full };
  const fresh = o.speeches.filter((s) => s.newCount > 0).sort((a, b) => b.newCount - a.newCount)[0];
  if (fresh) return { kind: "feedback", speech: fresh };
  if (!o.counted) return { kind: "rate", codeKnown: false };
  return { kind: "none", allBooked: o.speeches.every((s) => !s.type || s.type.is_makeup || !!s.booking) };
}

function closesPhrase(iso: string) {
  const t = formatTime(iso);
  return t.startsWith("12:00") && t.endsWith("AM") ? "before midnight tonight" : `before the code closes at ${t}`;
}

export default function DashboardHome() {
  const session = useStudentSession();
  const sid = session?.student.id ?? "";
  const stats = useStudentStats();
  const code = useSubmitCode(sid);
  const completed = useCompleted(code?.code ?? null);
  const presenters = usePresenters(code?.code ?? null);
  const picker = useBookingPicker();
  const feedback = useStudentFeedback();

  const days = stats.data?.days_submitted ?? 0;
  const statsFailed = stats.isError && !stats.data;
  // The server knows on any device; the saved code only adds today's presenter list.
  const ratedToday = Math.max(completed.data?.presenter_ids.length ?? 0, stats.data?.rated_today ?? 0);
  const counted = ratedToday > 0 || stats.data?.counted_today === true;
  // Left to rate: presenters already called in class and not rated yet (upcoming ones are locked).
  const left = presenters.data?.presenters.filter(
    (p) => p.status !== "upcoming" && !p.rated && !completed.data?.presenter_ids.includes(p.presenter_id),
  ).length;
  const totalToday = presenters.data && completed.data ? Math.max(presenters.data.presenters.length, ratedToday) : undefined;

  const speechesLoading = picker.isPending || feedback.isPending;
  const speeches = buildSpeeches(picker.data?.types ?? [], feedback.data?.items ?? [], getFeedbackSeen(sid));
  const actionLoading = speechesLoading || (!!code && completed.isPending);
  const next = nextAction({
    codeKnown: !!code,
    counted,
    closesAt: code?.expiresAt,
    left,
    speeches,
    bookingFailed: picker.isError && !picker.data,
  });

  const todayLine = counted
    ? totalToday !== undefined
      ? `Today is counted. You rated ${ratedToday} of ${plural(totalToday, "presenter")}.`
      : `Today is counted. You rated ${plural(ratedToday, "presenter")}.`
    : code
      ? "Today is not counted yet."
      : "On class days, a day counts once you rate one presenter with the code shown in class.";

  return (
    <div className="pb-6 lg:pt-8">
      <div className="pf-stagger">
        <section
          data-theme="dark"
          aria-labelledby="now-h"
          style={i(0)}
          className="pf-lcp bg-band pf-band-edge px-5 pb-6 pt-5 text-foreground sm:px-8 lg:rounded-xl lg:px-10 lg:py-9"
        >
          <p className="text-small text-ink-2">{formatDate(serverNow(), "long")}</p>
          <div className="mt-3 grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-12">
            <NextAction next={next} loading={actionLoading} code={code?.code} />
            <div className="border-t border-border pt-5 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
              <h2 className="sr-only">Participation</h2>
              {stats.data?.view?.participation === false ? null : statsFailed ? (
                <ErrorState onRetry={() => stats.refetch()}>
                  Couldn’t load your days counted. Check your connection and try again.
                </ErrorState>
              ) : (
                <DaysCounted days={days} pending={stats.isPending} todayOpen={!!code && !counted} className="lg:max-w-[380px]" />
              )}
              <p className="mt-3 flex items-start gap-2 text-small text-ink-2 lg:max-w-[380px]">
                {counted ? <Icon name="check-circle" size={18} className="mt-px flex-none text-success" /> : null}
                <span>{todayLine}</span>
              </p>
            </div>
          </div>
        </section>

        <div style={i(1)} className="mt-9 grid gap-12 px-5 lg:mt-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-14 lg:px-0">
          <Speeches
            sid={sid}
            speeches={speeches}
            loading={speechesLoading}
            pickerFailed={picker.isError}
            feedbackFailed={feedback.isError}
            onRetry={() => Promise.all([picker.refetch(), feedback.refetch()])}
          />
          <Updates sid={sid} />
        </div>
      </div>
    </div>
  );
}

/** The band's left half: "What to do now", the action as the headline, one sentence, one button. */
function NextAction({ next, loading, code }: { next: Next; loading: boolean; code?: string }) {
  if (loading) {
    return (
      <div aria-busy="true" className="min-w-0">
        <span role="status" className="sr-only">
          Loading what to do now…
        </span>
        <p className="text-label text-ink-2">What to do now</p>
        <Skeleton className="mt-2 h-8 w-64 max-w-full" />
        <Skeleton className="mt-3 h-5 w-80 max-w-full" />
        <Skeleton className="mt-5 h-12 w-full sm:w-56" />
      </div>
    );
  }
  let title: string;
  let text: ReactNode;
  let action: ReactNode = null;
  const btn = buttonVariants({ variant: "primary", size: "lg" });
  switch (next.kind) {
    case "rate":
      title = "Rate today’s presenters";
      text = next.codeKnown ? (
        <>
          Rate one presenter{" "}
          <span className="tnum font-semibold text-foreground">{next.closesAt ? closesPhrase(next.closesAt) : "today"}</span> and today
          counts.{next.left ? ` ${plural(next.left, "presenter")} to rate.` : ""}
        </>
      ) : (
        "Enter the code your instructor shows in class, then rate at least one presenter. That counts the day."
      );
      action = (
        <TLink to="/dashboard/submit-feedback" prefetchData={() => prefetchRatingDay(code)} className={cn(btn, "w-full sm:w-auto")}>
          {next.codeKnown ? "Start rating" : "Enter the code"}
        </TLink>
      );
      break;
    case "book": {
      const t = next.speech.type!;
      const name = speechName(next.speech.name);
      title = `Book your ${name}`;
      text = (
        <>
          <span className="tnum">{plural(t.open_slots, "open slot")}</span>
          {t.closes_at ? (
            <>
              . Booking closes <span className="tnum font-semibold text-foreground">{formatWhen(t.closes_at)}</span>.
            </>
          ) : (
            "."
          )}
        </>
      );
      action = (
        <TLink
          to={`/dashboard/book-slot?type=${next.speech.id}`}
          prefetchData={() => prefetchBook(next.speech.id)}
          aria-label={`Book a slot for your ${name}`}
          className={cn(btn, "w-full sm:w-auto")}
        >
          Book a slot
        </TLink>
      );
      break;
    }
    case "feedback": {
      const name = speechName(next.speech.name);
      title = "Read your new feedback";
      text = `${plural(next.speech.newCount, "new rating")} on your ${name}.`;
      // Reading is not urgent, so it is the quieter button: crimson means "needs you now".
      action = (
        <TLink
          to={`/dashboard/feedback?type=${next.speech.id}`}
          prefetchData={() => prefetchStudent("feedback")}
          className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "w-full sm:w-auto")}
        >
          Read feedback
        </TLink>
      );
      break;
    }
    case "waitlist": {
      const name = speechName(next.speech.name);
      title = `Your ${name} dates are full`;
      text = "Join the waitlist for a date. If a slot opens, it goes to the first student waiting.";
      action = (
        <TLink
          to={`/dashboard/book-slot?type=${next.speech.id}`}
          prefetchData={() => prefetchBook(next.speech.id)}
          className={cn(btn, "w-full sm:w-auto")}
        >
          Join a waitlist
        </TLink>
      );
      break;
    }
    case "unknown":
      title = "Today is counted";
      text = "Your bookings could not load just now. Check Book for anything still to book.";
      action = (
        <TLink to="/dashboard/book-slot" className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "w-full sm:w-auto")}>
          Open Book
        </TLink>
      );
      break;
    default:
      title = "Nothing is due right now";
      text =
        next.kind === "none" && next.allBooked
          ? "Your speeches are booked and today is counted. New feedback shows up below as classmates rate you."
          : "Today is counted. Booking for your other speeches is not open yet; it shows up here when it opens.";
  }
  return (
    <div className="min-w-0">
      <p className="text-label text-ink-2">What to do now</p>
      <h1
        id="now-h"
        className="mt-1 font-display text-[26px] leading-[32px] tracking-[-0.02em] sm:text-[32px] sm:leading-[38px] lg:text-[38px] lg:leading-[44px]"
      >
        {title}
      </h1>
      <p className="mt-2 max-w-[48ch] text-small text-ink-2 sm:text-body">{text}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/* ---------- Your speeches ---------- */

const ctl = buttonVariants({ variant: "secondary", size: "md" });

function speechRow(s: Speech, sid: string): { mark: SpeechMark; meta: ReactNode; control?: ReactNode } {
  const name = speechName(s.name);
  const { type, booking, feedback } = s;
  const slot = booking ? `${formatDate(booking.slot_date)}, slot ${booking.slot_number}` : "";
  if (feedback.length) {
    return {
      mark: "done",
      meta: `${booking ? `${slot}. ` : ""}${plural(feedback.length, "classmate")} ${feedback.length === 1 ? "has" : "have"} rated this speech so far.`,
      control: (
        <TLink
          to={`/dashboard/feedback?type=${s.id}`}
          prefetchData={() => prefetchStudent("feedback")}
          onClick={() => markFeedbackSeen(sid, s.id)}
          aria-label={`Read feedback on your ${name}`}
          className={ctl}
        >
          Read
        </TLink>
      ),
    };
  }
  if (booking) {
    const canChange = type?.state !== "closed" && type?.state !== "upcoming";
    return {
      mark: "booked",
      meta: `${slot}. Feedback appears here as classmates rate it.`,
      control: canChange ? (
        <TLink
          to={`/dashboard/book-slot?type=${s.id}&move=${s.booking?.booking_id ?? 1}`}
          prefetchData={() => prefetchBook(s.id)}
          aria-label={`Change slot for your ${name}`}
          className={ctl}
        >
          Change slot
        </TLink>
      ) : undefined,
    };
  }
  switch (type?.state) {
    case "open":
      return {
        mark: "open",
        meta: `Not booked yet. ${plural(type.open_slots, "open slot")}${type.closes_at ? `, closes ${formatWhen(type.closes_at)}` : ""}.`,
        control: (
          <TLink
            to={`/dashboard/book-slot?type=${s.id}`}
            prefetchData={() => prefetchBook(s.id)}
            aria-label={`Book a slot for your ${name}`}
            className={ctl}
          >
            Book a slot
          </TLink>
        ),
      };
    case "full":
      return {
        mark: "open",
        meta: "Not booked yet. Every slot is taken; you can join a waitlist.",
        control: (
          <TLink
            to={`/dashboard/book-slot?type=${s.id}`}
            prefetchData={() => prefetchBook(s.id)}
            aria-label={`See dates for your ${name}`}
            className={ctl}
          >
            See dates
          </TLink>
        ),
      };
    case "upcoming":
      return { mark: "idle", meta: type.opens_at ? `Booking opens ${formatWhen(type.opens_at)}.` : "Booking opens soon." };
    case "closed":
      return { mark: "idle", meta: "Booking closed. Your instructor assigns you one of the open slots." };
    default:
      return { mark: "idle", meta: "No ratings yet." };
  }
}

function Speeches({
  sid,
  speeches,
  loading,
  pickerFailed,
  feedbackFailed,
  onRetry,
}: {
  sid: string;
  speeches: Speech[];
  loading: boolean;
  pickerFailed: boolean;
  feedbackFailed: boolean;
  onRetry: () => unknown;
}) {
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
          <ul aria-hidden="true">
            {[0, 1, 2].map((k) => (
              <li
                key={k}
                className="grid min-h-[68px] grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-x-4 border-b border-border py-3.5 last:border-b-0"
              >
                <Skeleton className="h-6 w-6 self-start rounded-full" />
                <span className="flex flex-col gap-2">
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-4 w-64 max-w-full" />
                </span>
                <Skeleton className="h-11 w-24" />
              </li>
            ))}
          </ul>
        </>
      ) : pickerFailed && feedbackFailed ? (
        <ErrorState onRetry={onRetry}>Couldn’t load your speeches. Check your connection and try again.</ErrorState>
      ) : speeches.length === 0 ? (
        <p className="mt-4 text-small text-ink-2">No speeches yet. Booking opens here when your instructor sets the dates.</p>
      ) : (
        <ul role="list" className="pf-stagger">
          {speeches.map((s, k) => {
            const r = speechRow(s, sid);
            return (
              <SpeechRow
                key={s.id}
                style={i(k)}
                mark={r.mark}
                title={speechName(s.name)}
                badge={
                  s.newCount > 0 && s.feedback.length ? (
                    <span className="tnum text-small font-semibold text-ink-2">{s.newCount} new</span>
                  ) : null
                }
                meta={r.meta}
                control={r.control}
              />
            );
          })}
        </ul>
      )}
      {!loading && pickerFailed !== feedbackFailed ? (
        <ErrorState onRetry={onRetry}>
          {pickerFailed ? "Couldn’t load booking details." : "Couldn’t load your feedback."} Check your connection and try again.
        </ErrorState>
      ) : null}
    </section>
  );
}

/* ---------- Updates (notifications) ---------- */

type Event = { id: string; at: string; title: string; detail?: string; unread?: boolean };

function notificationEvent(n: Notification): Event {
  const p = n.payload ?? {};
  switch (n.kind) {
    case "waitlist_promoted":
      return {
        id: n.id,
        at: n.created_at,
        title: "You moved off the waitlist into a slot",
        detail: typeof p.date === "string" ? `${formatDate(p.date)}${p.slot_number ? `, slot ${p.slot_number}` : ""}` : undefined,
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

function Updates({ sid }: { sid: string }) {
  const qc = useQueryClient();
  const notifications = useNotifications();
  const unread = notifications.data?.unread_count ?? 0;
  const marked = useRef(false);

  // Seeing Home counts as reading the updates: clear the badge once, keep the "New" marks on screen.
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

  const events = (notifications.data?.notifications ?? [])
    .map(notificationEvent)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 5);
  const loading = notifications.isPending;

  return (
    <section aria-labelledby="up-h" className="min-w-0" aria-busy={loading || undefined}>
      <h2 id="up-h" className="border-b border-rule-strong pb-2.5 font-display text-h2">
        Updates
      </h2>
      {loading ? (
        <>
          <span role="status" className="sr-only">
            Loading updates…
          </span>
          <div aria-hidden="true" className="flex flex-col gap-3 pt-3.5">
            <Skeleton className="h-11" />
            <Skeleton className="h-11" />
          </div>
        </>
      ) : notifications.isError ? (
        <ErrorState onRetry={() => notifications.refetch()}>Couldn’t load updates. Check your connection and try again.</ErrorState>
      ) : events.length === 0 ? (
        <p className="mt-3 text-small text-ink-2">No updates. Waitlist moves and account notices show up here.</p>
      ) : (
        <ol role="list">
          {events.map((e) => (
            <li key={e.id} className="grid grid-cols-[52px_minmax(0,1fr)] gap-3 border-b border-border py-3.5 text-small last:border-b-0">
              <time dateTime={e.at} className="tnum pt-px text-caption text-ink-2">
                {formatDate(e.at)}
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
