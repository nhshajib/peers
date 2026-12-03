import { useId } from "react";
import { cn } from "@/lib/utils";

type Option<V extends string> = { value: V; label: string };

type SegmentedControlProps<V extends string> = {
  /** Read by screen readers as the group name ("Filter by speech"). */
  legend: string;
  options: ReadonlyArray<Option<V>>;
  value: V;
  onChange: (value: V) => void;
  name?: string;
  className?: string;
};

/** Phone radio group in a paper-2 track, 44 px options (DESIGN-SYSTEM.md "Segmented control"). */
export function SegmentedControl<V extends string>({
  legend,
  options,
  value,
  onChange,
  name,
  className,
}: SegmentedControlProps<V>) {
  const auto = useId();
  const groupName = name ?? `seg${auto}`;
  return (
    <fieldset className={cn("m-0 flex min-w-0 rounded border border-border bg-paper-2 p-0.5", className)}>
      <legend className="sr-only">{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className="relative min-w-0 flex-auto">
          <input
            type="radio"
            name={groupName}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className="peer absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0"
          />
          <span
            className={cn(
              "grid h-11 place-items-center truncate whitespace-nowrap rounded-sm px-2 text-small font-medium text-ink-2",
              "transition-[background-color,color,box-shadow] duration-1 ease-out",
              "peer-checked:bg-card peer-checked:font-semibold peer-checked:text-foreground peer-checked:shadow-[0_0_0_1px_hsl(var(--border))]",
              "dark:peer-checked:bg-accent dark:peer-checked:shadow-[0_0_0_1px_hsl(var(--input))]",
              "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-ring",
            )}
          >
            {o.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
