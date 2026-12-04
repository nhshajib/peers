import { cn } from "@/lib/utils";
import { DaysRing } from "@/components/progress/DaysRing";
import { Ticket } from "@/components/booking/Ticket";
import { Icon } from "@/components/ui/Icon";

/** Small product previews for the landing feature sections. Decorative (aria-hidden by the caller). */

const frame = "rounded-[14px] border border-border bg-card p-5 sm:p-6";

export function RatePreview() {
  const rows: [string, number][] = [
    ["Preparation", 4],
    ["Nonverbals", 3],
    ["Clarity", 5],
  ];
  const words = ["", "Needs work", "Developing", "Solid", "Strong", "Excellent"];
  return (
    <div className={frame}>
      <p className="text-small text-ink-2">Presenter 2 of 4</p>
      <p className="mt-0.5 text-presenter">Daniel Reyes</p>
      <div className="mt-4 flex flex-col gap-3">
        {rows.map(([c, v]) => (
          <div key={c}>
            <p className="text-small">
              <b className="font-semibold">{c}</b> <span className="text-ink-2">{v} {words[v]}</span>
            </p>
            <div className="mt-1.5 grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map((k) => (
                <span
                  key={k}
                  className={cn(
                    "tnum grid h-10 place-items-center rounded border text-small font-semibold",
                    k === v ? "border-foreground bg-foreground text-background" : "border-input bg-card text-ink-2",
                  )}
                >
                  {k}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 flex items-center gap-2 text-small text-warning">
        <Icon name="warning" size={16} />
        Interest and Dynamism still need a rating
      </p>
    </div>
  );
}

export function GradePreview() {
  return (
    <div className={cn(frame, "flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left")}>
      <DaysRing score={7} todayIndex={7} size={148} stroke={11} animate={false}>
        <span className="tnum block font-display text-[44px] leading-[44px] tracking-[-0.02em]">7</span>
        <span className="block text-caption text-ink-2">of 10</span>
      </DaysRing>
      <div className="min-w-0">
        <p className="font-display text-h2">7 of 10 days counted</p>
        <p className="mt-1 text-small text-ink-2">3 more counted days for full participation credit. Today is open until the code closes at 11:00 AM.</p>
      </div>
    </div>
  );
}

export function FeedbackPreview() {
  const rows: [string, number][] = [
    ["Preparation", 4.4],
    ["Nonverbals", 3.6],
    ["Clarity", 4.1],
    ["Interest", 4.7],
    ["Dynamism", 3.9],
  ];
  return (
    <div className={frame}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-h2">Informative speech</p>
        <span className="inline-flex h-6 items-center rounded-sm bg-secondary px-1.5 text-caption font-semibold text-ink-2">3 new</span>
      </div>
      <p className="text-small text-ink-2">Released Dec 2, 21 ratings</p>
      <ul className="mt-4 flex flex-col gap-2.5">
        {rows.map(([c, v]) => (
          <li key={c} className="grid grid-cols-[96px_minmax(0,1fr)_32px] items-center gap-3 text-small">
            <span>{c}</span>
            <span className="h-1.5 overflow-hidden rounded-[2px] bg-border">
              <span className="block h-full origin-left bg-foreground" style={{ transform: `scaleX(${v / 5})` }} />
            </span>
            <span className="tnum text-right font-semibold">{v.toFixed(1)}</span>
          </li>
        ))}
      </ul>
      <blockquote className="mt-4 border-l-2 border-foreground pl-3 text-small text-ink-2">
        The opening story made the statistic land. Slow down a little in the last minute.
      </blockquote>
    </div>
  );
}

export function TicketPreview() {
  return (
    <div className="mx-auto w-full max-w-[380px]">
      <p className="mb-3 flex items-center gap-1.5 text-small font-medium text-success">
        <Icon name="check-circle" size={16} />
        Booking confirmed
      </p>
      <Ticket
        eyebrow="Persuasive speech"
        title="Wed, Dec 9"
        meta="Slot 3 of 8, Section 004"
        code="8NVVK9AR"
        codeAction={
          <span className="inline-flex h-11 items-center gap-1.5 rounded px-3 text-small font-semibold">
            <Icon name="copy" size={16} />
            Copy
          </span>
        }
        footer={
          <span className="flex items-center gap-2 text-small text-ink-2">
            <Icon name="calendar" size={16} />
            Add to calendar
          </span>
        }
      />
    </div>
  );
}

/** The instructor's class day: status row, then the release table. Rows reveal in order. */
export function DeskPreview() {
  const rows: [string, number, number, boolean][] = [
    ["Priya Natarajan", 18, 0, true],
    ["Daniel Reyes", 17, 2, false],
    ["Jonah Whitfield", 16, 0, true],
    ["Sofia Marchetti", 15, 0, false],
  ];
  return (
    <div className="overflow-hidden rounded-[14px] border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <p className="font-display text-h2">Class day</p>
        <p className="text-small text-ink-2">Section 004, Wed, Dec 9</p>
      </div>
      <div className="grid grid-cols-1 border-b border-border sm:grid-cols-3">
        {[
          ["Submit code", "CTVQVF", "Closes at 11:00 AM", true],
          ["Rated", "17 of 24", "Priya 18, Daniel 17, Jonah 16", false],
          ["Booked", "21 of 24", "Persuasive speech", false],
        ].map(([k, v, m, code], i) => (
          <div
            key={k as string}
            data-reveal
            style={{ ["--i" as string]: i }}
            className={cn("px-5 py-4", i > 0 && "border-t border-border sm:border-l sm:border-t-0")}
          >
            <p className="text-label text-ink-2">{k}</p>
            <p className={cn("tnum mt-1 text-[32px] font-semibold leading-9", code ? "mono" : "font-display")}>{v}</p>
            <p className={cn("mt-0.5 truncate text-small", code ? "text-primary" : "text-ink-2")}>{m}</p>
          </div>
        ))}
      </div>
      <div className="px-5 pt-3">
        <p className="flex items-start gap-2 rounded bg-warning-soft px-3 py-2.5 text-small" data-reveal style={{ ["--i" as string]: 3 }}>
          <Icon name="warning" size={16} className="mt-0.5 text-warning" />
          2 comments on Daniel Reyes are held by the filter until you review them
        </p>
      </div>
      <table className="mt-2 w-full text-small">
        <thead>
          <tr className="border-b border-rule-strong text-left text-label text-ink-2">
            <th scope="col" className="w-12 py-2 pl-5 font-medium">
              <span className="sr-only">Selected</span>
            </th>
            <th scope="col" className="py-2 font-medium">
              Presenter
            </th>
            <th scope="col" className="py-2 pr-5 text-right font-medium">
              Ratings
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([n, c, held, sel], i) => (
            <tr key={n} data-reveal style={{ ["--i" as string]: 4 + i }} className="border-b border-border">
              <td className="py-3 pl-5">
                <span
                  className={cn(
                    "grid h-5 w-5 place-items-center rounded-sm border",
                    sel ? "border-foreground bg-foreground text-background" : "border-input bg-card",
                  )}
                >
                  {sel ? <Icon name="check" size={14} /> : null}
                </span>
              </td>
              <td className="py-3 font-semibold">
                {n}
                {held ? <span className="ml-2 font-normal text-warning">{held} held</span> : null}
              </td>
              <td className="tnum py-3 pr-5 text-right">{c}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-between gap-3 px-5 py-3">
        <span className="text-small text-ink-2">2 selected</span>
        <span className="inline-flex h-9 items-center rounded bg-primary px-3 text-small font-semibold text-primary-foreground">Release to 2 presenters</span>
      </div>
    </div>
  );
}
