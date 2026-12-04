import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatSlotDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useStickyScrollPadding } from "@/lib/useStickyScrollPadding";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { formatClock, holdAnnouncement, holdStage, useHoldCountdown, type HoldStage } from "./hold";

export type Hold = {
  slotId: string;
  date: string;
  slotNumber: number;
  slotsInDay: number;
  /** Server `lock_expires_at`; null while the hold request is in flight. */
  expiresAt: string | null;
};

const stages: Record<HoldStage, { label: string; icon: IconName; text: string; bar: string }> = {
  ok: { label: "Held for you", icon: "clock", text: "text-foreground", bar: "bg-foreground" },
  warn: { label: "Under 30 seconds left", icon: "warning", text: "text-warning", bar: "bg-warning" },
  ended: { label: "Hold ended", icon: "alert", text: "text-destructive", bar: "bg-destructive" },
};

/**
 * The checkout sheet: sticky above the tab bar, in the thumb zone, and compact (about
 * 160 px on a phone) so the held seat stays in view above it. Stage label and Release
 * on top, the countdown next to Confirm, a drain bar. The digits never change colour;
 * the stage colour goes on the label, its icon and the drain bar only.
 */
export function HoldCard({
  hold,
  totalSeconds,
  confirming,
  onConfirm,
  onRelease,
  onHoldAgain,
  onExpire,
  children,
}: {
  hold: Hold;
  totalSeconds: number;
  confirming: boolean;
  onConfirm: () => void;
  onRelease: () => void;
  onHoldAgain: () => void;
  onExpire?: () => void;
  /** Extra controls above Confirm (the make-up original-type picker, an error line). */
  children?: ReactNode;
}) {
  const pending = hold.expiresAt === null;
  const counted = useHoldCountdown(hold.expiresAt);
  const left = pending ? totalSeconds : counted;
  const stage = holdStage(left);
  const s = stages[stage];
  const where = `${formatSlotDate(hold.date)}, slot ${hold.slotNumber}`;

  // Polite announcements: once a minute and at stage changes.
  const [spoken, setSpoken] = useState("");
  const prev = useRef<{ stage: HoldStage; minute: number } | null>(null);
  useEffect(() => {
    if (pending) return;
    const msg = holdAnnouncement(prev.current, left, where);
    prev.current = { stage: holdStage(left), minute: Math.ceil(left / 60) };
    if (msg) setSpoken(msg);
  }, [left, pending, where]);

  const expired = stage === "ended";
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  useEffect(() => {
    if (expired && !pending) onExpireRef.current?.();
  }, [expired, pending]);

  const cardRef = useRef<HTMLElement>(null);
  useStickyScrollPadding(cardRef);

  return (
    <section
      ref={cardRef}
      aria-labelledby="hold-lab"
      data-stage={stage}
      className={cn(
        "pf-rise sticky z-20 -mx-5 mt-8 bg-card px-5 pb-3 pt-1 shadow-sticky",
        "bottom-[calc(var(--pf-bottom-bar)+env(safe-area-inset-bottom))] -mb-8 rounded-t-xl border-x border-t border-border lg:mx-0 lg:-mb-16 lg:px-6",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p id="hold-lab" className={cn("flex min-w-0 items-center gap-1.5 text-small font-semibold transition-colors duration-3 ease-out", s.text)}>
          <Icon name={s.icon} size={16} />
          {pending ? "Holding…" : s.label}
        </p>
        <Button variant="link" onClick={onRelease} disabled={confirming} className="text-small">
          {expired ? "Close" : "Release hold"}
        </Button>
      </div>
      {children ? <div className="mb-2">{children}</div> : null}
      <div className="flex items-center gap-4">
        <span className="min-w-0">
          <span role="timer" aria-live="off" aria-label="Time left on your hold" className="tnum block text-[40px] font-semibold leading-[44px] tracking-[-0.03em] text-foreground">
            {formatClock(left)}
          </span>
          <span className="tnum block truncate text-small text-ink-2">
            {expired ? `Slot ${hold.slotNumber} is open again` : `${formatSlotDate(hold.date)}, slot ${hold.slotNumber} of ${hold.slotsInDay}`}
          </span>
        </span>
        {expired ? (
          <Button variant="primary" size="lg" className="min-w-0 flex-1 lg:ml-auto lg:w-[300px] lg:flex-none" onClick={onHoldAgain} loading={confirming} loadingLabel="Holding…">
            Hold again
          </Button>
        ) : (
          <Button
            variant="primary"
            size="lg"
            className="min-w-0 flex-1 lg:ml-auto lg:w-[300px] lg:flex-none"
            onClick={onConfirm}
            loading={confirming}
            loadingLabel="Booking…"
            disabled={pending}
          >
            Confirm booking
          </Button>
        )}
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-[2px] bg-border" aria-hidden="true">
        <span
          data-testid="drain"
          className={cn("block h-full origin-left transition-[transform,background-color] ease-linear", s.bar)}
          style={{
            transform: `scaleX(${Math.max(0, Math.min(1, left / Math.max(1, totalSeconds)))})`,
            transitionDuration: "1000ms, 280ms",
          }}
        />
      </div>
      <p className="mt-2 text-caption text-ink-2">No one else can take this slot until the timer ends. Confirm to book it, or it opens again.</p>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {spoken}
      </p>
    </section>
  );
}
