import { forwardRef, useId, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "./Icon";

export const RATING_WORDS = ["Needs work", "Developing", "Solid", "Strong", "Excellent"] as const;

type RatingScaleProps = {
  /** Radio group name, unique per criterion. */
  name: string;
  /** Criterion name, used as the legend ("Preparation"). */
  label: string;
  description?: string;
  value: number | null;
  onChange: (value: number) => void;
  /** Show "Needs a rating" while unrated. On by default, as in the mockup. */
  markMissing?: boolean;
  disabled?: boolean;
  className?: string;
};

/**
 * One criterion: a fieldset with a legend and five real radios labelled "4, Strong"
 * (DESIGN-SYSTEM.md "Rating keys"). Arrow keys, Home and End move and select.
 */
export const RatingScale = forwardRef<HTMLFieldSetElement, RatingScaleProps>(function RatingScale(
  { name, label, description, value, onChange, markMissing = true, disabled, className },
  ref,
) {
  const descId = useId();

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>, current: number) => {
    const map: Record<string, number> = {
      ArrowRight: current === 5 ? 1 : current + 1,
      ArrowDown: current === 5 ? 1 : current + 1,
      ArrowLeft: current === 1 ? 5 : current - 1,
      ArrowUp: current === 1 ? 5 : current - 1,
      Home: 1,
      End: 5,
    };
    const next = map[e.key];
    if (!next) return;
    e.preventDefault();
    const group = e.currentTarget.closest("fieldset");
    group?.querySelector<HTMLInputElement>(`input[value="${next}"]`)?.focus();
    onChange(next);
  };

  return (
    <fieldset
      ref={ref}
      disabled={disabled}
      aria-describedby={description ? descId : undefined}
      className={cn("m-0 min-w-0 border-0 p-0", className)}
    >
      <legend className="float-left block w-full p-0">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-h3">{label}</span>
          {value ? (
            <span className="whitespace-nowrap text-small text-ink-2">
              <b className="tnum mr-1 font-semibold text-foreground">{value}</b>
              {RATING_WORDS[value - 1]}
            </span>
          ) : markMissing ? (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-small font-medium text-warning">
              <Icon name="alert" size={16} />
              Needs a rating
            </span>
          ) : null}
        </span>
      </legend>
      {description ? (
        <p id={descId} className="clear-both mt-0.5 text-small text-ink-2">
          {description}
        </p>
      ) : null}
      <div className="clear-both mt-2.5 grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => {
          // Roving tab stop: the checked key, or the first one when nothing is rated.
          const tabbable = value ? value === n : n === 1;
          return (
            <label key={n} className="group relative cursor-pointer">
              <input
                type="radio"
                name={name}
                value={n}
                checked={value === n}
                onChange={() => onChange(n)}
                onKeyDown={(e) => onKeyDown(e, value ?? n)}
                tabIndex={tabbable ? 0 : -1}
                aria-label={`${n}, ${RATING_WORDS[n - 1]}`}
                className="peer absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "tnum grid h-12 place-items-center rounded border border-input bg-card text-h2 font-semibold leading-none",
                  // The selected fill is instant (DESIGN.md: a final state never waits for an
                  // animation); only the press moves, a 120 ms scale on transform.
                  "transition-transform duration-1 ease-out group-active:scale-[0.96] motion-reduce:group-active:scale-100",
                  "group-hover:border-foreground",
                  "peer-checked:border-foreground peer-checked:bg-foreground peer-checked:text-background",
                  "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
                  "peer-disabled:bg-muted peer-disabled:text-muted-foreground",
                )}
              >
                {n}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
});
