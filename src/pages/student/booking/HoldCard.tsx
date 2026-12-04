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
  warn: { label: "Under 2 minutes left", icon: "warning", text: "text-warning", bar: "bg-warning" },
  urgent: { label: "Under 30 seconds left", icon: "alert", text: "text-destructive", bar: "bg-destructive" },
  ended: { label: "Hold ended", icon: "alert", text: "text-destructive", bar: "bg-destructive" },
};

/**
 * Sticky above the tab bar, in the thumb zone (book.html). The digits never change
 * colour; the stage colour goes on the label, its icon and the drain bar only.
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
        "pf-rise sticky z-20 -mx-5 mt-8 bg-card px-5 pb-1 pt-3.5 shadow-sticky",
        "bottom-[calc(var(--pf-bottom-bar)+env(safe-area-inset-bottom))] -mb-8 rounded-t-[14px] border-x border-t border-border lg:mx-0 lg:-mb-16",
      )}
    >
      <p id="hold-lab" className={cn("flex items-center gap-1.5 text-small font-semibold transition-colors ease-out [transition-duration:320ms]", s.text)}>
        <Icon name={s.icon} size={16} />
        {pending ? "Holding…" : s.label}
      </p>
      <div className="mt-0.5 flex items-end justify-between gap-4">
        <span role="timer" aria-live="off" aria-label="Time left on your hold" className="tnum text-timer text-foreground">
          {formatClock(left)}
        </span>
        <span className="min-w-0 pb-1.5 text-right">
          <b className="block text-[17px] font-semibold leading-[22px]">{formatSlotDate(hold.date)}</b>
          <span className="tnum block text-small text-ink-2">
            Slot {hold.slotNumber} of {hold.slotsInDay}
          </span>
        </span>
      </div>
      <div className="mt-2.5 h-1 overflow-hidden rounded-[2px] bg-border" aria-hidden="true">
        <span
          data-testid="drain"
          className={cn("block h-full origin-left transition-[transform,background-color] ease-linear", s.bar)}
          style={{
            transform: `scaleX(${Math.max(0, Math.min(1, left / Math.max(1, totalSeconds)))})`,
            transitionDuration: "1000ms, 320ms",
          }}
        />
      </div>
      <p className="mt-2.5 text-small text-ink-2">
        {expired
          ? `Slot ${hold.slotNumber} is open to others again. Hold it again if it is still free.`
          : "No one else can take this slot until the timer ends"}
      </p>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {spoken}
      </p>
      {children}
      {expired ? (
        <Button variant="primary" size="lg" block className="mt-3" onClick={onHoldAgain} loading={confirming} loadingLabel="Holding…">
          Hold again
        </Button>
      ) : (
        <Button
          variant="primary"
          size="lg"
          block
          className="mt-3"
          onClick={onConfirm}
          loading={confirming}
          loadingLabel="Booking…"
          disabled={pending}
        >
          Confirm booking
        </Button>
      )}
      <div className="flex justify-center">
        <Button variant="link" onClick={onRelease} disabled={confirming}>
          {expired ? "Close" : "Release hold"}
        </Button>
      </div>
    </section>
  );
}
