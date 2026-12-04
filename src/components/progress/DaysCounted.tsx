import { REQUIRED_DAYS, participationScore } from "@/lib/dayBasedGrade";
import { plural } from "@/lib/format";
import { useCountUp } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/Skeleton";
import { DaysRing } from "./DaysRing";

/**
 * Participation, drawn one way everywhere it is drawn in full: the ten-day ring with the
 * count in the centre (counts up once) and one sentence. `todayOpen` marks today's
 * segment in crimson while today is not counted yet. Other pages use `daysCountedLine`.
 */
export function DaysCounted({
  days,
  pending = false,
  todayOpen = false,
  className,
}: {
  days: number;
  pending?: boolean;
  todayOpen?: boolean;
  className?: string;
}) {
  const score = participationScore(days);
  const n = useCountUp(pending ? 0 : score, 800);
  const togo = REQUIRED_DAYS - score;
  return (
    <div className={cn("flex items-center gap-5", className)}>
      <DaysRing
        score={pending ? 0 : score}
        todayIndex={todayOpen && score < REQUIRED_DAYS ? score : -1}
        stroke={10}
        animate={!pending}
        className="h-[96px] w-[96px] lg:h-[132px] lg:w-[132px]"
      >
        <span className="block text-center" aria-hidden="true">
          <span className="tnum block font-display text-[32px] leading-none lg:text-[44px]">{pending ? " " : n}</span>
          <span className="mt-1 block text-caption text-ink-2">of {REQUIRED_DAYS}</span>
        </span>
      </DaysRing>
      <div className="min-w-0">
        {pending ? (
          <>
            <span className="sr-only" role="status">
              Loading your days counted…
            </span>
            <Skeleton className="h-6 w-44 max-w-full" />
            <Skeleton className="mt-2 h-4 w-56 max-w-full" />
          </>
        ) : (
          <>
            <p className="text-[19px] font-semibold leading-7">
              <span className="tnum">{score}</span> of {REQUIRED_DAYS} days counted
            </p>
            <p className="mt-0.5 text-small text-ink-2">
              {togo > 0 ? `${plural(togo, "more day")} for full participation credit.` : "You have full participation credit."}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** The single-line form for pages that only mention participation (My feedback). */
export function daysCountedLine(days: number): string {
  const score = participationScore(days);
  const togo = REQUIRED_DAYS - score;
  return `${score} of ${REQUIRED_DAYS} days counted. ${togo > 0 ? `${plural(togo, "more day")} for full credit.` : "Full participation credit."}`;
}
